# Revisão independente: correção da B11 (branch `fix/b11-review`)

**Commit revisado:** `82ecbc5` ("fix: address the independent review of B11"), o único da branch depois da `Developer` (`a85d578`). Diff: `git diff origin/Developer...fix/b11-review`, 22 arquivos.

**O que ele corrige:** os 14 achados do [relatório anterior](2026-12-25-b11-endurecimento-e-release.md).

**Área sensível:** dados de produção (backup e restauração) e sessão (Redis).

**Sessão:** separada da que escreveu o código.

## Resultado

**Veredito: aprovado com uma correção antes do PR** (achado 1, médio). Nenhum achado alto.

- **O problema grave anterior está resolvido.** Um backup de antes da migration `0016` foi restaurado com a versão antiga e com a nova. Dump cortado não alterou o banco.
- **A atualização do servidor já instalado funciona**, com imagem sem rótulo e `dist` sem marcador.
- **Um achado médio:** interromper o `restore.sh` na etapa do banco pode completar a restauração sem o script saber, e nenhum alerta sai.
- **Seis achados baixos**, um deles uma regressão pequena na revogação de sessão.

| # | Gravidade | Achado | Evidência | Área sensível |
|---|---|---|---|---|
| 1 | Média | Restauração interrompida pode terminar sozinha no banco, sem aviso | Reproduzido | Sim |
| 2 | Baixa | Reinício rápido do Redis perde a revogação de sessão (antes não perdia) | Reproduzido, comparado com a versão anterior | Sim |
| 3 | Baixa | Destino externo cheio nunca é limpo | Reproduzido com `rsync` simulado | Sim |
| 4 | Baixa | Docker travado (sem responder) não gera alerta | Reproduzido com `docker` simulado | Não |
| 5 | Baixa | Alertas repetidos a cada 15 min com um canal quebrado ou o disco em 100% | Reproduzido | Não |
| 6 | Baixa | Backup encerrado por sinal não alerta e deixa a pasta parcial | Reproduzido | Sim |
| 7 | Baixa | Smoke test reprovado por engano descarta um front bom do rollback | Reproduzido | Não |

## Achados

### 1. Restauração interrompida pode terminar sozinha no banco, sem aviso (média)

**Onde:** `deploy/restore.sh:57` (trap), `:70-80` (etapa do banco); `DEVELOPER.md` §7.7, "Se parar no meio".

São dois problemas que se somam:

1. **O alerta não sai com sinal.** Com Ctrl+C, queda do SSH (SIGHUP) ou SIGTERM, o `$?` dentro do trap `EXIT` é 0, e o `notify` é pulado. O script encerra calado, com a API parada.
2. **O banco pode ser trocado mesmo assim.** O `pg_restore | psql` roda dentro do contêiner. Quando o dump já foi todo entregue, encerrar o cliente não encerra esses processos, e o `COMMIT` acontece segundos depois.

**Cenário reproduzido:** dump de 54 MB, com 700 mil linhas de auditoria. A etapa leva cerca de 3 s.

| Sinal | Momento | Alerta | Banco 5 s depois |
|---|---|---|---|
| SIGINT ou SIGHUP | 0,7 a 2,0 s | Nenhum | Intacto |
| SIGHUP | 2,4 s | Nenhum | **Trocado pelo do backup** |
| SIGINT | 2,6 s | Nenhum | **Trocado pelo do backup** |
| SIGTERM só no script | 0,7 s | Nenhum | **Trocado pelo do backup** |

**Efeito:** o manual diz que, parando em "banco", "nada foi alterado", e manda subir a API. Segui o manual no estado acima:
- o papel `zartic_app` ficou sem acesso às tabelas;
- o login deu 500;
- o `/health/ready` respondeu 200, "ok".

O operador fica sem o sistema e sem pista da causa. Não há perda definitiva: a cópia do estado atual existe (salvo com `RESTORE_SKIP_COPY=1`), e rodar o `restore.sh` de novo consertou.

**Sugestão:**
- tratar `INT`, `TERM` e `HUP` de forma explícita, para o aviso sair sempre;
- dar um nome à sessão do `psql` (`PGAPPNAME`) e, na saída por falha nessa etapa, encerrá-la com `pg_terminate_backend` antes de avisar;
- trocar a mensagem, no script e no manual: numa interrupção, o certo é rodar o `restore.sh` de novo, não subir a API;
- recomendar `tmux` ou `screen` quando for por SSH.

### 2. Reinício rápido do Redis perde a revogação de sessão (baixa, regressão)

