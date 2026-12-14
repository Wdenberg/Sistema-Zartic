# Revisão independente: correção da branch `feat/web-login-shell` (F03)

**Commit revisado:** `8c793a37bd8acef7fdae2a20ebdfd3790d0ac0d0` ("fix(web): address the F03 independent review findings"), o único depois de `0a406bd`. Diff `git diff 0a406bd..8c793a3`: 9 arquivos, +79 −17, todos em `apps/web`.

**O que ele corrige:** os achados 1 (logout com `403` e cookie CSRF presente) e 2 (teste de StrictMode do legado) e a nota 5 (proteções do E2E) do [relatório anterior](2026-12-13-feat-web-login-shell.md).

Revisão feita por uma sessão nova do agente, sem o histórico da sessão que escreveu o código (`DEVELOPER.md` §7.3).

**Resultado:**
- **Achado 1 corrigido.** O logout agora segue o `SPEC.md` §8.2:
  - `403` sem o cookie CSRF vai para `/login`;
  - `403` com o cookie vai para `/login?saida=erro&id=…`;
  - `401` continua indo para `/login`, e rede e `5xx` continuam em `?saida=erro`.
- **`hasCsrfCookie()`:** usa o mesmo `readCsrfCookie` do refresh (`zartic_csrf` em HTTP, `__Host-zartic_csrf` em HTTPS) e ignora o `csrfToken` em memória.
- **Achado 2 corrigido.** O teste falha sem a guarda da carga.
- **Nota 5:** as mudanças do E2E estão corretas e não criam risco novo.
- **Nada afrouxa a sessão.** No cliente da F02 só entra a função nova. `session-fetch.ts`, a API, o deploy, a CI e a especificação não mudam.
- Nenhum defeito novo. Ficam três notas.

## Comandos rodados

| Comando | Resultado |
|---|---|
| `pnpm --filter web typecheck` | ok |
| `node node_modules/eslint/bin/eslint.js .` (em `apps/web`) | ok, sem saída |
| `pnpm --filter web test` | ok: Vitest com 13 arquivos e 141 testes (eram 139: +1 em `client.test.ts`, +1 em `logout.test.ts`); `node --test` com 10 de 10 |
| `pnpm --filter web build` | ok |
| `pnpm --filter web bundle:check` | ok: vendor 90,6 KiB, carga inicial 98,6 KiB (limites 100 e 150) |
| `git diff --stat 0a406bd..8c793a3 -- apps/api deploy .github SPEC.md AGENTS.md DEVELOPER.md docs apps/web/src/api apps/web/public apps/web/package.json pnpm-lock.yaml` | só `apps/web/src/api/client.ts` (+8 −2) e `client.test.ts` (+16). `session-fetch.ts`, legado, dependências e lockfile intactos |
| Busca no diff por `console.`, `any`, `TODO`, `@ts-expect-error`, `eslint-disable`, `innerHTML` em linhas novas de `src/`, `e2e/` e `playwright.config.ts` | nada |
| Mutação L1: `logout.ts:32`, `403` sem olhar o cookie (`error.status === 401 \|\| error.status === 403`) | 1 teste falha: "403 CSRF_INVALID com o cookie presente…" recebe `/login` em vez de `/login?saida=erro&id=req-csrf-403` |
| Mutação L2: `logout.ts:32`, condição invertida (`&& hasCsrfCookie()`) | 2 testes falham: o `403` sem cookie e o `403` com cookie |
| Mutação C1: `client.ts:71`, `!== undefined` no lugar de `!== null` (sempre "há cookie") | 2 testes falham: "hasCsrfCookie: só o cookie conta…" e o `403` sem cookie do logout |
| Mutação M5: `internal.js:161`, sem `if(mounted!==id)return;` da carga (a de antes de `if(!location.hash`; a do `unmount` ficou) | `tests/legacy-session.mjs` falha: `['GET /api/recruitment/', 'GET /api/recruitment/']` contra uma esperada |
| Experimento E1 (Node, fora do repositório): `createApiClient` com `readCsrfCookie: () => ''` e `GET /api/auth/me` respondendo `401 TOKEN_EXPIRED` | o refresh trata o cookie vazio como ausente (`session:ended`, sem `POST /api/auth/refresh`), e `hasCsrfCookie()` devolve `true` (nota 1) |
| `node --input-type=module -e "import pg from 'pg'…"` com `cwd` em `apps/api` | o `pg` resolve, e um `throw` no script sai com código 1: a checagem de banco vazio do seed interrompe o `run()` |
| Leitura de `playwright@1.66.0/lib/runner/index.js` (`webServer`) | o processo da API sobe com `{ ...DEFAULT_ENVIRONMENT_VARIABLES, ...process.env, ...options.env }`, lido depois de carregar o config: o `delete process.env.REDIS_URL` vale. Os workers herdam o `process.env` do runner |
| E2E (`playwright test`) | **não rodado**: Docker Desktop parado (ver "Fora da revisão") |

