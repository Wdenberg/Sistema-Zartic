# REGISTRO.md — Evolução das tarefas · Zartic 360°

Diário de execução das tarefas de `docs/prompts/` (uma tarefa = uma sessão = um PR). Cada tarefa concluída **acrescenta uma entrada no topo** da seção "Entradas" e atualiza o painel abaixo.

**Como registrar:** data · tarefa · status · branch/PR · o que mudou · decisões fora da documentação · verificação (comandos e resultado) · pendências e riscos para a próxima tarefa.

---

## Painel

| Tarefa | Descrição | Status | Data | Observações |
|---|---|---|---|---|
| B00 | Fundação do backend | ✅ Concluída (aguardando revisão/PR) | 2026-12-02 | Docker não verificado (daemon parado); sem git na máquina |
| B01 | Usuários e convites | ✅ Concluída (aguardando revisão/PR) | 2026-12-02 | Validada também contra PostgreSQL 16 real; MinIO sem imagem disponível |
| B02 | Contas de serviço e auditoria | ✅ Concluída (aguardando revisão/PR) | 2026-12-05 | Validada também contra PostgreSQL 16 real (CLI + cursor com microssegundos) |
| B03 | Clientes | ⏳ A fazer | — | Depende de B01 |
| B04 | Auvo: cliente e credenciais | ⏳ A fazer | — | Depende de B03 |
| B05 | Sincronização e atendimentos | ⏳ A fazer | — | Depende de B04 |
| B06 | Relatórios | ⏳ A fazer | — | Depende de B05 |
| B07 | Processos e anexos | ⏳ A fazer | — | Depende de B02 |
| B08 | Recrutamento | ⏳ A fazer | — | Depende de B02 |
| B09 | Artigos e visão geral | ⏳ A fazer | — | Depende de B05 |
| B10 | Migração D1 | ⏳ A fazer | — | Depende de B06, B07, B08 |
| B11 | Endurecimento e release | ⏳ A fazer | — | Depende de B10 |
| F00 | ADR-013 estratégia do front | ⏳ A fazer | — | Pode começar (depende de B00) |
| F01 | Build próprio e proxy `/api` | ⏳ A fazer | — | **Pular o passo de mover a pasta**: o front já está em `apps/web` |
| F02–F08 | Front | ⏳ A fazer | — | Ver `docs/prompts/README.md` |

Legenda: ✅ concluída · 🔧 em andamento · ⏳ a fazer · ⛔ bloqueada

---

## Entradas

### 2026-12-05 · B02 — Contas de serviço e consulta da auditoria · ✅

**Branch/PR:** `feat/service-accounts-audit` (planejada). **Não criada:** o git continua ausente na máquina.

**O que mudou**
- **Módulo `src/modules/service-accounts/`** (`keys`, `schemas`, `repository`, `service`, `routes` e testes), com as rotas do SPEC §8.5:
  - `GET /api/admin/service-accounts` (`admin:view`): ativas e revogadas, sem chave nem hash. O repositório nem lê `key_hash`.
  - `POST /api/admin/service-accounts` (`admin:edit`): `{ name, scopes, expiresAt? }`, só escopos de `allScopes`. Gera `zsk_<12 hex>_<43 base64url>`, grava o SHA-256 do segredo e devolve `{ serviceAccount, key }` uma única vez.
  - `DELETE /api/admin/service-accounts/{id}` (`admin:edit`): `status = revoked`, idempotente.
  - Auditoria `service_account.created` / `service_account.revoked` na mesma transação, sem a chave.
- **`GET /api/admin/audit`** (`admin:view`): `AuditQueryService` + `DrizzleAuditRepository` em `modules/audit/`.
  - Filtros `action`, `entityType`, `entityId`, `actorId`, `from` (inclusivo) e `to` (exclusivo).
  - Cursor por `(created_at desc, id desc)` com microssegundos; `limit` 1–100; sempre na organização do principal.
