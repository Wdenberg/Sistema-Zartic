# ADR-013 — Migrar o front, módulo a módulo, para uma SPA estática Vite + React + TypeScript na mesma origem da API

| Campo | Valor |
|---|---|
| **Status** | Aceito · errata em §7 (E1 a E4) |
| **Data** | 2026-12-13 |
| **Decisores** | Mantenedor do repositório (tarefa F00, aprovada em 2026-12-13 com os 6 pontos de §2.14; decisão D5 de `docs/TAREFAS-RESTANTES.md`) |
| **Relacionados** | [ADR-001](001-stack-e-arquitetura.md) (padrão *strangler*) · [ADR-004](004-sessao-jwt-refresh-cookies.md) · [ADR-005](005-csrf-cors-mesma-origem.md) · [ADR-011](011-implantacao-servidor-empresa.md) · [ADR-012](012-envelope-erros-contratos.md) · `SPEC.md` §2.1, §8.1–8.3 · `docs/spec/identidade.md` (link de convite) · `docs/prompts/frontend/` F01–F08 |

## 1. Contexto

### 1.1 O front atual (levantamento de 2026-12-13, `apps/web`)

| Aspecto | Situação |
|---|---|
| Hospedagem | Next 16.3 via vinext 1.0.0-beta.5 e `@cloudflare/vite-plugin` (Workers, D1, R2). `app/page.tsx` só desenha `#app`, `#modal` e `#toast` e carrega 11 scripts de `public/` com `next/script` (10 `beforeInteractive` e o `internal.js` `afterInteractive`), versionados por `?v=N`. `app/layout.tsx` carrega `styles.css`, `internal.css`, `processes.css` e `recruitment.css`. Não há outro componente React em uso |
| Tamanho | 11 scripts, 177 KB já minificados, **61 KiB gzip** (tabela em §2.12). `internal.js` (57 KB) tem o shell, o roteador, a visão geral, clientes, atendimentos, integrações, artigos, a cola do relatório e o modo demonstração. A família do relatório (`reporting.js`, `report360*.js`, 60 KB) calcula o relatório no navegador, cálculo que foi para a API no B06. CSS carregado: 70 KiB, 15 KiB gzip |
| Renderização | Template strings atribuídas a `innerHTML` (23 usos: `internal.js` 15, `processes.js` 4, `admin.js` 2, `recruitment.js` 1, `recruitment-questionnaires.js` 1). O escape depende de `esc()` em cada interpolação; há uma segunda cópia, `e()`, em `report360-ui.js`. `shell()` substitui o layout inteiro a cada mudança de estado, o que perde foco e posição do leitor de tela. Eventos por delegação (`data-action`), sem `on*=` inline. 10 atributos `style="…"` em strings (`internal.js` 9, `report360-ui.js` 1) |
| Roteamento | `location.hash` (`#/customers`), lista fixa de 9 chaves, `hashchange` |
| Estado | 10 globais `window.Zartic*` (`Core`, `Reporting`, `360`, `360UI`, `360Forms`, `Admin`, `Processes`, `Recruitment`, `Questionnaires`, `Articles`) e variáveis de módulo no `internal.js`. Os módulos são fábricas `create({ esc, icon, head, toast, openModal, closeModal, render, can, access })` |
| HTTP | Três `api()`: `internal.js` (`/api/internal/*`, repassado ao `admin.js`), `processes.js` (`/api/processes/*`, com `FormData`) e `recruitment.js` (`/api/recruitment/*`, repassado aos questionários). Todos: `POST` se há corpo, senão `GET`; leem o erro como texto em `result.error`, incompatível com o envelope `{ error: { code, message } }` (ADR-012); sem CSRF nem renovação de sessão. `api('data')` baixa a base inteira, o que a API nova não oferece (`SPEC.md` §8.1) |
| Autenticação | Pela hospedagem: `lib/access.ts` e as rotas `app/api/*` leem os cabeçalhos `oai-authenticated-user-*`. `app/chatgpt-auth.ts` existe, mas não é importado. As telas apontam para `/signin-with-chatgpt` (`internal.js`, `admin.js`, `processes.js`) |
| `localStorage` | Só `zartic360-data-mode` (`demo`/`real`). O modo demonstração usa dados fictícios embutidos no `internal.js` e é restrito ao proprietário |
| Subaplicações | `public/demo/`: protótipo estático de um portal do cliente, com cópias de `core.js` e `styles.css`; nada no app aponta para ele. `public/questionarios/`: questionários aplicados presencialmente. A API devolve as URLs deles (`/questionarios/index.html?vaga=<id>` e `/questionarios/financeiro.html`, em `apps/api/src/modules/recruitment/questionnaires.ts`). O catálogo público não tem o gabarito (só a API tem a chave). `financeiro.html` tem 3 scripts e um `<style>` inline; `index.html`, um `<style>` inline |
| Sem uso | 61 componentes shadcn em `components/ui` e `components/connector-error.tsx`, nenhum importado por `app/`. `app/globals.css` (Tailwind + shadcn) não é carregado |
| Fontes | `styles.css` importa Manrope e DM Sans do Google Fonts: requisição a terceiro em toda abertura, bloqueada por uma CSP `style-src 'self'` |
| Testes | Scripts `node` com `assert` em `tests/`. `api.mjs`, `processes.mjs` e `questionnaires.mjs` testam as rotas `app/api/*` sobre D1; os demais, os scripts de `public/` |
| Dependências | 18 vulnerabilidades no `pnpm audit --prod`, todas na pilha Next/vinext. O lockfile já tem React 19.2, Vite 8.0, `@vitejs/plugin-react` 6.0 e TypeScript 5.9 |

### 1.2 O que a API nova muda para o front

- **Contratos** (`SPEC.md` §8, `docs/spec/`): listas paginadas por cursor, nenhuma rota que devolve a base inteira, relatório calculado na API, `revision` com `409 REVISION_CONFLICT`, IDs UUID, datas em UTC e o envelope único de erro. Cada tela muda o fluxo de dados, não só a URL.
- **Sessão** (`SPEC.md` §8.2, ADR-004 e ADR-005): cookies `HttpOnly`, `X-CSRF-Token` nos métodos não seguros e renovação em `401 TOKEN_EXPIRED`, serializada entre chamadas.
  *→ ver Errata E2 (§7)*
