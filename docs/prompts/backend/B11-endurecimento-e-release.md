# B11 — Endurecimento, desempenho e release 1.0

**Pré-requisitos:** B00–B10
**Leitura obrigatória do agente:** `AGENTS.md` §6, `SPEC.md` §4, ADR-011, ADR-015

---

## Prompt

1. **Revisão de segurança** por módulo:
   - toda rota tem o menor escopo suficiente (gere uma tabela rota × escopo a partir do OpenAPI e anexe ao resumo);
   - toda consulta filtra `organization_id`;
   - nenhum segredo em log, resposta ou auditoria (busca automatizada nos logs dos testes);
   - cabeçalhos do helmet adequados para API (`Cache-Control: no-store` em respostas autenticadas);
   - limites de corpo por rota.
2. **Teste de carga** (k6 ou autocannon) nas leituras paginadas e no login, comparando com o RNF-07. Registre os resultados em `docs/perf/`.
3. **Banco:** usuário de aplicação sem `UPDATE`/`DELETE` em `audit_log` (migration de `GRANT`/`REVOKE` ou script de provisionamento).
4. **Backup conjunto banco + uploads (RNF-09, ADR-015):** `deploy/backup.sh` com restauração documentada.
   - No mesmo ciclo diário: primeiro o `pg_dump`, logo depois a cópia do volume `uploads-data` (`/data/uploads`), por exemplo com `tar` num container temporário que monta o volume como somente leitura. Nessa ordem, todo registro do dump tem o arquivo na cópia, porque o arquivo é gravado antes da linha em `process_files`.
   - Os dois artefatos levam o mesmo carimbo de data, retenção de 14 dias e cópia fora do servidor. A cópia dos arquivos preserva dono e permissões (`node`, `0700`/`0600`).
   - Teste de restauração mensal dos dois juntos, num ambiente separado: restaura o dump e o volume, sobe a API e confere que todo `process_files.object_key` existe no volume. Documente o resultado.
5. **Alerta de disco:** monitore o espaço livre do disco que hospeda os volumes Docker (`uploads-data` e `postgres-data`) e o diretório de backups. Use aviso em 80% e crítico em 90%, com o canal de alerta da empresa (cron + script, `node_exporter` ou o agente de monitoramento disponível). Registre no `DEVELOPER.md` o crescimento observado. Volume acima da capacidade do servidor é gatilho de mudança para S3 (ADR-015, `DEVELOPER.md` §7.5).
6. **Deploy:** `deploy/Caddyfile` (TLS, HSTS, roteamento `/api` e front, `/docs` e `/metrics` só da rede interna) e `deploy/compose.prod.yml`. Roteiro em `DEVELOPER.md` §7.4 validado ponta a ponta.
   - **Regra: nunca servir `/data/uploads` pelo proxy.** O volume `uploads-data` é montado **só** no serviço `api`; nem o proxy nem o front o montam, e não há `file_server`/`root`/`alias` apontando para ele. Todo download passa por `GET /api/processes/files/{fileId}`, com escopo e organização.
   - Inclua um teste no roteiro: `curl` em `/uploads/...`, `/data/uploads/...` e numa chave real fora de `/api` → 404 do front, nunca o arquivo.
7. **CI** (GitHub Actions ou equivalente): install com lockfile congelado, typecheck, lint, test, `drizzle-kit check`, build da imagem, varredura de dependências (`pnpm audit --prod`).
8. **Retenção de logs (RNF-14):** garanta os 30 dias de retenção dos logs de aplicação.
   - Hoje o `docker-compose.yml` só limita o **tamanho** (driver `local`, `max-size`/`max-file`), não a idade.
   - Escolha e documente uma das opções: coletor com retenção configurada (ex.: Loki/Promtail ou o agente de logs da nuvem) **ou** logrotate no servidor, aplicado aos logs exportados dos containers.
   - Inclua a configuração em `deploy/` e o roteiro no `DEVELOPER.md`.
   - Confira que nenhum log contém e-mail completo (busca automatizada do item 1).
9. Atualize os status ✅/🔧/📋 do `SPEC.md` e dos arquivos de `docs/spec/`.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.

---