- **Duplicação eliminada:** a geração de chave e a criação de conta saíram do `modules/bootstrap`. O CLI `service-account:create` usa `ServiceAccountsService.createForOrganization`, o mesmo caso de uso da rota. O `bootstrap` ficou só com o `owner:create`.
- **`shared/zod.ts`:** `parseOrThrow()` (validação de entrada de CLI com `details.fields`), usado pelo bootstrap e pelas contas de serviço.
- **`app.ts`:** registra `/api/admin/service-accounts` e `/api/admin/audit`.
- **Testes:** `test/integration/helpers.ts` ganhou `seedServiceAccount` (o `auth-flow` passou a usá-lo) e há um fake novo em `test/fakes/service-accounts-uow.ts`.
- **SPEC 0.3.0:** RF-13/RF-14 ✅, formatos `ServiceAccount` e `AuditEntry` e regras do B02 em §8.5. No **DEVELOPER**, nota no `service-account:create`.

**Decisões fora da documentação**
- `keyPrefix` aparece na listagem e na auditoria. É a parte pública da chave, identifica qual chave está em uso e não autentica.
- `expiresAt` precisa estar no futuro e em até 10 anos (o mesmo teto do CLI); fora disso → 400.
- Revogar uma conta já revogada → 204, sem gravar nem auditar de novo. O `UPDATE ... where status = 'active'` resolve a corrida entre duas revogações.
- O administrador com `admin:edit` pode conceder qualquer escopo de `allScopes`. Não há escalada de privilégio: a conta só usa rotas `principals: ['service']`, e `admin:edit` já permite dar acesso total a outro usuário.
- `GET /api/admin/service-accounts` não é paginado (o SPEC define `{ items }`), ordenado por `(createdAt desc, id desc)`.
- Auditoria:
  - registros sem `organization_id` (ex.: `auth.login_failed` de e-mail inexistente) não aparecem na consulta;
  - `ip` e `userAgent` são expostos a quem tem `admin:view`, como o SPEC §6 prevê.
- **Cursor da auditoria com microssegundos** (`to_char(... 'US')`): o `Date` do JS só tem milissegundos, e o PostgreSQL grava microssegundos. Um cursor em ms pularia registros. O PGlite grava só ms, então o caso foi coberto com linhas inseridas com µs explícitos e verificado contra PostgreSQL real.
- Sem migration: o índice `ix_audit_log__organization_id_created_at` atende a condição `created_at <= cursor` + tupla `(created_at, id) < (...)`.

**Verificação (2026-12-05)**
- typecheck, lint e build → exit 0. `drizzle-kit check` → ok; `drizzle-kit generate` → "No schema changes".
- `pnpm test` → 20 arquivos, **229 testes** verdes (eram 199):
  - unitários de `ServiceAccountsService`, `generateServiceKey` e `AuditQueryService`;
  - `admin-service-accounts.test.ts` e `admin-audit.test.ts`: 401/403/400, chave revogada e expirada → 401, conta de serviço com escopo certo em rota sem `principals: ['service']` → 403, listagem sem `keyHash`, isolamento entre organizações, paginação e filtros da auditoria, OpenAPI.
- **Teste de mutação:** trocar o cursor por milissegundos faz o teste de microssegundos falhar (o código foi restaurado).
- **PostgreSQL 16 real** (container descartável na porta 55432, já removido):
  - `migrate` → `owner:create` → `service-account:create`: chave impressa uma vez, só o hash no banco, auditoria sem segredo;
  - o CLI recusa escopo inválido e organização inexistente (exit 1);
  - 10 registros de auditoria, 4 deles no mesmo instante, paginados com `limit=1` → mesma ordem do `ORDER BY created_at desc, id desc`.

**Pendências e riscos para as próximas tarefas**
1. **B08:** primeira rota real com `principals: ['service']` (`POST /api/recruitment/import`). Os testes do B02 usam uma rota de teste registrada só no contexto de teste.
2. Nenhuma rota permite editar escopos ou nome de uma conta de serviço: para trocar, revoga-se e cria-se outra. Se o negócio pedir edição, especificar no SPEC primeiro (com `revision`).
3. `lastUsedAt` é atualizado no máximo uma vez por minuto e fora de transação (comportamento do B00). A listagem pode mostrar até 1 min de atraso.
4. `audit_log` cresce sem limite (ADR-007). Se a consulta com filtros de entidade/ator sem período ficar lenta, avaliar índices compostos com `organization_id` (ex.: `(organization_id, entity_type, entity_id)`) numa migration nova.
5. `DELETE` com `Content-Type: application/json` e corpo vazio recebe 400 do Fastify, como no reenvio de convite. O front (F02) deve enviar sem `Content-Type`.
6. Continuam valendo as pendências 1–7 do B01 (MinIO, portas, git, Node 22 etc.).