- **XSS:** com os tokens em `HttpOnly`, um XSS não lê a sessão, mas age como o usuário de dentro da página: lê o cookie CSRF, que é legível de propósito, e chama a API. A defesa contra XSS passa a ser o principal controle de segurança do front.
- **Implantação** (ADR-011, B11): o Caddy serve o build estático (`WEB_ROOT`) com `try_files {path} {path}/index.html`, sem *fallback* de SPA. O `deploy/smoke-test.sh` exige `404` em caminhos desconhecidos (`/uploads/<chave>`, `/<chave>`).
- **Convite:** o link é `${PUBLIC_APP_URL}/convite#token=<token>` (`docs/spec/identidade.md`). `/convite` é um caminho, e o fragmento é o token.
- **Corte único:** a migração do D1 é feita de uma vez (`SPEC.md` §11), e o D1 fica somente leitura até o aceite. Não existe período de produção com parte do front num backend e parte no outro. A migração incremental acontece no código e na homologação; em produção, o corte é um só (F08).

### 1.3 Restrições

- Mantenedor único e agentes de IA. Uma tarefa por PR, revisável e com testes (`AGENTS.md` §2.4).
- Sem servidor Node para o front em produção: estáticos no Caddy (ADR-011).
- Dados pessoais e segredos fora da URL (`AGENTS.md` §2.1). Dependência nova só com justificativa (§2.4).
- Mesma origem; CORS desligado (ADR-005). Em dev, o front chama a API por proxy.

## 2. Decisão

**Migramos o front para uma SPA estática Vite + React + TypeScript (opção B), servida pelo Caddy na mesma origem da API. Cada módulo é reescrito em React contra a API nova, e o código legado dele sai no mesmo PR. O legado convive no código até o último módulo, e o corte em produção é único (F08).**

### 2.1 Stack

| Camada | Escolha | Versão |
|---|---|---|
| Build e dev | Vite, sem vinext e sem o plugin Cloudflare | 8.x |
| UI | React + React DOM, com `@vitejs/plugin-react` 6.x | 19.x |
| Linguagem | TypeScript com as flags da API (`strict`, `noUncheckedIndexedAccess`, `verbatimModuleSyntax`) | 5.9 |
| Roteamento | React Router, modo declarativo (`BrowserRouter`) | 8.x |
| Estado de servidor | TanStack Query | 5.x |
| Tipos da API | `openapi-typescript` (só em dev; gera tipos, zero código em runtime) | 7.x |
| Chamadas tipadas | `openapi-fetch`, com o `fetch` de sessão próprio (§2.4) | 0.17 |
| Testes | Vitest (mesma major da API) + jsdom + Testing Library; Playwright + `@axe-core/playwright` | Vitest 5.x |
| Lint | ESLint *flat* + `typescript-eslint` (como a API) + regras de hooks do React | — |
| CSS | O CSS atual (`styles.css`, `internal.css`, `processes.css`, `recruitment.css`) importado pelo Vite; tokens do `apps/web/design.md` | — |

A major fica fixada aqui. A versão exata entra no lockfile da F01. Sem Tailwind e sem biblioteca de componentes: a identidade visual atual é mantida (`design.md`), e os componentes compartilhados são poucos e próprios (diálogo, aviso, tabela, paginação, estados vazio/erro, ícone).

**Dependências novas** (`AGENTS.md` §2.4):

| Dependência | O que resolve | Alternativa nativa | Licença |
|---|---|---|---|
| `react`, `react-dom` (já no lockfile) | Componentes; escape por padrão no JSX; reconciliação sem perder foco | Template strings + `innerHTML` (o legado) | MIT |
| `react-router` | Rotas por caminho, parâmetros, links, redirecionamentos, carga sob demanda | History API à mão | MIT |
| `@tanstack/react-query` | Cache, deduplicação, invalidação, paginação por cursor, estados de carga e erro | `fetch` + `useEffect` + cache próprio | MIT |
| `openapi-fetch` | Chamadas tipadas pelos `paths` do OpenAPI e serialização de parâmetros, com 6,5 KiB minificado | Camada de tipos genéricos própria | MIT |
| `openapi-typescript` (dev) | Tipos gerados do OpenAPI da API | Tipos escritos à mão, que divergem | MIT |
| `vitest`, `jsdom`, `@testing-library/react` (dev) | Testes unitários e de componente | — | MIT |
| `@playwright/test`, `@axe-core/playwright` (dev) | E2E e acessibilidade | — | Apache-2.0; MPL-2.0 (só nos testes, não vai para o build) |

Todas têm manutenção ativa. Saem, na F01: `next`, `vinext`, `wrangler`, `@cloudflare/*`, Tailwind, shadcn e as dependências que só os componentes não usados pediam.

### 2.2 Build, servidor e estrutura

- **Dev:** `pnpm --filter web dev` em `:3000` (a origem de `PUBLIC_APP_URL` no `.env.example` da API), com proxy de `/api` e `/health` para `http://localhost:3333`. Mesma origem, sem CORS; em HTTP os cookies não têm prefixo (ADR-004).
- **Build:** `pnpm --filter web build` gera `apps/web/dist`, com os arquivos do código em `dist/assets/` e hash no nome.
- **Produção:** o Caddy monta `dist` somente leitura (`WEB_ROOT=./apps/web/dist`), sem serviço `web` separado (ADR-011, nota do B11). O build roda num container Node no `deploy/deploy.sh`, sem Node no servidor; a F01 define o mecanismo.
  *→ ver Errata E1 (§7)*
