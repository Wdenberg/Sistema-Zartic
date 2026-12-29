# Revisão independente: B11, endurecimento e release

**Commit revisado:** `a85d578` (branch `fix/b11-review`, igual à `Developer`). Diff da tarefa: `git diff dd33c28..3725791`, avaliado no estado atual dos arquivos, com o que mudou depois em `deploy/`, no `Caddyfile` e na API.

**Área sensível:** dados de produção (backup e restauração), autorização e rate limit. A B11 foi mesclada sem esta revisão.

**Sessão:** separada da que escreveu o código.

## Resultado

- **Um achado alto:** a restauração documentada falha no meio quando o backup é anterior a uma migration, que é o caso para o qual ela existe. O banco fica desmontado pela metade.
- **Cinco achados médios:** um upload durante a cópia derruba o backup; o disco cheio trava a retenção; com o Redis fora, a API leva de 27 s a mais de 60 s por requisição; o alerta de disco morre calado; a cópia externa pode apagar o histórico ou ir para o próprio servidor.
- **Oito achados baixos.**
- **Nenhuma falha de autorização ou de exposição.** Guard, papel do banco, portas, `X-Forwarded-For` e proteção dos uploads resistiram às tentativas.

| # | Gravidade | Achado | Evidência | Área sensível | Passo no servidor |
|---|---|---|---|---|---|
| 1 | Alta | Restaurar backup anterior a uma migration falha no meio | Reproduzido | Sim | Não usar o roteiro atual até a correção |
| 2 | Média | Upload durante a cópia derruba o backup e o deploy | Reproduzido | Sim | Atualizar o checkout |
| 3 | Média | Backups enchem o disco, e a falha trava a retenção | Trava reproduzida; volume calculado | Sim | Atualizar o checkout; medir os backups |
| 4 | Média | Redis fora do ar para a API | Reproduzido | Sim | Novo deploy |
| 5 | Média | Alerta de disco morre sem avisar | Reproduzido com falha simulada | Não | Atualizar o checkout |
| 6 | Média | `rsync --delete` apaga o histórico externo; NAS desmontado passa por sucesso | Reproduzido | Sim | Antes de configurar `BACKUP_REMOTE` |
| 7 | Baixa | Teste de restauração aprova banco vazio e deixa volume para trás | Reproduzido | Não | Limpar o volume anônimo (opcional) |
| 8 | Baixa | Mesma `API_VERSION` apaga a imagem de rollback | Reproduzido | Não | Usar versão nova a cada deploy |
| 9 | Baixa | Restaurar o banco não limpa o Redis nem as sessões | Deduzido | Sim | Não |
| 10 | Baixa | Testes não cobrem `TRUST_PROXY` nem falha do Redis | Reproduzido (mutação) | Sim (só testes) | Não |
| 11 | Baixa | Contêineres sem limite de memória | Conferido; efeito deduzido | Não | Novo deploy; informar a RAM |
| 12 | Baixa | Última linha do `ops.env` sem quebra é ignorada | Reproduzido | Não | Conferir o arquivo |
| 13 | Baixa | `docker-compose.yml` ensina um comando de produção inseguro | Deduzido | Sim | Não |
| 14 | Baixa | Documentação desatualizada | Conferido | Não | Não |

## Achados

### 1. Restaurar um backup anterior a uma migration falha no meio (alta)

**Onde:** `DEVELOPER.md` §7.7, "Restauração em produção", passo 2 (`pg_restore --clean --if-exists … --exit-on-error`).

O `--clean` só apaga o que está no dump. As tabelas criadas depois continuam lá, e as FKs delas impedem apagar as antigas. Sem `--single-transaction`, o que já foi apagado não volta.

**Cenário reproduzido (PostgreSQL 16):** dump de um banco na migration `0012`, restaurado com o comando do roteiro sobre um banco na `0016`:

```
pg_restore: error: ... cannot drop constraint uq_users__organization_id_id on table public.users because other objects depend on it
DETAIL: constraint fk_projects__organization_id_created_by on table public.projects depends on ...
```

Saída 1, com 22 FKs restantes no banco; só o esquema antigo já tem 38. O banco não é mais nem o novo nem o antigo.

