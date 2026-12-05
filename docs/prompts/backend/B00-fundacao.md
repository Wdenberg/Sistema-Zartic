# B00 — Concluir a fundação do backend (`apps/api`)

**Pré-requisitos:** nenhum (primeira tarefa)
**Leitura obrigatória do agente:** `AGENTS.md`, `SPEC.md` §§3.7, 4, 8.1–8.3, 9, 10, ADR-001, 002, 004, 005, 006, 008, 009, 011, 012

---

## Prompt

Você é um engenheiro backend sênior trabalhando no monorepo Zartic 360°. Conclua a **fundação** de `apps/api` para que a API suba, responda health/docs/metrics, autentique por cookie e tenha a esteira de qualidade pronta. Já existem (revise e reaproveite, não reescreva sem motivo):
- `src/config/env.ts`, `src/shared/errors.ts`
- `src/infra/db/{client,pg-errors,migrate}.ts`, `src/infra/db/schema/*`, `migrations/0000_baseline.sql`
- `src/infra/crypto/{password,tokens,vault}.ts`, `src/infra/cache/cache.ts`, `src/infra/storage/object-storage.ts`
- `src/infra/http/{cookies,csrf}.ts`, `src/infra/observability/request-context.ts`
- `src/modules/access/{permissions,principal,guard.plugin}.ts`
- `src/modules/auth/{auth.repository,auth.service,auth.schemas,auth.routes}.ts`
- `src/modules/audit/audit.service.ts`

### Implementar
1. **`src/app.ts`**: `createApp(deps)`, com dependências injetáveis para testes (db, cache, storage, clock, hasher). Registre, nesta ordem:
   - request-context (correlation id via `X-Request-Id`, devolvido na resposta);
   - logger pino com redação;
   - `@fastify/helmet`;
   - `@fastify/cookie`;
   - CORS: só se `CORS_ORIGINS` não for vazio, com allowlist exata e `credentials: true`;
   - `@fastify/rate-limit` (Redis quando houver);
   - Zod type provider (validator + serializer);
   - Swagger, com `securitySchemes` `cookieAuth`, `refreshCookie`, `csrfToken` (header) e `serviceKey` (bearer), e UI em `/docs`;
   - guard de acesso;
   - error handler;
   - rotas.
2. **Error handler global**: Zod → 400 `VALIDATION_ERROR` com `details.fields`; `AppError` → status e código próprios; `mapPgError`; erro de serialização de resposta → 500 com log; demais → 500 `INTERNAL_ERROR` genérico. Sempre no envelope com `requestId`. 404 de rota inexistente também no envelope.
3. **Observabilidade**:
   - `src/infra/observability/logger.ts`: opções do pino, redação conforme o `SPEC.md` §10;
   - `metrics.ts`: `prom-client`, histograma `http_request_duration_seconds{method,route,status}` usando a rota registrada, não a URL crua;
   - `health.ts`: `/health/live` e `/health/ready` com checagem de db, cache e storage, timeout de 2 s cada, 503 se algum falhar;
   - `/metrics` com Bearer `METRICS_TOKEN` quando definido.
4. **`src/main.ts`**: `loadEnv()`; em `EnvValidationError`, log e `process.exit(1)`. Cria as dependências reais, faz `listen` e trata SIGTERM/SIGINT com shutdown gracioso (`app.close()`, pool, redis) em até 10 s.
5. **CLIs em `src/cli/`**:
   - `migrate.ts`;
   - `create-owner.ts` (`--org --name --email`): cria a organização e o usuário `owner` com status `invited` e imprime o link de convite `${PUBLIC_APP_URL}/convite#token=...`;
   - `create-service-account.ts` (`--org-id --name --scopes a,b [--expires-in-days]`): imprime a chave `zsk_` uma única vez.
   - Nenhuma senha passa por argumento de linha de comando.
6. **Docker**:
   - `apps/api/Dockerfile` multi-stage (deps → build → runtime `node:22-slim`), usuário não-root, `HEALTHCHECK` em `/health/live`, só `dist`, `migrations` e dependências de produção;
   - `.dockerignore`;
   - `docker-compose.yml` na raiz com `postgres:16-alpine`, `redis:7-alpine`, `seaweedfs`, `seaweedfs-init` (cria o bucket; ADR-014 substituiu o MinIO) e `api` (profile opcional), todos com healthcheck, volumes nomeados e banco/redis sem porta exposta no profile de produção.
7. **`.env.example`** completo, igual à tabela do `DEVELOPER.md` §4, com comentários.
8. **Qualidade**:
   - ESLint (flat config, typescript-eslint) e script `lint`;
   - regra `no-console`;
   - `import/no-restricted-paths` (ou equivalente) aplicando as camadas do `AGENTS.md` §3: `routes` não importa `infra/db`; `infra` não importa `modules`.
9. **Testes**:
   - unitários para `env`, `password`, `tokens`, `csrf`, `pg-errors`, `permissions` (`scopesFromMatrix`, `permissionMatrixSchema`, `satisfies`), `audit.redact`/`diff` e `AuthService` (com fakes de `AuthUnitOfWork`, `MemoryCache` e relógio fixo: login ok/falha/bloqueio, refresh com rotação, reuso revoga família, janela de corrida, `pv` divergente, aceite de convite);
   - integração em `test/integration/` com PGlite + migrations reais + `app.inject()`: boot falha com rota sem `config.access`; fluxo login → me → refresh → logout; 403 CSRF; 403 Origin; `/docs/json` válido.

### Fora do escopo
Módulos de negócio (B01 em diante). Front.

### Critérios de aceite
- `pnpm --filter @zartic360/api typecheck && lint && test` verdes.
- `docker compose up -d` sobe a infraestrutura saudável; `db:migrate:dev` aplica a baseline; `owner:create` gera o convite; aceitar o convite via `/docs` autentica.
- A API não sobe com env inválido nem com rota sem declaração de acesso.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