**Onde:** `apps/api/src/infra/cache/redis.ts:11` (`enableOfflineQueue: false`); `auth.service.ts`, `markSessionRevoked`.

Antes, um comando esperava a reconexão. Agora ele falha na hora, e a marca de revogação não é gravada nem tentada de novo. O relatório anterior dizia que a correção não mudaria isso; muda.

**Cenário reproduzido:** logout durante um `docker restart` do Redis, duas vezes em cada versão. Depois, o cookie de acesso antigo foi usado de novo:

| Versão | Cookie depois do logout |
|---|---|
| Anterior (`a85d578`) | 401, 401 |
| Desta branch | **200, 200** |

**Efeito:**
- **Sessão:** o cookie encerrado continua valendo até expirar (até 15 min), mesmo com o Redis de volta. Vale para logout, troca de senha e reuso de token. O refresh é recusado, porque a revogação está no banco. Um usuário suspenso cai em até 60 s, pelo TTL do principal.
- **Relatórios (deduzido):** a troca de versão perdida do mesmo jeito pode manter um relatório de período encerrado desatualizado por até 24 h.

É baixa porque exige coincidir com a queda. A troca vale a pena: sem ela, a API parava.

**Sugestão:** guardar em memória as revogações que falharam e regravá-las quando o Redis voltar (evento `ready`). Ou repetir só essas escritas algumas vezes, em segundo plano. Se ficar como está, registrar o limite na especificação.

### 3. Destino externo cheio nunca é limpo (baixa)

**Onde:** `deploy/backup.sh:122-128`; cabeçalho (item 5) e `DEVELOPER.md` §7.7, item 3.

A retenção no destino só roda depois de uma cópia que deu certo. A documentação diz "nos dois lugares, também quando o backup falha".

**Cenário reproduzido:** seis backups de mais de 50 dias no destino e um `rsync` que falha por falta de espaço. Em duas execuções, os seis continuaram lá. É a trava do achado 3 anterior, agora do lado de fora. Os `.parcial-*` de cada tentativa também se acumulariam (deduzido).

**Efeito:** nenhum hoje, porque não há `BACKUP_REMOTE`. A falha gera alerta crítico todo dia, então não é silenciosa.

**Sugestão:** conferir o marcador, limpar o destino e só então copiar. O mínimo de 3 continua protegendo o histórico.

### 4. Docker travado não gera alerta (baixa)

**Onde:** `deploy/disk-alert.sh:82`.

O script trata o Docker parado, que responde com erro. Se o serviço aceita a conexão e não responde, o `docker` espera sem limite.

**Cenário reproduzido:** com um `docker` que não retorna e o último backup com 5 dias, o script ficou preso por 20 s, até eu encerrar. Nenhum alerta saiu, nem o do backup atrasado, que vem depois. O cron ainda empilharia um processo a cada 15 min.

**Sugestão:** `timeout 60` nas chamadas ao Docker e a checagem da idade do backup antes delas.

### 5. Alertas repetidos a cada 15 min (baixa)

**Onde:** `deploy/disk-alert.sh:38` e `:50`; `deploy/lib/common.sh`, `notify`.

- **Um de dois canais quebrado:** com webhook e e-mail configurados e o `mail` falhando, o nível nunca é gravado. **Reproduzido:** três rodadas mandaram os mesmos três avisos ao webhook, nove no total. É provável num servidor sem `mailutils`.
- **Disco em 100%:** o arquivo de estado é criado vazio, e o crítico sai em toda rodada, em vez de a cada 6 h. **Reproduzido** num disco pequeno lotado. O alerta sai, que é o principal.

**Sugestão:** considerar enviado quando **um** canal aceitar. O segundo caso pode ficar como está.

### 6. Backup encerrado por sinal não alerta (baixa)

**Onde:** `deploy/backup.sh:45` e `:51`.

É a mesma causa do achado 1. **Reproduzido:** com SIGTERM durante o `pg_dump`, o script saiu sem alerta e deixou a `.parcial-*`. Com SIGINT, o alerta saiu.

**Efeito:** acontece se o servidor for desligado durante o backup. O alerta de 26 h cobre a ausência, e a parcial sai na limpeza do dia seguinte.

**Sugestão:** `trap 'exit 143' TERM` (e o equivalente para `INT` e `HUP`), que faz o `EXIT` rodar com o código certo.

### 7. Smoke test reprovado por engano descarta um front bom (baixa)

**Onde:** `deploy/deploy.sh:90-106`.

O marcador `.nao-aprovado` só sai quando o smoke test passa **dentro** do `deploy.sh`.