### 2026-12-02 · B01 — Administração de usuários e convites · ✅

**Branch/PR:** `feat/admin-users` (planejada). **Não criada:** o git continua ausente na máquina.

**O que mudou**
- **Módulo `src/modules/users/`** (`schemas`, `repository`, `service`, `routes`, `invitations` e testes), com as rotas do SPEC §8.5:
  - `GET /api/admin/users` (`admin:view`): cursor opaco por `(name, id)`, `limit` 1–100 e filtro `status`.
  - `POST /api/admin/users/invitations` (`admin:edit`): cria o usuário `invited` e o convite (token de 256 bits; só o SHA-256 é gravado) e devolve `{ user, invitation: { url, expiresAt } }`.
  - `POST /api/admin/users/{id}/invitations` (`admin:edit`): só para `invited`; revoga os convites pendentes e cria outro.
  - `PATCH /api/admin/users/{id}` (`admin:edit`): RN-01, RN-03, RN-04, `REVISION_CONFLICT`, RN-07 (`permission_version`). A suspensão revoga todas as sessões depois do commit, e o cache `principal` é invalidado depois do commit.
- **Auditoria na mesma transação:** `user.invited`, `user.invitation_resent`, `user.updated` (só os campos e módulos alterados), `user.suspended`, `user.reactivated`.
- **Novos utilitários:**
  - `infra/mail/mailer.ts`: porta `Mailer` + `LogMailer`, que loga só o destinatário, nunca a URL;
  - `shared/pagination.ts`: cursor base64url, `toPage` e `limitSchema`;
  - `constraintMessage()` em `pg-errors.ts`.
- **Refatoração:** `invitationUrl` e a geração do token de convite saíram do `bootstrap` e foram para `users.invitations.ts`, que o CLI `owner:create` também usa.
- **`app.ts`:** registra `/api/admin/users`; `AppDeps.mailer` é opcional e o padrão é `LogMailer`.
- **SPEC 0.2.0:** RF-05/07/10/11/12 marcados ✅, regras detalhadas do B01 em §8.5 e a tabela de erros cobre o 403 de RN-03/RN-04.

**Decisões fora da documentação**
- Regras sem código de erro definido:
  - RN-03/RN-04 → `403 FORBIDDEN`, com mensagens próprias;
  - reenviar convite para quem não está `invited` → `422`;
  - mudar o status de um usuário `invited` → `422`. Ele não pode ser ativado sem senha, e "suspender convite" não está na spec.
- Proprietário: o e-mail dele só recebe mensagem própria dentro da mesma organização. Fora dela, a resposta é a mensagem genérica de duplicado, para não revelar o papel de usuários de outras organizações.
- `PATCH` sem mudança efetiva responde 200 sem gravar, sem auditar e sem incrementar a revisão.
- Uma alteração de nome/permissões junto com status gera dois eventos (`user.updated` + `user.suspended`/`reactivated`).
- Se a revogação de sessões falhar depois do commit, a resposta continua 200 e o log registra `user_sessions_revoke_failed`. O acesso já é bloqueado, porque status e `permission_version` são conferidos em toda requisição e no refresh.
- A falha do `Mailer` não derruba o convite (o link já vai na resposta). O log guarda só o tipo do erro.
- Um usuário `invited` pode ter nome e permissões ajustados antes de aceitar o convite.

**Verificação (2026-12-02)**
- typecheck, lint e build → exit 0. `drizzle-kit check` → ok (sem migration nova).
- `pnpm test` → 17 arquivos, **199 testes** verdes:
  - 26 unitários do `UsersService`;
  - 18 de integração em `admin-users.test.ts`: 401, 403, 400, 409 duplicado, 409 revisão, suspensão derruba `/me` e o refresh, isolamento entre organizações, OpenAPI.
