# Front do Zartic 360°

SPA estática **Vite + React + TypeScript**, servida pelo Caddy na mesma origem da API ([ADR-013](../../docs/ADR/013-estrategia-frontend.md)). Todos os módulos foram reescritos em React na F04. O JavaScript legado da versão Sites saiu com o último deles (Visão geral e Artigos 360).

O que cada tela faz está na especificação: [`SPEC.md`](../../SPEC.md) e [`docs/spec/`](../../docs/spec/). Como rodar o projeto inteiro: [`DEVELOPER.md`](../../DEVELOPER.md) §3.

## Comandos

Na raiz do repositório:

| Comando | O que faz |
|---|---|
| `pnpm --filter web dev` | Servidor de desenvolvimento em `http://localhost:3000`, com proxy de `/api` e `/health` para a API em `localhost:3333` (mesma origem, sem CORS) |
| `pnpm --filter web typecheck` | TypeScript com as flags da API (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`) |
| `pnpm --filter web lint` | ESLint com `typescript-eslint` e as regras de hooks do React; recusa `fetch` fora de `src/api/` e qualquer `window.Zartic*` (ADR-013 §2.3) |
| `pnpm --filter web test` | Vitest: testes de componente em jsdom, a conferência das rotas do proxy, a de que nenhum global `window.Zartic*` voltou e a da CSP (a do Caddyfile igual à de `csp.ts`, nada inline em `index.html` e `public/`) |
| `pnpm --filter web e2e` | Playwright contra a API local e um banco descartável (abaixo, "E2E") |
| `pnpm --filter web build` | Arquivos estáticos em `apps/web/dist`, com hash nos arquivos de `dist/assets/` |
| `pnpm --filter web bundle:check` | Orçamento de bundle (ADR-013 §2.12) sobre o `dist`: vendor até 100 KiB gzip, carga inicial de cada rota até 150 KiB gzip, e o shell e cada módulo até 10% acima da linha de base de 2026-12-21 (`BASELINE` em `scripts/check-bundle.mjs`; passar disso, ou criar um módulo, pede decisão do mantenedor) |
| `pnpm --filter web preview` | Serve o `dist` em `:3000`, com o mesmo proxy e a CSP de produção (`csp.ts`) |
| `pnpm --filter web gen:api` | Gera `src/api/schema.d.ts` a partir do OpenAPI versionado da API (`apps/api/openapi.json`). A CI falha se o arquivo commitado estiver desatualizado |

## Cliente da API

Toda chamada à API passa por `src/api/client.ts` (ADR-013 §2.4; `SPEC.md` §8.2). O ESLint recusa `fetch` no resto de `src/`.

- `api`: cliente `openapi-fetch` tipado pelos `paths` do OpenAPI. Uso: `const me = await unwrap(api.GET('/api/auth/me'))`. As telas chamam pelas funções de `src/modules/<módulo>/api.ts`, nunca o cliente direto.
- O `fetch` de sessão (`src/api/session-fetch.ts`) manda `credentials: 'include'`, `cache: 'no-store'`, `X-Request-Id` e, nos métodos não seguros, `X-CSRF-Token`. Em `401 TOKEN_EXPIRED` (ou `UNAUTHENTICATED` com cookie CSRF), faz um único refresh compartilhado pelas chamadas pendentes e repete cada uma uma vez. Quando a sessão acaba, emite `session:ended` (`onSessionEnded`) e vai para `/login?next=…`.
- Erros viram `ApiError { status, code, message, details, requestId }`. `userMessage(error)` dá o texto do aviso (a `message` da API) e o `requestId` para "detalhes", sem stack nem dado técnico.
- Contrato mudou na API: `pnpm --filter @zartic360/api test openapi-file -u` e depois `pnpm --filter web gen:api`.

## Sessão, login e shell (F03)

- **`/login`**: e-mail e senha pelo cliente (`api.POST('/api/auth/login')`), com o `autocomplete` do navegador e nada guardado em JS. Erro: a mensagem da API; 429 tem mensagem própria. Com sessão válida, segue direto para o `next`.
- **`next`** (`src/auth/next.ts`, ADR-013 §2.6): só rotas do app (`/#/<módulo>` no caminho `/`, `/<módulo>`) e `/questionarios/…`. Qualquer outro valor vira `/`.
- **`/convite`**: o `main.tsx` lê o token do fragmento (`#token=…`) e o tira da barra antes do router (`src/auth/invite-token.ts`). A tela mostra a política de senha (RNF-02) antes do envio; convite inválido ou vencido mostra a orientação da API.
- **Bootstrap** (`src/app/SessionGate.tsx`): `GET /api/auth/me` na consulta `['auth', 'me']`. Sem sessão, o cliente já navega para `/login?next=<tela atual>` (`onSessionEnded`); nenhum outro redirecionamento é registrado.
- **Logout** (menu do usuário): `POST /api/auth/logout` e navegação completa para `/login`, também com 401, ou com 403 sem o cookie CSRF (outra aba já saiu). Em falha de rede, 5xx ou 403 com o cookie presente (corrida com a renovação de outra aba, `SPEC.md` §8.2), o servidor pode não ter encerrado a sessão: o login abre com `?saida=erro`, mostra o aviso com o código e oferece sair de novo, sem voltar sozinho para o app.
- **Menu por escopo**: cada item aparece com `<módulo>:view`; as ações das telas pedem `<módulo>:edit`. É só experiência: a API continua sendo a autoridade, e um 403 dela mostra o aviso sem encerrar a sessão.
- **Avisos de erro** (`src/components/ErrorNotice.tsx`): a `message` da API e, em "Detalhes", o `requestId` (`userMessage`). Nunca stack, código interno ou corpo da resposta.
- **Módulos** (F04) ficam em `/<módulo>` (`MODULE_IDS`, `src/app/routes.ts`), cada um num chunk carregado sob demanda; a Visão geral fica em `/`. O endereço antigo `/#/<módulo>` (e `/#/home`) redireciona para lá (`src/app/HomeRoute.tsx`). Sem `home:view`, `/` leva à primeira área liberada. Nos formulários, `fieldErrors()` leva o `400` a cada campo, e `MutationError` mostra o `409 REVISION_CONFLICT` como "Este registro mudou em outra sessão", com "Recarregar".

## Estrutura

```
apps/web/
├─ index.html          # só o #root e o script do app
├─ src/
│  ├─ main.tsx         # CSS, token do convite e montagem do React
│  ├─ api/             # cliente único: client.ts, session-fetch.ts, errors.ts e schema.d.ts (gerado)
│  ├─ app/             # App, rotas (routes.ts), bootstrap da sessão, shell, menu do usuário e React Query
│  ├─ auth/            # login, convite, next seguro, logout e a consulta da sessão
│  ├─ components/      # compartilhados: aviso de erro, ícones, marca, janela, estados de carga, campo para copiar
│  ├─ lib/             # utilitários sem regra de módulo: datas no fuso da empresa, debounce, baixar um texto como arquivo
│  ├─ modules/<m>/     # módulos migrados na F04 (ADR-013 §2.2): api.ts, pages/, components/; overview (/), articles, admin, customers, operations (/records), integrations, reports, processes e recruitment
│  ├─ test/            # apoio dos testes de componente (API simulada no fetch, render com os provedores)
│  ├─ assets/fonts/    # DM Sans e Manrope (woff2, licença OFL): a CSP aceita só fontes do próprio app
│  └─ styles/          # CSS atual, importado pelo Vite
├─ public/             # copiado sem build
│  ├─ favicon.svg
│  └─ questionarios/   # questionários presenciais (URLs são contrato da API), com scripts e estilos em arquivos (CSP)
├─ e2e/                # Playwright: seed do banco descartável, a guarda da CSP (fixtures.ts) e os cenários da F03 a F05
├─ scripts/            # check-bundle.mjs
├─ tests/              # conferência das rotas do Caddyfile e da ausência dos globais do legado
└─ Dockerfile          # build do dist no deploy, sem Node no servidor
```

## Fim do legado

Os scripts clássicos de `public/legacy/` (`core.js`, `icons.js`, `internal.js` e, antes deles, um por módulo), as pontes `window.ZarticApi`, `window.ZarticSession` e `window.ZarticLegacyMount` e o `LegacyHost` saíram com a F04 de Visão geral e Artigos 360 (ADR-013 §2.13). Para não voltarem: o ESLint recusa qualquer `window.Zartic*` no código, e `tests/no-legacy-globals.test.ts` confere o `index.html` e `public/`.

## E2E (Playwright)

Os cenários de `e2e/` sobem a API (com as migrations) e o build do front, servido pelo `vite preview` com a CSP de produção (`csp.ts`), semeiam um banco **descartável e vazio** e testam login, convite, renovação da sessão, menu por escopo e logout (F03) e as telas migradas na F04: a Administração (convite com o link copiado, edição com `409`, suspensão, histórico, consulta sem `admin:edit` e `403`) e Clientes (cadastro com erro de campo, importação e reimportação de CSV, modelo para baixar, busca e situação na API, "Carregar mais", Auvo sem credencial com `422`, consulta sem `customers:edit` e `403`), Integrações (credenciais em branco com `400` no campo, sincronização sem credencial com `422` gravada na conferência, atalho para a importação de Clientes), Atendimentos (lista com "Carregar mais", tipo, período, cliente e busca na API, a busca fora da URL, a ficha técnica sem credencial com `422`, consulta sem `records:edit`/`integrations:edit` e `403`) e Relatórios (cliente e competência na URL só como UUID e datas, filtros do registro consolidado, ficha conferida com `409` de outra sessão, revisão do período, CSV da API, impressão, consulta das fichas sem credencial com `422`, abertura pela lista de Clientes, consulta sem `reports:edit` e `403`) e Processos (início pelo modelo com `400` no campo, responsável, prazo e status da etapa, conclusão sem anexo com `422`, envio e download de PDF, último anexo da etapa concluída com `422` ao remover, `409` de outra sessão com o texto preservado, consulta sem `processes:edit` e `403`) e Recrutamento (ordem da triagem calculada na API, critério, base e seleção na URL, revisão com distância e evidência, `409` de outra sessão com o texto preservado, cadastro manual com `400` no campo, bases da vaga, importação de um resultado de questionário e a revisão dele, CSV da API, consulta sem `recruitment:edit` e `403`), Visão geral (os indicadores de `/api/overview`, o link de cada um para a área, nenhum script legado na página) e Artigos 360 (menu e endereço antigo, busca na tela, leitura em `/articles/<id>`, artigo inexistente, membro sem `articles:view` com "Área sem permissão" e `403`). Pela F05, `<img src=x onerror=alert(1)>` gravado no nome de um cliente, numa revisão e no nome de um anexo aparece como texto, sem executar, e os dois questionários funcionam sob a CSP. Toda violação da CSP registrada pelo navegador, em qualquer cenário, reprova o teste (`e2e/fixtures.ts`): importe `test` e `expect` de `./fixtures.ts`, não de `@playwright/test`. Os atendimentos e os candidatos vêm do seed, gravados direto no banco. O Auvo de verdade nunca é chamado.

- Portas: a API em `:3333` (o alvo do proxy do Vite) e o front em `:3100`, que é o `PUBLIC_APP_URL` do E2E. As duas precisam estar livres: o Playwright nunca reaproveita um servidor de pé (seria o de desenvolvimento, com o seu banco).
- O access dura 60 s nesse ambiente (o mínimo aceito), e os segredos são fixos e só de teste (`e2e/env.ts`).
- Cada execução precisa de um banco novo: o seed cria a organização e para se o banco já tiver alguma. O seed grava senhas e tokens fictícios em `e2e/.seed.json`, fora do git.

```bash
docker run -d --rm --name zartic360-e2e-pg -e POSTGRES_PASSWORD=postgres -p 127.0.0.1:15432:5432 postgres:16-alpine
E2E_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:15432/postgres pnpm --filter web e2e
docker stop zartic360-e2e-pg   # o --rm apaga o contêiner e os dados
```

O navegador é o Chromium do Playwright (`pnpm --filter web exec playwright install chromium`, uma vez) ou um já instalado, com `E2E_BROWSER_CHANNEL=chrome` ou `msedge`. No PowerShell, defina as variáveis com `$env:E2E_DATABASE_URL='…'`.

## Produção

O `deploy/deploy.sh` gera o `dist` com o `Dockerfile` deste pacote e o publica em `apps/web/dist`, que o Caddy monta somente leitura. O `index.html` só é entregue nas rotas do app (`src/app/routes.ts`); qualquer outro caminho é arquivo ou 404, e `/questionarios/*` exige sessão. Detalhes no `DEVELOPER.md` §7.4.