**Efeito:** é exatamente o cenário "migration que estragou dados", para o qual o `deploy.sh` faz o backup prévio. O operador, já numa emergência, termina com um banco inutilizado. O backup em si continua bom. A restauração na **mesma** versão funciona (reproduzida, com 60 fotos), e o `restore-test.sh` não pega o problema, porque restaura num banco vazio.

**Correção sugerida:** esvaziar o schema antes e restaurar numa transação. Conferido: com isto, o mesmo dump restaurou com saída 0, e as migrations seguintes aplicaram em cima.
1. Antes de apagar, fazer um dump do estado atual.
2. `DROP SCHEMA public CASCADE; CREATE SCHEMA public;`
3. `pg_restore --no-owner --no-privileges --exit-on-error --single-transaction`
4. `deploy/db/provision-app-role.sh` (o `DROP SCHEMA` leva junto os privilégios padrão).

De preferência num `deploy/restore.sh` com confirmação, em vez de comandos para copiar. O roteiro também precisa dizer para voltar o `API_VERSION` antes de subir a API.

**Área sensível:** sim, dados de produção. **Servidor:** nada a instalar, mas o roteiro atual não deve ser usado para voltar uma migration.

### 2. Um upload durante a cópia derruba o backup inteiro (média)

**Onde:** `deploy/backup.sh:47-50`.

O GNU `tar` sai com 1 quando um arquivo **ou uma pasta** muda durante a leitura. O script trata qualquer saída diferente de zero como falha e apaga o parcial, inclusive o dump já pronto.

**Cenário reproduzido:** 112 MB de fotos no volume e envios em paralelo. De três backups seguidos, o primeiro falhou:

```
tar: uploads/projects/…: file changed as we read it
[critical] backup 20261225T195347Z FALHOU: erro na linha 47
```

**Efeito:** às 03:15 é raro. Numa atualização feita em horário de uso, o `deploy.sh` aborta. A janela cresce com o volume de fotos. A falha não é silenciosa, mas aquele dia fica sem backup, porque não há nova tentativa.

**Correção sugerida:** aceitar a saída 1 do `tar`, com aviso, e falhar de 2 em diante. É seguro: o driver grava em temporário e renomeia, então nenhum arquivo final muda de conteúdo. Uma exclusão no meio continua coberta pelo `restore-test.sh`.

**Área sensível:** sim, backup. **Servidor:** atualizar o checkout; o cron usa os scripts direto dele.

### 3. Os backups podem encher o disco, e aí a retenção para (média)

**Onde:** `deploy/backup.sh:56-58` (a retenção vem depois do backup) e `:47-50` (cópia integral todo dia).

Cada backup leva o volume inteiro, e foto não comprime. São 14 cópias, mais uma por deploy, no mesmo SSD de 32 GB do banco, com 22 GB livres. Um projeto aceita até 1 GB de fotos.

**Conta:** 1,5 GB de arquivos × 14 = 21 GB. Dois projetos com muitas fotos já bastam.

**Trava reproduzida:** com um backup de 40 dias na pasta e uma falha forçada, o antigo ficou. Só saiu no backup seguinte que deu certo. Com o disco cheio, o `pg_dump` ou o `tar` falha, a retenção não roda, o espaço não é liberado, e todos os dias seguintes falham igual.

**Efeito:** o PostgreSQL divide o disco e para de gravar quando ele enche. Sem canal de alerta configurado, ninguém é avisado.

**Correção sugerida:**
1. Antes de começar, conferir o espaço livre contra o tamanho do último backup, com folga, e falhar cedo.
2. Apagar os vencidos também quando o backup falha, mantendo sempre os N mais recentes completos.
3. *Depende do mantenedor:* menos dias locais, disco separado ou cópia incremental dos arquivos (`rsync --link-dest`, já que os arquivos não mudam). Reduzir a retenção muda o RNF-09.

**Área sensível:** sim, backup. **Servidor:** atualizar o checkout e acompanhar `du -sh /var/backups/zartic360`.

### 4. Com o Redis fora do ar, a API para (média)

**Onde:** `apps/api/src/main.ts:32` (`maxRetriesPerRequest: 2, enableOfflineQueue: true`, sem `commandTimeout`).

O ADR-009 diz que falha de cache nunca derruba a requisição. O código trata o **erro**, mas não a **espera**: cada comando fica na fila até as tentativas acabarem, e uma requisição autenticada faz vários (rate limit, revogação, principal).