- **E2E contra PostgreSQL 16 real** (container descartável na porta 55432, já removido): `migrate` → `owner:create` → aceite → 4 convites → paginação com nomes repetidos (3 páginas, ordem correta na collation do Postgres) → `PATCH`/409 → duplicado/409 → reenvio. A auditoria ficou no banco sem token, e o log não contém `#token=`. A segunda organização só via os próprios usuários.

**Pendências e riscos para as próximas tarefas**
1. **MinIO:** `minio/minio` e `minio/mc` não existem mais no Docker Hub, e o `quay.io/minio/*` exige login. O `docker compose up` do DEVELOPER.md falha no `minio`. Decidir a substituição (outro S3 compatível, imagem fixada de outro registro ou build próprio) **antes do B07** (anexos). É troca de serviço de infraestrutura e precisa de aprovação.
2. **Conflito de portas nesta máquina:** outro projeto (`garage-control`) ocupa 127.0.0.1:5432 e :6379. O override do Compose da Zartic não sobe enquanto ele roda. Para uso local, parametrizar as portas do override (ex.: `${POSTGRES_PORT:-5432}`).
3. Um front que mande `Content-Type: application/json` com corpo vazio em POST sem corpo (reenvio de convite, logout, refresh) recebe 400 do Fastify. O F01/F02 deve enviar sem `Content-Type` ou com `{}` (documentado na rota e na SPEC).
4. **B02:** criar `GET /api/admin/audit` e contas de serviço via HTTP, e fazer o CLI `service-account:create` usar o service do B02, como já acontece com o convite do proprietário no `users.invitations`.
5. Não há "cancelar convite" (`invited` → removido/suspenso). Se o negócio pedir, especificar no SPEC primeiro.
6. O `LogMailer` grava o e-mail do destinatário no log, como o prompt pede. Considerar isso na política de retenção de logs (dado pessoal).
7. Continuam valendo os itens 2–9 do B00 (git, Node 22, FKs de `organization_id`, contador de bloqueio, nome do pacote do front).

### 2026-12-02 · B00 — Fundação do backend (`apps/api`) · ✅

**Branch/PR:** `feat/api-foundation` (planejada). **Não criada:** o `git` não está instalado e a pasta não tem `.git`. Criar a branch e commitar quando o git estiver disponível.

**O que mudou**
- **App e boot:** `src/app.ts` (`createApp(deps)` com db, cache, storage, clock, hasher e redis injetáveis; ordem de plugins conforme o B00) e `src/main.ts` (fail-fast de env, shutdown gracioso em até 10 s).
- **Erros:** handler global no envelope único, com Zod `details.fields` em PT-BR, `AppError`, `mapPgError`, erro de serialização → 500 com log, 404/413/415/429 no envelope.
- **Observabilidade:** logger pino com redação, `X-Request-Id` com AsyncLocalStorage, `/metrics` com `http_request_duration_seconds{method,route,status}` (rota registrada) e `cache_operations_total`, `/health/live` e `/health/ready` (timeout de 2 s, 503).
- **Segurança HTTP:** helmet (CSP `default-src 'none'`), cookie, CORS só com allowlist, rate limit (Redis quando houver), Swagger em `/docs` com `cookieAuth`, `refreshCookie`, `csrfToken`, `serviceKey` e `metricsToken`.
- **CLIs:** `migrate`, `owner:create`, `service-account:create`, sobre o módulo novo `modules/bootstrap` (service + repository, auditado). Nenhuma senha por argumento.
- **Docker:** `apps/api/Dockerfile` multi-stage (não-root, HEALTHCHECK), `.dockerignore`, `docker-compose.yml` (base de produção sem portas) e `docker-compose.override.yml` (dev, portas em 127.0.0.1).
- **Qualidade:** ESLint flat (typescript-eslint, `no-console`, regras de camadas do AGENTS §3) e 150 testes (unitários + integração com PGlite).
- **Correções no código fornecido:**
  - 5 FKs sem índice → migration `0001_fk_indexes`;
  - RN-08: só token *rotacionado* dispara reuso;
  - cache invalidado após o commit no aceite de convite;
  - auditoria de logout e de reuso com `organization_id`;
  - `CORS_ORIGINS` validado;
  - `TRUST_PROXY` numérico compatível com o Fastify;
  - `Errors.rateLimited/payloadTooLarge/unsupportedMediaType/internal`.
