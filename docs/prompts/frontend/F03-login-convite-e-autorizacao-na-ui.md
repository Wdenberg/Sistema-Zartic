# F03 — Telas de login e convite, logout e autorização na interface

**Pré-requisitos:** F02 e B01
**Leitura obrigatória do agente:** `docs/spec/identidade.md` (RF-01–06, RN-09 e endpoints de autenticação), `SPEC.md` §8.2; ADR-003, ADR-013 (§2.3, §2.5 e §2.6)

---

## Prompt

1. **`/login`:**
   - e-mail e senha, com rótulos e mensagens acessíveis;
   - botão desabilitado durante o envio;
   - mensagem genérica de erro vinda da API e mensagem própria para 429;
   - sem "lembrar senha" via JS (deixe o gerenciador do navegador agir, com `autocomplete="username"`/`"current-password"`).
2. **`/convite`:**
   - lê o token do **fragmento** (`#token=...`) e o remove da barra com `history.replaceState` logo ao carregar;
   - campo de nova senha + confirmação, com a política do `SPEC.md` RNF-02 exibida antes do envio;
   - envia `POST /api/auth/invitations/accept` e entra no sistema;
   - convite inválido ou expirado → orientação para pedir um novo convite.
3. **Bootstrap:** ao abrir o app, `GET /api/auth/me`. Com 401, vai para `/login?next=<rota desejada>`. O `next` segue o ADR-013 §2.6: só rotas do app ou `/questionarios/`, sem open redirect. Em `/login` com sessão válida (o `/me` renova o access se preciso), segue direto para o `next`, sem pedir senha: é o caminho de volta do `forward_auth` dos questionários.
4. **Logout** no menu do usuário: `POST /api/auth/logout` e navegação completa para `/login`, que descarta o estado em memória, inclusive o do legado (ADR-013 §2.5). A navegação acontece qualquer que seja a resposta: se outra aba já saiu, hoje a API responde `403 CSRF_INVALID`, e o usuário não pode ficar preso na tela. O fim de sessão (`session:ended`) faz o mesmo.
5. **Shell em React** (ADR-013 §2.3):
   - layout, menu por escopo e menu do usuário passam para React;
   - o `shell()` do `internal.js` passa a desenhar só a área de conteúdo, num contêiner montado pelo React (`LegacyHost`);
   - a ponte `window.ZarticSession` entrega ao `can()` do legado a sessão e os escopos do `/me`, no lugar de `api('access')`;
   - as telas legadas continuam em `/#/<módulo>`, no caminho `/`. O fragmento só é lido como rota em `/`: em `/convite`, ele é o token;
   - o seletor de modo demonstração sai (ADR-013 §2.13).
6. **Autorização na UI:** use `scopes` do `/me` para mostrar ou ocultar menus e ações (`*:view` para ver e `*:edit` para ações). Isso é **só experiência**: a API continua sendo a autoridade. Em 403 da API, mostre "Você não tem permissão para esta operação." sem deslogar.
7. Remova o modo de identidade ChatGPT e qualquer texto sobre "entrar com ChatGPT".

### Testes
Playwright contra a API local com seed:
- login ok e erro;
- convite expirado;
- sessão que expira e renova de forma transparente (TTL de access curto no ambiente de teste);
- menu oculto sem escopo;
- logout.