**Cenário reproduzido na pilha de produção, `GET /api/customers` com sessão:**

| Redis | Resposta |
|---|---|
| No ar | 200 em 0,02 s |
| Parado | 200 em 27 s; sem resposta em 60 s; 200 em 47 s; sem resposta em 60 s; 200 em 47 s |
| Congelado (`docker pause`), `GET /api/auth/me` sem sessão | sem resposta em 25 s |

**Efeito:** sistema parado para todos. O contêiner reinicia sozinho após uma queda comum, por isso a gravidade é média. O healthcheck do Compose usa `/health/live` e continua "healthy".

**Correção sugerida:** `maxRetriesPerRequest: 1`, `enableOfflineQueue: false`, `connectTimeout: 1000` e `commandTimeout: 500`. Conferido na mesma pilha: parado, 200 em cerca de 0,02 s; congelado, 200 em 2 s; volta ao normal sozinha. Falta teste com um Redis que não responde.

**Área sensível:** sim, rate limit e revogação de sessão. Sem Redis, as duas checagens já são puladas hoje, e a correção não muda isso. **Servidor:** novo deploy.

### 5. O alerta de disco morre sem avisar (média)

**Onde:** `deploy/disk-alert.sh:62-64` e `:42-44`; `deploy/lib/common.sh:62-67`.

1. **O script depende de um `docker run` para medir.** Se ele falha, o `set -e` encerra o script antes de medir o disco dos backups e sem chamar `notify`. Disco cheio é um dos motivos para o `docker run` falhar. **Reproduzido** com um `docker` simulado que devolve "no space left on device": saída 125, nenhum alerta, com limites que deveriam dar crítico.
2. **A imagem pode não estar lá.** O comentário do `backup.sh:22` diz que `node:22-slim` já está no servidor depois do build. Com o BuildKit, não: a base fica só no cache dele (**reproduzido** com outra imagem). O primeiro `docker run` baixa da internet, e um `docker image prune -a` obriga a baixar de novo. O `backup.sh` tem a mesma dependência, mas avisa quando falha.
3. **Aviso perdido.** O nível é gravado mesmo se o envio falhar. **Reproduzido:** webhook fora na primeira rodada, silêncio na segunda. O crítico repete em 6 h; o aviso de 80% não repete.
4. **Backup que não roda não alerta.** Se o cron parar ou o `ops.env` tiver um nome inválido (**reproduzido**: o `common.sh` morre antes do `trap`), nada avisa.

**Correção sugerida:** medir primeiro os discos do host, com `df`; avisar como crítico se o `docker run` falhar; gravar o nível só depois de um envio aceito; alertar quando o último backup completo tiver mais de 26 h; baixar a imagem auxiliar no `deploy.sh`.

**Área sensível:** não. **Servidor:** atualizar o checkout.

### 6. A cópia externa pode apagar o histórico ou não ser externa (média)

**Onde:** `deploy/backup.sh:69`.

Ainda não há `BACKUP_REMOTE`, então nada disso ocorre hoje. A correção precisa vir antes de configurar.

- **Histórico apagado (reproduzido):** com `BACKUP_DIR` novo e vazio, o primeiro backup deixou **só ele** no destino. É o caso do servidor reinstalado depois de perder o disco: as cópias boas somem na primeira execução. O `--delete` também apaga qualquer outra coisa na pasta de destino.
- **NAS desmontado (reproduzido):** com um caminho local que não existia, o `rsync` criou a pasta no próprio servidor e o script saiu com 0, "concluído". A cópia "externa" fica no mesmo disco, sem alerta.

**Correção sugerida:** copiar só a pasta do backup novo, sem `--delete`, e aplicar a retenção no destino por nome e idade, mantendo um mínimo. Em destino local, exigir `mountpoint` ou um arquivo marcador. Os backups não são cifrados e têm dados pessoais: *depende do mantenedor* decidir se a cópia externa será cifrada.

**Área sensível:** sim, dados de produção.

### 7. O teste de restauração aprova um banco vazio (baixa)

**Onde:** `deploy/restore-test.sh:88`, `:104-106` e `:42`.

**Reproduzido:** o backup de uma instalação sem nenhum dado deu `organizations=0 users=0 … resultado: OK`. As contagens aparecem, mas não entram no resultado. Um dump do banco errado passaria.

O teste também confere só se o arquivo existe, não o tamanho.

