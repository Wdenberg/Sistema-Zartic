# Front do Zartic 360°

SPA estática **Vite + React + TypeScript**, servida pelo Caddy na mesma origem da API ([ADR-013](../../docs/ADR/013-estrategia-frontend.md)). Os módulos migram do JavaScript legado para React um a um (F04). Até o último, o legado convive no mesmo `index.html`.

O que cada tela faz está na especificação: [`SPEC.md`](../../SPEC.md) e [`docs/spec/`](../../docs/spec/). Como rodar o projeto inteiro: [`DEVELOPER.md`](../../DEVELOPER.md) §3.

## Comandos

Na raiz do repositório:

| Comando | O que faz |
|---|---|
| `pnpm --filter web dev` | Servidor de desenvolvimento em `http://localhost:3000`, com proxy de `/api` e `/health` para a API em `localhost:3333` (mesma origem, sem CORS) |
| `pnpm --filter web typecheck` | TypeScript com as flags da API (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`) |
| `pnpm --filter web lint` | ESLint com `typescript-eslint` e as regras de hooks do React |
| `pnpm --filter web test` | Vitest (código novo e rotas do proxy) e `node --test` (scripts legados) |
| `pnpm --filter web build` | Arquivos estáticos em `apps/web/dist`, com hash nos arquivos de `dist/assets/` |
| `pnpm --filter web bundle:check` | Orçamento de bundle (ADR-013 §2.12) sobre o `dist`: vendor até 100 KiB gzip, carga inicial de cada rota até 150 KiB gzip |
| `pnpm --filter web preview` | Serve o `dist` em `:3000`, com o mesmo proxy |
| `pnpm --filter web gen:api` | Gera `src/api/schema.d.ts` a partir do OpenAPI versionado da API (`apps/api/openapi.json`). A CI falha se o arquivo commitado estiver desatualizado |

## Cliente da API

Toda chamada à API passa por `src/api/client.ts` (ADR-013 §2.4; `SPEC.md` §8.2). O ESLint recusa `fetch` no resto de `src/`.

- `api`: cliente `openapi-fetch` tipado pelos `paths` do OpenAPI. Uso: `const me = await unwrap(api.GET('/api/auth/me'))`. As telas chamam pelas funções de `src/modules/<módulo>/api.ts`, nunca o cliente direto.
- O `fetch` de sessão (`src/api/session-fetch.ts`) manda `credentials: 'include'`, `cache: 'no-store'`, `X-Request-Id` e, nos métodos não seguros, `X-CSRF-Token`. Em `401 TOKEN_EXPIRED` (ou `UNAUTHENTICATED` com cookie CSRF), faz um único refresh compartilhado pelas chamadas pendentes e repete cada uma uma vez. Quando a sessão acaba, emite `session:ended` (`onSessionEnded`) e vai para `/login?next=…`.
- Erros viram `ApiError { status, code, message, details, requestId }`. `userMessage(error)` dá o texto do aviso (a `message` da API) e o `requestId` para "detalhes", sem stack nem dado técnico.
- Contrato mudou na API: `pnpm --filter @zartic360/api test openapi-file -u` e depois `pnpm --filter web gen:api`.

## Estrutura

```
apps/web/
├─ index.html          # #root (React), os contêineres do legado e os scripts legados (defer), em ordem
├─ src/
│  ├─ main.tsx         # CSS, ponte do legado e montagem do React
│  ├─ api/             # cliente único: client.ts, session-fetch.ts, errors.ts e schema.d.ts (gerado)
│  ├─ app/             # App e rotas de primeiro nível (routes.ts)
│  ├─ legacy/          # pontes para os scripts legados (window.ZarticApi)
│  └─ styles/          # CSS atual, importado pelo Vite
├─ public/             # copiado sem build
│  ├─ legacy/          # scripts legados (clássicos, fora do bundler)
│  └─ questionarios/   # questionários presenciais (URLs são contrato da API)
├─ scripts/            # check-bundle.mjs
├─ tests/              # testes dos scripts legados e a conferência das rotas do Caddyfile
└─ Dockerfile          # build do dist no deploy, sem Node no servidor
```

## Legado

- Os scripts de `public/legacy/` compartilham declarações de topo, por isso entram como scripts clássicos, na ordem do `index.html`, sem passar pelo bundler. Cada F04 tira do `index.html` o script do módulo migrado e apaga o código dele.
- Eles têm `defer`: scripts `defer` e módulos rodam na ordem do documento, então os legados rodam depois do script do app, que instala a ponte `window.ZarticApi`. Os `api()` de `internal.js`, `processes.js` e `recruitment.js` chamam `window.ZarticApi.request(método, caminho, corpo)`, com os caminhos antigos. A ponte é congelada e fixa no `window` (não pode ser trocada nem apagada). Se o módulo do app não carregar, ela não existe, e os `api()` mostram "Não foi possível carregar o aplicativo. Atualize a página.".
- As chamadas legadas que ainda não existem na API nova falham com a mensagem da API, sem quebrar o carregamento. Nenhum usuário vê esse estado: a produção segue na versão anterior até o corte (F08).
- Os testes de `tests/*.cjs` e `tests/*.mjs` cobrem os scripts legados e saem junto com eles.

## Produção

O `deploy/deploy.sh` gera o `dist` com o `Dockerfile` deste pacote e o publica em `apps/web/dist`, que o Caddy monta somente leitura. O `index.html` só é entregue nas rotas do app (`src/app/routes.ts`); qualquer outro caminho é arquivo ou 404, e `/questionarios/*` exige sessão. Detalhes no `DEVELOPER.md` §7.4.