- **Fallback de SPA por lista:** o Caddy entrega `/index.html` só nas rotas do app: `/`, `/login`, `/convite` e `/<módulo>` ou `/<módulo>/*`, para os módulos de §2.6. Qualquer outro caminho é arquivo ou `404`, e o smoke test continua valendo. Uma checagem na CI compara a lista do Caddyfile com as rotas de primeiro nível do router.
- **Cache HTTP:** `/assets/*` com `public, max-age=31536000, immutable`; `index.html` e os arquivos sem hash com `no-cache` (revalidação por ETag).
- **Scripts legados:** ficam como scripts clássicos em `public/legacy/`, carregados pelo `index.html` na ordem atual, sem passar pelo bundler. Eles compartilham declarações de topo (`const ICONS`, por exemplo), que deixariam de ser globais como módulos ES. Cada F04 tira do `index.html` o script do seu módulo.

```
apps/web/
├─ index.html               # #root (React) + contêineres do legado enquanto existir
├─ vite.config.ts
├─ public/                  # copiado sem build: favicon, fontes, questionarios/, legacy/
├─ src/
│  ├─ main.tsx              # QueryClient, router, pontes do legado
│  ├─ app/                  # shell (layout, menu, menu do usuário), rotas, ErrorBoundary
│  ├─ api/                  # client.ts, errors.ts, schema.d.ts (gerado e commitado)
│  ├─ auth/                 # login, convite, sessão, guarda de rota
│  ├─ components/           # componentes compartilhados
│  ├─ lib/                  # funções puras: format, safe-url, csv
│  ├─ legacy/               # LegacyHost e pontes (sai com o último script legado)
│  └─ modules/<módulo>/     # pages/, components/, api.ts, *.test.ts(x)
└─ e2e/                     # Playwright (F07)
```

Os diretórios de `src/modules/` usam os nomes dos módulos da API (`AGENTS.md` §4.7, código em inglês):

| Parâmetro do F04/F06 | `src/modules/` | Scripts legados |
|---|---|---|
| `admin` | `admin` | `admin.js` |
| `clientes` | `customers` | parte do `internal.js` |
| `atendimentos-integracoes` | `operations`, `integrations` | parte do `internal.js` |
| `relatorios` | `reports` | `reporting.js`, `report360.js`, `report360-ui.js`, `report360-forms.js` e a cola no `internal.js` |
| `processos` | `processes` | `processes.js` |
| `recrutamento` | `recruitment` | `recruitment.js`, `recruitment-questionnaires.js` |
| `artigos-visao-geral` | `articles`, `overview` | parte do `internal.js` |

`core.js` (feriados e prazos) e `icons.js` saem quando o último módulo que os usa for migrado. O ícone vira um componente com o mesmo mapa de caminhos SVG.

### 2.3 Convivência com o legado

- **O React é dono, a partir da F03,** do bootstrap (`GET /api/auth/me`), de `/login`, de `/convite`, do shell (layout, menu por escopo, menu do usuário com logout) e do fim de sessão. O `shell()` do legado passa a desenhar só a área de conteúdo, num contêiner que o React monta (`LegacyHost`).
- **Endereços:** tela legada continua em `/#/<módulo>`, no caminho `/`. Módulo migrado ganha o caminho `/<módulo>`, e o React redireciona `/#/<módulo>` para ele, para os favoritos antigos continuarem valendo. Esse redirecionamento só vale no caminho `/`: em `/convite`, o fragmento é o token e nunca é lido como rota.
- **Pontes temporárias** (os únicos globais novos permitidos): `window.ZarticApi` (F02, o cliente único para o legado), `window.ZarticSession` (F03, sessão e escopos para o `can()` do legado) e a função de montagem do legado. Saem com o último script legado; a partir daí, a CI recusa `window.Zartic` no código.
- **Depois da F01,** as telas legadas cujas chamadas ainda não migraram mostram uma mensagem de erro, sem quebrar o carregamento (aceite da F01). A produção segue na versão Sites até a F08, então nenhum usuário vê esse estado intermediário.

### 2.4 Camada única de cliente HTTP (F02)

- **`src/api/client.ts`:** um `openapi-fetch` criado com um `fetch` de sessão próprio, que:
  - usa `credentials: 'include'` e `cache: 'no-store'`;
  - manda `X-CSRF-Token` nos métodos não seguros, com o valor do cookie (`__Host-zartic_csrf` ou `zartic_csrf`) ou do `csrfToken` guardado em memória no login;
    *→ ver Errata E3 (§7)*
  - gera um `X-Request-Id` por chamada;
  - em `401 TOKEN_EXPIRED`, faz um único `POST /api/auth/refresh` compartilhado pelas chamadas pendentes e repete a original **uma** vez, a partir de uma cópia da requisição feita antes do envio. `409` com `details.reason = "refresh_race"` também repete a original;
    *→ ver Errata E2 (§7)*
  - com `SESSION_REVOKED` ou `UNAUTHENTICATED` no refresh, emite `session:ended`;
    *→ ver Errata E3 (§7)*
  - não define `Content-Type` em `FormData` nem em `POST` sem corpo;
  - converte o envelope em `ApiError { status, code, message, details, requestId }`.
- **Só `src/api/` chama `fetch`.** O ESLint recusa `fetch` no resto de `src/`, e o legado chama pela ponte.
- **Cada módulo** tem `src/modules/<m>/api.ts`, com as funções tipadas e as chaves de consulta. Os componentes usam essas funções, nunca o cliente direto.
- **Tipos:** a API versiona o próprio OpenAPI num arquivo, gerado por teste a partir de `GET /docs/json`, como já faz com `docs/security/rotas-escopos.md`. O `gen:api` do front roda o `openapi-typescript` sobre esse arquivo e grava `src/api/schema.d.ts`, que é commitado. A CI falha se algum dos dois estiver desatualizado. Contrato que muda na API quebra o *typecheck* do front no mesmo PR (`AGENTS.md` §2.3).
  *→ ver Errata E2 (§7)*
- **Mensagens:** a `message` da API aparece ao usuário; o `requestId` fica em "detalhes", para o suporte. Nunca stack ou dado técnico. `403` mostra "Você não tem permissão para esta operação." sem deslogar.

### 2.5 Estado