**Sobra:** a imagem do Redis declara um volume, e o `docker rm -f` sem `-v` o deixa para trás. **Reproduzido:** um volume anônimo por execução, apesar de o cabeçalho dizer que tudo é removido.

**Correção sugerida:** reprovar com zero organizações ou usuários; comparar o tamanho com `size_bytes`; `docker rm -f -v`.

**Servidor:** o teste de 2026-12-23 deve ter deixado um volume anônimo. A limpeza é opcional: `docker volume ls -f dangling=true`, conferindo antes de remover.

### 8. Repetir a `API_VERSION` apaga a imagem de rollback (baixa)

**Onde:** `deploy/deploy.sh:35` e `:64-66`.

**Reproduzido:** um segundo deploy com a mesma versão regravou a tag, e a imagem anterior deixou de existir no Docker. O rollback do roteiro fica impossível. É provável na instalação de teste, que segue a `Developer` sem tag de release.

Do mesmo modo, repetir o deploy depois de um smoke test reprovado troca o `dist.previous` bom pelo reprovado (deduzido).

**Correção sugerida:** parar se a imagem da versão já existe e veio de outro commit, com uma opção para forçar. Na instalação de teste, usar o commit na versão (ex.: `0.x-a85d578`).

### 9. A restauração não trata o Redis nem as sessões (baixa, deduzido)

**Onde:** `DEVELOPER.md` §7.7; `apps/api/src/infra/cache/cache.ts` (`CacheTtl`).

O roteiro para só a API. O Redis guarda relatórios de período fechado por até 24 h, e a versão que os invalida fica no próprio Redis. Depois de voltar o banco, um relatório pode sair com dados que não existem mais nele.

Além disso, o banco antigo traz de volta sessões encerradas e usuários suspensos depois do backup.

**Correção sugerida:** no roteiro, limpar o Redis com a API parada, revogar as sessões ativas e conferir suspensões recentes.

**Área sensível:** sim, sessão.

### 10. Proteções sem teste (baixa)

**Onde:** `apps/api/test/integration/rate-limit.test.ts`.

Quebrei cada proteção numa cópia do código e rodei a suíte inteira (1166 testes):

| Mutação | Resultado |
|---|---|
| `trustProxy: true` (qualquer cliente falsifica o IP) | **passa tudo** |
| `skipOnError: false` (Redis fora derruba a API) | **passa tudo** |
| Guard sem checar o tipo de principal | falha, como deveria |
| Rota sem `config.access` aceita no boot | falha, como deveria |
| Sem limite por principal | falha, como deveria |
| Sem `REVOKE` na auditoria | falha, como deveria |

A configuração atual está certa: o ensaio confirmou o 429 na 11ª tentativa com IPs falsos.

**Correção sugerida:** um teste com `TRUST_PROXY` de um IP só e `X-Forwarded-For` vindo de outro; e um com Redis que falha ou não responde (junto do achado 4).

### 11. Contêineres sem limite de memória (baixa, efeito deduzido)

**Onde:** `docker-compose.yml` e `deploy/compose.prod.yml` (nenhum `mem_limit`; conferido: `Memory=0` nos quatro).

O `Dockerfile` da API registra pico de 0,75 GB com fotos grandes, e planilha e PDF aceitam até 512 MB por thread. Num servidor com pouca memória, o Linux pode escolher o PostgreSQL para encerrar.

**Correção sugerida:** limite na API, para que ela caia e reinicie no lugar do banco. *Depende do mantenedor:* a memória do servidor não está documentada.

### 12. A última linha do `ops.env` pode ser ignorada (baixa)

**Onde:** `deploy/lib/common.sh:13-18`.

**Reproduzido:** sem quebra de linha no fim do arquivo, a última variável não é lida e nada avisa. Se for `BACKUP_REMOTE`, o backup alerta. Se for `ALERT_WEBHOOK_URL`, os alertas não saem.

**Correção sugerida:** `while … read … || [ -n "$key" ]`. O `deploy.sh` também não confere a permissão desse arquivo, que pode ter o endereço secreto do webhook.

### 13. O `docker-compose.yml` ensina um comando de produção inseguro (baixa, deduzido)

**Onde:** `docker-compose.yml:9`.