**Cenário reproduzido:** atualização sem `CURL_OPTS=-k` num servidor com `TLS_MODE=internal`. O smoke test falhou só pelo certificado, e o site funcionava. Rodar o `smoke-test.sh` depois deu tudo certo, mas o marcador ficou. No deploy seguinte, esse front foi apagado, e o `dist.previous` ficou **duas** versões atrás.

**Efeito:** o rollback junta a API da versão anterior com um front mais antigo. O servidor atual usa `TLS_MODE=internal`, então o esquecimento é plausível.

**Sugestão:** dizer na mensagem de falha e no manual: se a causa não era o front, repita o smoke test e apague o marcador.

## Situação dos achados anteriores

| Achado | Situação |
|---|---|
| 1. Restauração | Corrigido; resta o achado 1 acima |
| 2. Upload durante a cópia | Corrigido (pelo teste dos scripts) |
| 3. Disco cheio e retenção | Corrigido no servidor; no destino, achado 3 |
| 4. Redis fora do ar | Corrigido: parado, 0,02 s; congelado, 2 s; volta sozinho. Efeito colateral no achado 2 |
| 5. Alerta de disco | Corrigido; restam os achados 4 e 5 |
| 6. Cópia externa | Corrigido: não apaga histórico e exige o marcador |
| 7. Teste de restauração | Corrigido: compara tamanhos e não deixa volume. A reprovação do banco vazio foi só lida |
| 8. Versão repetida | Corrigido; resta o achado 7 |
| 9. Cache e sessões na restauração | Corrigido |
| 10. Testes de proxy e Redis | Testes presentes e verdes; não refiz as mutações |
| 11. Memória | Limite de 2 GB aplicado (conferido no contêiner) |
| 12. `ops.env` | Corrigido |
| 13 e 14. Documentação | Corrigido, salvo os trechos citados nos achados 1 e 3 |

## O que conferi e está certo

**Restauração**
- Backup de antes da `0016`: com a versão antiga, 16 migrations e login OK; com a nova, 17 migrations, tabela recriada e login OK.
- Restaurar um backup feito **depois** de outra restauração funciona.
- Falha nos arquivos: a API fica parada, a mensagem indica a etapa, e repetir com `RESTORE_SKIP_COPY=1` termina bem.
- Falha na cópia do estado atual: nada alterado, com o motivo no alerta.
- Nome digitado errado: cancela antes de parar a API.
- A auditoria continua protegida depois da restauração (`zartic_app` sem `DELETE`).
- Sessões do banco encerradas e cache limpo. O acesso já emitido vale até 15 min, como o manual diz.

**Backup e retenção**
- Só pastas com nome de carimbo são apagadas, e os 3 mais recentes ficam.
- `RETENTION_DAYS` ou `BACKUP_MIN_KEEP` com texto não apaga nada, e a limpeza falha.
- Caminhos com espaço e acento funcionam em destino local e por SSH. A exceção é SSH com acento e locale `C`: a cópia é recusada, com alerta crítico.

**Alerta de disco**
- Primeira execução num servidor já instalado: silenciosa, com o estado antigo aproveitado.
- Disco lotado: o alerta sai mesmo sem conseguir gravar o estado.

**Implantação**
- Servidor instalado com `a85d578` e atualizado para esta branch: OK, com smoke test inteiro.
- Mesma `API_VERSION` com imagem sem rótulo: recusada antes do build, com mensagem clara. **No servidor, será preciso mudar a `API_VERSION`.**
- O Caddy não serve o marcador (404).

**Redis**
- A API sobe sem Redis e desliga em menos de 1 s com ele parado.

## Notas (sem ação obrigatória)

1. **Restauração em servidor novo:** o `restore.sh` exige a imagem e o volume, que só existem depois do `deploy.sh --first-install`. O manual fala em "desastre", mas não diz essa ordem.
2. **`.env` fora do backup:** o backup não inclui os dois `.env`, e o manual não avisa. Sem a `INTEGRATION_VAULT_KEY` original, as credenciais do Auvo restauradas não abrem. Já era assim.
3. **Sem canal de alerta**, tudo isto só chega ao journald. Configurar o webhook continua sendo o passo mais útil no servidor.
4. **Cron durante a restauração:** não há trava entre o `restore.sh` e o backup das 03:15. Evite esse horário.

## Verificações executadas

| Verificação | Resultado |
|---|---|
| `deploy/test/ops-scripts.test.sh` | Tudo certo |
| `shellcheck` de `deploy/` | OK |
| `typecheck` e `lint` da API | OK |
| Testes de `rate-limit`, `db-app-role` e `src/infra` | 19 arquivos, 170 testes OK |
| `deploy.sh`: instalação, atualização, versão repetida e smoke reprovado | Como descrito |
| `restore.sh`: 8 restaurações completas, 7 interrupções e 5 falhas ou recusas | Como descrito |
| `restore-test.sh` | OK, sem sobras |

