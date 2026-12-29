# Revisão independente: correção da branch `feat/web-admin` (F04, módulo `admin`)

**Commit revisado:** `2ef71bf` ("fix(web): address the independent review of the admin module"), o único depois de `8b94cac`. Diff `git diff 8b94cac..2ef71bf`: 15 arquivos, +373 −33, todos em `apps/web`.

**O que ele corrige:** os achados 1 a 4 e as notas 8, 9, 10 e 12 do [relatório anterior](2026-12-14-feat-web-admin.md).

Revisão feita por uma sessão nova do agente, sem o histórico da sessão que escreveu o código (`DEVELOPER.md` §7.3).

**Resultado:**
- **Os quatro achados estão corrigidos.**
  - **Achado 1:** depois de "Recarregar", o que a pessoa não mexeu passa a ser a versão atual, e o `PATCH` só leva o que difere dela. O cenário E1 do relatório anterior agora tem teste, e três mutações o derrubam.
  - **Achado 2:** a janela devolve o foco a quem a abriu.
  - **Achado 3:** `gcTime: 0` e a confirmação com a `revision` recarregada têm teste.
  - **Achado 4:** os 16 tipos de registro que a API grava têm rótulo, e um teste confere isso contra o código da API.
- **Notas 8, 9 e 12 resolvidas.** A nota 10, em parte: um comentário irmão ficou com a frase antiga (nota 7 abaixo).
- **Nenhum defeito de gravidade alta ou média.** A correção traz três defeitos de gravidade baixa, todos no recarregar depois do `409`:
  1. o que a pessoa digita enquanto "Recarregar" está em curso se perde;
  2. em casos de RN-06, Processos pode ficar acima da versão atual sem aviso. Num deles, a pessoa só baixou o DP;
  3. o aviso pede "salve" quando não há o que salvar.
- **Nada muda fora de `apps/web`:** API, deploy, CI e especificação ficam como estão.

## Comandos rodados

Os comandos rodaram em `2ef71bf`, com as alterações locais do mantenedor presentes (ver "Fora da revisão").