## Relatório de entrega

A B11 está pronta em `chore/hardening-release` (criada a partir da `Developer` em `dd33c28`), em cinco commits. Typecheck, lint, `db:check` e a suíte inteira passam: 70 arquivos, 807 testes (12 pulados). A pilha de produção foi ensaiada de ponta a ponta no Docker Desktop. Não fiz push.

1. Resumo

- **Revisão de segurança** (`docs/security/revisao-b11.md`). A tabela rota × escopo é gerada do OpenAPI (`docs/security/rotas-escopos.md`), e um teste confere as regras de escopo. **Achado alto, corrigido:** o limite por IP rodava depois do guard, então as requisições recusadas nunca contavam. Agora ele roda antes.
- **Rotas de lote:** limite por principal, 10/min por usuário nos questionários e 60/min por conta de serviço no robô.
- **Varredura automatizada:** segredos e e-mails completos em logs, auditoria e respostas; cabeçalhos `no-store`, CSP e HSTS.
- **Banco:** a API conecta como `zartic_app`, sem DDL e sem `UPDATE`/`DELETE`/`TRUNCATE` em `audit_log`.
- **`deploy/`:** Caddy (TLS, HSTS, `/docs` e `/metrics` só da rede interna, nunca `/data/uploads`), Compose de produção, scripts de implantação, smoke test, backup conjunto, teste de restauração e alerta de disco, cron e logs de 30 dias no journald.
- **Ensaio local:** implantação, smoke test com chave real, backup, restauração (o próprio teste achou e eu corrigi um erro de ponto de montagem), alerta de disco e webhook.
- **CI:** `pnpm audit --prod` da API e um job `deploy` (Compose, `caddy validate` e `shellcheck`).
- **Carga (k6):** leituras com p95 de 127 ms e login com p95 de 441 ms, dentro do RNF-07. O relatório sem cache de um cliente com 5 anos de histórico ficou em **p95 de 4,4 s**: depende da decisão D2 e está no painel.

2. Arquivos

Criados
- API: `src/infra/http/rate-limit.ts`.
- Testes de integração (`test/integration/`): `rate-limit`, `route-access`, `log-secrets`, `security-headers` e `db-app-role`.
- `deploy/`: `Caddyfile`, `compose.prod.yml`, `compose.sh`, `deploy.sh`, `smoke-test.sh`, `backup.sh`, `restore-test.sh`, `disk-alert.sh`, `lib/common.sh`, `lib/remind-restore-test.sh`, `db/app-role.sql`, `db/provision-app-role.sh`, `cron/zartic360`, `logging/journald-zartic360.conf`, `ops.env.example`, `certs/README.md` e `web-placeholder/index.html`.
- Documentação:
  - `docs/security/`: `rotas-escopos.md` (gerado) e `revisao-b11.md`;
  - `docs/perf/`: `README.md`, `2026-12-11-ensaio-local.md`, `k6/load.js` e `k6/seed.sql`;
  - `docs/changelog/unreleased/chore-hardening-release.md`.
- Raiz: `.gitattributes`.

Alterados
- API: `app.ts`, `infra/http/plugins.ts`, `infra/observability/health.ts` e `metrics.ts`, `modules/access/guard.plugin.ts` (`x-access` no OpenAPI), as rotas com limite próprio (`auth`, `auvo`, `operations`, `sync`, `processes` e `recruitment`) e `test/integration/helpers.ts`.
- `.github/workflows/ci.yml`, `.env.example` e `.gitignore`.
- `SPEC.md`: RNF-01, RNF-04, RNF-07, RNF-09 e RNF-14, coluna de status nos RNF, §6 e §8.1.
- `docs/spec/recrutamento.md`, `docs/ADR/011-implantacao-servidor-empresa.md` (§5), `DEVELOPER.md` (§4, §7.3, §7.4 a §7.9 e §8) e `docs/TAREFAS-RESTANTES.md`.

3. Decisões que não estavam na documentação (a spec já está atualizada)