Todas as mutações foram desfeitas com `git checkout -- <arquivo>`. Depois de cada uma, o `git status` mostrava só o relatório anterior não commitado.

## Achados

Nenhum achado.

**Conferido:**
- **Achado 1** (`apps/web/src/auth/logout.ts:30-33`):
  - o `sessionAlreadyEnded` dá `true` só para `401` ou para `403` sem o cookie. Qualquer outro erro (rede, `5xx`, `403` com cookie, `429`) vai para `logoutFailedUrl`;
  - o `hasCsrfCookie()` é lido depois da resposta. Se outra aba sair nesse intervalo, o cookie some e o destino é `/login`, o que está certo, porque a sessão acabou;
  - no logout, um `403 CSRF_INVALID` com o cookie presente só vem do header diferente do cookie (`publicRoute({ csrf: true })` compara os dois, sem HMAC da sessão, `csrf.ts:21-24`). É a corrida com a renovação de outra aba;
  - no "Tentar sair novamente", o header sai do cookie novo e o logout passa;
  - um `403 ORIGIN_NOT_ALLOWED` persistente com o cookie agora mostra o aviso em vez de devolver o usuário ao app em silêncio. O risco cai.
- **E2E de logout:** o cenário da outra aba (`e2e/auth.spec.ts:147-150`, cookie já apagado) continua esperando `/login`, e o código novo leva para lá.
- **Achado 2** (`apps/web/tests/legacy-session.mjs:57-65`):
  - abre em `#/recruitment` com `recruitment:view` e exige exatamente uma `GET /api/recruitment/`;
  - a ponte falha de propósito no Recrutamento, e o `recruitment.load()` trata o erro sem rejeição solta;
  - a troca de `assert.match(…/Cliente fictício/)` por `assert.notEqual(second.innerHTML,'')` enfraquece a conferência do desenho, mas a contagem de chamadas cobre a carga.
- **Nota 5:**
  - `COOKIE_SECURE: 'false'` e `TRUST_PROXY: 'loopback'` (`e2e/env.ts:37-39`) são os padrões da API fora de produção (`config/env.ts:102`, `:117` e `:132`). Fixá-los só impede que o terminal os mude;
  - sem `REDIS_URL`, a API de desenvolvimento usa cache e rate limit em memória (`config/env.ts:108` e `:142`);
  - a checagem de banco vazio (`e2e/seed.setup.ts:42-50` e `:66`) usa `count(*)::int`, que o `pg` devolve como número, na tabela `organizations` (`schema/identity.ts:21`).

## Notas

### 1. `hasCsrfCookie()` e o refresh divergem num cookie CSRF de valor vazio

- **Onde:**
  - `apps/web/src/api/client.ts:71` usa `deps.readCsrfCookie() !== null`;
  - o refresh (`session-fetch.ts:106` e `:125`) e o envio do header (`:75-76`) tratam o valor vazio como ausência.
- **Efeito (experimento E1):** com um `zartic_csrf=` vazio, um `403` no logout vai para `?saida=erro` em vez de `/login`.
- **Por que não é defeito:**
  - a API nunca grava o cookie vazio. O `clearSessionCookies` (`apps/api/src/infra/http/cookies.ts:36-41`) o expira, e em HTTPS o prefixo `__Host-` impede que outro host o plante;
  - o erro vai para o lado seguro: o aviso de saída não confirmada, nunca um "saiu" falso.
- **Sugestão, sem urgência:** `Boolean(deps.readCsrfCookie())` deixaria o predicado igual ao do refresh.

### 2. A checagem de banco vazio do E2E vem depois das migrations

- **Ordem:**
  - o `webServer` roda `migrate.ts && main.ts` antes do projeto `setup`;
  - com `E2E_DATABASE_URL` apontando por engano para outro banco, as migrations da branch rodam nele;
  - só o seed (organização e usuários) para. Os cenários não rodam, porque o projeto `chromium` depende do `setup`.
- **O que muda:** o commit fecha o que a nota 5 pedia (o seed). O aviso do `DEVELOPER.md` (l. 274) continua valendo pelas migrations.
- **Sugestão, sem urgência:** para barrar também as migrations, a checagem precisaria rodar no próprio comando do `webServer`, antes do `migrate.ts`.