### Critérios de aceite
- **`requestId` em "detalhes"** (ADR-013 §2.4; herdado da F02, adiamento aceito pelo mantenedor em 2026-12-13, achado 2 da [revisão independente do PR #14](../../reviews/2026-12-13-pr14-f02.md)):
  - todo aviso de erro da API em React mostra a `message` e, em "detalhes", o `requestId`, com o texto de `userMessage(error)` (`src/api/errors.ts`). Inclui os avisos de login, convite, bootstrap, logout e `403`;
  - nunca mostra stack, código interno ou corpo da resposta;
  - teste de componente: o aviso mostra a `message` e o `requestId` de um `ApiError`, e a falha de rede (`NETWORK_ERROR`) mostra o id que o cliente enviou;
  - as telas legadas que continuam depois da F03 mostram só a `message` até a F04 do módulo, que as reescreve em React. Registre no relatório quais ficaram assim.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.

## Relatório de entrega

A F03 está pronta em `feat/web-login-shell`, a partir da `Developer` (`4eafccd`).

**Verificado no último commit de código (`8c793a3`):**
- front: `typecheck`, `lint`, `test` (Vitest: 13 arquivos, 141 testes; legados: 10 de 10), `build` e `bundle:check` (vendor 90,6 KiB, carga inicial 98,6 KiB);
- `audit --prod` do front e `typecheck`, `lint` e `test` da API (71 arquivos, 808 testes, 12 pulados) rodaram no `0a406bd`. Depois disso a API e as dependências não mudaram.

**E2E com Playwright (Chrome), contra a API local e um PostgreSQL descartável:** seed e 8 cenários verdes no `0cbf2aa` e de novo no `8c793a3`, depois das correções da revisão. Rodando outra vez no mesmo banco, o seed para com a mensagem de banco não vazio, como esperado.

**Conferência visual:** login, convite, shell no desktop e no celular, e o aviso com "Detalhes".

**Revisão independente:**
- da branch inteira (`0a406bd`): [relatório](../../reviews/2026-12-13-feat-web-login-shell.md), com dois achados de gravidade baixa, corrigidos no `8c793a3`;
- da correção (`8c793a3`), que mexe no logout: [relatório](../../reviews/2026-12-14-feat-web-login-shell-correcao.md), sem achados e com três notas, que ficam nas pendências.

1. Resumo

- **`/login` e `/convite` em React**, pelo cliente da F02:
  - rótulos, `autocomplete` do navegador e botão desabilitado durante o envio;
  - a mensagem da API nos erros, e uma mensagem própria no 429;
  - o token do convite sai do fragmento e da barra no carregamento, antes do router e do legado;
  - a política do RNF-02 aparece antes do envio.
- **Bootstrap** pelo `GET /api/auth/me` (consulta `['auth', 'me']`). Em `/login`, com sessão válida, segue direto para o `next`. O `next` só aceita rotas do app e `/questionarios/` (sem *open redirect*).
- **Shell em React:** menu por `<módulo>:view`, cabeçalho e menu do usuário com "Sair". O `internal.js` desenha só a área de conteúdo, pela função de montagem `window.ZarticLegacyMount`. O `can()` legado lê os escopos do `/me` pela ponte `window.ZarticSession`.
- **Avisos de erro em React:** a `message` da API e, em "Detalhes", o `requestId`. O 403 mostra "Você não tem permissão para esta operação." sem encerrar a sessão.
- **Saíram** o modo de identidade do ChatGPT (links e textos) e o seletor demonstração/real.

2. Arquivos

Criados
- `apps/web/src/auth/`: `AuthLayout.tsx`, `LoginPage.tsx`, `InvitePage.tsx`, `invite-token.ts`, `next.ts`, `logout.ts` e `session.ts`. Testes: `LoginPage.test.tsx`, `InvitePage.test.tsx`, `invite-token.test.ts`, `next.test.ts` e `logout.test.ts`.
- `apps/web/src/app/`: `SessionGate.tsx`, `Shell.tsx`, `UserMenu.tsx`, `nav.ts`, `query-client.ts` e `ErrorBoundary.tsx`. Testes: `Shell.test.tsx` e `query-client.test.ts`.
- `apps/web/src/components/`: `ErrorNotice.tsx` (com `ErrorNotice.test.tsx`), `Icon.tsx` e `Brand.tsx`.
- `apps/web/src/legacy/`: `LegacyHost.tsx` e `session-bridge.ts` (com `session-bridge.test.ts`).
- `apps/web/src/test/`: `api-stub.ts` e `render.tsx`, apoio dos testes de componente.
- `apps/web/src/styles/app.css`.
- `apps/web/e2e/`: `env.ts`, `seed.setup.ts` e `auth.spec.ts`. Também `apps/web/playwright.config.ts`.
- `apps/web/tests/legacy-session.mjs`, no lugar de `tests/data-mode.mjs`, que testava o seletor removido.
- `docs/reviews/2026-12-13-feat-web-login-shell.md` e `docs/reviews/2026-12-14-feat-web-login-shell-correcao.md`.

Alterados
- `apps/web/`:
  - `package.json`: dependências e o script `e2e`;
  - `src/main.tsx`, `src/app/App.tsx` e `index.html` (sai o `#app`);
  - `src/api/client.ts`: nova função `hasCsrfCookie()`, com teste em `client.test.ts`;
  - `public/legacy/internal.js`, `public/legacy/admin.js` e `public/legacy/processes.js`;
  - `tests/report-view.cjs`, `tsconfig.node.json`, `.gitignore` e `README.md`.
- `pnpm-lock.yaml`.
- `DEVELOPER.md`: §1 (portas), §3 (front e convite) e §6.3 (E2E).
- Este prompt (relatório).

3. Decisões que não estavam na documentação

- **Ordem de inicialização.** O `main.tsx` captura o token do convite e instala as pontes ao ser avaliado. O React só é desenhado no `DOMContentLoaded`: nessa hora, todos os scripts `defer` já rodaram e `window.ZarticLegacyMount` existe.
- **Função de montagem do legado** (a "função de montagem" do ADR-013 §2.3): `window.ZarticLegacyMount(contêiner, { onPage }) → desmontar`.
  - Recusa uma segunda montagem ao mesmo tempo.
  - Ignora uma carga que termina depois da desmontagem (StrictMode).
  - O `onPage` informa a página atual para o menu e a trilha do shell.
- **Logout sem confirmação do servidor.** Em falha de rede, `5xx` ou `403` com o cookie CSRF presente, o logout ainda vai para o login, mas por `/login?saida=erro&id=<requestId>`.
  - O `403` com o cookie presente é corrida com a renovação de outra aba (`SPEC.md` §8.2): a sessão continua.
  - O login mostra "Não foi possível confirmar a saída no servidor…", com o código, oferece "Tentar sair novamente" e não volta sozinho para o app.
  - `401`, ou `403` sem o cookie (outra aba já saiu), vão para `/login` direto.
  - O `id` só é aceito no formato do `X-Request-Id`.
- **Mensagem própria do 429** nas telas de entrada, tanto no limite por IP quanto na conta bloqueada: "Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.", com o código em "Detalhes".
- **Convite sem token válido no fragmento** (ausente, ou fora de 20 a 200 caracteres): a tela orienta a abrir o link completo ou a pedir outro convite, sem chamar a API. O fragmento sai da barra do mesmo jeito.
- **`/<módulo>`** redireciona para `/#/<módulo>` até a F04 de cada módulo. Outros caminhos vão para `/`.
- **`/login` confere a sessão com `retry: false`.** Um 401 mostra o formulário; outro erro mostra o formulário e o aviso.
- **O shell continua de pé** se uma nova consulta do `/me` falhar depois de carregado. Se a sessão tiver acabado, o cliente já navega para o login.
- **Shell.** Usa a mesma marcação e as mesmas classes do shell legado. Saíram o selo "BASE PRIVADA/DADOS FICTÍCIOS" e o "Site privado" do rodapé do menu, que eram da hospedagem antiga. Os dados de demonstração e os ramos `mode==='demo'`, agora mortos, ficam até a F04 de cada módulo (ADR-013 §2.13). Desta vez saíram só o seletor e a preferência guardada.
- **E2E:**
  - o front roda em `:3100`, e não na `:3000`: ela estava ocupada por outro projeto, e uma porta própria evita disputar com o desenvolvimento. A API fica em `:3333`, e nenhum servidor que já esteja de pé é reaproveitado;
  - o access dura 60 s, e os segredos são fixos, só de teste;
  - cada teste usa o próprio `X-Forwarded-For`, porque o limite das rotas de credencial é por IP;
  - o vencimento do access é simulado apagando o cookie, como o navegador faz quando acaba o `Max-Age`;
  - o convite vencido é preparado com um `UPDATE` parametrizado no banco descartável;
  - o seed recusa um banco que já tenha organização. O ambiente da API fixa `COOKIE_SECURE` e `TRUST_PROXY` e descarta um `REDIS_URL` herdado do terminal.
- **Dependências** (ADR-013 §2.1):
  - `react-router` 8.5 e `@tanstack/react-query` 5.108;
  - em dev, `@testing-library/react` 16, `jsdom` 31.2, `@playwright/test` 1.66 e `@testing-library/dom` 10. Este último não está na tabela do ADR, mas é *peer* obrigatório do `@testing-library/react` 16;
  - licenças: MIT. A exceção é o Playwright, Apache-2.0;
  - o React subiu para 19.3.1, o mínimo do `react-router` 8.5;
  - o `jsdom` ficou na 31.2: a 31.3 tinha menos de um dia, e preferi não abrir exceção à idade mínima de publicação;
  - o `@axe-core/playwright` fica para a F07.
- **Especificação:** nenhum requisito, regra ou contrato mudou, por isso não há fragmento em `docs/changelog/unreleased/`.

4. Checklist do `AGENTS.md` §6

Build e qualidade
- ✅ `pnpm --filter @zartic360/api typecheck` sem erros.
- ✅ `pnpm --filter @zartic360/api lint` sem erros.
- ✅ `pnpm --filter @zartic360/api test`: 71 arquivos, 808 testes, 12 pulados. A API não mudou.
- ✅ Sem `console.log`, `any` ou `TODO` no código novo. Há um `eslint-disable` com motivo (`next.ts`, a regra que recusa caracteres de controle). Front: `typecheck`, `lint`, `test`, `build`, `bundle:check` e `audit --prod` limpos.

Segurança
- N/A `config.access`: nenhuma rota de API nova ou alterada.
- N/A `organization_id`: nenhuma consulta nova.
- ✅ Nenhum segredo em resposta, log, auditoria, URL ou teste:
  - o token do convite fica só em memória e sai da barra;
  - o `?id=` do logout é um id de correlação, conferido pelo formato;
  - os segredos do E2E são fixos e só de teste, os dados são fictícios (`*.invalid`), e o `e2e/.seed.json` está fora do git.
- N/A Zod na API: nenhuma entrada nova. No front há limites: e-mail 254, senha 128, token de 20 a 200, `next` até 2048, `id` no formato do `X-Request-Id`.

Banco
- N/A migration, nomes e transações: o banco não mudou.

Contratos e documentação
- N/A schemas de resposta: a API não mudou.
- ✅ Especificação: nenhum requisito, regra ou contrato mudou, então não há fragmento. O comportamento novo segue o ADR-013 §2.3–§2.6 e o `SPEC.md` §8.2.
- ✅ ADR: nenhum ADR alterado e nenhuma decisão arquitetural nova.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova na API. As do E2E (`E2E_DATABASE_URL`, `E2E_BROWSER_CHANNEL`) estão no `apps/web/README.md`.

Operação
- N/A auditoria: o front não audita. Login, logout e aceite já são auditados pela API.
- N/A logs e métricas: nenhuma integração externa nova.
- N/A cache: nenhum cache de servidor novo. O React Query usa os padrões do ADR-013 §2.5.

5. Pendências e riscos

- **Telas legadas ainda chamam rotas antigas** (`/api/internal/data`, `/api/internal/admin/users`…) e mostram "Recurso não encontrado." até a F04 de cada módulo. Saíram o "Recurso não encontrado." do acesso (`/api/internal/access`) e o link do ChatGPT.
- **Avisos que mostram só a `message`** até a F04 de cada módulo:
  - Visão geral, Clientes, Atendimentos, Relatórios mensais e Integrações (`internal.js`): o aviso no topo da tela, os toasts e o modal da sincronização Auvo;
  - Administração (`admin.js`): a tela de erro e os toasts;
  - Processos e prazos (`processes.js`): a tela de erro e os toasts;
  - Recrutamento (`recruitment.js` e `recruitment-questionnaires.js`): a tela de erro e o painel de questionários;
  - Artigos 360 (`internal.js`): o erro é silencioso, e a lista fica vazia.
- **E2E fora da CI:** precisa de um PostgreSQL de serviço no job. Adicionar serviço de infraestrutura à CI é decisão do mantenedor (`AGENTS.md` §7). A captura do token do convite no `main.tsx` só é coberta pelo E2E (nota 4 da revisão).
- **Orçamento do vendor:** 90,6 de 100 KiB. O React Router e o React Query somaram cerca de 31 KiB, e sobram 9,4 KiB para as bibliotecas da F04.
- **Restos do legado** (nota 7 da revisão):
  - textos do modelo de acesso da hospedagem antiga no `admin.js` ("Conta vinculada no primeiro acesso", "O acesso ao site privado continua necessário.");
  - o código morto de demonstração;
  - o CSS sem uso (`.data-switch`, `.demo-badge`).
  - Saem na F04 de cada módulo.
- **Fonte da marca no celular:** o `.mobile-wordmark` usa `Manrope` sem fonte de reserva, e sem o Google Fonts cai numa serifada. O CSS já era assim; fica no item de fontes da F05.
- **Caminho de volta do `forward_auth`:** coberto no `/login` (componente e E2E), mas sem o Caddy real. Fica para o ensaio (F07).
- **Notas da revisão da correção** (nenhuma bloqueia):
  - `hasCsrfCookie()` usa `!== null`, e o refresh trata o cookie vazio como ausente. Só diferem num cookie CSRF vazio, que a API nunca grava, e aí o logout mostra o aviso de saída não confirmada (o lado seguro). Trocar para `Boolean(...)` mexe no logout e pediria outra revisão: fica para uma próxima mudança no cliente;
  - a checagem de banco vazio do E2E roda depois das migrations: com `E2E_DATABASE_URL` errada, as migrations da branch rodam naquele banco e só o seed para. Para barrar antes, a checagem teria de ir para o comando do `webServer`;
  - outras variáveis da API exportadas no terminal (`CORS_ORIGINS`, `RATE_LIMIT_MAX_PER_MINUTE`, prazos de convite e sessão) ainda chegam ao E2E. Podem deixá-lo instável, sem risco de segurança.
- **Painel:** os itens herdados da F03 em `docs/TAREFAS-RESTANTES.md` mudam depois do merge.