| Comando | Resultado |
|---|---|
| `pnpm --filter web typecheck` | ok |
| `pnpm --filter web lint` | ok, sem saída |
| `pnpm --filter web test` | ok: Vitest com 20 arquivos e 213 testes (eram 19 e 200: +6 em `draft.test.ts`, +4 em `UsersPage.test.tsx`, +3 em `audit-format.test.ts`); `node --test` com 10 de 10 |
| `pnpm --filter web build` | ok: `AdminModule-*.js` 36,7 kB (11,9 kB gzip), separado de `index-*.js` e do `vendor-*.js` |
| `pnpm --filter web bundle:check` | ok: vendor 91,0 KiB (limite 100); carga inicial 100,9 KiB em `index.html` e 112,4 KiB em `/admin` (limite 150); chunk `AdminModule` 11,5 KiB (era 10,6). O total do legado (55,4 KiB) inclui as alterações locais do mantenedor em `public/legacy/core.js`, que não são da branch |
| `git diff --stat 8b94cac..2ef71bf -- apps/api deploy .github SPEC.md docs AGENTS.md DEVELOPER.md apps/web/package.json pnpm-lock.yaml apps/web/e2e` | vazio |
| Busca no diff por `console.`, `any`, `TODO`, `@ts-expect-error`, `eslint-disable`, `innerHTML` em linhas novas | nada |
| Mutação R1: em `UserFormDialog.tsx:136-137`, sem o `setName`/`setMatrix` do rebase (o comportamento antigo) | 1 teste falha: "409 com permissões retiradas na outra sessão…" |
| Mutação R2: em `UserFormDialog.tsx:99`, o `PATCH` sempre com `name` e `permissions` | 2 testes falham: o `409` com permissões retiradas e "sem mudança, salvar fica desabilitado…" |
| Mutação R3: em `UserFormDialog.tsx:115`, `dirty` sempre verdadeiro | 1 teste falha: "sem mudança, salvar fica desabilitado…" |
| Mutação R4: em `draft.ts:30`, `pick` sempre com o rascunho (sem a fusão de 3 vias) | 4 testes falham: 3 de `draft.test.ts` e o `409` com permissões retiradas |
| Mutação R5: em `draft.ts:38`, sem a correção da RN-06 depois da fusão | 2 testes falham: os dois casos de RN-06 |
| Mutação R7: em `Dialog.tsx:39`, sem o `opener.focus()` | 1 teste falha: "fechar a janela (botão, Esc) devolve o foco…" |
| Mutação R8: em `Dialog.tsx`, `useEffect` no lugar de `useLayoutEffect` | Vitest continua verde. O jsdom não distingue os dois, e o `focus()` explícito funciona nos dois casos (achado 2, abaixo) |
| Mutação M7a: em `UserFormDialog.tsx:88`, `gcTime: 300_000` | 1 teste falha: o do convite |
| Mutação M7b: em `UserActionDialog.tsx:68`, `gcTime: 300_000` | 1 teste falha: "novo link: POST sem corpo…" |
| Mutação M8: em `UserActionDialog.tsx:132`, confirmar com o `user` da abertura | 1 teste falha: "409 na suspensão com a pessoa ainda ativa…" |
| Mutação M4: em `LegacyRoute.tsx:20`, sem o redirecionamento do fragmento migrado | 3 testes falham: os dois casos novos com `home:view` e o caso sem `admin:view` |
| Mutação A1: em `audit-format.ts:89`, sem o rótulo de `session` | 2 testes falham: "todo tipo de registro tem rótulo em PT-BR" e o de `entityLabel` |
| Conferência da sugestão do achado novo 2: `draft.ts:41` com `isAbove(...)` no lugar de `!==` | os 6 testes de `draft.test.ts` continuam verdes, e o caso X1 passa a dar `none`/`none` |
| Experimento U1 (teste Vitest temporário): depois do `409`, a pessoa clica "Recarregar" e, com a releitura pendente, digita no nome e marca "Editar Clientes" | quando a releitura chega, o nome volta ao texto de antes do clique, e "Editar Clientes" fica desmarcado (achado novo 1) |
| Experimento U2 (idem): as duas sessões mudam o nome para o mesmo valor | o aviso diz "Mudou na outra sessão: Nome; … Revise e salve, ou descarte as suas alterações.", e "Salvar alterações" fica desabilitado (achado novo 3) |
| Experimento U3 (idem): convite → janela do link → "Concluir" | o foco entra na janela do link e, ao fechar, volta a "Convidar usuário" |
| Experimento U4 (idem): cancelar um convite | a janela fecha, o cartão some, e o foco fica no `<body>` (nota 4) |
| Experimento X1 a X3 (teste Vitest temporário de `rebaseDraft`): as 216 combinações coerentes de Processos e DP em aberta, rascunho e atual | a matriz final sempre respeita RN-05 e RN-06. Em 9 combinações, Processos fica acima da versão atual sem que a pessoa tenha mexido nele, e o aviso não diz isso (achado novo 2) |
| E2E (`pnpm --filter web e2e`) | **não rodado**: a porta 3333 está com a API de desenvolvimento do mantenedor (ver "Fora da revisão") |

As mutações foram desfeitas com `git checkout -- <arquivo>`. Nos arquivos fora do commit (`UserActionDialog.tsx`, `LegacyRoute.tsx`), o `git checkout` só rodou com a árvore deles limpa, e devolveu também os finais de linha CRLF que um `sed -i` tinha trocado. Os testes temporários (`zz-review-*.test.ts*`) foram apagados. No fim, `git status --short` mostra só as quatro alterações locais do mantenedor e este relatório.

## Achados originais

### 1. Média: salvar depois de "Recarregar" desfazia a outra sessão — **corrigido**

- **Fusão de 3 vias** (`draft.ts:22-46`), com a versão aberta, o rascunho e a versão atual:
  - o campo que a pessoa não mexeu fica com o valor atual;
  - o que ela mexeu fica como ela deixou;
  - o que as duas sessões mexeram, com valores diferentes, fica com o rascunho e entra em `keptMine`.
  - A matriz é fundida módulo a módulo.
