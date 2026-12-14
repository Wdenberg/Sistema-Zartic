# Revisão independente: branch `feat/web-login-shell` (F03)

**Commit revisado:** HEAD `0a406bd` (`0a406bd4143d5c9f29504c520587f4898bd726c3`). Intervalo `origin/Developer..HEAD`, com os commits `70a178a` (dependências), `41b97b4` (funcionalidade), `0cbf2aa` (E2E) e `0a406bd` (documentação), sobre a base `4eafccd` (merge do PR #17). Diff `git diff origin/Developer...HEAD`: 49 arquivos, +2579 −248. Tarefa: `docs/prompts/frontend/F03-login-convite-e-autorizacao-na-ui.md`. Revisão feita por uma sessão nova do agente, sem o histórico da sessão que escreveu o código (`DEVELOPER.md` §7.3).

**Resultado:** nenhum defeito de gravidade alta ou média. A branch entrega o que o prompt da F03 pede: `/login`, `/convite`, bootstrap pelo `/me`, `next` seguro, logout, shell em React com o legado na área de conteúdo, ponte `window.ZarticSession`, avisos com o `requestId` em "Detalhes" e a saída do ChatGPT e do seletor de demonstração. A API, o deploy, a CI, o cliente da F02 e a especificação não mudam. Ficam dois achados de gravidade baixa:
1. o logout trata qualquer `403` como sessão encerrada, inclusive com o cookie CSRF presente, caso em que o `SPEC.md` §8.2 diz que a sessão continua, e o `/login` devolve o usuário ao app;
2. o teste de StrictMode do legado passa sem a guarda que diz provar.

O E2E não foi rodado nesta revisão (Docker Desktop parado). Há também sete notas.

**Comandos rodados**

| Comando | Resultado |
|---|---|
| `pnpm --filter web typecheck` | ok (inclui `playwright.config.ts` e `e2e/`, via `tsconfig.node.json`) |
| `node node_modules/eslint/bin/eslint.js .` (em `apps/web`) | ok, sem saída |
| `pnpm --filter web test` | ok: Vitest com 13 arquivos e 139 testes; `node --test` com 10 de 10, incluindo o novo `tests/legacy-session.mjs` |
| `pnpm --filter web build` | ok. O `dist/index.html` tem o módulo do app no `<head>` e os 11 scripts legados com `defer` depois, na ordem; o `#app` saiu |
| `pnpm --filter web bundle:check` | ok: vendor 90,6 KiB, carga inicial 98,6 KiB (limites 100 e 150). Legado ainda carregado: 60,8 KiB |
| `pnpm --filter web audit --prod --audit-level moderate` | ok: nenhuma vulnerabilidade |
| `pnpm --filter @zartic360/api typecheck` | ok |
| `pnpm --filter @zartic360/api lint` | ok |
| `git diff --stat origin/Developer...HEAD -- apps/api deploy .github apps/web/src/api docs SPEC.md AGENTS.md` | vazio: API, deploy, CI, cliente da F02 e especificação não mudam |
| Lockfile, importador `apps/api` | só o qualificador de peer `(supports-color@10.2.2)` em 6 entradas; nenhuma versão muda |
| Licenças das dependências novas e transitivas (`package.json` de cada uma) | MIT, salvo `@playwright/test`, `playwright`, `playwright-core` e `aria-query` (Apache-2.0), `tough-cookie` (BSD-3-Clause) e `entities` (BSD-2-Clause). Em produção entram só `react-router` (com `cookie-es` e `@remix-run/route-pattern`) e `@tanstack/react-query`, todas MIT |
| Mutação M1: em `LegacyHost.tsx`, gravar a sessão na ponte depois da montagem do legado | 1 teste falha (`Shell.test.tsx`, "menu por escopo… a sessão vai para a ponte antes da montagem") |
| Mutação M2: em `LoginPage.tsx:28`, `enabled: true` | 1 teste falha ("saída não confirmada") |
| Mutação M3: em `invite-token.ts:20`, sem o `replaceState` | 4 testes falham |
| Mutação M4: em `main.tsx:16`, sem `captureInviteToken` | Vitest continua verde (139 de 139). Só o E2E cobre (nota 4) |
| Mutação M5: em `internal.js:161`, sem `if(mounted!==id)return;` | `tests/legacy-session.mjs` continua verde (achado 2) |
| Experimento E1 (Node, fora do repositório): `logout()` com `zartic_csrf` presente e resposta `403 CSRF_INVALID` | chama `navigate('/login')`, sem `?saida=erro` (achado 1) |
| Experimento E2 (Node, fora do repositório): montar, desmontar e montar o legado em `#/recruitment`, contando as chamadas à ponte | HEAD: uma `GET /api/recruitment/`. Com a mutação M5: duas (achado 2) |
| E2E (`playwright test`) | **não rodado**: o Docker Desktop não estava em execução (ver "Fora da revisão") |

Todas as mutações foram desfeitas com `git checkout -- <arquivo>`, e `git status` ficou limpo depois de cada uma.

## Achados

### 1. Baixa: o logout trata `403` com o cookie CSRF presente como sessão encerrada, e o `/login` devolve o usuário ao app

- **Onde:**
  - `apps/web/src/auth/logout.ts:24`: `if (!isApiError(error) || (error.status !== 401 && error.status !== 403)) target = logoutFailedUrl(error);`;
  - efeito em `apps/web/src/auth/LoginPage.tsx:28` e `:35-37`: sem `?saida=erro`, o `/login` consulta o `/me` e segue para o `next`;
  - teste: `apps/web/src/auth/logout.test.ts:27-34` só exercita o `403` sem cookie.
- **Defeito:**
  - O `SPEC.md` §8.2 (l. 241) e o próprio cliente (`session-fetch.ts:125`) tratam `403 CSRF_INVALID` com o cookie presente como sessão viva: outra aba renovou e trocou o cookie. Só sem o cookie o `403` quer dizer "outra aba já saiu".
  - O logout não faz essa distinção. Nesse `403`, a API recusou o pedido no guard (`publicRoute({ csrf: true })`) antes de revogar qualquer coisa. O `logout()` navega para `/login` como se a sessão tivesse acabado, e o `/login`, com a sessão válida, volta para `/`.
- **Cenário:**
  1. Duas abas abertas. A aba B renova a sessão, e a renovação emite um token CSRF novo (`auth.routes.ts:24`, a cada resposta de sessão).
  2. Na aba A, o usuário clica "Sair" no instante em que a resposta da renovação chega: o `X-CSRF-Token` leva o valor lido antes, e o cookie enviado já é o novo. A API responde `403 CSRF_INVALID`.
  3. O `logout()` navega para `/login`, sem `?saida=erro`. O `/login` vê a sessão válida e segue para `/`.
  4. O usuário vê o app de novo. Num computador compartilhado, quem clicou "Sair" e saiu da frente deixa a sessão aberta.
  - A janela é estreita (entre a leitura do cookie e o envio), por isso a gravidade é baixa. O experimento E1 confirma o caminho do código.
- **Correção sugerida:**
  - tratar o `403` como "sessão já encerrada" só sem o cookie CSRF, como o `session-fetch.ts:125` faz no refresh. Com o cookie presente, seguir para `/login?saida=erro&id=…`;
  - para isso, expor no `client.ts` uma função da instância do navegador que diga se há cookie CSRF (ela já lê o cookie do ambiente);
  - teste em `logout.test.ts`: com `document.cookie = 'zartic_csrf=…'` e `403 CSRF_INVALID`, esperar `?saida=erro`;
  - se o ADR-018 (proposto) for aceito, o logout sem cookie de refresh passa a responder `204`, e o `403` fica só para esse caso.

### 2. Baixa: o teste de StrictMode do legado passa sem a guarda que diz provar

- **Onde:** `apps/web/tests/legacy-session.mjs:57-62`. A guarda fica em `apps/web/public/legacy/internal.js:161` (`if(mounted!==id)return;`).
- **Defeito:**
  - O teste diz que, ao montar, desmontar e montar de novo, "só a segunda montagem desenha". Sem a guarda, o resultado é o mesmo: o `shell()` desenha sempre no contêiner atual (`host`), que já é o da segunda montagem. A mutação M5 deixa o teste verde.
  - O que a guarda evita de fato: a carga da primeira montagem, já desmontada, continuar e chamar o `shell()` e o `load()` do módulo da tela.
  - O `recruitment.load()` não tem trava de carga em andamento (`recruitment.js`, ao contrário de `processes.js` e `admin.js`). Sem a guarda, a tela de Recrutamento faz duas `GET /api/recruitment/` no StrictMode (experimento E2).
- **Cenário:**
  1. Uma refatoração da montagem apaga ou move a guarda. A suíte continua verde.
  2. Em desenvolvimento, cada abertura de Recrutamento faz requisições duplicadas.
  3. Em produção não há StrictMode, mas uma desmontagem com a carga em andamento teria o mesmo efeito. Hoje o shell só desmonta na navegação completa, então isso não acontece.
- **Correção sugerida:** no teste de StrictMode, abrir em `#/recruitment` (sessão com `recruitment:view`) e conferir uma única `GET /api/recruitment/`. O experimento E2 mostra que dá para fazer isso com o mesmo carregador do teste, trocando o `location.hash` e a resposta da ponte.

## Notas

### 3. A decisão de mandar `/login?saida=erro&id=<requestId>` quando o logout falha por rede ou 5xx é adequada

- **O que faz:** sem a confirmação do servidor, o `/login` não consulta o `/me` (`LoginPage.tsx:28`), mostra que a sessão pode continuar aberta, com o código em "Detalhes", e oferece "Tentar sair novamente". Sem isso, o `/login` veria a sessão ainda válida e devolveria o usuário ao app, e ele acharia que saiu.
- **URL:** o `requestId` é um UUID aleatório de correlação, nem dado pessoal nem segredo (`AGENTS.md` §2.1). Ele é conferido pelo formato do `X-Request-Id` na escrita e na leitura (`logout.ts:8`, `:32` e `:40`) e desenhado como texto pelo JSX. Fica no histórico do navegador e no log de acesso do proxy, como qualquer URL.
- **Efeitos menores, sem defeito:**
  - um link forjado `/login?saida=erro` só mostra o aviso e desliga o "seguir direto" daquela visita;
  - se o usuário entrar de novo pelo formulário em vez de tentar sair, a sessão antiga continua até vencer. O aviso diz isso.
- Com o achado 1 corrigido, o `403` com cookie também cai aqui.

### 4. A captura do token do convite no `main.tsx` só tem cobertura no E2E

- A mutação M4 (sem `captureInviteToken` no `main.tsx`) deixa o Vitest verde. O `invite-token.test.ts` cobre a função, mas não a chamada nem a ordem em relação ao router e aos legados.
- Quem cobre é o E2E ("convite vencido: o token sai da barra", `toHaveURL('/convite')`). Ele não roda na CI até a F07 e não rodou nesta revisão.
- Conferi a ordem pelo código:
  - os imports do `main.tsx` não leem a URL ao carregar (o `client.ts` lê só `location.origin`);
  - os legados (`defer`) rodam depois do módulo;
  - o React só monta no `DOMContentLoaded`.
- Sugestão, sem urgência: levar o cenário do token para o job `e2e` da F07 entre os obrigatórios.

### 5. E2E: a proteção contra o banco de desenvolvimento depende de configuração

- **O que protege:**
  - sem `E2E_DATABASE_URL`, o config falha com uma mensagem clara (`e2e/env.ts:21-30`);
  - `reuseExistingServer: false` impede usar uma API ou um Vite já de pé (`playwright.config.ts:30` e `:36`);
  - os CLIs rodam sem `--env-file`, então o `apps/api/.env` não é lido;
  - os segredos são fixos e só de teste, os dados são fictícios (`*.invalid`), e `e2e/.seed.json` está no `.gitignore`.
- **Limites, sem defeito confirmado:**
  - nada confere que o banco está vazio. Com `E2E_DATABASE_URL` apontando por engano para o banco de desenvolvimento, as migrations rodam e o seed cria a "Organização E2E" com quatro usuários nele. Uma checagem de que `organizations` está vazia, antes do `owner:create`, custaria poucas linhas;
  - o Playwright repassa o `process.env` do terminal à API (`webServer.env` se soma ao ambiente). Um `REDIS_URL`, `COOKIE_SECURE` ou `TRUST_PROXY` exportado no terminal mudaria o ambiente do E2E. O `apiEnv()` poderia fixar também essas variáveis.
- O cenário de renovação simula o vencimento apagando o cookie `zartic_at` e recarregando a página. Isso exercita a renovação no bootstrap, não numa chamada no meio do uso, e evita `sleep`, como o `AGENTS.md` §5 pede.

### 6. Dependências

- `react-router` 8, `@tanstack/react-query` 5, `jsdom`, `@testing-library/react` e `@playwright/test` estão na tabela do ADR-013 §2.1.
- `@testing-library/dom` não está na tabela, mas é dependência *peer* obrigatória do `@testing-library/react` 16. Vale citar isso na justificativa do PR (`AGENTS.md` §2.4).
- `react` e `react-dom` sobem de 19.2.6 para 19.3.1, o mínimo do `react-router` 8.5, como diz o commit. É a versão das medições do ADR-013 §6.
- O `pnpm-workspace.yaml` não muda: nenhuma exceção nova à idade mínima de publicação. A única exceção, do `ioredis`, é anterior à branch. O `jsdom` ficou na 31.2 por causa da idade mínima (commit `70a178a`).
- O `@axe-core/playwright` não entra. Ele é da F07.

### 7. Restos do legado que a F04 de cada módulo leva

- **`admin.js`:**
  - l. 22: "Conta vinculada no primeiro acesso" e "Aguardando primeiro acesso com o e-mail cadastrado";
  - l. 37: "O acesso ao site privado continua necessário.".
  - São textos do modelo de acesso da hospedagem Sites (site privado compartilhado), que a branch tirou da l. 29 mas não destas. Não falam em ChatGPT, então o critério do prompt ("nenhum texto ou link do ChatGPT") está atendido.
- **`internal.js`:**
  - os dados fictícios e os ramos `mode==='demo'` ficaram como código morto, porque o `mode` agora é sempre `'real'`. O ADR-013 §2.13 manda tirá-los com as telas, na F04;
  - o `route()` (l. 153) ainda chama `admin.load()` quando `!currentAccess`, o que não acontece com o legado montado.
- **Ação `data-admin="demo"`:** continua tratada no `admin.js` (l. 37), sem botão que a dispare.

### 8. Em desenvolvimento, o StrictMode faz duas `GET /api/internal/data` ao abrir o shell

- O `loadReal()` roda antes da guarda da l. 161 nas duas montagens (experimento E2, nos dois casos).
- É o comportamento esperado do StrictMode, só em dev. Fica registrado para quem comparar o tráfego do dev com o da produção.

### 9. Acompanhamento e relatório de entrega

- O `docs/TAREFAS-RESTANTES.md` ainda mostra a F03 como ⏳ e os dois itens da seção "F03 — Front" abertos. Pelo fluxo do repositório, o status muda depois do merge.
- O prompt pede que o relatório de entrega liste as telas legadas que continuam mostrando só a `message` até a F04 delas. O relatório do autor não está no repositório e não foi conferido. O `apps/web/README.md` diz isso de forma geral.

## Conferido sem achado

- **`safeNext`** (`src/auth/next.ts`):
  - **Barreiras:** são duas, independentes:
    - a expressão regular exige uma única `/` no início e recusa `\`, espaço e caracteres de controle;
    - depois, a origem do `URL` normalizado precisa ser a fictícia.
  - **Variantes conferidas:**
    - `//host`, `///host`, `/\host`, `\\host` e `/<tab>/host`;
    - `/%2F%2Fhost` e `javascript:`;
    - `/questionarios/../api`, `/questionarios/%2e%2e/…` e `/customers/..//host`: o caminho normalizado vira `//host`, e o primeiro segmento vazio não é módulo;
    - `/login` e `/convite`;
    - entrada acima de 2048 caracteres.
  - **Resultado:** todas viram `/`.
  - Só passam `/` com a rota legada no fragmento, `/<módulo>` com sub-rotas e query, e `/questionarios/…` com query, sem fragmento (ADR-013 §2.6).
  - O redirecionamento do `forward_auth` usa `{http.request.uri_escaped}` (`deploy/Caddyfile:102`), e o formato bate com o `safeNext`.
- **Token do convite:**
  - lido só em `/convite` e tirado da barra com `replaceState`, preservando a query e o `history.state`;
  - guardado só em memória e conferido com os limites do corpo da API (20–200, `auth.schemas.ts:22`);
  - vai só no corpo do `POST /api/auth/invitations/accept`, que é rota do fluxo de autenticação, sem renovação. O `loginRedirectUrl` não leva fragmento a partir de `/convite`.
  - Os legados não leem `location` ao carregar (o único uso fora da montagem, em `processes.js:18`, fica dentro de uma função da tela de processos).
- **Bootstrap** (`SessionGate.tsx`):
  - consulta `['auth', 'me']`, com as novas tentativas do ADR-013 §2.5;
  - no `401`, mostra só "Sua sessão terminou" com um link. Quem navega é o `onSessionEnded` do `client.ts`;
  - no `403` e no `5xx`, mostra o aviso com o código e "Tentar novamente", sem sair;
  - nenhum outro `location.replace` no `src/`, fora do `client.ts` e do `replaceLocation` das telas de entrada.
- **`/login`:**
  - rótulos, `autocomplete="username"`/`"current-password"` e nada guardado em JS;
  - o botão fica desabilitado no envio e depois do sucesso;
  - mostra a mensagem da API (RN-09) e uma mensagem própria no `429`, com o `requestId`;
  - com sessão válida, segue para o `next` sem pedir senha, inclusive renovando o access pelo `/me`;
  - depois do login, faz navegação completa para o `next`. Não há laço, porque `/login` nunca é destino do `safeNext`.
- **`/convite`:**
  - a política do RNF-02 aparece antes do envio e está ligada ao campo por `aria-describedby`;
  - confere tamanho e confirmação antes de enviar;
  - mostra a mensagem da API para convite inválido ou vencido (`auth.service.ts:63`, "Peça um novo convite ao administrador.") e entra com navegação completa para `/`.
- **Logout:**
  - `204` e `401`/`403` sem cookie vão para `/login`, e rede ou `5xx` para `/login?saida=erro` (nota 3). A exceção é o achado 1.
  - O logout é público com CSRF e revoga pelo cookie de refresh (`auth.routes.ts:78-95`, `auth.service.ts:180`), então funciona com o access vencido.
- **Nada afrouxa a sessão:**
  - `src/api/` não muda, a API não muda, e nenhuma tela chama `fetch` direto;
  - CSRF, Origin, cookies e o cliente da F02 ficam como estavam.
- **Shell e legado:**
  - menu por `<módulo>:view`, ações legadas por `<módulo>:edit`;
  - a sessão vai para a ponte antes da montagem (teste e mutação M1);
  - a ponte está congelada e não é gravável;
  - a desmontagem tira o `hashchange` e o observer e limpa o contêiner;
  - o `can()` lê só `window.ZarticSession`. O `access` da resposta de `api('data')` é ignorado, e nenhum caminho lê `permissions` ou `isOwner` do acesso antigo: o `isOwner` vem do `role` do `/me`;
  - o `shell()` fora da montagem não desenha nada;
  - nenhum código legado procura `#app`, `#main`, `#sidebar` ou `#scrim`;
  - o `applyPermissions` só olha `a[href^="#/"]`, e os links do menu em React são `/#/…`;
  - ordem de execução: o módulo vem no `<head>`, os legados com `defer` na ordem, e o React monta no `DOMContentLoaded`, quando `window.ZarticLegacyMount` já existe. Sem ela, aparece o aviso em PT-BR (testado).
- **Rotas:**
  - `/<módulo>/*` vai para `/#/<módulo>`;
  - o fragmento só é lido como rota em `/` (`SessionGate` só em `/`, `loginRedirectUrl` só leva o fragmento de `/`);
  - a lista bate com o Caddyfile (teste `caddy-routes`, verde).
- **ChatGPT e demonstração:** nenhum `chatgpt`, `signin-with`, `zartic360-data-mode`, `setMode` ou `switches` em `public/legacy/` e no `index.html` (`tests/legacy-session.mjs` confere).
- **Avisos** (`ErrorNotice.tsx`):
  - mostram a `message` e, em "Detalhes", o `requestId`;
  - nunca o código, os `details`, o header quando o envelope tem id, o status, a stack ou a mensagem de um erro de programação;
  - `NETWORK_ERROR` mostra o id enviado;
  - o `403` não encerra a sessão;
  - o `ErrorBoundary` mostra a mensagem em PT-BR, sem detalhe.
- **Proibições do diff:** nenhum `console.*`, `any`, `TODO` ou `@ts-expect-error` no código novo. Há um `eslint-disable` com motivo, em `next.ts:11`. Nenhum `innerHTML` ou `dangerouslySetInnerHTML` no código React. O único global novo é `window.ZarticLegacyMount`, uma das pontes do ADR-013 §2.3.
- **Documentação:** o `apps/web/README.md` e o `DEVELOPER.md` (§1, portas; §3, front; §6 e §6.3) descrevem o mesmo comportamento do código e os mesmos passos do E2E. O texto que mandava aceitar o convite pelo `/docs` saiu, junto com o `CORS_ORIGINS` provisório.
- **Especificação:** nenhum requisito, regra ou contrato da API mudou. O comportamento novo do front segue o ADR-013 §2.3–§2.6 e o `SPEC.md` §8.2, então não cabe fragmento de changelog. O `?saida=erro` é detalhe de tela, documentado no README e no `logout.ts`.

## Qualidade dos testes

- **O que o prompt pede está coberto:**
  - componente: o aviso mostra a `message` e o `requestId` de um `ApiError`, e o `NETWORK_ERROR` mostra o id enviado (`ErrorNotice.test.tsx`);
  - E2E: login ok e erro, convite vencido, renovação, menu oculto sem escopo e logout, inclusive o da outra aba (`e2e/auth.spec.ts`).
- **Mutações que quebram a suíte:** M1, M2 e M3. Os testes de `safeNext` cobrem cada variante de *open redirect*. Como as duas barreiras são independentes, tirar uma delas sozinha não quebra os testes; isso é defesa em profundidade, não lacuna.
- **Lacunas:**
  - o `403` com o cookie presente no logout (achado 1);
  - a guarda de remontagem do legado (achado 2);
  - a chamada de `captureInviteToken` no `main.tsx`, só no E2E (nota 4);
  - os testes de componente rodam sem `StrictMode`, então o duplo efeito de dev só é exercitado pelo teste do legado.

## Checklist do AGENTS.md §6

**Build e qualidade**
- ✅ typecheck do front e da API sem erros.
- ✅ lint do front e da API sem erros.
- ✅ Testes do front verdes (Vitest 139 de 139; `node --test` 10 de 10). A suíte da API não foi rodada: a API não mudou, e no lockfile dela só mudou o qualificador de peer.
- ✅ Sem `console.log`, `any` ou `TODO` no código novo. O `tests/legacy-session.mjs` termina com um `console.log` de resumo, como os outros testes legados (fora do lint).

**Segurança**
- N/A `config.access`: nenhuma rota de API nova ou alterada.
- N/A `organization_id`: nenhuma consulta nova.
- ✅ Nenhum segredo em resposta, log, auditoria, URL ou teste:
  - o token do convite fica só em memória e sai da barra;
  - o `?id=` do logout é um id de correlação (nota 3);
  - os segredos do E2E são fixos e só de teste, e o `.seed.json` está fora do git.
- N/A Zod na API: nenhuma entrada nova. No front há limites de tamanho: e-mail 254, senha 128, token 20–200, `next` até 2048, `id` no formato do `X-Request-Id`.

**Banco**
- N/A migration, nomes e transações: o banco não mudou.

**Contratos e documentação**
- N/A schemas de resposta: a API não mudou.
- ✅ Especificação: nenhum requisito, regra ou contrato mudou, então não cabe fragmento. Ressalva: o achado 1 diverge do `SPEC.md` §8.2 no `403` com cookie.
- ✅ ADR: nenhum ADR alterado e nenhuma decisão arquitetural nova. As dependências seguem o ADR-013 §2.1 (nota 6).
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova na API. As do E2E (`E2E_DATABASE_URL`, `E2E_BROWSER_CHANNEL`) estão no `apps/web/README.md`.

**Operação**
- N/A auditoria: o front não audita, e login, logout e aceite já são auditados pela API.
- N/A logs e métricas: nenhuma integração externa nova.
- N/A cache: nenhum cache de servidor novo. O React Query usa os padrões do ADR-013 §2.5.

## Fora da revisão

- **E2E (Playwright):** não rodado. O Docker Desktop não estava em execução e, por instrução do coordenador, não foi iniciado. A revisão dos cenários foi só por leitura de `e2e/` e `playwright.config.ts`.
- **Navegadores reais:**
  - a ordem entre o módulo e os `defer` fora do Chromium;
  - o comportamento do menu e do legado no celular;
  - se o histórico global do navegador guarda a URL com o fragmento do convite antes do `replaceState`. Isso é próprio do desenho do ADR-003, não desta branch.
- **Execução completa:** a suíte da API e a CI no GitHub.
- **Legado contra a API nova:** se as telas legadas funcionam com as rotas atuais, como na revisão anterior.
- **Relatório de entrega do autor:** a lista de telas legadas que mostram só a `message` (nota 9).

**Recomendação:** nenhum achado bloqueia o merge. Os dois achados cabem num commit pequeno nesta branch, com teste. O achado 1 mexe no logout (área sensível) e, pelo `DEVELOPER.md` §7.3, a correção dele deve ser conferida antes da aprovação humana.

## Seção do autor

Escrita pela sessão que fez a branch, depois da revisão (`DEVELOPER.md` §7.3).

**Achados**
- **1. Corrigido no `8c793a3`.**
  - O logout trata o `403` como "outra aba já saiu" só quando o cookie CSRF não existe.
  - Com o cookie presente, vai para `/login?saida=erro&id=…`.
  - O cliente ganhou `hasCsrfCookie()`, que lê o mesmo cookie do refresh e ignora o `csrfToken` em memória.
  - Testes: `logout.test.ts` (o `403` com o cookie presente) e `client.test.ts` (`hasCsrfCookie`). O teste novo do logout falha com a lógica anterior.
  - A correção mexe no logout. Por isso uma sessão nova revisou o commit: [relatório da correção](2026-12-14-feat-web-login-shell-correcao.md).
- **2. Corrigido no `8c793a3`.**
  - O teste de StrictMode abre Recrutamento e espera uma única `GET /api/recruitment/`.
  - Sem a guarda da carga (`if(mounted!==id)return;if(!location.hash…`), ele falha com duas chamadas. Conferi com uma mutação, depois desfeita.

**Notas**
- **3.** Mantida.
- **4.** Sem mudança. A chamada fica coberta pelo E2E, que entra na CI com a F07.
- **5.** Aplicada no `8c793a3`:
  - o seed recusa um banco que já tenha organização;
  - o ambiente da API fixa `COOKIE_SECURE` e `TRUST_PROXY`;
  - o config descarta um `REDIS_URL` herdado do terminal.
- **6.** O `@testing-library/dom` entra como *peer* obrigatório do `@testing-library/react` 16. Isso está citado no relatório de entrega e no PR.
- **7.** Fica para a F04 de cada módulo, como diz o ADR-013 §2.13. Está registrado nas pendências do relatório de entrega.
- **8.** Comportamento esperado do StrictMode, só em desenvolvimento.
- **9.** O relatório de entrega foi anexado ao prompt da F03, com a lista das telas legadas que mostram só a `message`.

**Commits depois do revisado (`0a406bd`)**
- `8c793a3` (correções): revisado por uma sessão nova, com o relatório acima.
- Os commits seguintes só acrescentam documentação (este relatório, o da correção e o relatório de entrega no prompt da F03). Não mudam código, por isso não pedem outra revisão.

**E2E:** seed e 8 cenários verdes no `8c793a3` (Chrome, banco descartável). Rodando de novo no mesmo banco, o seed para com "O banco do E2E já tem organização…".
