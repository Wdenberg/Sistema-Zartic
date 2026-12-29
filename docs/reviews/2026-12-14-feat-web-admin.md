# Revisão independente: branch `feat/web-admin` (F04, módulo `admin`)

**Commit revisado:** HEAD `22fc4e2`. Intervalo `origin/Developer..HEAD`, com os commits `12f0010` (peças compartilhadas), `9f816c9` (Administração em React), `f368796` (remoção do `admin.js`) e `22fc4e2` (E2E), sobre a base `fbf0dbf` (merge do PR #20). Diff `git diff origin/Developer...HEAD`: 48 arquivos, +3201 −98. Tarefa: `docs/prompts/frontend/F04-migrar-chamadas-por-modulo.md` com `MÓDULO = admin` (piloto). Revisão feita por uma sessão nova do agente, sem o histórico da sessão que escreveu o código (`DEVELOPER.md` §7.3).

**Resultado:** nenhum defeito de gravidade alta. A branch entrega o que a F04 pede para a Administração:
- telas em React em `/admin` e `/admin/auditoria`, num chunk carregado sob demanda;
- `/#/admin` redirecionado para `/admin` e o menu apontando para lá;
- lista paginada por cursor, com o filtro de situação enviado à API;
- convite com o link para copiar, `400` nos campos e `409` com "Recarregar";
- `admin.js` fora do `index.html` e apagado, com o código e o CSS mortos.

A API, o deploy, a CI e a especificação não mudam. Ficam quatro achados:
1. **Média:** depois do `409`, "Recarregar" mantém no rascunho também os campos que a pessoa não mexeu. Salvar desfaz a mudança da outra sessão, inclusive a retirada de uma permissão (experimento E1).
2. **Baixa:** ao fechar qualquer janela (`Dialog`), o foco vai para o `<body>`, e não volta ao botão que a abriu. Conferido no app real (E3).
3. **Baixa:** duas garantias passam sem teste: confirmar a suspensão com a `revision` recarregada (M8) e o `gcTime: 0` que tira o link de convite do cache (M7).
4. **Baixa:** a trilha mostra códigos técnicos (`session`, `sync_state`, `integration`) como nome do registro. O mapa de tipos do front não bate com os `entityType` que a API grava.

Há também oito notas (5 a 12).

O E2E rodou nesta revisão antes de uma pausa: 12 de 12 verdes, duas vezes, num banco descartável. Depois da pausa, não rodou de novo, porque a porta 3333 passou a ser usada pela API de desenvolvimento do mantenedor (ver "Fora da revisão").

**Comandos rodados**

Todos os comandos abaixo rodaram com a árvore limpa em `22fc4e2`, antes das alterações locais do mantenedor.

| Comando | Resultado |
|---|---|
| `pnpm --filter web typecheck` | ok |
| `pnpm --filter web lint` | ok, sem saída |
| `pnpm --filter web test` | ok: Vitest com 19 arquivos e 200 testes; `node --test` com 10 de 10 |
| `pnpm --filter web build` | ok: `AdminModule-*.js` 34,1 kB (10,9 kB gzip) separado de `index-*.js` e do `vendor-*.js` |
| `pnpm --filter web bundle:check` | ok: vendor 91,0 KiB (limite 100); carga inicial 100,9 KiB em `index.html` e 111,5 KiB em `/admin` (limite 150); chunk `AdminModule` 10,6 KiB. Legado ainda carregado: 55,2 KiB (60,8 KiB depois da F03) |
| `git diff --stat origin/Developer...HEAD -- apps/api deploy .github SPEC.md docs AGENTS.md` | vazio: API, deploy, CI, especificação e documentação normativa não mudam. `docs/changelog/unreleased/` vazio |
| E2E (`pnpm --filter web e2e`, Chromium do Playwright, PostgreSQL 16 descartável em `127.0.0.1:15432`) | ok: seed e 11 cenários (3 da F04, 8 da F03), 12 de 12. Numa segunda rodada completa, os mesmos 12 ficaram verdes de novo |
| Mutação M1: em `UserFormDialog.tsx:110`, sem o `setBase(fresh)` | 2 testes falham (os dois de `409` do formulário) |
| Mutação M2: em `UserCard.tsx:40`, sem o `!self` (RN-04) | 1 teste falha ("o proprietário (RN-03) e o próprio usuário (RN-04) ficam sem ações") |
| Mutação M2b: em `UserCard.tsx:40`, sem o `!owner` (RN-03) | o mesmo teste falha |
| Mutação M3: em `permissions.ts:158`, sem subir Processos junto com o DP (RN-06) | 2 testes falham |
| Mutação M3b: em `permissions.ts:159`, sem baixar o DP junto com Processos (RN-06) | 1 teste falha |
| Mutação M3c: em `permissions.ts:157`, `edit` aceito em módulo somente leitura (RN-05) | 2 testes falham |
| Mutação M4: em `LegacyRoute.tsx:20`, sem o redirecionamento do hash migrado | 1 teste falha ("`/#/admin` sem `admin:view`"). Os casos "`/#/admin` → `/admin`" passam sem a linha (nota 12) |
| Mutação M5: em `errors.ts:112`, `fieldErrors` sempre com a origem `body.` | 2 testes falham (o do `400` no período e o de `errors.test.ts`) |
| Mutação M6: em `api.ts:41`, `listUsers` sem o `status` | 1 teste falha |
| Mutação M7: `gcTime: 0` → `300_000` em `UserFormDialog.tsx:72` e `UserActionDialog.tsx:68` | Vitest continua verde, 36 de 36 no módulo (achado 3) |
| Mutação M8: em `UserActionDialog.tsx:132`, confirmar com o `user` da abertura em vez do `base` recarregado | Vitest continua verde, 36 de 36 (achado 3) |
| Mutação M9: em `ModuleRoute.tsx:20`, sem a checagem de `admin:view` | 2 testes falham |
| Experimento E1 (teste Vitest temporário, apagado depois): outra sessão troca as permissões, e a pessoa só troca o nome, recebe o `409`, recarrega e salva | o segundo `PATCH` leva `revision: 2` e a matriz antiga, desfazendo a troca da outra sessão (achado 1) |
| Experimento E2 (página mínima no Chromium 160, fora do repositório): tirar do DOM um `<dialog>` modal aberto e depois chamar `close()` | o foco vai para o `<body>`. Na ordem inversa, `close()` e depois tirar do DOM, o foco volta ao botão que abriu (achado 2) |
| Experimento E3 (spec E2E temporária, apagada depois, no app real): "Ver permissões", depois fechar pelo botão "Fechar" e por Esc | nos dois casos, o foco fica no `<body>` (achado 2) |

Todas as mutações foram desfeitas com `git checkout -- <arquivo>`, um arquivo por vez. O teste e a spec temporários foram apagados, junto com `apps/web/test-results/`. O container `zartic360-review-pg` foi parado e removido (`--rm`). No fim, `git status` mostra só as quatro alterações locais do mantenedor, que esta revisão não tocou nem revisou.

## Achados

### 1. Média: depois do `409`, salvar a versão recarregada desfaz o que a outra sessão mudou, inclusive permissões retiradas

- **Onde:**
  - `apps/web/src/modules/admin/components/UserFormDialog.tsx:102-117`: o `reload()` troca só o `base` (e com ele a `revision`). O `name` e a `matrix` continuam os do rascunho, inclusive o que a pessoa não mexeu, que ainda é a versão antiga;
  - `UserFormDialog.tsx:79`: o `PATCH` da edição manda sempre `name` e `permissions` inteiros;
  - `UserFormDialog.tsx:215`: o aviso diz "Versão atual carregada. O que você digitou foi mantido: salve para aplicar sobre a versão atual".
- **Defeito:**
  - O `409 REVISION_CONFLICT` existe para impedir a perda de atualização (`SPEC.md` §8.1; ADR-013 §2.5). Depois de "Recarregar", o formulário manda a `revision` nova com todos os campos da versão antiga que a pessoa não editou. A API aceita (a `revision` confere) e grava esses campos.
  - A tela não mostra o que a outra sessão mudou: a matriz na tela continua a antiga, e o aviso fala só do que foi digitado.
- **Cenário** (experimento E1):
  1. O administrador A abre a edição de Ana (perfil Analista de relatórios, edição em Atendimentos e Relatórios) para corrigir o nome.
  2. O administrador B tira a edição de Atendimentos e Relatórios de Ana. A `revision` vai para 2.
  3. A troca o nome e salva: `409`. Clica "Recarregar" e salva de novo.
  4. O segundo `PATCH` leva `{ revision: 2, name, permissions: <matriz de Analista> }`. Ana volta a ter edição em Atendimentos e Relatórios, sem que A tenha mexido nisso nem visto a mudança de B.
  - O mesmo vale no sentido inverso: A muda só as permissões, B muda o nome, e o nome volta ao antigo.
  - A auditoria registra a mudança como sendo de A (`user.updated`), então ela é rastreável. Mas é uma permissão retirada que volta sem ninguém pedir, e por isso a gravidade é média. O caso exige edição simultânea do mesmo usuário, o que é raro numa equipe pequena.
- **Testes:** o `409` do Vitest (`UsersPage.test.tsx:256-290`) e o do E2E (`admin.spec.ts:93-114`) só cobrem o conflito de nome contra nome, em que o rascunho de fato substitui o campo da outra sessão.
- **Correção sugerida:**
  - guardar a versão em que o rascunho se baseia (`opened`). Ao recarregar, para cada campo, e para cada módulo da matriz, ficar com o valor novo onde o rascunho ainda é igual ao `opened`, e com o rascunho onde a pessoa mudou. Depois, aplicar o `setLevel` para manter a RN-06 e trocar o `opened` pela versão nova;
  - no `PATCH`, mandar só os campos que diferem da versão atual. Sem diferença, fechar sem gravar;
  - no aviso depois de recarregar, dizer o que mudou na outra sessão ("Permissões: Atendimentos, Relatórios mensais");
  - teste do cenário E1: o segundo `PATCH` não leva a matriz antiga.
  - A correção mexe na edição de permissões. Pelo mesmo critério da revisão da F03 (`DEVELOPER.md` §7.3), vale ser conferida por uma sessão nova antes da aprovação humana.

### 2. Baixa: ao fechar uma janela, o foco vai para o `<body>`, e não volta ao botão que a abriu

- **Onde:** `apps/web/src/components/Dialog.tsx:27-34`. O `close()` fica no *cleanup* de um `useEffect`. Na desmontagem, o React tira o `<dialog>` do DOM na fase de mutação e só depois roda o *cleanup* desse efeito.
- **Defeito:**
  - Um `<dialog>` modal tirado do DOM deixa de ser modal e perde o foco para o `<body>`. O `close()` que vem depois não devolve o foco a ninguém (experimento E2).
  - No app real (experimento E3), depois de "Ver permissões" e "Fechar", ou de Esc, `document.activeElement` é o `<body>`, pelos dois caminhos.
- **Cenário:** quem usa teclado ou leitor de tela abre "Editar" no décimo cartão e fecha a janela. O próximo Tab começa do topo da página: a pessoa perde o lugar na lista (WCAG 2.4.3, ordem do foco). Isso vale para todas as janelas da Administração.
- **Por que agora e não na F06:** o foco em `<dialog>` é acabamento da F06 (ADR-013 §2.9). Mas o `Dialog` é o componente compartilhado que nasce no piloto, e os próximos módulos vão herdá-lo. A correção é pequena.
- **Correção sugerida:**
  - ao abrir, guardar `document.activeElement`. No *cleanup*, fechar e, se esse elemento ainda estiver no documento (`isConnected`), devolver o foco a ele;
  - ou usar `useLayoutEffect`: na desmontagem, o React roda o *cleanup* dele antes de tirar o nó do DOM, e o `close()` do navegador devolve o foco. A primeira opção também cobre o caso em que o elemento anterior não existe mais;
  - o `jsdom` não tem o comportamento do `<dialog>` (`src/test/dialog.ts`). O teste cabe no E2E: `await expect(opener).toBeFocused()` depois de fechar.

### 3. Baixa: duas garantias do diálogo de ações e do convite passam sem teste

- **M8, suspensão e reativação depois do `409`:**
  - `UserActionDialog.tsx:132` confirma com o `base`, que "Recarregar" troca pela versão atual (`:88-92`).
  - O único teste de `409` na suspensão (`UsersPage.test.tsx:351-365`) recarrega um usuário que já está suspenso, e aí não há o que confirmar.
  - Com a mutação M8 (confirmar com o `user` da abertura), a suíte fica verde. Na tela, a pessoa recarrega, confirma de novo e recebe outro `409`, de novo e de novo, até fechar e reabrir a janela.
  - **Teste sugerido:** recarregar devolve o usuário ainda `active` com `revision: 2`, e a nova confirmação manda `{ revision: 2, status: 'suspended' }`.
- **M7, link de convite fora do cache:**
  - O `gcTime: 0` (`UserFormDialog.tsx:72`, `UserActionDialog.tsx:68`) é o que tira o resultado do convite, com o link de uso único, do `MutationCache` quando a janela fecha. Com o padrão do TanStack Query, ele ficaria lá por 5 minutos.
  - Trocá-lo por 5 minutos deixa a suíte verde.
  - **Teste sugerido:** com o `QueryClient` do teste, depois de "Concluir" e dos timers, nenhuma mutação de `getMutationCache().getAll()` contém o `token-ficticio`.

### 4. Baixa: a trilha mostra códigos técnicos como nome do registro

- **Onde:**
  - `apps/web/src/modules/admin/audit-format.ts:86-99` (`ENTITY_TYPES`) e `:105-111` (`entityLabel`);
  - de quebra, `:113-128` (`FIELD_LABELS`) e `:73-78` (`ACTOR_TYPES`).
- **Defeito:**
  - **Tipos que a API grava e o mapa não tem:** `session`, `integration`, `sync_state`, `report_notes`, `process_file`, `recruitment_candidate`, `recruitment_assessment`, `recruitment_selection` e `recruitment_settings`.
  - **Tipos do mapa que a API não grava:** `report`, `process_run`, `recruitment`, `auth` e `auvo`. Fonte: os `entityType` de `apps/api/src`, sem os testes.
  - Sem `name` no `before`/`after`, o resumo mostra o código cru. Exemplos:
    - "Saída do sistema · session" (`auth.service.ts:188`);
    - "Sincronização iniciada · sync_state" (`sync.service.ts:72` e `:78`);
    - "Credenciais do Auvo configuradas · integration" (`auvo.service.ts:61-67`).
  - Nos detalhes, os campos sem rótulo também aparecem pela chave (`resource`, `period`, `count`, `created`, `updated`).
  - O ADR-013 §2.4 pede mensagens sem dado técnico, e as telas são em PT-BR (`AGENTS.md` §4.7).
  - As ações, ao contrário, batem uma a uma com as da API: conferi as 36.
- **Detalhe:** `ACTOR_TYPES.user` diz "Usuário removido" quando o `actorName` vem vazio. Mas o nome é gravado com a entrada (`audit.service.ts:64`), e um usuário removido mantém o nome nas entradas antigas. O rótulo afirma algo que a tela não sabe. "Usuário" basta.
- **Correção sugerida:**
  - alinhar o `ENTITY_TYPES` aos tipos da API e tirar os que não existem;
  - acrescentar os rótulos de campo da sincronização;
  - um teste que liste os `entityType` conhecidos, como já existe para as ações, mostra a divergência quando a API ganhar um tipo novo.

## Notas

### 5. Orçamento de bundle: o módulo pesa quase o dobro do script legado

- O chunk `AdminModule` tem 10,6 KiB gzip, contra 5,7 KiB do `admin.js` (ADR-013 §2.12): +86%. O limite de +15% é da F06 (§2.12 e §2.14, item 5), e lá, se o limite for passado, o PR mostra a causa e o mantenedor decide.
- Parte da diferença é o que o legado não tinha: a trilha de auditoria com filtros, paginação, `409` e estados.
- A carga inicial de `/admin` (111,5 KiB) fica abaixo do limite rígido de 150 KiB. O §2.12 pede que cada PR informe os números: vale colocá-los na descrição do PR.

### 6. Especificação e acompanhamento: concordo que não cabe mudança nem fragmento

- **Por que não cabe:** nenhum requisito, regra ou contrato da API muda.
  - `/admin/auditoria` é sub-rota do módulo (ADR-013 §2.6) e consome o RF-13 como ele é. O Caddy já entrega `/admin/*` (teste `caddy-routes`, verde).
  - O comportamento do `409` e do `400` segue o ADR-013 §2.5 e o `SPEC.md` §8.3. Por isso, nem `docs/spec/identidade.md` nem um fragmento em `docs/changelog/unreleased/` são devidos.
- **Depois do merge,** o `docs/TAREFAS-RESTANTES.md` precisa:
  - marcar a F04 da Administração;
  - tirar os itens herdados da F03 que eram do `admin.js` ("Avisos do legado só com a `message`" e os textos do site privado no item "Restos do legado");
  - registrar as omissões da nota 7.

### 7. Omissões declaradas pelo autor: corretas, mas convém registrar

- **Contas de serviço (RF-14):** sem tela. O legado não tinha, e a tabela do prompt da F04 só mapeia `admin/users`. A API e o CLI `service-account:create` cobrem o uso atual (o importador do recrutamento). Se o mantenedor quiser uma tela, é tarefa nova.
- **Busca por nome ou e-mail:**
  - o legado filtrava no cliente sobre todos os usuários (`admin.js`, l. 21), e a tela nova não tem busca;
  - a API não filtra por texto, e filtrar só as páginas carregadas contraria o ADR-013 §2.5. A escolha do autor está certa;
  - uma busca na API seria mudança de contrato, numa tarefa própria.
- **Contadores** (ativos, suspensos): saíram, porque com paginação seriam falsos.

### 8. `UserFormDialog` sem `key`

- `UsersPage.tsx:178-187` reaproveita a mesma instância se o `open` passar de um formulário para outro sem passar por `null`.
- Hoje isso não acontece: a janela modal deixa a página inerte, e todo fechamento passa por `setOpen(null)`.
- Um `key={open.user?.id ?? 'convite'}` evita que uma mudança futura mostre o rascunho de outra pessoa.

### 9. Filtro por ator sem caminho na tela

- `AuditPage.tsx:92` tem o texto "Mostrando só o que uma pessoa fez." para `?actorId=`, mas nenhum link da tela monta esse filtro. Hoje, ele só é alcançado digitando a URL.
- Não há defeito: é um UUID, permitido na URL. Pode ganhar um link no nome do ator, ou sair.

### 10. Ordem entre o `hashchange` do legado e o redirecionamento (não conferido)

- O comentário novo em `internal.js:153` diz que o app redireciona o `#/admin` "antes de o legado desenhar". Quando o fragmento muda com o legado montado, o React Router recebe o `popstate`, e o `route()` legado recebe o `hashchange`, um evento em tarefa própria.
- Pode acontecer de o legado desenhar a primeira tela liberada (e, se ela for Recrutamento ou Processos, disparar a carga dela) antes de o React desmontá-lo.
- O E2E ("Administração só para consulta", `admin.spec.ts:141`) passa, e o efeito seria só uma tela por um instante, ou uma leitura a mais. Não medi. Se importar, basta suavizar o comentário.

### 11. Teste de espelho das permissões importa o código da API

- `permissions.test.ts:3` importa `apps/api/src/modules/access/permissions.ts` para comparar módulos, rótulos e perfis. A conferência é boa: com o tipo `MODULES_MATCH_API` (`permissions.ts:65`), mudança de módulo ou de "editável" na API quebra o typecheck do front.
- O custo é o job `web` depender do código e do `zod` da API. Funciona no monorepo, com o install da raiz.

## Conferido sem achado

- **Segurança:**
  - nenhum `innerHTML`, `dangerouslySetInnerHTML`, `console.*`, `any`, `@ts-expect-error` ou `eslint-disable` no código novo;
  - nenhum `fetch` fora de `src/api/` (o lint confere);
  - nada muda em CSRF, cookies ou no cliente da F02.
- **URL:**
  - só `status`, `action`, os dias do período, `entityType` e UUIDs (`entityId` do "Histórico", `actorId`). Busca livre não existe;
  - nome e e-mail nunca vão para a URL.
- **Link de convite:**
  - fica só no estado da `UsersPage` enquanto a janela está aberta, e no `MutationCache` até ela fechar (`gcTime: 0`, achado 3);
  - não vai para URL, `localStorage` nem log, e não volta na lista;
  - a cópia usa `navigator.clipboard`, com seleção manual como reserva;
  - o `DELETE` e o "novo link" vão sem corpo e sem `Content-Type` (`openapi-fetch` não põe o header sem corpo), como a API pede.
- **Regras de autorização na tela:**
  - **RN-03 e RN-04:** sem ações para o proprietário e para o próprio usuário; "Ver permissões" mostra o motivo (M2 e M2b);
  - **RN-05:** "Editar" implica "Visualizar"; Visão geral e Artigos não têm "Editar" (M3c);
  - **RN-06:** subir o DP sobe Processos, e baixar Processos baixa o DP, sem o ajuste silencioso da API (M3 e M3b). A matriz montada passa no `permissionMatrixSchema` da API sem ajuste (teste de espelho);
  - **escopos:** sem `admin:edit`, nenhuma ação aparece; sem `admin:view`, "Área sem permissão" e nenhuma chamada (M9);
  - **403:** o `403` mostra a mensagem da API com o código, sem encerrar a sessão (Vitest), e a chamada forçada recebe `403 FORBIDDEN` (E2E).
- **Formatos de erro contra a API:**
  - o `error-handler.ts:72-77` monta `field` como `<origem>.<caminho>`: `body.name`, `body.permissions.home` (do `superRefine`), `body` (regra do corpo inteiro) e `querystring.from` (do `refine` do período, `audit.schemas.ts:43-46`). O `fieldErrors()` trata os quatro (M5);
  - o `409` é `REVISION_CONFLICT` (`Errors.revision()`, `users.service.ts:201` e `:218`). O `409 CONFLICT` do e-mail repetido aparece como mensagem geral.
- **Paginação, filtros e cache:**
  - `useInfiniteQuery` com `nextCursor`; o "Carregar mais" manda o `cursor`; o filtro de situação e os da trilha vão para a API (M6);
  - chaves `['admin', 'users', { status }]` e `['admin', 'audit', filtros]`. Toda gravação invalida o prefixo `['admin']`, que inclui a trilha;
  - "Recarregar" lê a lista sem filtro em páginas de 100, porque não há `GET /users/{id}`.
- **Período da trilha:** os dias viram `from` inclusivo e `to` exclusivo no fuso de Recife, e a API confere a ordem. Testado com fuso fixo, sem relógio real.
- **Rotas e convivência com o legado:**
  - `/#/admin` e `/#/admin/…` vão para `/admin`, e com só a Administração liberada o início é ela (Vitest e E2E, inclusive a mudança de fragmento com o legado montado);
  - `/#/customers` continua no legado;
  - o fragmento só é lido como rota em `/`. O `/convite` fica fora do `SessionGate` e do `LegacyRoute`;
  - o `internal.js` não tem mais `ZarticAdmin`, `data-admin`, `admin-user-form` nem os ouvintes de `change`/`input` da Administração. O `admin` que sobra nas listas do `firstPage()` e do `applyPermissions()` só gera ou remove links `#/admin`, que o app redireciona;
  - `tests/legacy-session.mjs` e `tests/report-view.cjs` deixaram de carregar o `admin.js`.
- **ADR-013 §2.13:**
  - `admin.js` apagado, com o modo demonstração dele (`demo()`, `data-admin="demo"`) e os textos do site privado;
  - o CSS que só ele usava saiu (`.admin-owner`, `.admin-lock`, `.admin-section-head`, `.admin-no-history`, `.admin-intro`, `.admin-demo`), e nenhuma dessas classes é usada em outro lugar;
  - as classes do `admin.js` que ficaram no CSS são todas usadas pelas telas novas.
- **Acessibilidade básica:**
  - rótulos em todos os campos e caixas de marcação;
  - janela com título (`aria-labelledby`) e "Fechar janela";
  - `aria-invalid` e `aria-describedby` no nome, no e-mail e no período; foco no primeiro campo recusado;
  - `role="alert"` nos erros e `role="status"` no carregamento, nos avisos de sucesso e no "Copiado.";
  - a exceção é o foco ao fechar (achado 2).
- **Documentação:** o `apps/web/README.md` descreve os módulos migrados, `fieldErrors()`, `MutationError` e os cenários do E2E como o código faz.

## Qualidade dos testes

- **O que o prompt pede está coberto:**
  - Playwright do fluxo principal: convite, link copiado, aceite, edição com `409` de verdade, suspensão e histórico;
  - `403`: ação oculta sem escopo e chamada forçada com a mensagem da API;
  - componente: carregando, vazio, erro com nova tentativa, `400` no campo (formulário e período) e `409` (recarregar, descartar e usuário que sumiu).
- **Mutações que quebram a suíte:** M1, M2, M2b, M3, M3b, M3c, M4, M5, M6 e M9.
- **Lacunas:**
  - o `409` em que a outra sessão mudou um campo que a pessoa não editou (achado 1);
  - a confirmação da suspensão com a `revision` recarregada (M8) e o `gcTime: 0` (M7) (achado 3);
  - o foco ao fechar a janela, que o `jsdom` não reproduz (achado 2);
  - os casos de redirecionamento do hash que passam sem a linha que testam (nota 12, abaixo).
- **Sem dependência de horário, ordem ou rede:** datas fixas nos dados fictícios, API simulada no `fetch`, E2E sem `sleep` e só contra a API local. Nas duas rodadas completas, nenhum cenário falhou.

### 12. Os casos "`/#/admin` → `/admin`" passam sem o redirecionamento que dizem provar

- Os quatro casos de `Shell.test.tsx` ("Administração migrada; com só ela liberada, o início é ela") usam uma sessão só com `admin:view`. Sem a linha do redirecionamento (M4), o fragmento desconhecido cai na primeira tela liberada, que também é `/admin`, e o teste passa.
- Quem pega a mutação é o caso sem `admin:view` e o E2E.
- Um caso com `admin:view` e `home:view` em `/#/admin` provaria a linha sozinho.

## Checklist do AGENTS.md §6

**Build e qualidade**
- ✅ typecheck do front sem erros. O da API não foi rodado: a API não mudou.
- ✅ lint do front sem erros.
- ✅ testes do front verdes (Vitest 200 de 200; `node --test` 10 de 10); E2E 12 de 12 antes da pausa.
- ✅ sem `console.log`, `any` ou `TODO` no código novo.

**Segurança**
- N/A `config.access`: nenhuma rota de API nova ou alterada. No front, a rota `/admin/*` exige `admin:view`, e as ações, `admin:edit`.
- N/A `organization_id`: nenhuma consulta nova.
- ✅ nenhum segredo em resposta, log, auditoria, URL ou teste. O link de convite fica só em memória, e os testes usam `*.invalid` e tokens fictícios.
- N/A Zod na API: nenhuma entrada nova. No front: nome até 120, e-mail até 254, filtros validados pela API.

**Banco**
- N/A migration, nomes e transações: o banco não mudou.

**Contratos e documentação**
- N/A schemas de resposta: a API não mudou.
- ✅ especificação: nenhum requisito, regra ou contrato mudou, então não cabe fragmento (nota 6).
- ✅ ADR: nenhum ADR alterado e nenhuma decisão arquitetural nova.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

**Operação**
- N/A auditoria: o front não audita. Convite, edição, suspensão e cancelamento já são auditados pela API.
- N/A logs e métricas: nenhuma integração externa nova.
- ✅ cache: nenhum cache de servidor. No React Query, as chaves e a invalidação por prefixo seguem o ADR-013 §2.5, e o resultado com o link usa `gcTime: 0`.

## Fora da revisão

- **E2E depois da pausa:** o E2E rodou duas vezes nesta revisão, antes de uma pausa da sessão. Depois da pausa, não rodou de novo: a porta 3333, que o E2E precisa livre, passou a ser usada pela API de desenvolvimento do mantenedor. As conclusões sobre o navegador real (E3, achado 2, e os 12 cenários) são de antes da pausa, em `22fc4e2`.
- **Alterações locais do mantenedor:** surgiram durante a revisão, fora da branch, e não foram revisadas nem tocadas: `apps/web/public/legacy/core.js`, `apps/web/public/questionarios/financeiro.html`, `apps/web/public/questionarios/index.html` e `apps/web/vite.config.ts`.
- **Navegadores:** só o Chromium do Playwright. Não conferi Firefox nem WebKit, nem o layout no celular.
- **Execução completa:** a suíte da API e a CI no GitHub.
- **Proxy:** `/admin/auditoria` atrás do Caddy, só pelo teste `caddy-routes`.
- **Relatório de entrega do autor:** não está no repositório, e não foi conferido.

**Recomendação:** o achado 1 deve ser corrigido antes do merge, com o teste do cenário E1, e a correção deve ser conferida por uma sessão nova, porque mexe na edição de permissões. Os achados 2 a 4 cabem no mesmo commit ou num seguinte, nesta branch.