- **RN-05:** cada módulo vem de uma das três matrizes, e as três são válidas. Por isso, módulo somente leitura nunca vira `edit` (conferido nas 216 combinações).
- **RN-06:** é refeita depois da fusão. Um caso de borda ainda falha (achado novo 2).
- **O `PATCH` só leva o que difere de `base`** (`UserFormDialog.tsx:95-99`). Depois do recarregar, `base` é a versão atual; sem conflito, é a versão aberta.
  - **Contrato da API** (`users.schemas.ts:59-71`, `users.service.ts:193-218`):
    - `{ revision, name }` e `{ revision, permissions }` são aceitos;
    - `permissions` é sempre a matriz inteira, com as 10 chaves do `toMatrix`. Isso importa: uma matriz parcial sem Recrutamento, Processos ou DP faria a API gravar `none` neles (`permissions.ts:56` e `:63` da API);
    - um corpo só com `revision` daria `400`, e o front nunca o manda: `dirty` (`:115`) e `changes` (`:96-98`) usam as mesmas comparações sobre o mesmo `base`.
- **Testes:**
  - o caso E1 do relatório anterior está em `UsersPage.test.tsx:329-360`: o segundo `PATCH` é `{ revision: 2, name: 'Ana Souza' }`, sem a matriz antiga;
  - o inverso (nome mudado na outra sessão), o conflito no mesmo campo, a mesma mudança dos dois lados e dois casos de RN-06 estão em `draft.test.ts`;
  - R1, R2 e R4 derrubam os testes.
- **E2E:** o cenário de `admin.spec.ts:93-114` (nome contra nome, mais "Editar Clientes") continua coerente com o código novo: o nome da pessoa fica, a matriz dela fica, e o resultado é "Personalizado". Não rodei.
- **"Descartar minhas alterações":** depois do recarregar, volta à versão atual, e "Salvar" fica desabilitado, porque não há diferença. O comportamento está certo.

### 2. Baixa: foco no `<body>` ao fechar uma janela — **corrigido**

- **O que mudou** (`Dialog.tsx:31-41`):
  - o efeito passou a ser de layout;
  - na abertura, guarda `document.activeElement`;
  - na limpeza, fecha a janela e devolve o foco a esse elemento, se ele ainda estiver no documento.
- **Ordem de desmontagem:** o React roda a limpeza de `useLayoutEffect` de um componente apagado antes de tirar o nó do DOM. O `close()` acontece com o `<dialog>` ainda no documento, e o `focus()` explícito garante o resultado.
- **R8:** com `useEffect`, o `focus()` também acertaria no navegador, porque o elemento deixa de ser inerte quando a janela modal sai. O efeito de layout só antecipa o momento. O teste não distingue os dois, e isso não é defeito.
- **`StrictMode`** (`main.tsx:26`): a montagem dupla do desenvolvimento fecha e reabre a janela. Na segunda montagem, o elemento guardado é o mesmo botão.
- **Janela que abre outra:** convite → link e "Novo link" → link (U3). A limpeza da primeira janela devolve o foco ao botão, e só então a segunda guarda esse botão. Ao fechar a segunda, o foco volta a ele.
- **Teste:** `UsersPage.test.tsx:131-146`, pelo botão e por Esc. O polyfill do `showModal` agora leva o foco para dentro da janela, o que torna o teste significativo. R7 o derruba.
- **No navegador real:** não conferi. O E2E não rodou, e a sugestão do relatório anterior (`toBeFocused()` no E2E) não foi feita.

### 3. Baixa: `gcTime: 0` e confirmação com a `revision` recarregada sem teste — **corrigido**

- **`gcTime: 0`:**
  - o convite e o "Novo link" conferem, depois de fechar, que nenhum estado do `MutationCache` contém o token (`UsersPage.test.tsx:232-233` e `:482`);
  - M7a e M7b derrubam cada um o seu teste;
  - o `renderAt` agora devolve o `QueryClient` (`src/test/render.tsx`), sem mudar quem não o usa.