### 3. As outras variáveis da API ainda passam do terminal para o E2E

- O commit fixa as três que a nota 5 citou: `COOKIE_SECURE`, `TRUST_PROXY` e `REDIS_URL`.
- Continuam passando, pelo `webServer` e pelo `run()` do seed (`{ ...process.env, ...apiEnv() }`):
  - `CORS_ORIGINS`;
  - `RATE_LIMIT_MAX_PER_MINUTE`;
  - `INVITE_TTL_SECONDS`, `REFRESH_TOKEN_TTL_SECONDS` e `SESSION_MAX_TTL_SECONDS`;
  - `METRICS_TOKEN` e `DATABASE_POOL_MAX`.
- Elas podem deixar o E2E instável (um `RATE_LIMIT_MAX_PER_MINUTE` baixo dá `429`), mas nada sai do ambiente de teste. Não há risco de segurança.

## Checklist do AGENTS.md §6

**Build e qualidade**
- ✅ `typecheck` do front sem erros. N/A na API: o commit não toca `apps/api`.
- ✅ `lint` do front sem erros. N/A na API: mesmo motivo.
- ✅ Testes do front verdes: Vitest 141 de 141 e `node --test` 10 de 10. N/A na suíte da API: ela não mudou.
- ✅ Sem `console.log`, `any` ou `TODO` nas linhas novas. O `console.log` de resumo no fim de `tests/legacy-session.mjs` é anterior ao commit e segue o padrão dos testes legados.

**Segurança**
- N/A `config.access`: nenhuma rota nova ou alterada.
- N/A `organization_id`: nenhuma consulta nova da API. A consulta do seed é só do E2E e roda num banco descartável.
- ✅ Nenhum segredo em resposta, log, auditoria, URL ou teste:
  - o `?id=` é o id de correlação;
  - os valores de cookie nos testes são fictícios;
  - os segredos do E2E não mudaram.
- N/A Zod e limites: nenhuma entrada nova na API nem no front.

**Banco**
- N/A migration, nomes e transações: o banco não mudou.

**Contratos e documentação**
- N/A schemas de resposta: a API não mudou.
- ✅ Especificação: nenhum requisito, regra ou contrato mudou, porque o commit alinha o front ao `SPEC.md` §8.2. Não cabe fragmento de changelog. O `apps/web/README.md` descreve o mesmo comportamento do código.
- ✅ ADR: nenhum ADR alterado e nenhuma decisão arquitetural nova.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova. `COOKIE_SECURE` e `TRUST_PROXY` já existiam e só foram fixadas no E2E.

**Operação**
- N/A auditoria: o front não audita, e o logout já é auditado pela API.
- N/A logs e métricas: nenhuma integração externa nova.
- N/A cache: nenhum cache novo.

## Fora da revisão

- **E2E (Playwright):** não rodado. O Docker Desktop estava parado e, por instrução do coordenador, não foi iniciado.
  - A checagem de banco vazio, as variáveis fixas e o `delete process.env.REDIS_URL` foram conferidos por leitura: do `e2e/`, do `playwright.config.ts` e do código do `webServer` do Playwright 1.66.
  - Também por um teste isolado do `pg` e do código de saída.
- **Corrida real entre abas:** o `403` com o cookie presente foi exercitado só com resposta simulada (`logout.test.ts`), não num navegador com duas abas renovando ao mesmo tempo.
- **Execução completa:** a suíte da API e a CI no GitHub.

## Seção do autor

Escrita pela sessão que fez a branch, depois da revisão (`DEVELOPER.md` §7.3).

- **E2E:** rodou depois desta revisão, no `8c793a3`, com o Docker Desktop de pé. Seed e 8 cenários verdes (Chrome, banco descartável). Rodando de novo no mesmo banco, o seed para com "O banco do E2E já tem organização…".
- **Nota 1:** sem mudança nesta branch. Trocar para `Boolean(...)` mexe no logout e pediria outra revisão, e o caso só aparece com um cookie que a API nunca grava, indo para o lado seguro. Fica nas pendências do relatório de entrega.
- **Nota 2:** sem mudança. O aviso de usar um PostgreSQL descartável continua valendo. Mover a checagem para antes das migrations fica nas pendências.
- **Nota 3:** sem mudança. Fica nas pendências.
- **Commits depois do revisado (`8c793a3`):** só documentação (os dois relatórios de revisão e o relatório de entrega no prompt da F03). Nenhum muda código.