**Ambiente:** clone do repositório numa pasta temporária, projeto Compose `zrev5`, portas 8081 e 8444, só dados fictícios. Contêineres, volumes, redes, imagens e pasta foram removidos. Restou só cache de build do Docker. Nada do projeto `zartic360` local foi tocado.

## Checklist do `AGENTS.md` §6

**Build e qualidade**
- [x] `typecheck` e `lint` verdes; testes só dos arquivos tocados e vizinhos
- [x] Sem `console.log`, `any` injustificado ou `TODO` no diff

**Segurança**
- N/A rotas e consultas: nenhuma nova
- [x] Nenhum segredo no diff
- [ ] Revogação de sessão com o Redis reiniciando (achado 2)

**Banco**
- N/A migration e constraints: nenhuma nova
- [x] Restauração numa transação só

**Contratos e documentação**
- [x] `SPEC.md` e fragmento do changelog presentes; número de versão intocado
- N/A ADR novo: nenhuma decisão mudou
- [ ] Documentação igual aos scripts (achados 1 e 3)
- [x] `.env.example` e `ops.env.example` com as variáveis novas

**Operação**
- [ ] Alerta em toda falha (achados 1, 4 e 6)
- N/A auditoria e cache novo

## Fora da revisão

- **Servidor real:** sem acesso.
- **SSH de verdade:** o `ssh` foi simulado, com `dash` do outro lado. NAS com `find` ou `sh` limitados não foi testado.
- **Suíte inteira da API e E2E do front:** não executados.
- **Limite de memória sob carga:** só conferi que ele está aplicado.
- **Restauração com anexos reais no banco:** usei arquivos soltos no volume. A comparação de tamanhos por registro foi só lida.
- **Upload durante a cópia:** só pelo teste com `docker` simulado, não com envios reais.

## Resposta do autor (2026-12-25)

| Achado | Correção |
|---|---|
| 1 | `HUP`, `INT` e `TERM` tratados. Na etapa "banco", o `psql` do contêiner é encerrado, e a mensagem diz se o banco mudou. Ensaiado com `HUP` e `TERM` depois de o dump ser entregue: banco intacto e alerta enviado |
| 2 | Revogações e invalidações que o Redis não recebe ficam na memória da API, valem na hora e são regravadas quando ele volta (`RedisCache`, com testes). Só se perdem se a API também reiniciar |
| 3 | A limpeza do destino roda antes da cópia |
| 4 | `timeout` nos comandos do Docker |
| 5 | Basta um canal aceitar; com o disco cheio, o estado vai para `/run` |
| 6 | Sinais tratados no `backup.sh` |
| 7 | O deploy seguinte refaz o smoke test do front reprovado e, se passar, o guarda como `dist.previous` |
| Notas 1, 2 e 4 | No manual (§7.7) |

## Conferência do commit f057c69

**Diff:** `git diff 82ecbc5..f057c69`. Feita pela mesma sessão revisora, que não escreveu o código.

**Veredito: aprovado.** Os sete achados estão corrigidos. Restam quatro achados baixos, que podem ser corrigidos ou justificados (`DEVELOPER.md` §7.3).

### Achados

**A. A etapa "preparação" manda pular a cópia que ainda não foi feita (baixa, reproduzido).** `deploy/restore.sh:55` e `DEVELOPER.md` §7.7.
- Com Ctrl+C durante a parada da API, o aviso sai como "PAROU em: preparação", sem "nada foi alterado".
- O manual diz que, nesse caso, é para rodar de novo com `RESTORE_SKIP_COPY=1`. Mas a cópia do estado atual ainda não existe. Quem seguir o texto restaura sem volta.
- **Sugestão:** `stage="preparação (nada foi alterado)"`. É uma linha, e vale fazer antes do merge.

**B. Com `| tee`, o Ctrl+C ainda impede o alerta no webhook (baixa, reproduzido).** `deploy/restore.sh` e `deploy/backup.sh`, `on_exit`.
- Em `restore.sh … 2>&1 | tee log`, o `tee` morre junto. A primeira escrita do `notify` recebe SIGPIPE e encerra o script antes do `curl`.
- Com a saída em arquivo, o webhook recebeu o alerta; com `tee`, não. O journald vem antes dessa escrita, então recebe (por leitura). O `psql` já tinha sido encerrado, e o banco ficou intacto.
- **Sugestão:** incluir `PIPE` no `trap ''` do `on_exit`.