- **Confirmação com a `revision` recarregada:**
  - o teste novo (`UsersPage.test.tsx:441-466`) recarrega um usuário ainda `active`, com `revision: 2`, e o segundo `PATCH` leva `{ revision: 2, status: 'suspended' }`;
  - M8 o derruba.

### 4. Baixa: códigos técnicos como nome do registro — **corrigido**

- **`ENTITY_TYPES`** (`audit-format.ts:87-104`) tem exatamente os 16 `entityType` literais que a API grava (`user`, `session`, `integration`, `sync_state`, `report_notes`, `process_file`, os quatro de recrutamento, etc.), sem os que não existem. A importação da D1 grava as entradas antigas como `user` (`d1-import.ts:607`).
- **Ator:** `ACTOR_TYPES.user` agora é "Usuário".
- **Teste de deriva** (`audit-format.test.ts:4-27`): lê o código da API com `import.meta.glob(..., { query: '?raw' })` e confere ações e tipos. A1 o derruba. A avaliação dele está na nota 2.
- **Rótulos de campo:** a sincronização ganhou os seus (`resource`, `period`, `count`, `created`, `updated`, `upstreamStatus`), mas ainda sobram alguns (nota 3).

### Notas do relatório anterior

- **Nota 8 (`key` do formulário):** resolvida. `UsersPage.tsx:181` usa `key={open.user?.id ?? 'convite'}`.
- **Nota 9 (filtro por ator):** resolvida.
  - Cada entrada com `actorId` ganha o link "Ver só o que <ator> fez" (`AuditPage.tsx:216-220`), testado com a URL resultante;
  - o `actorId` é UUID, permitido na URL.
- **Nota 10 (ordem legado × redirecionamento):** resolvida em parte. O comentário de `internal.js:153` foi suavizado, mas o de `LegacyRoute.tsx:26-29` ainda diz "redireciona antes de o legado desenhar a tela" (nota 7 abaixo).
- **Nota 12 (redirecionamento sem prova):** resolvida. Os casos `/#/admin` e `/#/admin/usuarios` usam `admin:view` e `home:view`, e M4 agora derruba os dois.

## Achados novos

### 1. Baixa: o que a pessoa digita enquanto "Recarregar" está em curso se perde

- **Onde:** `apps/web/src/modules/admin/components/UserFormDialog.tsx:123-140`.
  - O `reload()` lê `name` e `matrix` do fechamento (*closure*) da renderização em que o botão foi clicado. Depois do `await onReload(...)`, passa esses valores velhos ao `rebaseDraft` (`:131-135`) e os grava com `setName`/`setMatrix` (`:136-137`).
  - Durante a releitura, os campos continuam editáveis: só o botão "Recarregar" fica desabilitado (`MutationError.tsx:25`).
- **Cenário** (experimento U1):
  1. a pessoa recebe o `409` e clica "Recarregar". A releitura (`fetchUser`, páginas de 100) ainda não voltou;
  2. ela continua digitando no nome e marca "Editar Clientes";
  3. quando a releitura chega, o nome volta ao texto de antes do clique, e "Editar Clientes" volta a ficar desmarcado.
  - No nome, a pessoa vê o texto voltar. Na matriz, a caixa desmarcada passa fácil, e a pessoa pode salvar sem a mudança que acabou de fazer.
- **É regressão:** antes da correção, o `reload()` só trocava o `base` e não tocava no rascunho. O ADR-013 §2.5 pede que o `409` "mantém o texto digitado".
- **Gravidade baixa:** a janela de tempo é a da releitura, e o que se perde é a mudança da própria pessoa, não a de outra sessão.
- **Correção sugerida** (qualquer uma das três):
  - deixar o formulário inerte durante a releitura (`<fieldset disabled={reloading}>` em volta dos campos, ou `inert`);
  - ou ler o rascunho mais recente depois do `await`, por um `ref` atualizado a cada renderização.
  - **Teste:** o da experiência U1, com o `deferred` da releitura.

