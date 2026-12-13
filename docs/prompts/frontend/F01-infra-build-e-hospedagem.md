# F01 — Desacoplar o front da hospedagem Sites e criar o build próprio

**Pré-requisitos:** F00 aprovado
**Leitura obrigatória do agente:** ADR-011, ADR-013

---

## Prompt

Transforme o front em `apps/web` com build próprio, conforme o ADR-013:
1. Mova o front para `apps/web` (o histórico do git deve ser preservado com `git mv`).
2. Remova a dependência da hospedagem:
   - `vinext`, `wrangler`, `@cloudflare/*`;
   - `worker/`, `.openai/hosting.json`, `cloudflare-env.d.ts`;
   - `app/chatgpt-auth.ts`;
   - **todas** as rotas `app/api/*` (o backend agora é `apps/api`);
   - `db/`, `drizzle/`, `drizzle.config.ts` do front;
   - componentes `components/ui` e dependências não utilizadas.
   Antes de remover qualquer `lib/*.ts` que o backend porta, confirme que ele já foi portado (B03–B08) ou registre a pendência.
3. Configure Vite + React + TypeScript (ADR-013 §2.1 e §2.2):
   - `index.html` com `#root` (React) e os contêineres do legado (`#app`, `#modal`, `#toast`). Os scripts legados vão para `public/legacy/` e são carregados como scripts clássicos, na mesma ordem de `app/page.tsx`, sem passar pelo bundler (eles compartilham declarações de topo);
   - dev server em `:3000` com proxy `/api` e `/health` → `http://localhost:3333` (mesma origem, sem CORS);
   - build estático em `apps/web/dist`, com hash no nome dos arquivos de `dist/assets/`;
   - TypeScript com as flags da API e ESLint *flat* com `typescript-eslint`, como em `apps/api`; scripts `typecheck`, `lint`, `test` e `build` no pacote;
   - o CSS atual (`styles.css`, `internal.css`, `processes.css`, `recruitment.css`) importado pelo Vite.
4. Produção sem serviço `web` (ADR-011, nota do B11; ADR-013 §2.2): o Caddy monta `apps/web/dist` somente leitura (`WEB_ROOT`), e o `deploy/deploy.sh` gera o `dist` num container Node, sem Node no servidor. No `deploy/Caddyfile`:
   - *fallback* para `/index.html` **só** nas rotas do app (ADR-013 §2.6: `/`, `/login`, `/convite` e `/<módulo>` ou `/<módulo>/*`). Qualquer outro caminho continua arquivo ou `404`, e o `deploy/smoke-test.sh` segue valendo;
   - `/assets/*` com `public, max-age=31536000, immutable`; `index.html` e arquivos sem hash com `no-cache`;
   - `/questionarios/*` só com sessão: `forward_auth` contra `GET /api/auth/me` e, sem sessão, redirecionamento para `/login?next=<página>` (ADR-013 §2.13; a tela de login chega na F03).

   No smoke test, acrescente: rotas do app `200`, caminho desconhecido `404` e questionário sem sessão redirecionado ao login. Atualize o `DEVELOPER.md` §3 e §7.4. A mudança toca o proxy e o acesso: precisa da revisão independente (`DEVELOPER.md` §7.3).
5. Subaplicações (ADR-013 §2.13): `public/questionarios` continua nas mesmas URLs, que são contrato da API; `public/demo` sai do build.
6. CI: job `web` (ADR-013 §2.8) com install de lockfile congelado, `typecheck`, `lint`, `test`, `build`, `pnpm audit --prod` do front, orçamento de bundle (ADR-013 §2.12) e a conferência de que a lista de rotas do Caddyfile bate com a do router. Tire do `DEVELOPER.md` §7.3 a exceção do front legado na varredura.

### Critério de aceite
`pnpm --filter web dev` abre a aplicação legada consumindo a API nova por proxy (as telas que dependem de endpoints ainda não migrados podem falhar, mas devem mostrar uma mensagem, sem quebrar o carregamento); `pnpm --filter web build` gera artefatos estáticos.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.

## Relatório de entrega

