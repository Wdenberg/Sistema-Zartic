# Revisão independente: branch `fix/web-session-end`

**Commit revisado:** HEAD `0fc3bd2` (`0fc3bd214909960380558e689fcb0b6ea3abcf21`). Intervalo `origin/Developer..HEAD`, com os commits `b78292f`, `fa5f38c`, `91ca0fe` e `0fc3bd2`, sobre a base `0aae775` (merge do PR #14). Diff `git diff origin/Developer...HEAD`: 17 arquivos, +390 −50. Revisão feita por uma sessão nova do agente, sem o histórico da sessão que escreveu o código (`DEVELOPER.md` §7.3).

**Resultado:** nenhum defeito de correção ou de segurança no código. O achado 1 da revisão do PR #14 e os outros itens que a branch diz ter corrigido estão corrigidos, e os testes novos falham contra o código da base. Ficam dois achados de gravidade baixa: a instância do navegador em `client.ts` não tem teste, e a forma da errata do ADR-013 conflita com o `docs/ADR/README.md`. Há também duas notas.

**Comandos rodados**

| Comando | Resultado |
|---|---|
| `pnpm --filter web typecheck` | ok |
| `pnpm --filter web lint` | ok |
| `pnpm --filter web test` | ok: Vitest com 3 arquivos e 51 testes (43 no PR #14). `node --test` com 10 de 10, incluindo o novo `tests/legacy-bridge.mjs` |
| `pnpm --filter web build` | ok. O `dist/index.html` tem o módulo do app no `<head>` e os 11 scripts legados com `defer` depois, na ordem |
| `pnpm --filter web bundle:check` | ok: vendor 59,6 KiB, carga inicial 62,4 KiB |
| `pnpm --filter @zartic360/api typecheck` | ok |
| `pnpm --filter @zartic360/api lint` | ok |
| `git diff origin/Developer...HEAD -- apps/api deploy .github` | vazio: a API, o deploy e a CI não mudam |
| Testes da HEAD contra o código da base, numa cópia fora do repositório (`session-fetch.ts`, `client.ts`, `api-bridge.ts` e os 3 legados da `origin/Developer`) | Os 8 testes Vitest novos falham, e o `tests/legacy-bridge.mjs` também. Os outros passam. O `caddy-routes` falha só porque a cópia não tem `deploy/` |
| Mutações em `client.ts`: `'https:'` → `'https'` na l. 100, e a l. 108 apagada | A suíte de `src/api` continua verde, com 48 de 48 (ver achado 1) |
| Mutação em `session-fetch.ts:125`: encerrar em qualquer `CSRF_INVALID` | 1 teste falha, como esperado |
| Experimento em Node com a instância do navegador de `client.ts` (`window`, `document`, `location` e `fetch` falsos), em HTTP e em HTTPS | Em HTTPS, ignora um `zartic_csrf` plantado e lê `__Host-zartic_csrf`. Em HTTP, lê só `zartic_csrf`. Três chamadas que encerram a sessão geram um único `location.replace('/login?next=%2F%23%2Fcustomers')` |

## Achados

### 1. Baixa: a instância do navegador em `client.ts` não tem teste (leitura do cookie pelo protocolo e registro do redirecionamento)

- **Onde:** `apps/web/src/api/client.ts:100` (`readCsrfCookie(document.cookie, globalThis.location?.protocol === 'https:')`, linha alterada nesta branch) e `client.ts:108` (`onSessionEnded(redirectToLoginOnce(window.location))`).
- **Defeito:**
  - os testes cobrem `readCsrfCookie(header, secure)` e `redirectToLoginOnce(location)` isolados, mas nenhum teste passa pela instância que o navegador usa;
  - as duas mutações da tabela (protocolo sem os dois pontos e a l. 108 apagada) deixam a suíte inteira verde.
- **Cenário:**
  1. Uma refatoração troca `'https:'` por `'https'`, ou lê o protocolo de outro objeto. A suíte continua verde.
  2. Em produção (HTTPS), o cliente procura `zartic_csrf`, que lá não existe.
  3. Cada vencimento do access (15 min) encerra a sessão sem tentar o refresh.
  4. Depois de recarregar a página, a memória está vazia: todo POST, PUT, PATCH ou DELETE vai sem `X-CSRF-Token` e recebe `403 CSRF_INVALID`.
  5. Com a l. 108 apagada, o fim da sessão não leva ao login, e a tela fica presa no erro.
  6. O ramo HTTPS não roda em dev nem, provavelmente, no E2E da F07, que usa a API local em HTTP (a confirmar). O defeito só apareceria no ensaio ou em produção.
- **Correção sugerida:**
  - um teste que importa `client.ts` com `vi.stubGlobal` para `location`, `document`, `window` e `fetch`, e `vi.resetModules()` entre os casos, em HTTP e em HTTPS;
  - o teste confere o `X-CSRF-Token` de um POST, o refresh com o cookie do ambiente e um único `location.replace` no fim da sessão;
  - outra opção: extrair uma `browserClientDeps(location, document)` e testá-la.
  - O experimento da tabela mostra que dá para fazer isso em Node, sem navegador.

### 2. Baixa: a errata do ADR-013 reescreve o texto aceito, e o `docs/ADR/README.md` diz que ADR aceito é imutável

- **Onde:**
  - `docs/ADR/013-estrategia-frontend.md`:
    - l. 85 (§2.2, E1), l. 132, l. 134, l. 135 e l. 140 (§2.4, E2 e E3): o texto aceito foi trocado no lugar, com a marca *(errata En, §7)*;
    - l. 336–344 (§7);
    - l. 5 (status);
  - `docs/ADR/README.md:3` ("ADRs aceitos são imutáveis") e `:22` (o índice continua "Aceito").
- **Substância:** conferi o texto aceito (`654315b`) e os commits `3ab250a` e `40b2a6c`.
  - **E1:** preenche um detalhe que o ADR deixou para a F01 ("a F01 define o mecanismo"). É correção de texto.
  - **E3:**
    - o "`SESSION_REVOKED` → login" já estava no `SPEC.md` §8.3 no aceite;
    - "conforme o ambiente" é o texto do prompt da F02 (l. 15);
    - "sem cookie CSRF" complementa o E2.
    - É correção de texto.
  - **E2:** o caminho do OpenAPI é detalhe. Já a renovação em `401 UNAUTHENTICATED` muda o comportamento do cliente descrito na seção "Decisão": é um gatilho novo para o refresh.
    - A própria errata chama isso de "premissa errada". Isso não está entre as três categorias que o §7 admite (omissão, ambiguidade ou detalhe deixado para uma tarefa).
    - Não muda a decisão arquitetural: a renovação sem o usuário perceber (ADR-004) continua. Por isso, na minha leitura, não exige ADR novo.
    - A escolha do mantenedor que o E2 cita é anterior a esta branch e não pude conferir (a confirmar).
- **Forma:**
  - O §7 diz "a decisão não é reescrita", mas as linhas do §2.2 e do §2.4 foram reescritas. O texto aceito só existe no histórico do git.
  - O `docs/ADR/README.md` não prevê errata e continua dizendo que ADR aceito é imutável.
  - O índice não acompanha o novo status. As duas fontes se contradizem, e o `AGENTS.md` §7 manda parar e perguntar nesse caso.
- **Cenário:** um agente da F03 ou da F07 lê o `docs/ADR/README.md`, vê "imutáveis" e encontra o ADR-013 com o texto alterado. Sem regra escrita para errata, a próxima alteração "pequena" de um ADR aceito pode seguir o mesmo caminho, inclusive uma mudança de decisão.
- **Correção sugerida:** o mantenedor escolhe um dos caminhos:
  - **Aceitar a errata como prática:**
    - descrever o procedimento no `docs/ADR/README.md`: o que conta como errata, data e origem, e manter o texto aceito visível, por exemplo numa coluna "Texto aceito" na tabela do §7;
    - atualizar o status no índice;
    - decidir se "premissa factual errada" (E2) entra na lista do §7.
  - **Ou manter o §2 intacto:** desfazer as trocas no lugar e deixar as correções só no §7. O `SPEC.md` §8.2 já tem o comportamento e tem precedência sobre o ADR (`AGENTS.md`).

### 3. Nota: o nome do cookie lido depende do protocolo da página, e o nome gravado depende do `COOKIE_SECURE` da API

- **Onde:**
  - no front, `client.ts:100` e `session-fetch.ts:205-207`;
  - na API, `apps/api/src/infra/http/cookies.ts:9-12` e `apps/api/src/config/env.ts:132`.
- **Defeito:**
  - Antes da branch, o front aceitava os dois nomes. Agora o protocolo da página e o `COOKIE_SECURE` precisam combinar, e o desencontro não dá erro claro.
  - Nas configurações documentadas, eles combinam:
    - dev em HTTP usa `COOKIE_SECURE=false`, o padrão fora de produção;
    - produção exige `COOKIE_SECURE` e `PUBLIC_APP_URL` com `https` (`env.ts:136-140`);
    - o Caddy só serve HTTPS, inclusive no ensaio com `tls internal` (`deploy/Caddyfile:3`, `:27-28` e `:39-40`), e a porta 80 redireciona.
- **Cenário:**
  1. Um `.env` de dev tem `COOKIE_SECURE=true`, e o front abre em `http://localhost:3000`.
  2. A API grava `__Host-zartic_csrf`. O Chrome aceita cookie `Secure` vindo de `http://localhost` (a confirmar para o prefixo `__Host-` em cada navegador).
  3. O front procura só `zartic_csrf`. Os POSTs funcionam com o token da memória.
  4. No primeiro vencimento do access, o `refresh()` não acha o cookie e encerra a sessão: o usuário volta ao login a cada 15 min.
  5. Depois de um F5, todo POST recebe `403 CSRF_INVALID`.
  - O inverso dá os mesmos sintomas: HTTPS com `NODE_ENV` diferente de `production` e sem `COOKIE_SECURE`.
- **Correção sugerida:**
  - uma linha na tabela de problemas do `DEVELOPER.md`: "sessão cai a cada 15 min ou 403 `CSRF_INVALID` depois de recarregar → `COOKIE_SECURE` não combina com o protocolo da página";
  - opcional: em HTTP, aceitar também `__Host-zartic_csrf`. Um cookie `__Host-` não pode ser plantado por subdomínio irmão, então a proteção que a branch quer em HTTPS continua.

### 4. Nota: dois textos não acompanharam a mudança

- **ADR-013 §2.4, l. 135:**
  - a lista de quando o cliente emite `session:ended` parece completa, mas não inclui o `403 CSRF_INVALID` no refresh sem cookie, que esta branch acrescentou ao `SPEC.md` §8.2 (l. 241);
  - a restrição de origem (l. 234) também ficou de fora;
  - é o mesmo tipo de divergência da nota 6 da revisão do PR #14. O impacto é pequeno, porque o `SPEC.md` tem precedência.
  - Correção: remeter ao `SPEC.md` §8.2 como lista completa, se o mantenedor mantiver a errata (achado 2), em vez de enumerar os casos.
- **`apps/web/src/api/session-fetch.ts:38`:** o comentário de `readCsrfCookie` ainda diz "`__Host-zartic_csrf` ou `zartic_csrf`". O correto é "o do ambiente".

## Conferido sem achado

- **Fim da sessão, combinação por combinação:**
  - **Sem cookie CSRF, com ou sem token em memória:** `session:ended` sem chamar o refresh, e a chamada recebe o 401 original (`session-fetch.ts:106`). É o caso do achado 1 do PR #14, agora testado com a memória preenchida.
  - **Com cookie, refresh 200:** repete uma vez. Um `401 SESSION_REVOKED` na repetição encerra a sessão (l. 176). Outro 401 volta ao chamador, sem um segundo refresh.
  - **Refresh com `401 SESSION_REVOKED` ou `UNAUTHENTICATED`:** encerra. A API limpa os cookies nos dois casos (`auth.routes.ts:72`), então as chamadas seguintes não tentam o refresh de novo.
  - **Refresh com `403 CSRF_INVALID`:** só encerra sem o cookie (l. 125).
    - Na API, refresh e logout são públicos com `csrf: true`. O guard compara header e cookie, sem HMAC (`guard.plugin.ts:109`, `csrf.ts:23`).
    - Com o cookie presente, o 403 só acontece na corrida entre a leitura do cookie e o envio, enquanto outra aba renova. A janela é de milissegundos. A chamada atual mostra a mensagem de CSRF e a seguinte funciona, como o `SPEC.md` §8.2 descreve.
  - **Refresh com `409 refresh_race`:** repete a original.
  - **Refresh com 429, 5xx ou falha de rede:** não encerra a sessão.
  - **POST de negócio depois do logout em outra aba:** o guard autentica antes de checar o CSRF (`guard.plugin.ts:119-129`). O POST com o token velho da memória recebe `401 UNAUTHENTICATED`, e não 403, e o cliente encerra pelo ramo "sem cookie".
  - **"Sair" nessa aba:** o `POST /api/auth/logout` sem cookie recebe `403 CSRF_INVALID` (`guard.plugin.ts:109`), como diz o prompt da F03.
- **Outra origem:** o `sessionFetch` recusa antes de enviar e antes do ramo do fluxo de autenticação (l. 146). O `request()` só aceita `/api/…` (`client.ts:36`).
- **Cookie em HTTPS:** só `__Host-zartic_csrf`, que exige `Secure`, `Path=/` e nenhum `Domain`, e por isso não pode ser plantado por subdomínio irmão. Em HTTP, só `zartic_csrf`. Ver nota 3.
- **Redirecionamento:**
  - um único `replace` por página, e nenhum em `/login` e `/convite`, então não há laço;
  - o destino é sempre `/login` na mesma origem, com o `next` codificado. Não é open redirect;
  - quem valida o `next` é a F03 (ADR-013 §2.6).
- **Ponte:**
  - congelada, não gravável e não configurável;
  - instalada antes dos legados (módulo no `<head>`, legados com `defer` na ordem);
  - sem a ponte, os três `api()` rejeitam com a mensagem em PT-BR, e o `processes.js` e o `recruitment.js` a mostram na tela;
  - a proteção vale contra sobrescrita acidental. Um script hostil na mesma origem ainda lê o cookie CSRF e pode trocar o `window.fetch`, que o `client.ts:99` resolve a cada chamada. Isso cabe à CSP da F05.
- **Corpo:** GET e HEAD nunca levam corpo, `null` é "sem corpo", e `FormData` vai sem `Content-Type`.
- **`internal.js:74`:** lê `details.upstreamStatus`, como no `SPEC.md` §8.3 (`UPSTREAM_ERROR`) e no `ApiError.details`.
- **Documentos alinhados ao código:**
  - o `SPEC.md` §8.2, o item 4 do prompt da F03, o cenário de duas abas da F07 e o fragmento `docs/changelog/unreleased/fix-web-session-end.md` descrevem o mesmo comportamento do código;
  - o nome do fragmento confere com a branch, e o `SPEC.md` não teve a versão nem o changelog alterados;
  - o adiamento do achado 2 do PR #14 aparece igual no `docs/TAREFAS-RESTANTES.md` e na F03.
- **Revisão do PR #14:** os itens declarados como corrigidos estão corrigidos e testados (achados 1, 3 e 4, a variante do achado 1 e as notas 5, 7, 8 e 9). A nota 6 virou a errata E3. A nota 10 continua aberta, como o cabeçalho do relatório diz.
- **Dependências:** nenhuma nova. O `package.json` não mudou.

## Qualidade dos testes

- Os 8 testes Vitest novos e o `tests/legacy-bridge.mjs` falham contra o código da base. Eles cobrem:
  - logout em outra aba com a memória preenchida;
  - os dois lados do `403 CSRF_INVALID`;
  - `SESSION_REVOKED` na repetição;
  - requisição para outra origem;
  - o cookie lido conforme o protocolo;
  - corpo "falso" em GET;
  - ponte imutável;
  - redirecionamento único.
- Uma correção exagerada, que encerrasse a sessão em qualquer `CSRF_INVALID`, também quebra um teste.
- **Lacunas:**
  - a instância do navegador (`client.ts:100` e `:108`), no achado 1;
  - o teste "refresh com 429 ou 503" só exercita o 429. A lacuna é anterior à branch, e o código não trata os dois de forma diferente;
  - os testes legados de processos e questionários ainda não conferem o método, o caminho e o corpo passados à ponte. A lacuna vem da revisão do PR #14, e a branch não diz ter corrigido;
  - a ponte é testada num objeto comum, não no `window` real (a confirmar; a F07 roda os cenários de sessão em Chromium, Firefox e WebKit).

## Checklist do AGENTS.md §6

**Build e qualidade**
- ✅ typecheck do front e da API sem erros.
- ✅ lint do front e da API sem erros.
- ✅ Testes do front verdes. A suíte da API não foi rodada, porque a API não mudou.
- ✅ Nenhum `console.log` em código de produção, `any` ou `TODO` no diff.
  - O `tests/legacy-bridge.mjs` termina com um `console.log` de resumo, como os outros testes legados.
  - Os `@ts-expect-error` dos testes da ponte têm motivo.

**Segurança**
- N/A `config.access`: nenhuma rota nova ou alterada.
- N/A `organization_id`: nenhuma consulta.
- ✅ Nenhum segredo em resposta, log, auditoria, URL ou teste:
  - o cliente não registra nada;
  - o `next` só leva o fragmento das rotas do legado, nunca o token do convite;
  - os testes usam valores fictícios (`*.invalid`).
- N/A Zod: nenhuma entrada nova na API. No front, o cliente passou a recusar outra origem e corpo em GET/HEAD.

**Banco**
- N/A migration, nomes de constraints e transações: o banco não mudou.

**Contratos e documentação**
- N/A schemas de resposta: a API não mudou.
- ✅ Especificação: o `SPEC.md` §8.2 foi atualizado, com o fragmento `docs/changelog/unreleased/fix-web-session-end.md`.
- ✅ ADR: nenhuma decisão arquitetural mudou, então não há ADR novo. Ressalvas: a forma da errata (achado 2) e o §2.4 sem o `403 CSRF_INVALID` (nota 4).
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

**Operação**
- N/A auditoria: o front não audita, e a API não ganhou ação nova.
- N/A logs e métricas: nenhuma integração nova.
- N/A cache.

## Fora da revisão

- **Navegadores reais:**
  - `Object.defineProperty` no `window` de verdade;
  - a ordem entre `defer` e o módulo fora do Chrome;
  - se cada navegador aceita cookies `__Host-` em `http://localhost` (nota 3).
- **Execução completa:** a suíte completa da API e a CI no GitHub.
- **Afirmações que só conferi como registro:**
  - se o relatório do PR #14 é o texto original, que estava numa pasta temporária;
  - as decisões do mantenedor que os documentos registram: o adiamento do achado 2 e a escolha do E2. Conferi só que estão registradas de forma coerente.
- **Legado:** se as telas legadas funcionam contra a API nova.
- **Troca de usuário em outra aba** (logout e login com outra conta): a aba B passa a usar a sessão nova sem recarregar o estado do legado. O comportamento é anterior à branch, próprio de sessão por cookie, e o F07 não cobre.
- **Nota 10 da revisão do PR #14** (`refresh_race` repete na hora): continua aberta.

**Recomendação:** nenhum achado bloqueia o merge. O achado 1 e a nota 4 cabem num commit pequeno nesta branch. O achado 2 é decisão do mantenedor, antes da aprovação humana.

---

## Tratamento dos achados (pelo autor da branch, depois da revisão)

> Esta seção não é do revisor. Os commits abaixo vieram depois do commit revisado (`0fc3bd2`) e não passaram por nova revisão independente:
> - `0406761` só acrescenta teste e corrige um comentário;
> - `9e5550d`, `dad9336` e `0a1c705` são só documentação;
> - nenhum muda comportamento na área sensível (`DEVELOPER.md` §7.3, "Achados").

| Item | Tratamento |
|---|---|
| 1. Baixa: instância do navegador sem teste | Corrigido no `0406761`: `src/api/client.browser.test.ts` simula `location`, `document`, `window` e `fetch` e importa o `client.ts` de novo em HTTPS e em HTTP. As duas mutações da tabela (`'https'` sem os dois pontos e a l. 108 apagada) agora quebram a suíte |
| 2. Baixa: errata reescrevia o texto aceito | Corrigido no `9e5550d`, com a regra pedida pelo mantenedor: ADR aceito não tem o texto editado (`AGENTS.md` §2.4; procedimento em `docs/ADR/README.md`, também no template). As seções 1 a 6 do ADR-013 voltaram ao texto aceito (`654315b`), e as correções ficaram só no §7, no formato "Onde se lê / Leia-se". O status e o índice apontam a errata. "Erro de fato" entrou entre os tipos de correção de texto, que é o caso do E2 |
| 3. Nota: `COOKIE_SECURE` × protocolo da página | Linha na tabela de problemas do `DEVELOPER.md` (`0a1c705`). A leitura do `__Host-zartic_csrf` em HTTP não foi adotada: os ambientes documentados combinam, e o front fica com uma regra só por protocolo |
| 4. Nota: textos que ficaram para trás | O E3 do ADR-013 remete ao `SPEC.md` §8.2 como lista completa (`9e5550d`). O comentário de `session-fetch.ts:38` foi corrigido (`0406761`) |
| Nota 10 do PR #14 | Virou o cenário "corrida de renovação entre abas" do prompt da F07 (`0a1c705`) |