### 2. Baixa: em casos de RN-06, Processos fica acima da versão atual sem aviso, e num deles a pessoa só baixou o DP

- **Onde:**
  - `apps/web/src/modules/admin/draft.ts:38-44`: depois da fusão, se o DP passou de Processos, a regra é "quem a pessoa mexeu manda". A condição é `draft.matrix.peopleProcesses !== opened.matrix.peopleProcesses`, isto é, *mudou* o DP, e não *subiu* o DP;
  - `UserFormDialog.tsx:35-41`: o aviso.
- **Cenário X1:**
  1. Ana tem Processos e DP em `edit`. A pessoa A **baixa** o DP para `view`.
  2. A sessão B tira Processos e DP (`none`/`none`).
  3. A recebe o `409` e recarrega. A fusão dá Processos `edit` (A não mexeu, então vem a versão atual, `none`) e DP `view` (as duas mexeram, fica o de A).
  4. Como o DP ficou acima de Processos e A "mexeu" no DP, o DP manda: Processos sobe para `view`.
  5. Resultado: Processos e DP em `view`. B tinha tirado os dois, e A só quis reduzir o acesso.
- **O aviso não conta isso** (9 das 216 combinações, X3). Processos aparece em "Mudou na outra sessão: …; o que você não alterou agora mostra a versão atual". Isso é falso para Processos, que fica acima do atual. Ele também não entra em `keptMine`.
  - Nas outras 8 combinações, a pessoa de fato subiu o DP. Ficar com Processos no nível do DP é a regra escolhida, e está certo. Só falta o aviso.
- **Gravidade baixa:**
  - exige que as duas sessões mexam em Processos ou DP ao mesmo tempo, num usuário específico;
  - a matriz fica visível antes de salvar;
  - mas é a mesma classe de problema do achado 1 original: uma permissão tirada em outra sessão volta, no módulo de dados restritos do DP.
- **Correção sugerida:**
  - trocar a condição por `isAbove(draft.matrix.peopleProcesses, opened.matrix.peopleProcesses)`. Conferido: os 6 testes de `draft.test.ts` continuam verdes, e X1 passa a dar `none`/`none`;
  - quando a correção da RN-06 deixar Processos diferente da versão atual, pôr "Processos e prazos" em `keptMine` (ou numa frase própria: "Processos e prazos acompanha Processos de DP");
  - **teste:** o caso X1 e o texto do aviso no caso de `draft.test.ts:44-52`.

### 3. Baixa: o aviso pede "salve" quando não há o que salvar

- **Onde:**
  - `UserFormDialog.tsx:35-41`: o texto do aviso;
  - `:115` e `:260`: `dirty` e o botão.
- **Cenário** (experimento U2): as duas sessões mudam o nome para o mesmo valor, ou a pessoa só tinha feito o que a outra sessão também fez. Depois do recarregar:
  - o rascunho é igual à versão atual, e "Salvar alterações" fica desabilitado, o que está certo;
  - mas o aviso diz "Revise e salve, ou descarte as suas alterações", e "Descartar minhas alterações" não muda nada na tela.
- **Texto em PT-BR**, no caso geral:
  - "Mudou na outra sessão: Atendimentos, Relatórios mensais" põe o verbo no singular para uma lista;
  - "Em Nome, Clientes, as duas sessões mudaram, e ficou o que você escolheu" encadeia vírgulas e fica ambíguo.
  - O sentido é claro, mas a leitura tropeça.
- **Correção sugerida:**
  - sem `dirty` depois do recarregar: "Versão atual carregada. Ela já tem as suas alterações; não há o que salvar." Nesse caso, sem o botão de descartar;
  - no caso geral, algo como "Mudaram na outra sessão: Atendimentos e Relatórios mensais. O que você não alterou mostra a versão atual. Nome e Clientes mudaram nas duas sessões; ficou o que você escolheu." (com "e" antes do último item).

## Notas

### 1. Orçamento de bundle