- **Documentação:** SPEC 0.1.1 (status ✅, RN-08 esclarecida, `organization.created`, nota de health/metrics); DEVELOPER (pnpm 12, Compose dev/produção, aceite do convite pelo `/docs`).

**Decisões fora da documentação**
- pnpm 12.25.1 fixado em `packageManager`; `allowBuilds` (argon2, esbuild) em vez de `onlyBuiltDependencies`.
- `@aws-sdk/client-s3` fixado em `~3.1181.0`: a 3.1184.0 tinha menos de 1 dia e violava o `minimumReleaseAge` do pnpm.
- `pino` como dependência direta (já vinha pelo Fastify; necessário no `main` e nos CLIs). ESLint 10, `@eslint/js` e `typescript-eslint` como devDependencies.
- Compose: a base é a de produção e o override é a de dev. Em produção: `docker compose -f docker-compose.yml --profile app ...`.
- Teste via `/docs` em dev exige `CORS_ORIGINS=http://localhost:3333` (não afrouxa a checagem de Origin).

**Verificação (2026-12-02)**
- `pnpm --filter @zartic360/api typecheck` → exit 0
- `pnpm --filter @zartic360/api lint` → exit 0
- `pnpm --filter @zartic360/api test` → 13 arquivos, 150 testes, todos verdes
- `drizzle-kit check` → "Everything's fine"
- `node dist/main.js`:
  - com env inválido → exit 1 e `env_invalid` sem valores;
  - com env válido e sem banco → `/health/live` 200, `/health/ready` 503 (database/storage), `/docs` e `/docs/json` 200.
- CLIs sem banco/entrada inválida → mensagens claras e exit 1.
- `docker compose config` válido (dev publica só em 127.0.0.1; produção não publica portas).

**Não verificado**
- `docker compose up -d`, build da imagem e `db:migrate:dev`/`owner:create` contra PostgreSQL real: o Docker Desktop estava parado.
- Shutdown por SIGTERM: não há como enviar o sinal no Windows; coberto só por revisão de código.

**Pendências e riscos para as próximas tarefas**
1. Rodar `docker compose up -d postgres redis minio minio-init`, `db:migrate:dev`, `owner:create` e o aceite via `/docs`. Testar `docker compose up -d --build api`.
2. Instalar o git, criar `feat/api-foundation` e commitar (Conventional Commits).
3. Node da máquina: v26.13.1 (o projeto pede 22 LTS; a imagem Docker usa `node:22-slim`). Instalar o Node 22 via nvm para paridade.
4. `minio/minio:latest` e `minio/mc:latest` sem versão fixada (a MinIO parou de publicar imagens da edição community): fixar ou trocar no B11.
5. `record_reviews`, `report_notes` e `process_files` têm `organization_id` **sem FK** para `organizations`. Avaliar no B05/B06/B07, enquanto as tabelas estão vazias.
6. `modules/bootstrap` cria convite e conta de serviço por fora dos futuros módulos de usuários (B01) e de contas de serviço (B02). Ao criá-los, fazer os CLIs usarem esses services.
7. Bloqueio de conta: o contador de falhas é lido antes do incremento. Sob concorrência, algumas tentativas a mais passam antes do bloqueio (limitado pelo rate limit de 10/min). Avaliar no B11.
8. `/api/auth/me` e `/logout` estão fora do limite de 10/min (RNF-04 fala em `/api/auth/*`). Decidir no B11 se aplica a todas as rotas de auth.
9. `apps/web/package.json` ainda tem `name: "site-creator-vinext-starter"`, e não `web` como o `DEVELOPER.md` espera (`pnpm --filter web`). Fica para o F01, porque o B00 não altera `apps/web`.