| Tipo | Onde fica | Regras |
|---|---|---|
| Dados da API | TanStack Query | Chaves `[módulo, recurso, parâmetros]`. A mutação invalida por prefixo depois do sucesso. Dado da API não é copiado para estado local, exceto o rascunho de formulário |
| Listas | `useInfiniteQuery` com `nextCursor` | "Carregar mais"; filtros vão para a API, nunca aplicados no cliente sobre a base inteira |
| Sessão | Consulta `['auth', 'me']` | Fim de sessão e logout fazem navegação completa para `/login`, o que descarta todo o estado em memória, inclusive o do legado |
| Edição concorrente | Rascunho do formulário + `revision` da entidade | `409 REVISION_CONFLICT`: mantém o texto digitado, mostra "Este registro mudou em outra sessão" e oferece recarregar |
| UI | `useState`/`useReducer` no componente; contexto só para sessão e avisos | Sem Redux, Zustand ou similar |
| URL | Rota e filtros que não identificam pessoa: competência, UUID, situação | Busca livre e dado pessoal nunca vão para a URL (`AGENTS.md` §2.1) |
| `localStorage` | Só preferências de interface | Sem dado da API, sem token, sem persistência do cache do TanStack Query |

Padrões do `QueryClient`: `staleTime` de 30 s; nova tentativa automática só em `GET` com falha de rede, `502` ou `503`, até 2 vezes, e nunca em `4xx`; mutações sem nova tentativa automática; `refetchOnWindowFocus` desligado, ligado por consulta quando fizer sentido.

### 2.6 Roteamento

- React Router no modo declarativo (`BrowserRouter` + `Routes`). Cada módulo é carregado sob demanda (`React.lazy`), um *chunk* por módulo.
- Rotas de primeiro nível: `/login`, `/convite`, `/` (visão geral) e os ids do `SPEC.md` §2.1: `/customers`, `/records`, `/reports`, `/processes`, `/recruitment`, `/articles`, `/integrations` e `/admin`, com sub-rotas abaixo de cada um. A chave do hash legado, o id do módulo e o caminho são a mesma palavra.
- Rota sem sessão vai para `/login?next=<caminho>`. O `next` só é aceito se começar com uma única `/` e for uma rota do app (ou `/questionarios/`, ver §2.13). Senão, vai para `/`, sem *open redirect*. Em `/login` com sessão válida (o `/me` renova o access se preciso), o app segue direto para o `next`, sem pedir senha.
- Menus e ações seguem os `scopes` do `/me` (`<módulo>:view` para ver, `<módulo>:edit` para agir). É só experiência: a API continua sendo a autoridade.
- O modo de dados do React Router (`createBrowserRouter`) custa mais 18 KiB gzip. Só vale adotá-lo se uma tela precisar bloquear a navegação (`useBlocker`) ou de *loaders* por rota.

### 2.7 XSS e CSP