O cabeçalho manda subir a produção só com `-f docker-compose.yml`. No servidor, isso recriaria a API como **dona do banco**, sem a proteção da auditoria, e com a senha padrão `zartic` se faltar o `.env`. O `DEVELOPER.md` §7.4 está certo.

**Correção sugerida:** trocar o comentário por `deploy/compose.sh`, e atualizar o trecho sobre logs, que ainda trata a retenção como pendência.

### 14. Documentação desatualizada (baixa)

- `DEVELOPER.md` §7.7 diz que o teste confere `process_files` e `article_files`; o script confere também `project_photos` e as miniaturas.
- `SPEC.md` RNF-09 cita só `process_files`.
- `SPEC.md` RNF-04 lista limites por principal só no recrutamento; hoje há também fotos, exportação e importação do catálogo. A tabela gerada está certa.

## Notas (sem ação obrigatória)

1. **`/docs` e `/metrics` abertos na rede interna:** qualquer computador da empresa vê, sem login. É o que a especificação prevê. `METRICS_TOKEN` fecha as métricas.
2. **IPv6 (deduzido):** a rede do Compose é só IPv4. Um cliente IPv6 chegaria com o IP do gateway: dividiria o limite com os outros e contaria como rede interna. Irrelevante no acesso atual; conferir antes de abrir para fora.
3. **Imagens por versão maior** (`postgres:16-alpine`, `redis:7-alpine`, `node:22-slim`): o deploy não baixa versões novas, então correções de segurança só entram com `docker pull` manual. Vale uma rotina.
4. **Deploy e cron ao mesmo tempo:** não há trava. Backups simultâneos usam pastas diferentes, então o risco é só de carga. Um `flock` resolve.
5. **Webhook na linha de comando do `curl`:** visível no `ps` do servidor por instantes.

## O que conferi e está certo

- **Backup:** falha do `pg_dump`, do volume ou do `tar` alerta e não deixa pasta com nome final. A retenção só roda depois de um backup completo, então não apaga o único bom. Pasta 700 e arquivos do banco 600.
- **Fotos e arquivos novos** entram no backup: tudo fica no mesmo volume. O teste conferiu 120 arquivos (60 fotos e miniaturas). Exportações e importações não guardam arquivo no storage.
- **`restore-test.sh` não toca a produção:** nomes, volumes e rede próprios, sem porta publicada, backup montado só para leitura.
- **Deploy:** instalação do zero e atualização completas, com o smoke test inteiro OK. A ordem é backup, migration, papel, API e front.
- **Guard:** fail-closed no boot; conta de serviço só na rota do robô; CSRF e Origin antes do escopo.
- **Papel `zartic_app`:** não apaga a auditoria nem por cascata, ao excluir a organização (testado no PostgreSQL real). Não cria tabela permanente. Tabelas de migrations novas já nascem com o acesso certo.
- **Rate limit:** `X-Forwarded-For`, `X-Real-IP` e `Forwarded` falsos não renovam a cota. Limite por IP antes da autenticação.
- **Proxy:** dez variações de caminho (`//`, `..`, `%2F`, maiúsculas) não abrem os questionários sem sessão. CSP, HSTS e cache corretos. Corpo acima de 12 MB dá 413, e os limites da API cabem nesse teto.
- **Contêineres:** API sem root; API e Caddy com sistema de arquivos só leitura e sem capacidades extras. Só o Caddy publica portas. Nenhum `.env` na imagem.
- **CI:** os comandos do job `deploy` falham quando devem, por leitura.

## Verificações executadas

| Verificação | Resultado |
|---|---|
| `typecheck` e `lint` da API | OK |
| Suíte da API, numa cópia de `a85d578` | 96 arquivos, 1166 testes OK, 8 pulados |
| `shellcheck` de `deploy/` | OK |
| `caddy validate` (internal, acme, files) | OK |
| `deploy.sh --first-install` e atualização | OK, smoke test inteiro |
| `backup.sh` durante uploads | 1 falha em 3 (achado 2) |
| `restore-test.sh`, vazio e com 60 fotos | OK nos dois (achado 7) |
| Restauração do §7.7, mesma versão | OK |
| Restauração do §7.7, backup anterior à migration | **Falhou** (achado 1) |

**Ambiente:** cópia do repositório numa pasta temporária, projeto Compose `zartic360-rev4`, portas 18080 e 18443, só dados fictícios. Contêineres, volumes, redes, imagem e pasta foram removidos. Restou só cache de build do Docker. Nada do projeto `zartic360` local foi tocado.

