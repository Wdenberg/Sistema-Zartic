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
| `pnpm --filter web e2e` | Playwright contra a API local, com os serviços descartáveis do Compose (abaixo, "E2E") |
| `pnpm --filter web build` | Arquivos estáticos em `apps/web/dist`, com hash nos arquivos de `dist/assets/` |
| `pnpm --filter web bundle:check` | Orçamento de bundle (ADR-013 §2.12) sobre o `dist`, inclusive das telas que um módulo carrega sob demanda: vendor até 100 KiB gzip, carga inicial de cada rota até 150 KiB gzip, e o shell e cada módulo até 10% acima da linha de base de 2026-12-21 (`BASELINE` em `scripts/check-bundle.mjs`; passar disso, ou criar um módulo, pede decisão do mantenedor) |
| `pnpm --filter web preview` | Serve o `dist` em `:3000`, com o mesmo proxy e a CSP de produção (`csp.ts`) |
| `pnpm --filter web gen:api` | Gera `src/api/schema.d.ts` a partir do OpenAPI versionado da API (`apps/api/openapi.json`). A CI falha se o arquivo commitado estiver desatualizado |

## Cliente da API

Toda chamada à API passa por `src/api/client.ts` (ADR-013 §2.4; `SPEC.md` §8.2). O ESLint recusa `fetch` no resto de `src/`.