**C. Uma invalidação pode se perder se já havia outra pendente (baixa, reproduzido com Redis simulado).** `apps/api/src/infra/cache/cache.ts`, `set`.
- O código compara a pendência de antes e de depois da gravação para não apagar uma invalidação nova. Isso funciona com objetos, mas `'deleted'` é um texto: a antiga e a nova são iguais.
- Sequência: invalidação pendente, gravação do valor antigo em andamento, segunda invalidação que falha. O valor antigo fica no cache.
- O efeito dura até 60 s (TTL do principal e da visão geral) e exige o Redis oscilando nesse instante. A revogação de sessão não é afetada.
- **Sugestão:** usar um objeto novo por invalidação (`{ deleted: true }`).

**D. A especificação não descreve o novo comportamento (baixa, conferido).** O `SPEC.md` (linha 348) diz que falhas de cache são "logadas e ignoradas", e o fragmento do changelog não cita as pendências. Agora revogações e invalidações são guardadas e regravadas, e se perdem se a API reiniciar antes. Vale uma frase nos dois. O ADR-009 não precisa mudar: a decisão é a mesma.

### A mensagem "nada foi alterado" mente em algum caso?

**Não encontrei nenhum.** Foram 21 interrupções na etapa do banco, com o PostgreSQL real:

| Dump | Interrupções | Resultado |
|---|---|---|
| 54 MB | SIGINT e SIGHUP, de 0 a 2,6 s (7) | "nada foi alterado", e o banco estava intacto |
| 54 MB | SIGHUP em 2,8 s | A etapa já era "arquivos", e a mensagem disse que o banco foi restaurado |
| 54 MB | SIGTERM só no script | "JÁ TROCADO: não suba a API", e o banco tinha sido trocado |
| 108 KB | SIGINT, de 0 a 0,26 s (12) | "nada foi alterado", e o banco estava intacto |

- Os casos de 2,4 e 2,6 s são os que antes trocavam o banco em silêncio.
- Depois de um banco trocado, repetir o `restore.sh` consertou nas duas vezes.
- **Resposta do autor a ajustar:** ela diz que com `TERM` o banco fica intacto. Quando só o script recebe o sinal, o bash espera a restauração terminar, e o banco é trocado. A mensagem acerta nos dois casos.
- **Janela teórica (deduzida):** um sinal antes de o `psql` se conectar não teria sessão para encerrar. Não consegui provocá-la.

### O que conferi e está certo

- **`RedisCache`:** a revogação pendente vale na hora, é regravada com o tempo que resta e não vale depois de vencida. Uma gravação comum que falha não vira pendência. O teto de 10 mil limita a memória. As métricas repassam a opção nova.
- **Valor antigo gravado por um leitor atrasado:** existe, mas também acontece com o Redis sempre no ar. Já era assim, limitado a 60 s.
- **`backup.sh`:** a limpeza do destino só roda depois do marcador e mantém os 3 mais recentes.
- **`disk-alert.sh`:** `timeout` nos três comandos do Docker, estado em `/run` quando o disco não aceita, e volta ao normal limpa os dois.
- **`common.sh`:** um canal que aceita basta; sem canal, nada muda.
- **`deploy.sh`:** o front reprovado por engano é testado de novo antes do build (por leitura). Se faltar o `-k` outra vez, vale o comportamento anterior.
- **Manual:** coerente com os scripts, salvo o achado A. As notas 1, 2 e 4 entraram.

**Nota:** depois que o backup local fica pronto, um sinal durante a cópia externa ainda encerra o script sem alerta, e o aviso de 26 h não cobre esse caso. Sem efeito enquanto não houver `BACKUP_REMOTE`.

### Verificações

| Verificação | Resultado |
|---|---|
| `ops-scripts.test.sh` e `shellcheck` | OK |
| `typecheck`, `lint` e suíte inteira da API | OK: 96 arquivos, 1173 testes, 8 pulados |
| `deploy.sh --first-install` e `restore.sh` num projeto temporário (`zrev6`) | Como descrito |

**Fora:** queda real de SSH (simulada por sinal), Redis real nas pendências (só simulado) e o novo passo do `deploy.sh` em execução. Contêineres, volumes, imagem e pasta temporários foram removidos; nada de `zartic360-*` foi tocado.

### Resposta do autor à conferência (2026-12-25)

A, B, C e D corrigidos; C com teste. Ajuste na resposta anterior: com `TERM` só no script, sem o grupo de processos, o banco é trocado, e a mensagem diz isso ("JÁ TROCADO").