- **Código novo:** só JSX. O ESLint recusa, com regras nativas (`no-restricted-properties`, `no-restricted-syntax`): `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `eval`, `new Function` e `dangerouslySetInnerHTML`. Este último só passa com desativação pontual da regra, comentário de justificativa e conteúdo constante ou sanitizado (F05).
- **URL vinda de dado** (evidências, RN-32): só por `safeExternalUrl()`, que aceita apenas `https:`, com `rel="noopener noreferrer"`. Nunca `javascript:` ou `data:` em `href`.
- **Legado, enquanto existir:** todo dado passa por `esc()`. A F05 inventaria os 23 usos de `innerHTML` e corrige os riscos. Os arquivos legados ficam numa lista de exceções da regra de lint, que só diminui.
- **CSP no Caddy** (F05): primeiro `Content-Security-Policy-Report-Only`, depois aplicada. A política da F05 (`default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' https: data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'`), mais `object-src 'none'` e `font-src 'self'`. Nunca `'unsafe-inline'` ou `'unsafe-eval'`. Para chegar lá:
  - fontes servidas pelo próprio app (arquivos woff2 com a licença OFL), sem o Google Fonts;
  - os 10 atributos `style="…"` do legado viram classes. No React, `style={{…}}` usa a CSSOM, que a CSP permite;
  - scripts e estilos inline dos questionários vão para arquivos.
  *→ ver Errata E4 (§7)*
- **Depois do último script legado:** avaliar Trusted Types (`require-trusted-types-for 'script'`), primeiro em *Report-Only*.

### 2.8 Testes

| Nível | Ferramenta | Onde | O que cobre |
|---|---|---|---|
| Unitário | Vitest | `src/**/*.test.ts` | Funções puras e `client.ts` com `fetch` falso (F02) |
| Componente | Vitest + jsdom + Testing Library | `src/**/*.test.tsx` | Estados de carga, vazio e erro; `400` virando erro de campo (`details.fields`); `409`; ações ocultas sem escopo |
| E2E | Playwright | `apps/web/e2e/` | Fluxo principal e `403` de cada módulo (F04); cenários da F07, contra a API local com seed fictício e Auvo simulado |
| Acessibilidade | `@axe-core/playwright` | Nos E2E | Sem violação *serious* ou *critical* |
| Contrato | `openapi-typescript` + *typecheck* | CI | `schema.d.ts` em dia com a API |

Mesmas proibições da API (`AGENTS.md` §5): sem rede além da API local, sem o Auvo real, sem dados reais, sem `sleep` e sem horário real (relógio falso do Vitest e do Playwright). Os testes de `apps/web/tests/` que cobrem código removido saem com ele na F01. Os que cobrem scripts ainda carregados rodam no `test` do pacote até o script sair.

**CI** (F01): job `web` com install de lockfile congelado, `typecheck`, `lint`, `test`, `build`, conferência do `schema.d.ts`, `pnpm audit --prod` do front e o orçamento de bundle (§2.12). A F07 acrescenta o job `e2e`.

### 2.9 Separação entre F04 e F06

Reescrever é a migração. Adaptar os scripts legados aos contratos novos (paginação, relatório pronto, `revision`) seria reescrever o fluxo de dados de cada tela em JavaScript sem tipos, para jogar fora na F06. Por isso:

- **F04 (por módulo):** as telas do módulo são reescritas em React contra a API nova, com `api.ts` tipado, estados de carga, vazio e erro, paginação e `409`. O script legado do módulo sai do `index.html`, e o código dele é apagado no mesmo PR. Testes: E2E do fluxo principal e `403`.
- **F06 (por módulo):** acabamento. Acessibilidade (rótulos, foco em `<dialog>`, teclado), testes unitários das funções puras, medição do bundle (§2.12) e remoção de pontes e globais que tenham sobrado.
- Os prompts F04 e F06 seguem esta divisão, e o F03 inclui o shell em React (§2.3). Ajustados no mesmo PR deste ADR, junto com F01, F02 e o `docs/prompts/README.md`.

### 2.10 Ordem de migração

| # | Tarefa | Por quê |
|---|---|---|
| 0 | F01 build, F02 cliente, F03 login, convite e shell | Base comum; sem elas nenhum módulo funciona com a API nova |
| 1 | `admin` (piloto) | Autocontido (`admin.js`), usado por poucas pessoas, e exercita lista, formulário, `revision`/`409`, `403` e o link de convite. Os componentes compartilhados e os padrões nascem aqui |
| 2 | `clientes` | Base dos atendimentos e do relatório: lista paginada, cadastro e importação CSV |
| 3 | `atendimentos-integracoes` | Credenciais do Auvo, pré-visualização e importação, estado e progresso da sincronização, lista de atendimentos e ficha técnica |
| 4 | `relatorios` | O maior (60 KB legados) e o de maior risco. Depende de clientes e atendimentos e apaga o cálculo do front (B06). Entra com o padrão já maduro e é comparado lado a lado com a versão Sites (F08) |
| 5 | `processos` | Autocontido; upload multipart e `PATCH` por etapa |
| 6 | `recrutamento` | Autocontido; importação de questionários; sai o upload de lote pelo usuário |
| 7 | `artigos-visao-geral` | A visão geral agrega e aponta para os outros módulos. Migrada por último, os links dela já levam a telas novas |

`processos` e `recrutamento` não dependem de 2 a 4 e podem vir antes, se houver prioridade de negócio. A F05 vem depois do piloto; a F07, depois da F03 e de dois módulos; a F06 de cada módulo, logo depois da F04 dele.

### 2.11 Critério de "pronto"

**Todo PR do front:** `typecheck`, `lint`, `test` e `build` verdes; nenhuma exceção nova na regra de `innerHTML`; bundle dentro do orçamento; sem `console.log`; nenhum global novo além das pontes de §2.3; textos em PT-BR; telas com estados de carga, vazio e erro.

| Etapa | Pronta quando |
|---|---|
| F01 | `dev` abre o app legado consumindo a API por proxy e `build` gera `dist/`; nada de vinext, wrangler, `@cloudflare/*`, `app/api/*`, `components/ui`; job `web` na CI com `audit --prod` limpo; Caddy com o fallback por lista (rotas do app `200`, caminho desconhecido `404`, smoke test verde); questionários nas mesmas URLs, com o acesso decidido em §2.13; `public/demo` fora do build |
| F02 | `client.ts` com os testes da F02 (*single-flight* com 5 chamadas gera 1 refresh, repetição única, CSRF só nos métodos não seguros, envelope, `session:ended`); `schema.d.ts` gerado e conferido na CI; os três `api()` legados delegando à ponte |
| F03 | Login, convite, bootstrap, logout e shell em React; menus por escopo; nenhum texto ou link do ChatGPT; os E2E da F03 verdes |
| F04 (cada módulo) | Telas do módulo em React contra a API nova; script legado do módulo fora do `index.html` e código apagado; nenhum cálculo que a API já faz; E2E do fluxo principal e do `403` verdes |
| F05 | Inventário dos `innerHTML` com os riscos corrigidos; regra de lint ativa; CSP aplicada sem `unsafe-inline`, depois de um período em *Report-Only* sem violações; teste de injeção (`<img src=x onerror=…>` em nome de cliente, observação e nome de arquivo) verde |
| F06 (cada módulo) | Acessibilidade conferida; funções puras com teste; bundle do módulo medido contra o legado; nenhum `window.Zartic*` do módulo |
| F07 | Suíte E2E e axe no job `e2e`, obrigatório para merge quando o PR toca `apps/web` ou contratos da API |
| F08 | Todos os módulos com F04 e F06; nenhum script legado nem ponte; runbook de corte e rollback ensaiado em homologação |

A F08 exige a F06 de todos os módulos, como diz o cabeçalho do prompt dela; o grafo do `docs/prompts/README.md` passou a ligar a F06 à F08.

### 2.12 Orçamento de bundle

Linha de base, medida em 2026-12-13 (gzip nível 9 dos arquivos atuais):

| Legado | KiB gzip | Legado | KiB gzip |
|---|---|---|---|
| `internal.js` | 17,1 | `report360-ui.js` | 9,3 |
| `processes.js` | 6,7 | `report360.js` | 5,5 |
| `admin.js` | 5,7 | `report360-forms.js` | 4,0 |
| `recruitment.js` | 5,1 | `reporting.js` | 2,8 |
| `recruitment-questionnaires.js` | 2,6 | `core.js` + `icons.js` | 2,5 |
| **Total** | **61,4** | | |

- **Vendor** (React, React DOM, React Router, TanStack Query e `openapi-fetch`): até **100 KiB gzip**. Um bundle mínimo com essas bibliotecas, minificado pelo esbuild, deu 94,7 KiB gzip (303,5 KiB sem compressão). A F01 mede de novo com o build real.
- **Carga inicial de qualquer rota, no fim da migração** (vendor + shell + *chunk* da rota): até **150 KiB gzip**. Durante a convivência, os scripts legados ainda carregados somam-se a isso e diminuem a cada módulo.
- **Limite de +15% da F06:** compara o código do módulo (os *chunks* dele, gzip) com os scripts legados do módulo, sem o vendor, que tem orçamento próprio. Os módulos que vivem no `internal.js` (clientes, atendimentos, integrações, artigos, visão geral e o shell) são medidos juntos contra `internal.js` + `core.js` + `icons.js` (19,7 KiB), quando o último deles migrar. Até lá, cada PR informa os números.
- A CI calcula o gzip dos arquivos de `dist/assets` e falha acima dos limites.

### 2.13 Subaplicações, modo demonstração e o que sai

- **`public/questionarios/`:** continua estático, nas mesmas URLs, que são contrato da API (`GET /api/recruitment/questionnaires`). Os scripts e estilos inline vão para arquivos (F05). **Acesso só com sessão** (§2.14, item 2): o Caddy usa `forward_auth` contra `GET /api/auth/me` e, sem sessão, redireciona para `/login?next=<página>` (F01). Assim fica como hoje: na versão Sites, a hospedagem exigia login, e a própria página diz "Este acesso permanece privado".
- **`public/demo/`:** sai do build na F01; o histórico fica no git. O portal do cliente está fora do escopo da v1 (`SPEC.md` §1.3), nada aponta para ele, e no servidor da empresa ele ficaria aberto sem login.
- **Modo demonstração do app:** sai. O seletor some com o shell legado (F03), e os dados fictícios do `internal.js` saem com as telas que os usam (F04). Demonstração e treinamento passam a usar uma organização com dados fictícios na homologação (`owner:create` e o seed da F07).
- **Sai na F01:** `worker/`, `.openai/`, `cloudflare-env.d.ts`, `app/` inteiro (`chatgpt-auth.ts`, rotas `app/api/*`, `page.tsx`, `layout.tsx`, `globals.css`), `db/`, `drizzle/`, `drizzle.config.ts`, `examples/`, `components/`, `components.json`, `hooks/`, `vendor/`, `next.config.ts`, `postcss.config.mjs`, o `pnpm-lock.yaml` e o `pnpm-workspace.yaml` próprios do `apps/web` (valem os da raiz) e os scripts da hospedagem Sites. Os `lib/*.ts` saem só depois de conferido que a API já os portou (regra da F01). `app/processes.css` e `app/recruitment.css` mudam de pasta e continuam.

### 2.14 Pontos aprovados pelo mantenedor (2026-12-13)

| # | Decisão | Aprovado |
|---|---|---|
| 1 | Opção B (este ADR) | Sim |
| 2 | Acesso aos questionários (`/questionarios/*`) | Só com sessão, por `forward_auth` (§2.13). Rejeitado: deixá-los abertos a quem alcança o servidor na rede da empresa |
| 3 | Fim do modo demonstração e de `public/demo/` (§2.13) | Sim |
| 4 | F04 reescreve em React e F06 é o acabamento (§2.9); o shell passa para React na F03 (§2.3) | Sim; prompts F01 a F04, F06 e `docs/prompts/README.md` ajustados no mesmo PR |
| 5 | Limite de +15% da F06 medido como em §2.12 | Sim. O JSX costuma gerar mais bytes que template string, e as telas novas ganham paginação, estados e `409`. Se um módulo passar do limite, o PR mostra a causa, e o mantenedor decide. O limite rígido é o de 150 KiB por rota |
| 6 | Ordem de migração (§2.10) | Sim |

## 3. Alternativas consideradas

| Alternativa | Prós | Contras | Motivo da rejeição |
|---|---|---|---|
| **B. Migração incremental para Vite + React + TypeScript (escolhida)** | JSX escapa por padrão; TanStack Query resolve paginação, cache e invalidação; tipos ponta a ponta pelo OpenAPI; PRs pequenos por módulo; padrões validados num piloto; reaproveita CSS e identidade visual | Vendor de ~95 KiB gzip; convivência temporária com o legado e pontes globais; a curva de React fica com o mantenedor | — |
| A. JS puro modularizado com Vite + TypeScript gradual | Menor bundle (~61 KiB); reaproveita mais código; sem framework | O escape continua dependendo de `esc()` em cada interpolação, e o lint não confere o conteúdo de template string. Um template seguro por padrão (lit-html ou próprio) já é adotar um mini-framework. Re-renderizar via `innerHTML` perde foco e estado dos campos. Paginação, cache, invalidação e `409` feitos à mão; testes de DOM mais custosos | Mais código próprio para manter, menos segurança por padrão, e o ganho de bundle não pesa numa rede interna |
| C. Reescrita completa (app novo, legado descartado de uma vez) | Base limpa; sem pontes nem convivência | Nada é validado até o fim; tende a crescer em escopo (redesenho); branch longa ou código morto em paralelo; o risco do relatório concentrado num único corte | O corte já é único por causa do D1. Sem entregas parciais, o risco de produto e de prazo é maior que o de B |
| D. Porta mínima do legado para a API nova e refatoração depois do corte | Parece o caminho mais curto para sair da hospedagem Sites | Sem `api('data')`, toda tela muda de fluxo de dados (paginação, filtros na API, relatório pronto, `revision`). Seria reescrever esse fluxo em JS sem tipos para descartar depois, e o corte iria para produção com os 23 `innerHTML` e sem CSP | Trabalho jogado fora e superfície de XSS em produção |

Escolhas dentro da opção B:

| Tema | Escolhida | Rejeitadas e por quê |
|---|---|---|
| Biblioteca de UI | React | Preact com `preact/compat` economiza ~60 KiB gzip, mas traz risco de compatibilidade com Testing Library e as demais bibliotecas; Vue, Svelte e Solid exigem mais aprendizado sem ganho para este app e são menos previsíveis para os agentes |
| Roteador | React Router, modo declarativo | Modo de dados: +18 KiB gzip sem necessidade enquanto o TanStack Query carrega os dados. TanStack Router: rotas tipadas, mas mais conceitos para uma dezena de rotas. Roteador próprio: código a manter |
| Estado de servidor | TanStack Query | SWR: menor, mas com menos recursos prontos para mutação, invalidação por prefixo e paginação por cursor. Redux Toolkit Query: traz o Redux junto |
| Cliente HTTP | `openapi-fetch` + `fetch` de sessão próprio | Cliente gerado (orval, openapi-generator): mais código gerado e dependências. Só `fetch` à mão: tipar caminhos e parâmetros exigiria uma camada de tipos própria |
| CSS | CSS atual + tokens do `design.md` | Tailwind e shadcn: redesenho fora do escopo, troca de toda a marcação e mais dependências |
| Ambiente de teste de componente | jsdom | happy-dom: mais rápido, porém menos fiel em formulários e `<dialog>` |

## 4. Consequências

**Positivas**
- XSS improvável por construção no código novo: o JSX escapa, e o lint recusa os pontos de injeção de HTML. Com isso, a CSP estrita passa a ser viável.
- Contrato verificado pelo compilador: mudança na API quebra o *typecheck* do front no mesmo PR.
- Uma única implementação de sessão, CSRF e renovação, testada (F02).
- Saem a pilha Next/vinext/Cloudflare e as 18 vulnerabilidades dela, os 61 componentes não usados e a dependência do Google Fonts.
- O roteamento por caminho dá endereços legíveis e casa com o link de convite (`/convite`).

**Negativas / custos aceitos**
- A carga inicial de JS passa de 61 KiB para até 150 KiB gzip no fim, e é maior durante a convivência. Numa rede interna isso leva décimos de segundo, e os *assets* com hash ficam em cache de longo prazo.
- Convivência com pontes globais e telas legadas quebradas em dev até cada módulo migrar. A produção não é afetada (corte único).
- O Caddyfile passa a ter a lista de rotas do app, que precisa acompanhar o router (conferida na CI).
- Fim do modo demonstração dentro do app, substituído por uma organização fictícia na homologação.

**Riscos e mitigação**
| Risco | Probabilidade | Impacto | Mitigação |
|---|---|---|---|
| Regressão no relatório (o módulo mais complexo) | Média | Alto | O cálculo já está na API (B06, testado); o front só exibe. Comparação lado a lado com a versão Sites antes do corte (F08); migração depois do padrão maduro |
| XSS no legado durante a convivência | Baixa | Médio | O legado não chega à produção: a F08 exige todos os módulos migrados. Em dev e homologação, só dados fictícios; `esc()` obrigatório; inventário na F05 |
| Bundle acima do orçamento | Baixa | Baixo | Limites na CI (§2.12); módulos carregados sob demanda |
| Major do React Router com quebra de API (como da v6 para a v7) | Média | Médio | Modo declarativo, a menor superfície da biblioteca; major fixada no lockfile; atualização num PR próprio |
| Lista de rotas do Caddy divergir do router | Média | Médio | Checagem na CI; o smoke test confere rotas `200` e caminho desconhecido `404` |
| Convivência longa, com módulos esperando migração | Média | Médio | Ordem por dependência (§2.10); um PR por módulo; `processos` e `recrutamento` podem ser antecipados |
| Token expirado ao abrir um questionário | Média | Baixo | O `forward_auth` redireciona ao `/login?next=…`, que renova a sessão sem pedir senha e volta à página |
| Padrões inconsistentes entre módulos feitos por agentes | Média | Médio | Piloto (`admin`) define os componentes e padrões; este ADR e as regras de lint são normativos; revisão por PR |

## 5. Implementação e verificação

- **Passos:** F01 (build, remoções, Caddy, CI) → F02 (cliente e tipos) → F03 (login, convite, shell) → F04 + F06 por módulo, na ordem de §2.10 → F05 depois do piloto → F07 → F08. Os prompts F01 a F04, F06 e o `docs/prompts/README.md` foram ajustados a este ADR no mesmo PR.
- **Como saber que foi cumprida:**
  - job `web` da CI: `typecheck`, `lint` (regras de §2.4 e §2.7), `test`, `build`, `schema.d.ts` em dia, `audit --prod` e orçamento de bundle;
  - `caddy validate`, smoke test (rotas do app `200`; caminho desconhecido e `/uploads/…` `404`; questionários conforme §2.13) e a checagem da lista de rotas do Caddyfile;
  - job `e2e` (F07) com axe;
  - no fim: nenhum arquivo em `public/legacy/`, nenhum `window.Zartic`, nenhuma exceção na regra de `innerHTML` e a CSP aplicada.
- **Gatilhos de revisão:**
  - front servido em outra origem que a API, ou exposto fora da rede da empresa (rever CSP, `forward_auth` e cache);
  - necessidade de SSR, SEO ou uso offline (hoje nenhuma);
  - app móvel ou cliente de terceiros;
  - carga inicial acima de 150 KiB gzip sem saída dentro desta stack;
  - nova major do React Router ou do TanStack Query com migração cara.

## 6. Referências

- Documentação: Vite, React, React Router, TanStack Query, openapi-typescript e openapi-fetch.
- OWASP: Cross Site Scripting Prevention e Content Security Policy Cheat Sheets.
- W3C: Content Security Policy Level 3; Trusted Types.
- Martin Fowler, *StranglerFigApplication*.
- Medições deste ADR (2026-12-13): arquivos de `apps/web/public` comprimidos com gzip nível 9; vendor medido num bundle mínimo com esbuild (`--minify`, ESM, `NODE_ENV=production`) com react 19.3.1, react-router 8.5.4, @tanstack/react-query 5.108.7 e openapi-fetch 0.17.0.

## 7. Errata

As seções 1 a 6 são o texto aceito em 2026-12-13 (`654315b`) e não mudam (`AGENTS.md` §2.4). A única adição a elas é o marcador *→ ver Errata En (§7)*, numa linha própria logo depois de cada trecho corrigido. Cada correção de texto fica nesta seção, com data, origem, o trecho como foi aceito ("Onde se lê"), a correção ("Leia-se") e o motivo de não ser mudança de decisão. Mudança de decisão vira um ADR novo.

### E1 · 2026-12-13 · §2.2, Produção · F01 (`3ab250a`)

O texto aceito deixava o mecanismo do build para a F01. A F01 escreveu esse mecanismo direto no §2.2. Esta errata o registra, e o §2.2 voltou ao texto aceito.

- **Onde se lê:** "o Caddy monta `dist` somente leitura (`WEB_ROOT=./apps/web/dist`), sem serviço `web` separado (ADR-011, nota do B11). O build roda num container Node no `deploy/deploy.sh`, sem Node no servidor; a F01 define o mecanismo."
- **Leia-se:** "o Caddy monta `apps/web/dist` somente leitura, sem serviço `web` separado (ADR-011, nota do B11). O build roda num container Node no `deploy/deploy.sh`, sem Node no servidor. O `apps/web/Dockerfile` faz o build e exporta só os arquivos estáticos (`docker build --output type=local`) para `apps/web/dist.new`. Depois da API nova no ar, o `deploy.sh` troca as pastas (`dist` vira `dist.previous`, para o rollback) e recria o Caddy, que só enxerga a pasta nova ao subir de novo. A variável `WEB_ROOT` do B11 saiu: o caminho é fixo, e uma `.env` antiga não consegue apontar o proxy para a página provisória."
- **Por que não muda a decisão:** o mecanismo foi delegado à F01 pelo próprio texto. O Caddy continua montando o `dist` estático, sem serviço `web`.

### E2 · 2026-12-13 · §2.4 (e a menção em §1.2) · F02 (`40b2a6c`)

A F02 corrigiu o §2.4 direto no texto. Esta errata registra a correção, e o §2.4 voltou ao texto aceito.

- **Renovação.**
  - **Onde se lê:** "em `401 TOKEN_EXPIRED`, faz um único `POST /api/auth/refresh` compartilhado pelas chamadas pendentes e repete a original **uma** vez, a partir de uma cópia da requisição feita antes do envio. `409` com `details.reason = "refresh_race"` também repete a original;"
  - **Leia-se:** o mesmo, seguido de "`401 UNAUTHENTICATED` com cookie CSRF segue o mesmo caminho: o cookie do access vence junto com o token, e a API não recebe o token vencido (`SPEC.md` §8.2);".
  - O mesmo vale para a "renovação em `401 TOKEN_EXPIRED`" citada no §1.2.
- **Tipos.**
  - **Onde se lê:** "a API versiona o próprio OpenAPI num arquivo,"
  - **Leia-se:** "a API versiona o próprio OpenAPI num arquivo (`apps/api/openapi.json`),".
- **Por que não muda a decisão:**
  - o caminho do arquivo é detalhe de implementação;
  - a renovação em `UNAUTHENTICATED` corrige uma premissa errada do texto: o cookie do access vence junto com o token, então a sessão vencida nunca chega à API como `TOKEN_EXPIRED`. A decisão continua a mesma: renovar o access vencido sem o usuário perceber (ADR-004). O mantenedor preferiu renovar também em `UNAUTHENTICATED` a mudar a API (`SPEC.md` §8.2).

### E3 · 2026-12-13 · §2.4 · `fix/web-session-end`

Nota 6 da [revisão independente do PR #14](../reviews/2026-12-13-pr14-f02.md): o fim da sessão no §2.4 omitia dois casos que o `SPEC.md` §8.2 já trazia.

- **Cookie CSRF.**
  - **Onde se lê:** "manda `X-CSRF-Token` nos métodos não seguros, com o valor do cookie (`__Host-zartic_csrf` ou `zartic_csrf`) ou do `csrfToken` guardado em memória no login;"
  - **Leia-se:** "manda `X-CSRF-Token` nos métodos não seguros, com o valor do cookie do ambiente (`__Host-zartic_csrf` em HTTPS, `zartic_csrf` em HTTP local) ou, sem ele, do `csrfToken` guardado em memória no início da sessão e na renovação;".
- **Fim da sessão.**
  - **Onde se lê:** "com `SESSION_REVOKED` ou `UNAUTHENTICATED` no refresh, emite `session:ended`;"
  - **Leia-se:** "emite `session:ended` nos casos do `SPEC.md` §8.2, passo 5: entre eles, `SESSION_REVOKED` ou `UNAUTHENTICATED` no refresh, `401 SESSION_REVOKED` em qualquer chamada e a falta do cookie CSRF, que encerra a sessão sem chamar o refresh (só o cookie indica sessão a renovar, não o `csrfToken` em memória);".
- **O §2.4 resume, e o `SPEC.md` §8.2 é a lista completa do fluxo do front.** Inclui o `403 CSRF_INVALID` no refresh quando o cookie CSRF já sumiu e a recusa de requisições para outra origem. Quando os dois divergirem, vale o `SPEC.md` (`AGENTS.md`, ordem de precedência).
- **Por que não muda a decisão:**
  - "`SESSION_REVOKED` → login" já era contrato no `SPEC.md` §8.3 antes do aceite;
  - "sem cookie CSRF" é o complemento da condição que o §2.4 já trazia para `UNAUTHENTICATED`;
  - "conforme o ambiente" é o texto do prompt da F02;
  - não mudam o cliente único, o refresh *single-flight*, a repetição única nem a navegação completa no fim da sessão (§2.5).

### E4 · 2026-12-21 · §2.7, CSP no Caddy · F05 (`feat/web-xss-csp`)

Decisão do mantenedor na F05 (2026-12-21): antes do corte (F08) não há produção onde observar um *Report-Only*, então o modo de teste da política passa a ser o E2E.

- **Onde se lê:** "**CSP no Caddy** (F05): primeiro `Content-Security-Policy-Report-Only`, depois aplicada."
- **Leia-se:** "**CSP no Caddy** (F05): primeiro em modo de teste, depois aplicada. O modo de teste é o E2E, que roda contra o build (`vite preview`) com a mesma política do Caddy (`apps/web/csp.ts`; `apps/web/tests/csp.test.ts` confere que o texto do `deploy/Caddyfile` é igual) e reprova qualquer violação registrada pelo navegador (`apps/web/e2e/fixtures.ts`). O Caddy já sai com a política aplicada. Uma mudança futura da política passa pelo mesmo E2E antes de chegar ao Caddy."
- **Por que não muda a decisão:** a política, a recusa de `'unsafe-inline'` e `'unsafe-eval'` e o lugar onde ela vale (o Caddy, nas respostas do front) continuam os do §2.7. Muda só onde a política é testada antes de valer, um detalhe de execução que o §2.7 deixou para a F05, decidido pelo mantenedor.