## Checklist do `AGENTS.md` §6

**Build e qualidade**
- [x] `typecheck`, `lint` e `test` verdes
- [x] Sem `console.log`, `TODO` ou `any` injustificado nos arquivos lidos

**Segurança**
- [x] `config.access` em toda rota, com a tabela gerada em dia
- N/A consultas por `organization_id`: a B11 não criou consultas; não refiz a varredura
- [x] Nenhum segredo em resposta, log ou imagem no que foi conferido
- [x] Limites de corpo por rota e no proxy

**Banco**
- N/A migration: a B11 não criou nenhuma
- N/A nomes de constraints: nada novo
- N/A escritas multi-tabela: nada novo

**Contratos e documentação**
- [x] Schemas e `x-access` no OpenAPI
- [ ] Documentação igual aos scripts (achados 1, 13 e 14)
- N/A ADR novo: nenhuma decisão mudou
- [x] `.env.example` e `ops.env.example` cobrem as variáveis

**Operação**
- N/A auditoria: nenhuma ação sensível nova
- [ ] Alertas úteis em falha (achado 5)
- [ ] Falha de cache não derruba a requisição (achado 4)

## Fora da revisão

- **Servidor real:** sem acesso. Cron, journald, IP real dos computadores e uso de disco vêm do que está no `DEVELOPER.md`.
- **Disco cheio de verdade:** simulado por falha do comando, não com um disco lotado.
- **`rsync` por SSH:** só com pastas locais.
- **Rollback entre versões diferentes:** só por leitura. A incompatibilidade da `0012` já está documentada.
- **Pico de memória com fotos grandes:** o número é o do `Dockerfile`, não medido aqui.
- **Teste de carga, `pnpm audit`, `db:check` e E2E do front:** não executados.
- **Certificado do modo `files` e emissão ACME:** só a validação da configuração.

## Resposta do autor (2026-12-25)

Os 14 achados foram tratados na branch `fix/b11-review`. Os scripts ganharam testes (`deploy/test/ops-scripts.test.sh`, na CI), e a restauração foi ensaiada num projeto Compose temporário (`DEVELOPER.md` §7.4).

| Achado | Correção |
|---|---|
| 1 | `deploy/restore.sh`: confirmação, cópia do estado atual, banco numa transação só, arquivos, migrations, papel, cache e sessões. O roteiro antigo saiu do manual |
| 2 | Saída 1 do `tar` aceita; de 2 em diante, falha |
| 3 | Espaço conferido antes. Retenção também na falha, com os 3 mais recentes sempre guardados. **Os 14 dias não mudaram**: a troca por menos dias, disco separado ou cópia incremental é decisão do mantenedor |
| 4 | `infra/cache/redis.ts`: desiste em até 0,5 s por comando, sem fila. Testado com o Redis fora do ar e travado |
| 5 | Disco do servidor medido primeiro; Docker parado, medição impossível e backup com mais de 26 h são críticos; o nível só é gravado se o canal aceitar; `deploy.sh` baixa a imagem auxiliar |
| 6 | Só o backup novo é copiado, sem `--delete`; retenção própria no destino; arquivo marcador obrigatório. **Cifrar a cópia externa** fica para o mantenedor, junto com a escolha do destino |
| 7 | Banco sem organização ou usuário reprova; o tamanho do arquivo é comparado; o volume anônimo é removido |
| 8 | Versão repetida de outro commit é recusada (`--replace-version` força); um front reprovado não vira `dist.previous` |
| 9 | Feito pelo `restore.sh`, que lista as suspensões e permissões a conferir |
| 10 | Um teste para cada mutação; as duas agora são pegas |
| 11 | `API_MEMORY_LIMIT`, 2 GB por padrão, só na API |
| 12 | Última linha lida sem quebra, nome inválido ignorado com aviso, permissão do `ops.env` conferida |
| 13, 14 | Comentários do Compose, `DEVELOPER.md` e `SPEC.md` (RNF-04 e RNF-09) corrigidos |

**Achado do autor, ao testar:** o `trap ... ERR` do `backup.sh` não disparava quando a falha era dentro da função `compose` (ex.: PostgreSQL parado). O backup morria sem alerta e deixava a pasta parcial. Passou a usar `EXIT`.