- **Logs no journald:** driver journald com `MaxRetentionSec=30day`, em vez de Loki ou logrotate. Dá retenção por idade sem serviço novo, os logs sobrevivem à recriação do container e o `docker logs` continua funcionando. Exige servidor com systemd (RNF-14 e `DEVELOPER.md` §7.9).
- **Front servido pelo próprio Caddy,** sem um serviço `web`, porque a F01 gera um build estático. Ficou registrado como nota de implementação no ADR-011, que não muda de decisão.
- **IP do cliente:** o proxy tem IP fixo numa rede `edge` própria, e esse IP é o `TRUST_PROXY`. Um `X-Forwarded-For` forjado pelo cliente é descartado.
- **Rate limit:** o limite por IP roda antes da autenticação e conta as recusas; o limite por principal usa os valores sugeridos no painel (RNF-04).
- **Varredura de dependências:** `pnpm audit` só da API, falhando em moderada ou acima. O front legado entra depois da F01.
- **Exceções do teste `route-access`:** `POST /api/auth/password` é escrita sem escopo `:edit`, e as 5 rotas com escopo de outro módulo seguem a spec.
- **Teste de carga:** feito direto na API, com o rate limit aberto e o `X-Forwarded-For` variado no login. A massa fictícia é gerada por SQL.

4. Checklist do AGENTS.md §6

Build e qualidade
- ✅ `typecheck`, `lint` e `test` (70 arquivos, 807 testes) e `db:check`.
- ✅ Sem `console.log`, `any` ou `TODO` no diff.

Segurança
- ✅ Nenhuma rota nova. Os limites alterados e o `config.access` de todas as rotas são conferidos pelo `route-access`.
- ✅ Nenhuma consulta nova. A revisão de `organization_id` está em `revisao-b11.md`.
- ✅ Nenhum segredo em log, auditoria ou resposta (`log-secrets`). Os scripts não imprimem senhas: a senha do papel entra por `\getenv`, sem aparecer na linha de comando.
- N/A Entradas: nenhuma entrada nova. Os limites de corpo foram revisados e o proxy recusa acima de 12 MB.

Banco
- N/A Migration: o schema não mudou. Os privilégios ficam num script de provisionamento idempotente (o item 3 permite), testado no PGlite e reversível com `DROP ROLE`.
- N/A Nomes de constraints e índices: nada novo.
- N/A Escritas multi-tabela: nada novo.

Contratos e documentação
- ✅ O 429 já está em `stdErrors`, e o `/docs` mostra o `x-access` de cada rota.
- ✅ Spec atualizada (`SPEC.md` e `recrutamento.md`), com fragmento.
- ✅ ADR-011 atualizado na nota de implementação. Não há ADR novo porque nenhuma decisão mudou.
- ✅ `.env.example` da raiz (seção "Produção") e `deploy/ops.env.example`. O `config/env.ts` não muda: não há variável nova na API.

Operação
- N/A Auditoria: nenhuma ação sensível nova.
- ✅ Falhas de backup, restauração e disco alertam pelo journald, webhook ou e-mail. Nenhuma integração nova.
- N/A Cache: nenhum cache novo.

5. Pendências e riscos

- **Relatório de cliente antigo (decisão D2):** sem cache, p95 de 4,4 s. A consulta leva 38 ms; o custo é o laço quadrático do vínculo das OS em `report.calculator.ts`. Dá para tirar o laço sem mudar o resultado, limitar o histórico, ou as duas coisas. Não implementei: está fora do escopo e depende da D2.
- **Ensaio no servidor real** (painel, seção 5): SO com systemd, canal de alerta real, `BACKUP_REMOTE` (o `rsync` não foi exercitado, porque o ensaio local roda no Windows), `restore-test` em outra máquina, teste de carga no servidor, IP real do cliente no log e validade do certificado no modo `files`.
- **CI:** marcar o job `deploy` como obrigatório na proteção da `Developer` e da `main`.
- **Front:** 18 vulnerabilidades no `apps/web` legado (F01); CSP e `frame-ancestors` do front (F05); `WEB_ROOT=./apps/web/dist` depois da F01.
- **Anexos órfãos (B07):** continuam sem rotina de limpeza.
- **Área sensível** (rate limit e papel do banco): o PR exige revisão independente antes da aprovação (`DEVELOPER.md` §7.3).