A F01 está pronta em `chore/web-vite-build`, empilhada sobre `654315b` (aceitação do ADR-013, que ficou fora do PR #12). Verificado: `typecheck`, `lint`, `test` e `build` do front; `typecheck`, `lint` e `test` da API (70 arquivos, 807 testes, 12 pulados); `pnpm audit --prod` limpo no front e na raiz; `caddy validate` nos três modos de TLS; `deploy/deploy.sh` ensaiado duas vezes numa pilha isolada, com o smoke test verde; e o aceite em dev, no navegador.

1. Resumo

- **Build próprio:** `apps/web` virou Vite 8 + React 19 + TypeScript (flags da API), com ESLint *flat*, Vitest e `dist/assets` com hash. Dev em `:3000`, com proxy de `/api` e `/health` para `:3333`.
- **Legado:** os 11 scripts foram para `public/legacy/`, como scripts clássicos e na ordem de antes; o CSS é importado pelo Vite. Os três `api()` legados passaram a ler a mensagem do envelope novo e mostram a mensagem da API, em vez de "[object Object]".
- **Saíram:** Next, vinext, wrangler, `@cloudflare/*`, `app/` (rotas `app/api/*`, `chatgpt-auth.ts`), `db/`, `drizzle/`, `components/ui`, `lib/` (todo conferido como portado na API), `public/demo`, os scripts Sites e os testes do código removido. As 18 vulnerabilidades do front saíram com essa pilha.
- **Proxy:** *fallback* para o `index.html` só nas rotas do app, cache `immutable` em `/assets/*` e `no-cache` no resto, `/questionarios/*` só com sessão (`forward_auth` em `/api/auth/me`, sem sessão → `/login?next=…`) e arquivos com ponto ocultos. Um teste confere a lista de rotas do Caddyfile contra `src/app/routes.ts`.
- **Implantação:** o `deploy.sh` gera o `dist` num container (`apps/web/Dockerfile`, sem Node no servidor), publica depois da API no ar, guarda o anterior em `dist.previous` e recria o Caddy. O smoke test ganhou as rotas do app, o cache, o 404 e o questionário sem sessão.
- **CI:** job `web` com install congelado, `typecheck`, `lint`, `test`, `build`, orçamento de bundle e `audit --prod`. O job `image` gera o `dist` pelo mesmo Dockerfile do deploy.

2. Arquivos

Criados
- `apps/web/`: `index.html`, `src/main.tsx`, `src/app/App.tsx`, `src/app/routes.ts`, `tests/caddy-routes.test.ts`, `scripts/check-bundle.mjs`, `Dockerfile`, `eslint.config.js`, `tsconfig.app.json`, `tsconfig.node.json`, `vitest.config.ts`.

Movidos
- `public/*.js` (11 scripts) → `public/legacy/`.
- `public/styles.css`, `public/internal.css`, `app/processes.css` e `app/recruitment.css` → `src/styles/`.

Alterados
- `apps/web/`: `package.json`, `tsconfig.json`, `vite.config.ts`, `README.md`, `.gitignore`, os testes legados (caminhos; `report-view.cjs` já falhava antes, porque não carregava os scripts de processos e recrutamento) e `public/legacy/{internal,processes,recruitment}.js` (leitura do envelope de erro).
- `deploy/`: `Caddyfile`, `compose.prod.yml`, `deploy.sh` e `smoke-test.sh`.
- `.github/workflows/ci.yml`, `.env.example`, `pnpm-lock.yaml` e `pnpm-workspace.yaml` (saíram `sharp` e `workerd` do `allowBuilds`).
- Documentação: `DEVELOPER.md` (§2, §3, §4, §7.3 e §7.4), `README.md`, `docs/ADR/013-estrategia-frontend.md` (§2.2, o mecanismo) e `docs/TAREFAS-RESTANTES.md`.

Removidos
- `apps/web/`: `worker/`, `.openai/`, `cloudflare-env.d.ts`, `app/`, `db/`, `drizzle/`, `drizzle.config.ts`, `examples/`, `components/`, `components.json`, `hooks/`, `vendor/`, `lib/`, `scripts/` (Sites), `next.config.ts`, `postcss.config.mjs`, `eslint.config.mjs`, `.npmrc`, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `public/demo/` e os testes `api.mjs`, `auvo.mjs`, `processes.mjs` e `questionnaires.mjs`.
- `deploy/web-placeholder/`.

3. Decisões que não estavam na documentação

- **`WEB_ROOT` saiu.** O Caddy monta `apps/web/dist`, com caminho fixo, e o `deploy.sh` sempre gera o front ali. Com a variável, uma `.env` criada pelo modelo do B11 (`WEB_ROOT=./deploy/web-placeholder`) continuaria servindo a página provisória. O ADR-013 §2.2 registra o mecanismo.
- **Publicação por troca de pastas:** o build vai para `dist.new`; depois da API nova no ar, `dist` vira `dist.previous` (o rollback) e o Caddy é recriado, porque o *bind mount* só enxerga a pasta nova num container novo. Se o build falhar, nada é implantado.
- **Smoke test, chave de anexo:** a chave começa por `processes/`, que agora é rota do app. Para `/<chave>`, o teste exige o `index.html` do app, idêntico ao de `/`, e continua recusando qualquer resposta com cara de arquivo. As demais (`/uploads/…`, `/data/uploads/…`) seguem `404`.
- **Manifesto do build:** o `vite build` gera `dist/.vite/manifest.json` para o orçamento. O Dockerfile o apaga, e o Caddy oculta arquivos com ponto (`hide .*`).
- **Dependências da F01:** só `react` e `react-dom` em produção. React Router, TanStack Query, `openapi-fetch`, jsdom e Testing Library entram nas tarefas que os usam (F02 e F03). Por isso, o vendor medido (57,3 KiB gzip) ainda é só o React. Nova em dev: `eslint-plugin-react-hooks` 7 (MIT, Meta; regras de hooks do ADR-013 §2.1, sem alternativa nativa).
- **Vite 8.0.13 → 8.4.2:** a 8.0.13 tinha avisos de segurança no servidor de dev (1 *high*), que também atingiam o Vitest da API. Com o lockfile único, a API passou a usar a 8.4.2, e a suíte dela continua verde.
- **Regras de `innerHTML` e de `fetch` no ESLint:** ficam com a F05 e a F02, que trazem as listas de exceção do legado.

Nenhum requisito ou contrato da API mudou: sem alteração de spec e sem fragmento de changelog.

4. Checklist do `AGENTS.md` §6

Build e qualidade
- ✅ `pnpm --filter @zartic360/api typecheck` sem erros (e `pnpm --filter web typecheck`)
- ✅ `pnpm --filter @zartic360/api lint` sem erros (e `pnpm --filter web lint`)
- ✅ `pnpm --filter @zartic360/api test`: 70 arquivos, 807 testes, 12 pulados. `pnpm --filter web test`: 3 testes no Vitest e 9 arquivos legados no `node --test`
- ✅ Sem `console.log` (`no-console` no lint do front), sem `any`, sem `TODO`

Segurança
- ✅ Rotas da API: nenhuma nova ou alterada. No proxy, `/questionarios/*` exige sessão (ADR-013 §2.14, item 2)
- N/A Consultas por `organization_id`: nenhuma consulta nova
- ✅ Nenhum segredo em resposta, log, URL ou teste. O `next` do redirecionamento leva só o caminho do questionário. O ensaio usou senhas aleatórias e e-mail `*.invalid`, só no scratchpad, apagados com a pilha
- N/A Entradas validadas por Zod: nenhuma entrada nova na API
- ✅ CSRF, Origin, CORS, cookies e rate limit intactos. O proxy de dev mantém a mesma origem, sem CORS

Banco
- N/A Migration, constraints e transações: nada de banco

Contratos e documentação
- N/A Schemas de resposta: nenhuma rota nova
- N/A Especificação: nenhum requisito, regra ou contrato mudou
- ✅ ADR-013 §2.2 com o mecanismo de implantação que ele deixou para a F01
- ✅ `.env.example`: saiu `WEB_ROOT`; nenhuma variável nova

Operação
- N/A Auditoria: nenhuma ação de negócio nova
- ✅ Falhas do deploy: build do front sem `index.html` interrompe antes de qualquer mudança. Integração externa nova: nenhuma
- N/A Cache de aplicação: nenhum. Cache HTTP do front documentado no `DEVELOPER.md` §7.4

5. Pendências e riscos

- **PR:** leva a aceitação do ADR-013 (`654315b`) junto. Toca o proxy e o acesso aos questionários: **revisão independente antes da aprovação** (`DEVELOPER.md` §7.3). Depois do merge, marque o job `web` como obrigatório.
- **Job `deploy` da CI já falha na base:** o `shellcheck` acusa 1 erro (`deploy/lib/common.sh`, sem shebang, SC2148) e notas SC2016/SC2015 em `backup.sh`, `restore-test.sh`, `smoke-test.sh` e `db/provision-app-role.sh`. Tudo vem do B11; a F01 não acrescentou nenhum achado. Precisa de uma correção à parte.
- **API, dependência de dev:** 1 aviso moderado no `esbuild` antigo que o `drizzle-kit` traz. Já existia; não vai para produção.
- **Até a F03:** sem sessão, o legado mostra "Recurso não encontrado." (o `/api/internal/access` não existe mais) e o link "Entrar com o ChatGPT", que dá 404. `/login` abre o app legado; o redirecionamento dos questionários já aponta para lá.
- **F05:** Google Fonts no `styles.css` (a CSP vai exigir fontes próprias), estilos e scripts inline dos questionários.
- **Servidor real:** se o `.env` ainda tiver `WEB_ROOT`, a linha não tem efeito e pode sair. O rollback do front (`dist.previous`) está no `DEVELOPER.md` §7.4 e não foi ensaiado à parte, porque usa o mesmo mecanismo da publicação.
- **Restos locais:** `apps/web/.wrangler/` e `.sites-runtime/` (fora do git) podem ter dados locais da versão Sites; não apaguei.