- `api`: cliente `openapi-fetch` tipado pelos `paths` do OpenAPI. Uso: `const me = await unwrap(api.GET('/api/auth/me'))`. As telas chamam pelas funções de `src/modules/<módulo>/api.ts`, nunca o cliente direto.
- O `fetch` de sessão (`src/api/session-fetch.ts`) manda `credentials: 'include'`, `cache: 'no-store'`, `X-Request-Id` e, nos métodos não seguros, `X-CSRF-Token`. Em `401 TOKEN_EXPIRED` (ou `UNAUTHENTICATED` com cookie CSRF), faz um único refresh compartilhado pelas chamadas pendentes e repete cada uma uma vez. Se outra aba renovou antes (`409 refresh_race`), espera os cookies novos dela, até 2 s, e só então repete. Quando a sessão acaba, emite `session:ended` (`onSessionEnded`) e vai para `/login?next=…`.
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
│  ├─ lib/             # utilitários sem regra de módulo: datas no fuso da empresa, dinheiro em centavos (`money.ts`), debounce, baixar um texto como arquivo
│  ├─ modules/<m>/     # módulos migrados na F04 (ADR-013 §2.2): api.ts, pages/, components/; overview (/), articles, admin, catalog, customers, operations (/records), integrations, reports, processes e recruitment
│  ├─ test/            # apoio dos testes de componente (API simulada no fetch, render com os provedores)
│  ├─ assets/fonts/    # DM Sans e Manrope (woff2, licença OFL): a CSP aceita só fontes do próprio app
│  └─ styles/          # CSS atual, importado pelo Vite
├─ public/             # copiado sem build
│  ├─ favicon.svg
│  └─ questionarios/   # questionários presenciais (URLs são contrato da API), com scripts e estilos em arquivos (CSP)
├─ e2e/                # Playwright: seed do banco descartável, a guarda da CSP (fixtures.ts) e os cenários da F03 a F05
├─ scripts/            # check-bundle.mjs e e2e.mjs
├─ tests/              # conferência das rotas do Caddyfile e da ausência dos globais do legado
└─ Dockerfile          # build do dist no deploy, sem Node no servidor
```

## Fim do legado

Os scripts clássicos de `public/legacy/` (`core.js`, `icons.js`, `internal.js` e, antes deles, um por módulo), as pontes `window.ZarticApi`, `window.ZarticSession` e `window.ZarticLegacyMount` e o `LegacyHost` saíram com a F04 de Visão geral e Artigos 360 (ADR-013 §2.13). Para não voltarem: o ESLint recusa qualquer `window.Zartic*` no código, e `tests/no-legacy-globals.test.ts` confere o `index.html` e `public/`.

## E2E (Playwright)

Os cenários de `e2e/` sobem a API (com as migrations) e o build do front, servido pelo `vite preview` com a CSP de produção (`csp.ts`), semeiam um banco **descartável e vazio** e testam login, convite, renovação da sessão, menu por escopo e logout (F03) e as telas migradas na F04: a Administração (convite com o link copiado, edição com `409`, suspensão, histórico, consulta sem `admin:edit` e `403`) e Clientes (cadastro com erro de campo, importação e reimportação de CSV, modelo para baixar, busca e situação na API, "Carregar mais", Auvo sem credencial com `422`, consulta sem `customers:edit` e `403`), Integrações (credenciais em branco com `400` no campo, sincronização sem credencial com `422` gravada na conferência, atalho para a importação de Clientes), Atendimentos (lista com "Carregar mais", tipo, período, cliente e busca na API, a busca fora da URL, a ficha técnica sem credencial com `422`, consulta sem `records:edit`/`integrations:edit` e `403`) e Relatórios (cliente e competência na URL só como UUID e datas, filtros do registro consolidado, ficha conferida com `409` de outra sessão, revisão do período, CSV da API, impressão, consulta das fichas sem credencial com `422`, abertura pela lista de Clientes, consulta sem `reports:edit` e `403`) e Processos (início pelo modelo com `400` no campo, responsável, prazo e status da etapa, conclusão sem anexo com `422`, envio e download de PDF, último anexo da etapa concluída com `422` ao remover, `409` de outra sessão com o texto preservado, consulta sem `processes:edit` e `403`) e Recrutamento (ordem da triagem calculada na API, critério, base e seleção na URL, revisão com distância e evidência, `409` de outra sessão com o texto preservado, cadastro manual com `400` no campo, bases da vaga, importação de um resultado de questionário e a revisão dele, CSV da API, consulta sem `recruitment:edit` e `403`), Visão geral (os indicadores de `/api/overview`, o link de cada um para a área, nenhum script legado na página) e Artigos 360 (menu e endereço antigo, busca na tela, leitura em `/articles/<id>`, artigo inexistente, membro sem `articles:view` com "Área sem permissão" e `403`). Pela F05, `<img src=x onerror=alert(1)>` gravado no nome de um cliente, numa revisão e no nome de um anexo aparece como texto, sem executar, e os dois questionários funcionam sob a CSP. Toda violação da CSP registrada pelo navegador, em qualquer cenário, reprova o teste (`e2e/fixtures.ts`): importe `test` e `expect` de `./fixtures.ts`, não de `@playwright/test`. Os atendimentos e os candidatos vêm do seed, gravados direto no banco. O Auvo de verdade nunca é chamado.

A F09 acrescentou o Catálogo (`catalog.spec.ts`): fornecedor com CNPJ recusado, produto com duas ofertas, mudança de preço com `409` de outra sessão, histórico, categorias reordenadas pelo teclado, e membro sem `catalog:view`. A F10 acrescentou a importação de planilha (`catalog-import.spec.ts`): todos os grupos da conferência, `409` com nova conferência, e uma lista de 5.000 linhas. A F11 acrescentou os Projetos (`projects.spec.ts`): do projeto novo aos dois PDFs, finalizar e reabrir, `409` sem perder a grade, saída com alterações pendentes (menu, Voltar e recarregar) e um projeto com 500 itens. A F12 acrescentou as fotos (`project-photos.spec.ts`): dez em fila, reordenar, marcar três, queda de rede, cancelamento, saída com envio pendente e sessão vencida.

A F07 acrescentou:
- **sessão nos três motores** (`session.spec.ts`: Chromium, Firefox e WebKit): renovação, também no meio de um POST JSON e de um upload, logout com duas abas, corrida de renovação entre abas (20 vezes, e com os cookies novos atrasados) e suspensão com a sessão aberta;
- **Auvo simulado** (`auvo.spec.ts`): credencial recusada e aceita, sincronização completa, repetida e parcial, ficha da OS, e nenhuma escrita no Auvo;
- **acessibilidade** (`a11y.spec.ts`): axe nas telas principais, em 1280 e 390 px, e nas janelas de formulário, sem violação *serious* ou *critical*.

Precisa do Docker. O comando sobe o PostgreSQL, o Redis e o Auvo simulado de `e2e/compose.yml`, com os dados só em memória, roda o Playwright e derruba tudo:

```bash
pnpm --filter web exec playwright install --with-deps chromium firefox webkit   # uma vez
pnpm --filter web e2e                                  # tudo
pnpm --filter web e2e --project=chromium -g CSV        # os argumentos vão para o Playwright
E2E_SLOT=1 pnpm --filter web e2e --project=a11y        # ao mesmo tempo que outro, na vaga 1
```

- **Projetos:** `a11y`, `chromium` (os módulos), `sessao-chromium`, `sessao-firefox`, `sessao-webkit` e `auvo`.
- **Vagas** (`E2E_SLOT`, de 0 a 9): cada uma tem as próprias portas, contêineres, banco, build e seed. Na vaga 0, o front fica em `:3100` (o `PUBLIC_APP_URL` do E2E), a API em `:3333`, e os serviços em `:15432`, `:16379` e `:18080`; a vaga N soma N. As portas precisam estar livres: o Playwright nunca reaproveita um servidor de pé.
- **Ambiente:** `e2e/env.ts` fixa as variáveis da API que mudam o comportamento, então um valor exportado no terminal não muda o E2E. O access dura 60 s (o mínimo aceito), e os segredos são só de teste. O idioma é `pt-BR` e o fuso, o de Recife.
- **Auvo:** `e2e/auvo/redirect.mjs`, carregado só na API do E2E, leva as chamadas para o simulado. A API não tem variável para isso, de propósito: ninguém consegue mandar as credenciais do Auvo a outro endereço por configuração.
- **Navegador já instalado:** `E2E_BROWSER_CHANNEL=chrome` ou `msedge` troca o Chromium do Playwright.
- **CI:** job `e2e`. Na falha, o relatório e os traces ficam como artefato por 7 dias.

## Produção

O `deploy/deploy.sh` gera o `dist` com o `Dockerfile` deste pacote e o publica em `apps/web/dist`, que o Caddy monta somente leitura. O `index.html` só é entregue nas rotas do app (`src/app/routes.ts`); qualquer outro caminho é arquivo ou 404, e `/questionarios/*` exige sessão. Detalhes no `DEVELOPER.md` §7.4.