- O chunk `AdminModule` subiu de 10,6 para 11,5 KiB gzip, por causa da fusão, dos rótulos e do link do ator. Fica 102% acima dos 5,7 KiB do `admin.js`.
- A nota 5 do relatório anterior continua valendo: o limite de +15% é da F06, e a carga de `/admin` (112,4 KiB) fica abaixo dos 150 KiB.
- Vale pôr os números novos na descrição do PR.

### 2. O teste que lê o código da API é aceitável

- **Robustez:**
  - as conferências de sanidade (mais de 50 arquivos, `user.invited` e `user` achados) impedem que o teste passe vazio se o caminho do *glob* ou o estilo das aspas mudar;
  - hoje, ele acha as 37 ações e os 16 tipos;
  - comparei com uma varredura de todos os literais `'a.b'` da API: os que ele não pega são caminhos de campo (`body.period`, `querystring.from`), cabeçalhos do logger e um nome de arquivo. Nenhum é ação.
- **Falsos negativos possíveis:** ação ou tipo gravados por constante ou em outra linha (`action:` numa linha e o literal na seguinte) passariam sem rótulo e sem alarme. Hoje, nenhum caso.
- **Falsos positivos:** um literal `'a.b'` numa linha com a palavra `action` que não seja uma ação faria o teste falhar. O erro seria visível e fácil de ajustar.
- **Só confere um sentido:** rótulo para tipo que a API deixou de gravar não é apontado. O custo é pequeno.
- **Acoplamento:**
  - só no teste: o *glob* com `?raw` não entra no build, e o chunk não contém código da API;
  - é o mesmo tipo de dependência da nota 11 anterior (`permissions.test.ts` importa a API), e o job `web` já roda no monorepo inteiro.

### 3. Ainda há campos da trilha sem rótulo

- **Campos que a API grava sem rótulo no `FIELD_LABELS`** (`audit-format.ts:118-171`):
  - `testedAt` e `replaced` (`auvo.credentials_configured`);
  - `code` (`auvo.sync_failed`);
  - `ids` (`recruitment.candidates_imported`);
  - `reasonChanged` (`process.step_updated`);
  - `tables`, `discarded`, `renamedSelections` e `taskCheck` (`migration.d1_imported`).
- **Valores que aparecem crus:** `reason: unknown_email` (`auth.login_failed`) e o `code` da sincronização.
- O achado 4 original pedia os rótulos "da sincronização", e o `code` é um deles. Um teste como o dos tipos, sobre as chaves de `before`/`after`, é mais difícil de fazer por texto. A lista acima basta para um ajuste.

### 4. Convite cancelado: o foco termina no `<body>`

- O comentário de `Dialog.tsx:38` está certo no resultado.
- No navegador, a janela fecha no sucesso do `DELETE`, antes de a lista voltar. O foco vai primeiro ao botão "Cancelar convite" do cartão e cai no `<body>` quando o cartão some. No jsdom, a lista voltou antes (U4).
- Quem usa teclado perde o lugar só nesse caso.
- Levar o foco ao aviso "Convite de … cancelado." ou ao próximo cartão resolveria. É acabamento da F06.

### 5. Polyfill do `showModal`

`src/test/dialog.ts` foca o primeiro elemento da lista de seletores na ordem do documento. O navegador prefere `[autofocus]` e pula os desabilitados. Hoje nenhuma janela usa `autofocus`, e o primeiro focável é o "Fechar janela". Se isso mudar, o teste pode divergir do navegador.

### 6. "Ver só o que Usuário fez"

- Com `actorType: 'user'` e `actorName` vazio, o link diz "Ver só o que Usuário fez" (`AuditPage.tsx:218`).
- O nome é gravado com a entrada, então o caso é raro. "Ver só o que esta pessoa fez" serviria a todos.

### 7. Comentário de `LegacyRoute.tsx`

`LegacyRoute.tsx:26-29` ainda diz que o React "redireciona antes de o legado desenhar a tela". É a mesma afirmação que a nota 10 anterior pediu para suavizar, e que foi suavizada só em `internal.js:153`.

## Conferido sem achado

- **Segurança:**
  - nada de `innerHTML`, `console.*`, `any`, `@ts-expect-error` ou `eslint-disable` no diff;
  - o link do ator só põe UUID na URL;
  - o token de convite sai do `MutationCache` ao fechar (M7a, M7b).
- **Autorização na tela:**
  - a fusão não cria `edit` em módulo somente leitura (RN-05) e sempre entrega RN-06 válida (216 combinações);
  - RN-03 e RN-04 não mudaram.
- **`dirty`:**
  - não bloqueia sem motivo: só fica falso quando nome e matriz são iguais a `base`. Depois de um recarregar, `base` é a versão atual;
  - não libera sem motivo: R3 derruba o teste;
  - espaço no fim do nome conta como mudança. A API apara e não grava nada (`users.service.ts:203` e `:209`), e a tela diz "salvas", sem dano.
- **Segundo `409` seguido:** o `base` vira a versão recarregada, e a próxima fusão parte dela.
- **Usuário que sumiu:** "Este usuário não existe mais" e salvar desabilitado. O teste agora muda o nome antes, porque sem mudança o botão já ficaria desabilitado.
- **Documentação:** o `apps/web/README.md` descreve o `409` de forma genérica e continua certo. Nenhum requisito, regra ou contrato da API mudou, então não cabe mudança no `SPEC.md` nem fragmento em `docs/changelog/unreleased/`.

## Checklist do AGENTS.md §6

**Build e qualidade**
- ✅ typecheck do front sem erros. O da API não foi rodado: a API não mudou.
- ✅ lint do front sem erros.
- ✅ testes do front verdes (Vitest 213 de 213; `node --test` 10 de 10). O E2E não rodou (porta 3333 ocupada).
- ✅ sem `console.log`, `any` ou `TODO` no diff.

**Segurança**
- N/A `config.access`: nenhuma rota de API nova ou alterada.
- N/A `organization_id`: nenhuma consulta nova.
- ✅ nenhum segredo em resposta, log, auditoria, URL ou teste. Os tokens dos testes são fictícios.
- N/A Zod na API: nenhuma entrada nova.

**Banco**
- N/A migration, nomes e transações: o banco não mudou.

**Contratos e documentação**
- N/A schemas de resposta: a API não mudou.
- ✅ especificação: nada a mudar, então não cabe fragmento.
- ✅ ADR: nenhum ADR alterado. A fusão segue o ADR-013 §2.5, exceto o texto digitado durante a releitura (achado novo 1).
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

**Operação**
- N/A auditoria, logs e métricas: o front não audita, e não há integração nova.
- ✅ cache: nenhum cache de servidor. No React Query, `gcTime: 0` agora tem teste.

## Fora da revisão

- **E2E:** não rodou. A porta 3333, que ele precisa livre, está com a API de desenvolvimento do mantenedor, e os containers `zartic360-postgres-1` e `zartic360-redis-1` não foram tocados.
  - Ficam sem conferência no navegador real o foco ao fechar (achado 2), a cadeia convite → link e o cenário de `409` de `admin.spec.ts`.
  - Antes do merge, vale rodar o E2E com a porta livre.
- **Alterações locais do mantenedor:** `apps/web/public/legacy/core.js`, `apps/web/public/questionarios/financeiro.html`, `apps/web/public/questionarios/index.html` e `apps/web/vite.config.ts`. Não são da branch e não foram revisadas nem tocadas. Elas entram no build, no `bundle:check` (total do legado) e no `node --test` (`questionnaires-ui.mjs`), que passaram com elas.
- **Navegadores:** nenhum navegador real nesta revisão.
- **Suíte da API e CI no GitHub:** não rodadas.

**Recomendação:**
- **Os quatro achados estão corrigidos**, e a correção pode seguir para a aprovação humana.
- **Achado novo 2:** vale corrigir antes do merge, porque mexe na edição de permissões. A troca é de uma linha, mais o aviso e um teste.
- **Achados novos 1 e 3:** são pequenos e cabem no mesmo commit.
