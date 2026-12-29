# F04 — Reescrever as telas do módulo em React contra os endpoints novos (rodar uma vez por módulo)

**Pré-requisitos:** F02, F03 e o módulo correspondente do backend concluído
**Leitura obrigatória do agente:** endpoints e contratos de cada módulo em `docs/spec/`; esta tabela de correspondência; ADR-013 (§2.2 a §2.9)

---

## Prompt

Migre **somente o módulo indicado** em `MÓDULO = <admin | clientes | atendimentos-integracoes | relatorios | processos | recrutamento | artigos-visao-geral>`. Migrar é **reescrever as telas do módulo em React** contra os endpoints novos (ADR-013 §2.9), em `apps/web/src/modules/<diretório>/` (o diretório de cada módulo está no ADR-013 §2.2), usando os tipos gerados e o cliente do F02. Não adapte o script legado aos contratos novos: ele sai neste PR. A ordem dos módulos está no ADR-013 §2.10.

| Chamada legada | Endpoint novo | Observação |
|---|---|---|
| `api('access')` | `GET /api/auth/me` | Já feito no F03 |
| `api('data')` | `GET /api/customers`, `GET /api/operations`, `GET /api/integrations/auvo/sync-state`, `GET /api/overview` | **Não existe mais "baixar tudo"**: carregue sob demanda e paginado |
| `api('customers', …)` | `POST /api/customers` · `POST /api/customers/import` | |
| `api('auvo/configure')` | `PUT /api/integrations/auvo/credentials` | Nunca reexibir os campos salvos |
| `api('auvo/customers-preview')` | `POST /api/integrations/auvo/customers-preview` | |
| `api('auvo/operations')` | `POST /api/integrations/auvo/sync` | Um recurso por chamada (tasks/tickets) |
| `api('auvo/technical-detail')` | `POST /api/operations/{id}/technical-detail` | |
| `api('reports/review')` | `PUT /api/reports/reviews/{operationId}` | Enviar `revision`; tratar 409 |
| `api('reports/notes')` | `PUT /api/reports/{customerId}/notes` | Enviar `revision` |
| `api('articles')` | `GET /api/articles` | |
| `api('admin/users' …)` | `/api/admin/users*` | Convite devolve link para copiar |
| processes `create` / `run/{id}` / `step` / `upload` / `file` / `members` | `POST /api/processes` · `GET /api/processes/{id}` · `PATCH …/steps/{stepId}` · `POST …/files` · `GET /api/processes/files/{id}` · `GET /api/processes/assignees` | Upload multipart |
| recruitment `candidate` / `questionnaire-import` / `assessment-review` / `settings` | `/api/recruitment/candidates` · `/questionnaires/import` · `/assessments/{id}/review` · `/settings` | `import` passa a ser só da conta de serviço |

### Regras
- `api.ts` do módulo com as funções tipadas e as chaves de consulta; os componentes usam só essas funções. Estado de servidor no TanStack Query, como no ADR-013 §2.5.
- Rota `/<módulo>` (id do `SPEC.md` §2.1) carregada sob demanda, com o redirecionamento de `/#/<módulo>` e o menu do shell apontando para ela (ADR-013 §2.3 e §2.6). Busca livre e dado pessoal fora da URL.
- Listas com paginação por cursor ("carregar mais" ou rolagem), filtros enviados à API e não aplicados no cliente sobre a base inteira.
- Concorrência: guarde `revision` de cada entidade editável. Em `409 REVISION_CONFLICT`, mostre "Este registro mudou em outra sessão" com a opção de recarregar, sem perder o texto digitado.
- Cálculos de relatório que passaram para o backend (B06) devem ser **removidos** do front, e a tela consome o resultado pronto. Não mantenha duas implementações.
- Estados de carregamento, vazio e erro em toda tela migrada.
- Só JSX: nada de `innerHTML` nem `dangerouslySetInnerHTML` (ADR-013 §2.7). URL vinda de dado só por `safeExternalUrl()`.
- Ao terminar o módulo, tire do `index.html` o script legado dele e apague o código legado que ele deixou de usar, inclusive os dados fictícios do modo demonstração (ADR-013 §2.13).

### Testes
- Playwright do fluxo principal do módulo.
- Teste de 403 (usuário sem escopo não vê a ação; se forçar a chamada, recebe a mensagem correta).
- Testes de componente (Vitest + Testing Library): estados de carregamento, vazio e erro, `400` virando erro de campo e `409` (ADR-013 §2.8).

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.


## Relatório de entrega: `admin` (piloto)

A F04 da Administração está pronta em `feat/web-admin`, a partir da `Developer` (`fbf0dbf`).

**Verificado no último commit de código (`2d09cfa`):**
- front: `typecheck`, `lint`, `test` (Vitest: 21 arquivos, 219 testes; legados: 10 de 10), `build` e `bundle:check`:
  - o vendor tem 91,0 KiB (limite 100), e a carga inicial de `/admin` é de 112,8 KiB (limite 150);
  - o chunk da Administração tem 11,9 KiB e só carrega na rota; o `admin.js` legado tinha 5,7 KiB;
- API: `typecheck` e `lint` limpos, e `test` com 71 arquivos, 808 testes, 12 pulados, rodado arquivo a arquivo (`vitest run --no-file-parallelism`). Em paralelo, com 0,3 GB livres de 7,7 GB, o `beforeAll` de alguns arquivos de integração passou dos 10 s: 6 arquivos numa rodada e 3 noutra, diferentes a cada vez; sem paralelismo, todos passam. A API e as dependências não mudaram (`git diff origin/Developer...HEAD -- apps/api pnpm-lock.yaml` vazio).

**E2E com Playwright (Chromium), contra a API local e um PostgreSQL descartável:** seed e 11 cenários verdes, três deles novos (`e2e/admin.spec.ts`). Rodou três vezes no `22fc4e2` e uma no `2d09cfa`, depois das correções das revisões, cada vez com banco novo. O 409 do E2E é real: outra sessão salva pela API entre abrir e salvar a edição. A rodada do `2d09cfa` foi com as alterações locais do mantenedor na pasta (`public/legacy/core.js`, `public/questionarios/` e `vite.config.ts`), que não fazem parte da branch.

**Testes que provam o que dizem:** cada correção das revisões foi conferida por mutação (o código volta ao defeito e a suíte falha): 15 mutações, todas pegas.

**Conferência visual** no `22fc4e2` (desktop 1440 px e celular 390 px): lista, convite com `400`, janela do link, confirmação de suspensão e histórico. Dela saíram três ajustes:
- o foco vai para o primeiro campo recusado no `400`;
- as abas deixaram de aparecer sublinhadas;
- o histórico ganhou rótulos para `auth.login`, `auth.login_failed` e `auth.logout` e mostra datas no fuso da empresa.

Ela não foi refeita depois das revisões. O que mudou na tela é o texto do aviso após "Recarregar", o link "Ver só o que … fez" no histórico e a volta do foco ao fechar as janelas.

**Revisão independente** (sessão nova, sem o histórico desta, `DEVELOPER.md` §7.3):
- da branch inteira (`22fc4e2`): [relatório](../../reviews/2026-12-14-feat-web-admin.md). Um achado médio: depois de um `409` e "Recarregar", salvar desfazia o que a outra sessão tinha mudado, inclusive uma permissão retirada. Três baixos: foco perdido ao fechar janelas, duas proteções sem teste (`gcTime: 0` e a confirmação com a `revision` recarregada) e rótulos do histórico que não batiam com a API. Todos corrigidos no `2ef71bf`;
- da correção (`2ef71bf`), que mexe na edição de permissões: [relatório](../../reviews/2026-12-14-feat-web-admin-correcao.md). Os quatro achados foram dados como corrigidos, e apareceram três novos, todos baixos, no "Recarregar": o que se digitava durante a releitura se perdia; num caso da RN-06, Processos e prazos ficava acima da versão atual sem aviso; e o aviso pedia "salve" sem haver o que salvar. Corrigidos no `2d09cfa`, com as notas 3, 6 e 7;
- o `2d09cfa` não teve uma terceira revisão: os achados eram baixos, e cada correção tem teste conferido por mutação.

1. Resumo

- **Administração em React** em `/admin`, carregada sob demanda, pelo cliente da F02 e pelo TanStack Query:
  - lista de usuários paginada por cursor, com a situação filtrada na API;
  - convite com o link de uso único para copiar, edição de nome e permissões, suspensão e reativação, novo link e cancelamento de convite.
- **Histórico de alterações** em `/admin/auditoria` (RF-13), com filtros de ação, período, registro e autor enviados à API.
- **`revision` e `409`:** o conflito mostra "Este registro mudou em outra sessão." e oferece "Recarregar". Ele traz a versão atual e reaplica sobre ela só o que a pessoa mudou, sem apagar o que foi digitado nem desfazer a outra sessão. O `400` aparece em cada campo.
- **Escopos na tela:** sem `admin:edit`, nenhuma ação; o proprietário (RN-03) e o próprio usuário (RN-04) só para consulta; sem `admin:view`, "Área sem permissão".
- **`/#/admin`** redireciona para `/admin`, inclusive vindo de link do legado, e o menu aponta para `/admin`.
- **Saíram** o `admin.js`, os ganchos dele no `internal.js` e o CSS que só ele usava.
- **Peças compartilhadas** para os próximos módulos: janela, estados de carga, vazio e erro, "Carregar mais", erro de mutação com o `409`, `fieldErrors()` e datas no fuso da empresa.

2. Arquivos

Criados
- `apps/web/src/modules/admin/`:
  - `AdminModule.tsx`, `api.ts`, `permissions.ts`, `audit-format.ts` e `draft.ts` (o rascunho reaplicado depois do `409`);
  - `pages/UsersPage.tsx` e `pages/AuditPage.tsx`;
  - `components/`: `AdminTabs.tsx`, `UserCard.tsx`, `UserFormDialog.tsx`, `UserActionDialog.tsx`, `InvitationDialog.tsx` e `PermissionMatrixField.tsx`;
  - testes: `permissions.test.ts`, `audit-format.test.ts`, `draft.test.ts`, `components/reloaded-message.test.ts`, `pages/UsersPage.test.tsx`, `pages/AuditPage.test.tsx` e o apoio `test-utils.ts`.
- `apps/web/src/app/`: `LegacyRoute.tsx`, `ModuleRoute.tsx`, `ModuleLink.tsx` e `shell-context.ts`.
- `apps/web/src/components/`: `Dialog.tsx`, `States.tsx`, `MutationError.tsx`, `PageHead.tsx` e `CopyField.tsx`.
- `apps/web/src/lib/format.ts`, com `format.test.ts`.
- `apps/web/src/api/errors.test.ts` e `apps/web/src/test/dialog.ts`.
- `apps/web/e2e/admin.spec.ts`.
- `docs/reviews/2026-12-14-feat-web-admin.md` e `docs/reviews/2026-12-14-feat-web-admin-correcao.md`.

Alterados
- `apps/web/`:
  - `src/app/App.tsx`, `Shell.tsx`, `nav.ts` e `routes.ts`, e `Shell.test.tsx`;
  - `src/api/errors.ts` (`fieldErrors`, `isRevisionConflict`), `src/components/Icon.tsx` e `src/test/render.tsx` (devolve o `QueryClient`);
  - `src/styles/app.css` (CSS novo) e `src/styles/internal.css` (sai o CSS morto da Administração);
  - `index.html` e `public/legacy/internal.js`;
  - `e2e/seed.setup.ts`, `e2e/env.ts`, `tests/legacy-session.mjs`, `tests/report-view.cjs` e `README.md`.
- Este prompt (relatório).

Apagado
- `apps/web/public/legacy/admin.js`.

3. Decisões que não estavam na documentação

Nenhuma muda requisito, regra ou contrato: a especificação e a API ficam como estão, e não há fragmento de changelog.

- **Módulo:** `admin`, o piloto do ADR-013 §2.10. O prompt não indicava o módulo.
- **Endereços:**
  - `/admin` (usuários) e `/admin/auditoria` (histórico);
  - `/admin/<outro>` e `/#/admin/<outro>` vão para `/admin`;
  - em `/`, se a primeira área liberada já é migrada, o app vai para ela (o legado não desenha nada).
- **Links entre telas.** Módulo migrado usa link do React Router. Tela legada usa `<a href="/#/<módulo>">`, porque o `pushState` não dispara o `hashchange` do legado. Sair de `/admin` para uma tela legada recarrega a página, até o fim da convivência.
- **Link do legado para `#/admin`:** o navegador dispara `popstate` na troca de fragmento, e o React Router vê a mudança e redireciona (E2E). O legado também ouve o `hashchange` e pode desenhar a primeira área liberada por um instante, até o React trocar a tela.
- **Perfis de permissão** são os da API (`presets` em `apps/api/src/modules/access/permissions.ts`, que o `SPEC.md` §2.1 cita). O legado tinha outros. O front espelha a lista, porque não há rota que a devolva:
  - um teste compara com o arquivo da API;
  - o `typecheck` compara os módulos e o "editável" com o OpenAPI.
- **RN-05 e RN-06 na tela,** antes de salvar:
  - módulo só de leitura não oferece "Editar";
  - subir Processos de DP sobe Processos e prazos;
  - baixar Processos e prazos baixa Processos de DP.
- **Edição envia só o que mudou:** o `PATCH` leva a `revision` e só o nome ou só a matriz, se mudaram. Sem mudança, "Salvar alterações" fica desabilitado.
- **409, o padrão para os próximos módulos** (`MutationError`):
  - mantém o rascunho;
  - "Recarregar" busca a versão atual (nova `revision`) e reaplica o rascunho sobre ela (`rebaseDraft`), campo a campo e módulo a módulo. O que a pessoa não mexeu passa a mostrar a versão atual; o que ela mexeu fica. Quando as duas sessões mudaram o mesmo campo, fica o da pessoa, e o aviso diz;
  - a RN-06 é refeita depois disso: só subir Processos de DP puxa Processos e prazos para cima; nos outros casos, o DP baixa até Processos. O aviso diz o que a regra ajustou;
  - o aviso lista o que mudou na outra sessão e, se a versão atual já tem as alterações da pessoa, diz que não há o que salvar;
  - o que se digita enquanto a releitura corre não se perde;
  - "Descartar minhas alterações" volta para a versão atual;
  - se o registro sumiu, avisa e bloqueia o salvar.

  Nas confirmações (suspender, reativar, novo link, cancelar), o `409` recarrega; se a situação já é a pedida, só deixa fechar.
- **Link do convite:**
  - aparece só na janela, nunca na URL nem no cache (a mutação tem `gcTime: 0`);
  - o botão copia pela área de transferência;
  - se a cópia falhar, o texto fica selecionado com a orientação de copiar pelo teclado.
- **Histórico:**
  - o "histórico" do legado virou a aba `/admin/auditoria`;
  - o período usa dias inteiros no fuso da empresa: `from` inclusivo, e `to` é o início do dia seguinte ao "até";
  - o cartão do usuário tem o link "Histórico", que filtra pelo registro, e cada alteração tem "Ver só o que <pessoa> fez", que filtra pelo autor;
  - os rótulos em PT-BR cobrem as ações e os tipos de registro que a API grava. Um teste lê o código da API (só no teste, sem entrar no build) e falha se aparecer uma ação ou um tipo sem rótulo;
  - a URL guarda só código de ação, datas e UUIDs, nunca nome ou e-mail.
- **Fuso de exibição:** `America/Recife`, o mesmo do legado.
- **Sem busca livre e sem contadores** (ativos, suspensos). A API não tem filtro de texto, e contar só as páginas carregadas daria número errado.
- **Contas de serviço sem tela:** o legado não tinha, e a tabela da F04 só mapeia `admin/users`. Seguem pelo comando `pnpm --filter @zartic360/api service-account:create` e pela API.
- **Validação:** só a API valida (formulário `noValidate`). No `400`, o erro aparece em cada campo e o foco vai para o primeiro campo recusado.
- **`<dialog>` nativo** para as janelas. Ao fechar, o foco volta ao botão que abriu a janela. O jsdom não implementa `showModal()`, então os testes de componente usam um polyfill só no teste (`src/test/dialog.ts`), que também leva o foco para dentro da janela.
- **Estrutura** `modules/admin/{pages,components}` do ADR-013 §2.2.
- **E2E:**
  - o seed ganhou um usuário só com `admin:view`;
  - os cenários mexem só no usuário que eles mesmos convidam, porque o `auth.spec.ts` usa os do seed;
  - o 403 forçado é uma chamada direta com a sessão, o cookie CSRF e a Origin do app.

4. Checklist do `AGENTS.md` §6

Build e qualidade
- ✅ `pnpm --filter @zartic360/api typecheck` sem erros.
- ✅ `pnpm --filter @zartic360/api lint` sem erros.
- ✅ `pnpm --filter @zartic360/api test`: 71 arquivos, 808 testes, 12 pulados, arquivo a arquivo (em paralelo, com pouca memória livre, houve tempo esgotado no `beforeAll`; detalhe acima). A API não mudou.
- ✅ Sem `console.log`, `any` ou `TODO` no código novo. Front: `typecheck`, `lint`, `test`, `build` e `bundle:check` limpos. O `audit --prod` não rodou de novo: nenhuma dependência nova.

Segurança
- N/A `config.access`: nenhuma rota de API nova ou alterada. Na tela, as ações seguem os escopos do `/me`, e a API continua decidindo (403 forçado no E2E).
- N/A `organization_id`: nenhuma consulta nova na API.
- ✅ Nenhum segredo em resposta, log, auditoria, URL ou teste:
  - o link do convite fica só na janela, fora da URL e fora do cache (`gcTime: 0`, com teste);
  - a URL do histórico guarda só código de ação, datas e UUIDs;
  - os testes usam dados fictícios (`*.invalid`, "Pessoa Fictícia"), e o `e2e/.seed.json` está fora do git.
- N/A Zod na API: nenhuma entrada nova. No front, nome até 120 e e-mail até 254, como na API, que valida.

Banco
- N/A migration, nomes e transações: o banco não mudou.

Contratos e documentação
- N/A schemas de resposta: a API não mudou. O front usa os tipos do OpenAPI, e o `typecheck` compara a lista de módulos de permissão com eles.
- ✅ Especificação: nenhum requisito, regra ou contrato mudou, então não há fragmento. A tela segue o `docs/spec/identidade.md` (RF-05, RF-11, RF-13, RN-03 a RN-06) e o ADR-013 §2.2–§2.8.
- ✅ ADR: nenhum ADR alterado e nenhuma decisão arquitetural nova.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

Operação
- N/A auditoria: o front não audita. Convite, edição, suspensão e cancelamento já são auditados pela API.
- N/A logs e métricas: nenhuma integração externa nova.
- N/A cache: nenhum cache de servidor novo. O React Query segue o ADR-013 §2.5, e as mutações invalidam as consultas da Administração.

5. Pendências e riscos

- **Painel:** depois do merge, marcar em `docs/TAREFAS-RESTANTES.md` a F04 da Administração (piloto) como feita.
- **Orçamento do chunk:** a Administração em React tem 11,9 KiB, contra 5,7 KiB do `admin.js` (+109%). A carga de `/admin` (112,8 KiB) fica abaixo do limite de 150 KiB. O limite de +15% sobre o legado é meta da F06: os números vão na descrição do PR.
- **Ficou fora, de propósito:**
  - contas de serviço sem tela: seguem pelo comando `pnpm --filter @zartic360/api service-account:create` e pela API;
  - sem busca livre e sem contadores, que a API não oferece.
- **Acabamento para a F06:**
  - ao cancelar um convite, o cartão some e o foco cai no `<body>` (nota 4 da segunda revisão);
  - o polyfill do `showModal` foca o primeiro elemento da janela, e o navegador prefere `[autofocus]`. Hoje nenhuma janela usa `autofocus` (nota 5).
- **Acoplamento só de teste com o código da API:** o `permissions.test.ts` importa o arquivo de perfis da API, e o `audit-format.test.ts` lê o código da API para achar ações e tipos sem rótulo. Ação gravada por constante ou com o literal em outra linha escaparia do segundo. Hoje, nenhuma.
- **Valores crus no histórico:** o `code` de uma falha de sincronização aparece como o código técnico (com o rótulo "Código do erro").
- **Conferência visual** não refeita depois das revisões (texto do aviso após "Recarregar", link do autor no histórico).
- **Testes de integração da API em paralelo** voltaram a estourar os 10 s do `beforeAll` nesta máquina, com 0,3 GB de memória livre. Não é desta branch (a API não mudou), mas vale medir de novo a memória antes de mexer nos tempos.
- **E2E fora da CI**, como na F03: precisa de um PostgreSQL de serviço no job, decisão do mantenedor.
- **Herdado da F03, ainda aberto:** a fonte da marca no celular (`.mobile-wordmark` sem fonte de reserva), no item de fontes da F05.
- **Próximos módulos:** reaproveitam `Dialog`, `States`, `MutationError`, `fieldErrors()`, `format.ts`, `ModuleRoute` e a lista `MIGRATED_MODULE_IDS`. O `rebaseDraft` é da Administração; um módulo com formulário longo e edição concorrente precisa de algo parecido.

## Relatório de entrega: `clientes`

A F04 de Clientes está pronta em `feat/web-clientes`, a partir da `Developer` (`b51e7b9`).

**Verificado no último commit de código (`e28101f`):**
- front: `typecheck`, `lint`, `test` (Vitest: 25 arquivos, 268 testes; legados: 10 de 10), `build` e `bundle:check`:
  - o vendor continua com 91,0 KiB (limite 100), e a carga inicial de `/customers` é de 108,1 KiB (limite 150);
  - o chunk de Clientes tem 6,4 KiB e só carrega na rota. A janela (`Dialog`) virou um chunk compartilhado de 0,7 KiB, e a carga de `/admin` ficou em 113,2 KiB;
- API: `typecheck` e `lint` limpos, e `test` com 71 arquivos, 808 testes, 12 pulados, arquivo a arquivo (`vitest run --no-file-parallelism`). A API e as dependências não mudaram (`git diff origin/Developer...HEAD -- apps/api pnpm-lock.yaml` vazio).

**E2E com Playwright (Chromium), contra a API local e um PostgreSQL descartável:** seed e 14 cenários verdes, três deles novos (`e2e/customers.spec.ts`). Rodou no `25c7c88` e de novo no `e28101f`, depois das correções da revisão, cada vez com banco novo.

**Testes que provam o que dizem:** mutações no código novo (o código volta ao defeito e a suíte falha):
- 18 antes da revisão, 16 pegas. Das duas que passaram, uma era equivalente: a página já tira os espaços da busca antes da API. A outra revelou código sem uso, a proteção contra fórmula no modelo CSV, que é texto fixo, e ele saiu;
- 12 depois da revisão, nas seis lacunas apontadas e nas correções, todas pegas. A limpeza do campo do arquivo (nota 9 da revisão) ficou sem teste: no jsdom, escolher de novo o mesmo arquivo dispara o `change` de qualquer jeito, então o teste não provaria nada.

**Conferência visual** no `25c7c88` (desktop 1440 px e celular 390 px): lista, vazio, cadastro com `400`, conferência da importação, Auvo sem credencial e sem resultado. Dela saíram dois ajustes, no `e28101f`:
- na tela legada de Integrações, o botão "Importar por arquivo CSV" usava a ação `import`, que saiu com o código de Clientes, e não fazia nada. Ele e o link do Auvo viraram um só link, "Importar clientes";
- esse link aparecia sublinhado (`a.button` não tinha regra).

A tela de Integrações foi conferida de novo depois da correção. O resto da tela de Clientes mudou só em texto e no botão da importação vazia, cobertos por teste.

**Revisão independente** (sessão nova, sem o histórico desta, `DEVELOPER.md` §7.3) da branch inteira (`25c7c88`): [relatório](../../reviews/2026-12-14-feat-web-clientes.md). Nenhum achado alto ou médio. Quatro baixos, todos corrigidos no `e28101f`:
- a importação vazia do Auvo dizia "Importação concluída";
- CSV em Windows-1252 perdia os acentos;
- seis proteções da importação sem teste;
- a busca testada no relógio real.

Das nove notas, três viraram correção (cabeçalho com `id` e `auvo_id`, escolher de novo o mesmo arquivo, texto da falha parcial) e quatro são decisões para o mantenedor (item 5). O `e28101f` não teve segunda revisão: não toca área sensível, e cada correção tem teste conferido por mutação.

1. Resumo

- **Clientes em React** em `/customers`, carregado sob demanda, pelo cliente da F02 e pelo TanStack Query:
  - lista paginada por cursor, com "Carregar mais";
  - busca por nome ou documento enviada à API, fora da URL, e situação (ativos ou inativos) na URL.
- **Cadastro manual:** só os campos preenchidos vão para a API. O `400` aparece no campo, com foco nele, e o botão fica travado enquanto salva.
- **Importação:**
  - por CSV lido no navegador, ou pela consulta ao Auvo (que exige também `integrations:edit`);
  - conferência antes de gravar e gravação em lotes de até 1000;
  - erro com a linha do arquivo ou o ID do Auvo, e na falha parcial o que já foi gravado;
  - modelo CSV para baixar.
- **`409`: N/A.** A API de Clientes não tem edição (`GET`, `POST` e `POST /import`), então nenhuma escrita usa `revision`.
- **Escopos na tela:** sem `customers:edit`, nenhuma ação; sem `customers:view`, "Área sem permissão" e nenhuma chamada a `/api/customers`.
- **`/#/customers`** redireciona para `/customers`, e o menu aponta para `/customers`.
- **Saíram** o código de Clientes do `internal.js` e o `parseCsv` do `reporting.js`.

2. Arquivos

Criados
- `apps/web/src/modules/customers/`:
  - `CustomersModule.tsx`, `api.ts`, `csv.ts` (leitura do CSV e modelo) e `import.ts` (lotes e erros por linha);
  - `pages/CustomersPage.tsx`;
  - `components/`: `CustomerTable.tsx`, `CustomerFormDialog.tsx` e `ImportDialog.tsx`;
  - testes: `csv.test.ts`, `import.test.ts` e `pages/CustomersPage.test.tsx`.
- `apps/web/src/lib/`: `download.ts`, `use-debounced-value.ts` e `use-debounced-value.test.ts`.
- `apps/web/e2e/customers.spec.ts`.
- `docs/reviews/2026-12-14-feat-web-clientes.md`.

Alterados
- `apps/web/`:
  - `src/app/App.tsx` e `routes.ts`, e `Shell.test.tsx` (o exemplo de módulo legado passou para Atendimentos);
  - `src/components/Icon.tsx` (ícone `search`) e `src/styles/app.css`;
  - `src/test/api-stub.ts` (a API simulada dos testes de módulo, agora compartilhada) e `src/modules/admin/test-utils.ts`, que passou a usá-la;
  - `public/legacy/internal.js` e `public/legacy/reporting.js`;
  - `e2e/auth.spec.ts`, `tests/legacy-session.mjs`, `tests/reporting.cjs` e `README.md`.
- Este prompt (relatório).

3. Decisões que não estavam na documentação

Nenhuma muda requisito, regra ou contrato: a especificação e a API ficam como estão, e não há fragmento de changelog. A importação em lotes de até 1000 já está na especificação (`docs/spec/auvo-atendimentos.md`, pré-visualização do RF-23).

- **Endereços:** `/customers`. Qualquer `/customers/<outro>` vai para `/customers`.
- **Busca:**
  - o texto fica só no estado da tela, nunca na URL, e vai à API depois de 300 ms sem digitar, sem espaços nas pontas;
  - enquanto a nova página chega, a lista anterior continua na tela, com "Buscando…";
  - a API busca por nome e documento (RF-20). O legado também filtrava por ID de origem, cidade e contato, no navegador (item 5).
- **Situação:** filtro novo ("Todas as situações", "Ativos", "Inativos"), em `?active=`, porque a API oferece e não identifica ninguém.
- **Sem contador** ("N clientes nesta visualização", do legado): a API não devolve o total, e contar só as páginas carregadas daria número errado.
- **Tabela:** as colunas do legado, mais "Documento". Saiu a coluna "Prestação de contas" com "Ver relatório" (item 5).
- **Leitura do CSV no navegador,** como no legado, com o mesmo resultado em todos os casos que a revisão comparou:
  - separador `;` ou `,` pela primeira linha, aspas, BOM e quebra de linha dentro de aspas;
  - os mesmos apelidos de coluna. Com `id` e `auvo_id` no mesmo arquivo, o ID vem do `auvo_id`;
  - arquivo com `auvo_id` (ou `id_auvo`) entra com origem Auvo; os outros, com origem Arquivo CSV. A tela avisa;
  - "não", "false", "0" e "inativo" marcam inativo; campo vazio não vai para a API;
  - limites de 1,5 MB e 1000 linhas, iguais aos do legado;
  - arquivo que não é UTF-8 é lido como Windows-1252, o "CSV" que o Excel em português salva por padrão;
  - IDs repetidos e linhas sem ID ou nome são recusados antes de chamar a API, com a linha do arquivo.
- **Gravação em lotes:**
  - em sequência, de até 1000, com "Gravando o lote X de Y…";
  - na falha, a mensagem diz quais lotes já foram gravados e que reimportar não os repete (é atualização por origem e ID);
  - o `400` vira uma lista "Linha N, campo: mensagem" (até 20), com a linha do arquivo ou a posição na lista do Auvo;
  - a lista de clientes é relida também na falha, porque os lotes anteriores podem ter sido gravados.
- **Janela de importação:** não fecha enquanto grava; com o Auvo sem clientes, avisa e não oferece importar.
- **Consulta ao Auvo:**
  - o botão só aparece com `customers:edit` e `integrations:edit`, como a rota. Sem isso, a janela explica o que falta;
  - no `422` (sem credencial), a mensagem da API e, com `integrations:view`, o link "Abrir Integrações".
- **Modelo CSV:** UTF-8 com BOM, `;` e CRLF, com uma linha de exemplo fictícia, baixado por `blob:`.
- **Tela legada de Integrações:** "Consultar clientes Auvo" e "Importar por arquivo CSV" viraram um link, "Importar clientes", para `#/customers`, com `customers:edit`. O teste legado falha se uma ação de Clientes removida ainda aparecer no `internal.js`.
- **Testes:** a API simulada no `fetch` (`stubModuleApi`, `callsOf`, `validationError`) saiu da Administração para `src/test/api-stub.ts`, para os próximos módulos. A busca é testada com relógio falso.

4. Checklist do `AGENTS.md` §6

Build e qualidade
- ✅ `pnpm --filter @zartic360/api typecheck` sem erros.
- ✅ `pnpm --filter @zartic360/api lint` sem erros.
- ✅ `pnpm --filter @zartic360/api test`: 71 arquivos, 808 testes, 12 pulados, arquivo a arquivo. A API não mudou.
- ✅ Sem `console.log`, `any` ou `TODO` no código novo. Front: `typecheck`, `lint`, `test`, `build` e `bundle:check` limpos. O `audit --prod` não rodou de novo: nenhuma dependência nova.

Segurança
- N/A `config.access`: nenhuma rota de API nova ou alterada. Na tela, as ações seguem os escopos do `/me`, e a API continua decidindo (`403` forçado no E2E, em cadastro, importação e consulta ao Auvo).
- N/A `organization_id`: nenhuma consulta nova na API.
- ✅ Nenhum segredo nem dado pessoal em resposta, log, auditoria, URL ou teste:
  - a busca fica fora da URL, que guarda só `?active=true|false`;
  - o conteúdo do CSV fica só na memória da janela;
  - os testes usam dados fictícios (`*.invalid`, nomes e documentos inventados), e o `e2e/.seed.json` está fora do git.
- N/A Zod na API: nenhuma entrada nova. No front, os limites são os da API (nome e demais campos 250, documento 30, busca 120), mais 1,5 MB e 1000 linhas no CSV. Quem valida é a API.

Banco
- N/A migration, nomes e transações: o banco não mudou.

Contratos e documentação
- N/A schemas de resposta: a API não mudou. O front usa os tipos gerados do OpenAPI.
- ✅ Especificação: nenhum requisito, regra ou contrato mudou, então não há fragmento. A tela segue o `docs/spec/clientes.md` (RF-20 a RF-23, RN-20 e RN-21), a pré-visualização do `docs/spec/auvo-atendimentos.md` e o ADR-013 §2.2–§2.8.
- ✅ ADR: nenhum ADR alterado e nenhuma decisão arquitetural nova.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

Operação
- N/A auditoria: o front não audita. Cadastro e importação já são auditados pela API (`customer.created`, `customer.imported`).
- N/A logs e métricas: nenhuma integração externa nova. A pré-visualização do Auvo já existe na API.
- N/A cache: nenhum cache de servidor novo. O React Query segue o ADR-013 §2.5, e cadastro e importação invalidam as consultas de Clientes.

5. Pendências e riscos

- **Painel:** depois do merge, marcar em `docs/TAREFAS-RESTANTES.md` a F04 de Clientes como feita.
- **Decisões para o mantenedor** (notas 5 a 7 da revisão; nenhuma muda o código desta branch):
  - **"Ver relatório":** saiu da lista, porque os relatórios ainda são legados e guardam o cliente escolhido só na memória do `internal.js`. Sugestão: na F04 de `relatorios`, um link `/reports?customerId=<uuid>` (UUID não identifica pessoa);
  - **busca pelo ID do Auvo, cidade e contato:** a API busca só nome e documento (RF-20). Se a equipe precisar achar o cliente pelo ID do Auvo, é uma mudança da API e do RF-20, numa tarefa própria;
  - **colunas extras do CSV e `attributes`:** o leitor ignora colunas fora dos apelidos, como o legado. Um cliente vindo da consulta ao Auvo guarda `attributes.externalId`, e reimportá-lo por CSV com `auvo_id` apaga esse campo. Hoje nada lê o `externalId`. Escolher entre levar as colunas extras para `attributes` ou dizer na especificação que o CSV não preserva o campo.
- **Tela legada de Integrações:** o link "Importar clientes" leva à tela de Clientes, onde ainda é preciso clicar em "Importar clientes" e "Consultar clientes do Auvo". Fica assim até a F04 de `atendimentos-integracoes`.
- **Links do legado para `#/customers`** (card da visão geral, "Ir para clientes" nos relatórios): passam pelo redirecionamento. Como na Administração, o legado pode desenhar a primeira área liberada por um instante antes de o React trocar a tela.
- **Tabela no celular:** rola na horizontal (largura mínima de 620 px), como no legado. Acabamento para a F06.
- **Orçamento:** o chunk de Clientes tem 6,4 KiB. O limite de +15% sobre o legado é da F06 e compara o grupo do `internal.js` inteiro quando o último módulo dele migrar; os números vão na descrição do PR.
- **E2E fora da CI**, como na Administração: precisa de um PostgreSQL de serviço no job, decisão do mantenedor.
- **`eslint .` local** analisa arquivos ignorados pelo git (o ESLint *flat* não lê o `.gitignore`). Pôr `playwright-report/` nos `ignores` do `eslint.config.js` evitaria isso, numa tarefa à parte.

## Relatório de entrega: `atendimentos-integracoes`

A F04 de Atendimentos e Integrações está pronta em `feat/web-atendimentos-integracoes`, a partir da `Developer` (`4e398d4`).

**Verificado no último commit de código (`b06984c`):**
- front: `typecheck`, `lint`, `test` (Vitest: 31 arquivos, 317 testes; legados: 10 de 10), `build` e `bundle:check`:
  - o vendor continua com 91,0 KiB (limite 100). A carga inicial de `/records` é de 109,8 KiB e a de `/integrations`, de 110,3 KiB (limite 150);
  - os chunks de Atendimentos (4,2 KiB) e Integrações (4,9 KiB) só carregam na rota. Os estados de tela (`States`, 4,1 KiB) e o pedido de importação (0,1 KiB) viraram chunks compartilhados. `/customers` ficou em 109,4 KiB (era 108,1) e `/admin` em 114,2 KiB (era 113,2);
- API: `typecheck` e `lint` limpos, e `test` com 71 arquivos, 810 testes, 12 pulados, no `4dfee26`. A API não mudou depois dele.

**E2E com Playwright (Chromium), contra a API local e um PostgreSQL descartável:** seed e 17 cenários verdes, três deles novos (`e2e/operations.spec.ts`). Rodou no `90316df`, no `72fed68`, no `7630526` e no `b06984c`, cada vez com banco novo. No `72fed68` ele pegou um defeito real que o Vitest não via: com dois filtros mudados em sequência rápida, o segundo desfazia o primeiro (corrigido no `7630526`).

**Testes que provam o que dizem:** mutações no código novo (o código volta ao defeito e a suíte falha):
- 7 antes da revisão. Uma passou de verdade: o botão "Configurar Auvo" escondido sem `integrations:edit`, sem teste para quem importa clientes mas não edita Integrações. O teste entrou e a mutação passou a ser pega. Outra mexia só num tipo e foi refeita na linha do cálculo, pega;
- 17 depois da revisão: as 13 que a revisão apontou, a credencial de volta às `variables` da mutação, e a validação de dia, de UUID e o aviso de substituição. Todas pegas. Para a do pedido de importação (I18), o `LocationProbe` dos testes passou a expor o `state` da navegação;
- 1 na correção dos filtros seguidos, pega no teste do hook e no da tela;
- 3 depois da revisão curta (R1 a R3), todas pegas.

**Conferência visual** no `7630526` (desktop 1440 px e celular 390 px), 15 telas em cada: Integrações (estado, credencial com `400`, sincronização e resultado, conferência, ajuda) e Atendimentos (lista, busca de cliente, filtros, ficha gravada, ficha com `422`, período invertido, chamado). Dela saiu um ajuste: no celular, a conferência rolava de lado e escondia a coluna das visitas, onde aparece a falha. Agora cada mês empilha chamados e visitas, com o nome de cada um. A visão geral legada mostra "Recurso não encontrado.", como antes desta branch: ela ainda chama `/api/internal/data` (painel, "Rotas antigas").

**Revisão independente** (sessão nova, sem o histórico desta, `DEVELOPER.md` §7.3) da branch inteira (`90316df`): [relatório](../../reviews/2026-12-15-feat-web-atendimentos-integracoes.md). Nenhum achado alto, um médio e quatro baixos, todos corrigidos no `72fed68`:
- **médio:** depois de um `400` ou `502`, a API Key e o API Token ficavam nas `variables` da mutação, no cache do React Query, enquanto a janela ficava aberta. Agora o envio passa por uma referência que a requisição lê e zera, e os testes conferem o cache com a janela aberta;
- a situação da linha calculada com hora zero enquanto a lista do filtro anterior fica na tela;
- dia e UUID da URL que a API recusaria passavam no front;
- treze proteções sem teste;
- a busca de cliente testada no relógio real.

**Revisão curta do `72fed68`** (outra sessão nova), por tocar o tratamento da credencial: seção "Revisão do commit de correções" no mesmo relatório. O achado médio está corrigido: a credencial não fica em `variables`, cache, erro, `Request` nem DOM depois do envio. Nenhum achado alto ou médio. Três baixos, corrigidos no `b06984c`:
- **R1:** sem rede, o React Query pausava o envio antes de chamá-lo, com a credencial guardada, e o mandava sozinho quando a rede voltasse, mesmo com a janela fechada. Agora sai na hora (`networkMode: 'always'`);
- **R2:** durante o "Buscando…", a situação voltava à hora da abertura da tela, e não à da última leitura;
- **R3:** o teste já não falhava sem o `gcTime: 0`.

Dois commits ficaram sem revisão:
- O `7630526` não toca área sensível (filtros na URL e CSS). As duas mudanças têm teste conferido por mutação e passaram no E2E e na conferência visual.
- O `b06984c` toca a janela de credenciais, mas aplica a correção que a revisão curta propôs e validou numa cópia. Cada mudança tem teste conferido por mutação.

1. Resumo

- **Atendimentos em React** em `/records` e **Integrações** em `/integrations`, carregados sob demanda, pelo cliente da F02 e pelo TanStack Query.
- **Atendimentos:**
  - lista paginada por cursor, com "Carregar mais"; cada linha mostra título, número no Auvo, cliente, data, situação e responsável;
  - filtros de tipo, período (dias) e cliente enviados à API. Na URL vão só o tipo, as datas e o UUID do cliente; o texto da busca de cliente fica na tela;
  - o atendimento abre numa janela com os dados e a ficha técnica. "Consultar ficha do Auvo" só na tarefa e só com `records:edit` ou `reports:edit`.
- **Integrações:**
  - estado da conexão; credenciais testadas e salvas pela API, em campos de senha limpos a cada tentativa, sem nada guardado no navegador;
  - sincronização por competência, chamados e depois visitas: a falha de uma etapa não bloqueia a outra, e o resultado de cada uma fica na tela;
  - conferência por competência, e o atalho "Importar clientes", que abre a importação na tela de Clientes.
- **API:** `Operation` ganhou `customerName`, o nome do cliente vinculado, para a lista mostrar o cliente sem outra consulta (decisão do mantenedor). Especificação e fragmento do changelog atualizados.
- **`409`: N/A.** Nada editável aqui tem `revision`: a credencial é "a última gravação vence" (`docs/spec/auvo-atendimentos.md`), e o `409` da sincronização (outra execução em andamento) aparece na etapa.
- **Saíram** do `internal.js` as telas, janelas, formulários e ações de Atendimentos e Integrações, e o CSS que ficou sem uso.

2. Arquivos

Criados
- `apps/web/src/modules/operations/`:
  - `OperationsModule.tsx`, `api.ts` e `status.ts` (situação, número e cliente da linha);
  - `pages/RecordsPage.tsx`;
  - `components/`: `OperationList.tsx`, `OperationDialog.tsx` e `CustomerFilter.tsx`;
  - testes: `status.test.ts` e `pages/RecordsPage.test.tsx`.
- `apps/web/src/modules/integrations/`:
  - `IntegrationsModule.tsx`, `api.ts` e `sync-state.ts` (selos da sincronização e conferência por mês);
  - `pages/IntegrationsPage.tsx`;
  - `components/`: `CredentialsDialog.tsx`, `SyncDialog.tsx`, `SyncCoverage.tsx` e `HelpDialog.tsx`;
  - testes: `sync-state.test.ts` e `pages/IntegrationsPage.test.tsx`.
- `apps/web/src/modules/customers/open-import.ts`.
- `apps/web/src/lib/`: `period.ts` e `use-search-param.ts`, com testes.
- `apps/web/e2e/operations.spec.ts`.
- `docs/changelog/unreleased/feat-web-atendimentos-integracoes.md` e `docs/reviews/2026-12-15-feat-web-atendimentos-integracoes.md`.

Alterados
- `apps/api/`:
  - `src/modules/operations/`: `operations.schemas.ts`, `operations.repository.ts`, `operations.service.ts` e `operations.service.test.ts`;
  - `src/modules/reports/`: `reports.schemas.ts` e `reports.service.ts` (continuam com o `Operation` sem o nome);
  - `test/fakes/operations-uow.ts`, `test/integration/operations.test.ts` e `openapi.json`.
- `apps/web/`:
  - `src/api/schema.d.ts` (gerado);
  - `src/app/App.tsx`, `routes.ts` e `Shell.test.tsx` (o exemplo de módulo legado passou para Relatórios);
  - `src/modules/customers/pages/CustomersPage.tsx` e o teste;
  - `src/styles/app.css`, `internal.css` e `styles.css`;
  - `src/test/render.tsx` (o `state` da navegação no `LocationProbe`);
  - `public/legacy/internal.js`;
  - `e2e/env.ts`, `e2e/seed.setup.ts`, `tests/legacy-session.mjs`, `tests/legacy-bridge.mjs` e `README.md`.
- `docs/spec/auvo-atendimentos.md`.
- Este prompt (relatório).

3. Decisões que não estavam na documentação

- **`customerName` na API** (mudança aditiva de contrato, escolhida pelo mantenedor): nome atual do cliente vinculado ou `null`, na lista e na resposta da ficha técnica, por junção com `customers` filtrada pela organização. O `ReportOperation` não muda. Está em `docs/spec/auvo-atendimentos.md` e no fragmento do changelog.
- **Endereços e diretórios:** `/records` e `/integrations`; os diretórios seguem o ADR-013 §2.2 (`operations` e `integrations`). Qualquer sub-rota volta à raiz do módulo.
- **Filtros de Atendimentos:**
  - tipo ("Todos os registros", "Chamados", "Visitas / tarefas"), período em dias inclusivos (`from`/`to`) e cliente, todos na API e na URL. Período invertido avisa e não consulta. Valor da URL que a API recusaria é ignorado;
  - o cliente é escolhido numa busca por nome ou documento (`GET /api/customers`, 8 resultados, 300 ms sem digitar), com `customers:view` ou `reports:view`, como a rota. O nome mostrado vem da escolha ou do `customerName` dos atendimentos;
  - mudanças seguidas na URL não se desfazem (`useSearchParam`).
- **Saíram do legado sem substituto** (item 5):
  - a busca livre (número, título, responsável), porque a API não tem `q` em `/api/operations`;
  - os filtros de situação ("Em aberto", "Atrasados", "Concluídos"), que o legado aplicava no navegador sobre a base inteira;
  - o contador de registros e o "Histórico de importações", substituído pela conferência por competência.
- **Situação na linha** (`status.ts`), a partir dos campos da API: tarefa finalizada, aberta ou "A conferir"; chamado "A conferir" enquanto `needsMapping` (RN-27), senão concluído, atrasado ou em andamento, pela hora da leitura.
- **Ficha técnica:** consultada no Auvo só a pedido, substitui a anterior, mostra relato, respostas e horários, e relê a lista. O `422` e o `502` aparecem na janela, com o código.
- **Credenciais:** campos `password` com `autoComplete="new-password"`, limpos a cada envio; o corpo não vira `variables` da mutação, e a mutação sai do cache ao fechar. O `400` vai ao campo, com foco. A janela não fecha durante o teste. Com o estado da conexão desconhecido, avisa que a conexão nova substitui a atual.
- **Sincronização:** competência sugerida é o mês corrente no fuso da empresa, entre `2020-01` e ele; chamados e depois visitas, ou só um. O `400` para na primeira etapa; os outros erros ficam na etapa. A janela não fecha durante a execução. Ao terminar, relê a conferência e as listas de Atendimentos.
- **Conferência:** uma linha por competência, com chamados e visitas lado a lado (empilhados no celular); a carteira de clientes fica de fora. Em Atendimentos, um resumo com as seis etapas mais recentes.
- **"Importar clientes":** link para `/customers` com `state` de navegação (fora da URL) que abre a importação, com `customers:edit`. O pedido sai do histórico ao chegar: recarregar ou voltar não reabre a janela.
- **Visão geral legada:** os cartões levam à lista sem filtro e as linhas de "Atendimentos em destaque" deixaram de abrir o atendimento legado (item 5).

4. Checklist do `AGENTS.md` §6

Build e qualidade
- ✅ `pnpm --filter @zartic360/api typecheck` sem erros.
- ✅ `pnpm --filter @zartic360/api lint` sem erros.
- ✅ `pnpm --filter @zartic360/api test`: 71 arquivos, 810 testes, 12 pulados.
- ✅ Sem `console.log`, `any` ou `TODO` no código novo. Front: `typecheck`, `lint`, `test`, `build` e `bundle:check` limpos. Nenhuma dependência nova.

Segurança
- N/A `config.access`: nenhuma rota nova nem escopo alterado. A rota de atendimentos só ganhou um campo na resposta. Na tela, as ações seguem os escopos do `/me`, e a API continua decidindo (`403` forçado no E2E em credenciais, sincronização e ficha).
- ✅ `organization_id`: a junção nova com `customers` compara a organização do atendimento e a do cliente, além da FK composta; o teste de integração confere o nome.
- ✅ Nenhum segredo nem dado pessoal em resposta, log, auditoria, URL ou teste:
  - a credencial não fica em estado, cache nem URL depois do envio (teste com a janela aberta e fechada);
  - na URL vão só tipo, datas e UUID; a busca de cliente fica na tela;
  - o E2E nunca envia credencial que pareça válida, e os testes usam dados fictícios.
- ✅ Zod: o schema de resposta de `Operation` declara `customerName`. No front, os limites são os da API (credencial 2000, busca 120).

Banco
- N/A migration: nenhuma tabela ou coluna nova; só uma junção na leitura.
- N/A nomes e transações: idem.

Contratos e documentação
- ✅ Schema de resposta, `openapi.json` e `schema.d.ts` atualizados; o teste do arquivo OpenAPI confere.
- ✅ Especificação: `docs/spec/auvo-atendimentos.md` (contrato de `Operation`) e o fragmento `docs/changelog/unreleased/feat-web-atendimentos-integracoes.md`.
- ✅ ADR: nenhum ADR alterado e nenhuma decisão arquitetural nova.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

Operação
- N/A auditoria: o front não audita; credencial, sincronização e ficha já são auditadas pela API.
- N/A logs e métricas: nenhuma integração externa nova.
- N/A cache de servidor: nenhum novo. No React Query, sincronização e ficha invalidam as consultas de Atendimentos e da conferência.

5. Pendências e riscos

- **Painel:** depois do merge, marcar em `docs/TAREFAS-RESTANTES.md` a F04 de Atendimentos e Integrações como feita.
- **Decisões para o mantenedor** (nota 6 da revisão; nenhuma muda o código desta branch):
  - **busca livre em Atendimentos** (número da OS ou do chamado, título, responsável): exige `q` em `GET /api/operations`, mudança da API e do RF-35, numa tarefa própria;
  - **filtros de situação** ("Em aberto", "Atrasados", "Concluídos"): dependem do mapeamento dos campos do AuvoDesk (RN-27); hoje todo chamado fica "A conferir";
  - **visão geral:** os cartões não filtram mais a lista e as linhas de destaque não abrem o atendimento. Fica para a F04 de `artigos-visao-geral`, que pode levar a `/records?kind=ticket` e abrir o atendimento por id.
- **Ficha técnica no relatório:** o relatório legado ainda chama `/api/internal/auvo/technical-detail`. Sai na F04 de `relatorios`.
- **Dados fictícios do `internal.js` (`demo()`, `status`, `chip`):** ficam, porque a visão geral e os relatórios legados ainda os usam (ADR-013 §2.13).
- **Orçamento:** os chunks de Atendimentos (4,2 KiB) e Integrações (4,9 KiB). O limite de +15% sobre o legado é da F06 e mede o grupo do `internal.js` inteiro quando o último módulo dele migrar.
- **E2E fora da CI**, como nos módulos anteriores: precisa de um PostgreSQL de serviço no job, decisão do mantenedor.
- **Campo de data no Chromium do E2E** aparece como `mm/dd/yyyy` (o idioma do navegador de teste); no navegador da equipe segue o idioma dele.

## Relatório de entrega: `relatorios`

A F04 de Relatórios está pronta em `feat/web-relatorios`, a partir da `Developer` (`dac471a`).

**Verificado no último commit de código (`007b315`):**
- front: `typecheck`, `lint`, `test` (Vitest: 36 arquivos, 387 testes; legados: 6 de 6), `build` e `bundle:check`:
  - o vendor continua com 91,0 KiB (limite 100). A carga inicial de `/reports` é de 124,7 KiB (limite 150), com o chunk de Relatórios (18,5 KiB) só na rota;
  - `/customers` ficou em 109,7 KiB (era 109,4), `/records` e `/integrations` em 110,9 KiB (eram 109,8 e 110,3) e `/admin` em 114,8 KiB (era 114,2): o filtro de cliente e o download viraram chunks compartilhados, e o `format` ganhou as horas do formulário;
  - os scripts legados carregados caíram de 47,9 KiB para 24,5 KiB (gzip);
- API: `typecheck` e `lint` limpos, e `test` com 74 arquivos, 909 testes, 12 pulados.

**E2E com Playwright (Chromium), contra a API local e um PostgreSQL descartável:** seed e 20 cenários verdes, três deles novos (`e2e/reports.spec.ts`), com banco novo. O de Relatórios rodou de novo, sozinho e com banco novo, depois de um ajuste só de tipos no spec.

**Conferência visual** (desktop 1440 px e celular 390 px, e a mídia de impressão): tela vazia, controles, aviso de cobertura, as 12 seções do documento com uma ficha conferida, as duas janelas e a versão impressa. Dela saiu um ajuste: na impressão, o texto secundário das linhas do registro saía maior que a linha principal (CSS legado); agora acompanha. A janela da ficha, contra a API real, mostrou o `400` no campo certo ("Toda ação precisa de responsável e prazo.").

**Não rodaram nesta entrega:** a revisão independente (fica a critério do mantenedor) e os testes de mutação que os módulos anteriores fizeram.

1. Resumo

- **Relatórios em React** em `/reports`, carregado sob demanda, com `/#/reports` redirecionado e o item do menu apontando para ele.
- **O relatório vem pronto da API** (`GET /api/reports/{customerId}`): o navegador só mostra. Saíram do front o cálculo (`reporting.js`, `report360.js`), a tela, os formulários e o CSV montado no navegador.
- **Cliente e período na URL** só como UUID e datas (`?customerId&month` ou `?customerId&from&to`). Período que a API recusaria mostra a mensagem dela e não vira consulta.
- **Ficha conferida por OS e revisão do período** com `reports:edit`: `revision` enviada, `400` no campo com foco, `409` com "Recarregar" que reaplica o rascunho parte a parte sem perder o texto.
- **"Consultar fichas completas e reanalisar"** com `records:edit` ou `reports:edit`: uma OS por vez, para na primeira falha.
- **CSV da API** (bytes e nome como vieram) e **impressão** com o registro inteiro e o título do documento.
- **Clientes:** "Ver relatório" em cada linha, com `reports:view`.
- **API:** o `Report` ganhou o endereço e a cidade do cliente, para a identificação do relatório impresso (mudança aditiva; cache `report:v3`).

2. Arquivos

Criados
- `apps/web/src/modules/reports/`:
  - `ReportsModule.tsx`, `api.ts`, `period.ts` (período da URL e regras da API), `labels.ts` (textos e rótulos, registro consolidado) e `draft.ts` (rascunho da ficha, corpo da revisão, reaplicação depois do `409`);
  - `pages/ReportsPage.tsx`;
  - `components/`: `ReportDocument.tsx`, `ReportOverview.tsx` (seções 1 a 3), `ReportRecords.tsx` (4 e 5), `ReportAppendix.tsx` (6 a 12), `report-parts.tsx`, `form-fields.tsx`, `ReviewDialog.tsx` e `NotesDialog.tsx`;
  - testes: `period.test.ts`, `labels.test.ts`, `draft.test.ts`, `pages/ReportsPage.test.tsx` e o relatório fictício `test-report.ts`.
- `apps/web/src/lib/`: `safe-url.ts` (com teste) e `uuid.ts`.
- `apps/web/e2e/reports.spec.ts`.
- `docs/changelog/unreleased/feat-web-relatorios.md`.

Alterados
- `apps/api/`:
  - `src/modules/reports/`: `reports.repository.ts`, `reports.schemas.ts`, `reports.service.ts` e `reports.service.test.ts`;
  - `src/infra/cache/cache.ts` (chave `report:v3`);
  - `test/fakes/reports-uow.ts`, `test/integration/reports.test.ts`, `openapi.json` e `test/fixtures/reports/generate-golden.cjs` (lê o código da versão Sites do histórico).
- `apps/web/`:
  - `src/api/schema.d.ts` (gerado);
  - `src/app/App.tsx`, `routes.ts` e `Shell.test.tsx` (o exemplo de módulo legado passou para Processos);
  - `src/lib/`: `download.ts`, `format.ts` (horas do formulário no fuso da empresa) e `use-search-param.ts` (várias chaves numa só navegação), com os testes;
  - `src/modules/customers/`: `components/CustomerTable.tsx`, `pages/CustomersPage.tsx` e o teste, e `csv.ts` (comentário);
  - `src/modules/operations/`: `components/CustomerFilter.tsx` (rótulos por parâmetro) e `pages/RecordsPage.tsx` (`uuidOrNull`);
  - `src/styles/app.css` e `internal.css`;
  - `index.html`, `public/legacy/internal.js`, `tests/legacy-session.mjs`, `e2e/env.ts`, `e2e/seed.setup.ts` e `README.md`.
- `docs/spec/relatorios.md`.
- Este prompt (relatório).

Removidos
- `apps/web/public/legacy/`: `reporting.js`, `report360.js`, `report360-ui.js` e `report360-forms.js`.
- `apps/web/tests/`: `report-view.cjs`, `report360.cjs`, `report-cases.cjs`, `reporting.cjs` e `fixtures/` (`report.json`, `report360.json`). O cálculo que eles cobriam é testado na API, pelos golden tests contra o código da versão Sites.

3. Decisões que não estavam na documentação

- **Endereço e cidade no `Report`** (mudança aditiva de contrato, proposta na entrega e aprovada pelo mantenedor no PR #32): o relatório legado mostrava o endereço do cliente, e o `Report` só trazia o nome. `customer.address` e `customer.city` vêm do cadastro (ou `null`), na mesma consulta filtrada pela organização. A chave do cache passou a `report:v3`, porque um relatório guardado na `v2` não passaria no schema da resposta. Está em `docs/spec/relatorios.md` e no fragmento do changelog. Na tela: endereço, senão cidade, senão "Não informado no cadastro".
- **Período:** "Mês" (competência, de `2020-01` ao mês corrente) ou "Intervalo de datas". Sem nada na URL, o mês corrente no fuso da empresa. Trocar de modo leva as datas junto.
- **Filtros do registro consolidado** (sistema, situação, busca): valem dentro do relatório carregado, sem nova consulta e fora da URL, como na versão Sites. Os indicadores continuam sendo do período inteiro. Voltam ao padrão ao trocar de cliente ou período, e a impressão sai sempre sem eles.
- **Ficha conferida:**
  - sem revisão gravada, o formulário abre com a revisão sugerida pela análise da API (RN-37), com aviso. O plano de ação sugerido (RN-39) aparece só como referência, nunca preenchido;
  - "Preencher campos vazios com as sugestões" (RN-34) só aparece sem revisão gravada;
  - as horas são de Recife no formulário e vão em UTC para a API. Data que não existe fica no campo, com a mensagem da API, sem enviar;
  - "Consultar ficha / questionário no Auvo" dentro da janela grava a ficha nova e relê o relatório.
- **`409`:** "Recarregar" relê o relatório e reaplica o rascunho parte a parte (cada lista é uma parte): o que a pessoa não mexeu passa a ser o atual, o que ela mexeu fica. O aviso diz o que mudou na outra sessão e o que ficou como ela deixou.
- **Seção 2:** o texto segue a RN-31 (só horários conferidos entram nas médias). O legado dizia que os horários extraídos também entravam.
- **Botões "Analisar / completar ficha"** levam o número da OS no nome acessível ("… da OS 9001"), porque o mesmo botão aparece em várias seções.
- **CSV:** os bytes vêm da API como estão (BOM incluído), e o nome é o do `Content-Disposition`.
- **Golden tests:** o gerador do `golden.json` lê o código da versão Sites do histórico (`dac471a`), porque os scripts saíram do repositório. Rodado de novo, ele gera o `golden.json` atual idêntico (fora o fim de linha).
- **Legado:** a visão geral ainda usa `R.ms`, que ficou local no `internal.js`. O `actionAllowed` passou a liberar todas as ações restantes, porque só as de Relatórios pediam escopo.

4. Checklist do `AGENTS.md` §6

Build e qualidade
- ✅ `pnpm --filter @zartic360/api typecheck` sem erros.
- ✅ `pnpm --filter @zartic360/api lint` sem erros.
- ✅ `pnpm --filter @zartic360/api test`: 74 arquivos, 909 testes, 12 pulados.
- ✅ Sem `console.log`, `any` ou `TODO` no código novo. Front: `typecheck`, `lint`, `test`, `build` e `bundle:check` limpos. Nenhuma dependência nova.

Segurança
- N/A `config.access`: nenhuma rota nova nem escopo alterado. A resposta do `GET /api/reports/{customerId}` só ganhou dois campos. Na tela, as ações seguem os escopos do `/me`, e a API continua decidindo (`403` forçado no E2E na ficha e nas notas).
- ✅ `organization_id`: endereço e cidade vêm da mesma consulta do cliente, filtrada pela organização; o fake devolve `null` para outra organização.
- ✅ Nenhum segredo nem dado pessoal em URL, log, auditoria ou teste:
  - na URL vão só o UUID do cliente e as datas; a busca de cliente e a do registro ficam na tela;
  - links de evidência só viram `href` se forem `https:` (`safeExternalUrl`); o resto aparece como "Link inválido";
  - os testes usam dados fictícios.
- ✅ Zod: o schema de resposta declara `address` e `city`. No front, os limites são os da API (busca de cliente e do registro 120).

Banco
- N/A migration: nenhuma tabela ou coluna nova; os dois campos já existiam em `customers`.
- N/A nomes e transações: idem.

Contratos e documentação
- ✅ Schema de resposta, `openapi.json` e `schema.d.ts` atualizados; o teste do arquivo OpenAPI confere.
- ✅ Especificação: `docs/spec/relatorios.md` (contrato do `Report` e chave do cache) e o fragmento `docs/changelog/unreleased/feat-web-relatorios.md`.
- ✅ ADR: nenhum ADR alterado e nenhuma decisão arquitetural nova.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

Operação
- N/A auditoria: o front não audita; a ficha e as notas já são auditadas pela API.
- N/A logs e métricas: nenhuma integração externa nova.
- ✅ Cache: a chave do relatório passou a `report:v3`, com o mesmo TTL e a mesma invalidação (documentado na spec). No React Query, gravar a ficha, as notas ou consultar fichas invalida o relatório (e os Atendimentos, na consulta).

5. Pendências e riscos

- **Painel:** depois do merge, marcar em `docs/TAREFAS-RESTANTES.md` a F04 de Relatórios como feita, e o item "Remover `reporting.js`/`report360.js` do cálculo".
- **Endereço e cidade no `Report`** (item 3): aprovados pelo mantenedor no PR #32.
- **Revisão independente:** não rodou. A branch muda um contrato da API e a chave de um cache, mas não toca autenticação, autorização nem criptografia.
- **Corrida rara na ficha:** reabrir a ficha logo depois de salvar, antes de o relatório ser relido, envia a `revision` antiga. A API responde `409`, e "Recarregar" resolve.
- **Testes de tela sob carga:** numa das rodadas da suíte inteira, dois testes que não mudaram (`AuditPage`, `RecordsPage`) passaram do 1 s do `findBy`. Sozinhos e em duas rodadas inteiras seguidas, passaram. A suíte cresceu (23 testes de tela novos); se voltar a acontecer, aumentar o tempo do `findBy` nesses testes.
- **Visão geral legada** (`demo()`, `status`, `R.ms`) continua até a F04 de `artigos-visao-geral`. O link "Relatório mensal" dela leva a `/#/reports`, que o app redireciona.
- **E2E fora da CI**, como nos módulos anteriores.

## Relatório de entrega: `processos`

A F04 de Processos está pronta em `feat/web-processos`, a partir da `Developer` (`d575090`).

**Verificado no último commit de código:**
- front: `typecheck`, `lint`, `test` (Vitest: 41 arquivos, 421 testes; legados: 4 de 4), `build` e `bundle:check`:
  - o vendor continua com 91,0 KiB (limite 100);
  - a carga inicial de `/processes` é de 114,1 KiB (limite 150), com o chunk de Processos (8,9 KiB) só na rota;
  - as outras rotas subiram até 0,4 KiB (`/reports` 125,1, `/records` 111,2, `/admin` 114,9, `/customers` 109,8, `/integrations` 111,0), porque o `rebase` saiu de Relatórios para um chunk compartilhado;
  - os scripts legados carregados caíram de 24,5 KiB para 17,6 KiB (gzip);
- API: `typecheck` e `lint` limpos, e `test` com 74 arquivos, 917 testes, 8 pulados.

**E2E com Playwright (Chrome), contra a API local e um PostgreSQL descartável:** seed e 23 cenários verdes, dois deles novos (`e2e/processes.spec.ts`), com banco novo.

**Conferência visual** (desktop 1440 px e celular 390 px): as três abas, o detalhe e a janela da etapa com erro de campo. Dela saiu um ajuste de CSS: os campos de largura inteira da janela (motivo e registro) estavam colados no bloco anterior.

**Não rodaram nesta entrega:** a revisão independente (fica a critério do mantenedor) e os testes de mutação que os módulos anteriores fizeram.

1. Resumo

- **Processos e prazos em React** em `/processes`, carregado sob demanda, com `/#/processes` redirecionado e o item do menu apontando para ele.
- **Três abas** em `?tab=catalog|runs|metrics`, com o setor em `?sector=`:
  - os modelos da empresa, com busca e setor sobre o catálogo;
  - os processos iniciados, por cursor e com "Carregar mais", e o setor enviado à API;
  - prazos e produtividade.
- **Contadores calculados na API:** `GET /api/processes/summary` (RF-53, aditivo), no lugar das contas que o legado fazia no navegador sobre a base inteira.
- **Detalhe** em `/processes/:id`, só com UUID:
  - as etapas com a situação, o histórico e `404` próprio;
  - a janela da etapa envia só o que mudou, com a `revision`. O `400` vai para o campo, o `422` da RN-41 aparece na janela e o `409` tem "Recarregar", que mantém o texto digitado;
  - anexos: enviar (com a checagem de 10 MB no navegador), baixar e remover com confirmação.
- **Somente leitura** sem `processes:edit`, ou em DP sem `peopleProcesses:edit` (RN-47). A API continua decidindo: o E2E força o `403`.
- **Legado removido:** `processes.js`, os dois testes dele e as referências no `internal.js`.

2. Arquivos

Criados
- `apps/web/src/modules/processes/`:
  - `ProcessesModule.tsx`, `api.ts`, `status.ts` (situação da etapa e do processo), `step-draft.ts` (rascunho, corpo do `PATCH` e reaplicação depois do `409`) e `access.ts`;
  - `pages/ProcessesPage.tsx` e `pages/ProcessDetailPage.tsx`;
  - `components/`: `CatalogTab.tsx`, `TemplateDialog.tsx`, `CreateProcessDialog.tsx`, `SectorSelect.tsx`, `RunsTab.tsx`, `MetricsTab.tsx`, `StepDialog.tsx` e `StepFiles.tsx`;
  - testes: `status.test.ts`, `step-draft.test.ts`, `pages/ProcessesPage.test.tsx`, `pages/ProcessDetailPage.test.tsx` e os dados fictícios `test-process.ts`.
- `apps/web/src/lib/rebase.ts`, com o teste (saíram de `modules/reports/draft.ts`).
- `apps/web/e2e/processes.spec.ts`.
- `docs/changelog/unreleased/feat-web-processos.md`.

Alterados
- `apps/api/`:
  - `src/modules/processes/`: `processes.repository.ts`, `processes.schemas.ts`, `processes.service.ts`, `processes.routes.ts` e `processes.service.test.ts`;
  - `test/fakes/processes-uow.ts`, `test/integration/processes.test.ts`, `test/integration/list-routes.test.ts` e `openapi.json`.
- `apps/web/`:
  - `src/api/schema.d.ts` (gerado);
  - `src/app/App.tsx`, `routes.ts` e `Shell.test.tsx` (o exemplo de módulo legado passou para Recrutamento);
  - `src/modules/reports/`: `draft.ts`, `draft.test.ts`, `components/NotesDialog.tsx` e `ReviewDialog.tsx` (importam de `lib/rebase.ts`);
  - `src/styles/processes.css` (só as classes que o React usa) e `src/legacy/api-bridge.ts` (comentário);
  - `index.html`, `public/legacy/internal.js`, `tests/legacy-bridge.mjs`, `tests/legacy-session.mjs`, `e2e/env.ts`, `e2e/seed.setup.ts` e `README.md`.
- `docs/spec/processos.md` e `docs/security/rotas-escopos.md` (tabela gerada pelo teste).
- Este prompt (relatório).

Removidos
- `apps/web/public/legacy/processes.js`.
- `apps/web/tests/process-members-ui.mjs` e `process-render-ui.mjs`.

3. Decisões que não estavam na documentação

- **Resumo na API** (RF-53, decidido pelo mantenedor nesta tarefa): `GET /api/processes/summary` com `processes:view`. Devolve `{ runs, steps: { open, unassigned, late, completed, completedWithOriginalDue, completedOnTime }, hours }`, calculado numa consulta só e filtrado pela organização. As regras são as do legado:
  - "sem responsável" é a etapa aberta sem responsável ou com um que não é mais elegível (RN-48);
  - "atrasada" é a etapa aberta com prazo vencido;
  - pontualidade só conta as conclusões com prazo original;
  - sem `peopleProcesses:view`, os processos de DP ficam de fora (RN-47).
  - Sem cache: é uma contagem sob demanda. Está na spec e no fragmento do changelog.
- **D11** (decidido pelo mantenedor): a busca livre e o filtro de situação da lista de processos saíram, porque a API não os oferece. A situação de cada linha continua calculada sobre o que foi carregado. Uma busca na API fica para a D11 do painel. A busca dos modelos continua no navegador, porque filtra os 25 modelos do catálogo fixo, não a base.
- **Remover anexo:** a RF-52 e o `DELETE` existiam, e o legado não oferecia a ação. A janela agora tem "Remover", com confirmação. O último anexo de uma etapa concluída volta com o `422` da API.
- **Responsáveis:** a lista é relida ao abrir a etapa e quando a janela do navegador volta ao foco, no lugar do *polling* de 15 s do legado.
  - Um responsável que deixou de ser elegível aparece como "(sem acesso)", com aviso.
  - Como o `PATCH` só envia o que mudou, salvar sem mexer no responsável não é recusado pela RN-48.
- **Justificativa** (RN-42/43/44): o campo começa vazio e só é obrigatório quando a mudança pede (bloquear, mudar ou remover um prazo existente, reabrir). A última justificativa aparece como texto.
- **Anexos e `revision`:** enviar e remover não mudam a `revision`, então a janela continua com a base de quando abriu.
- **`409`:** `rebaseParts` e `reloadedMessage` foram para `lib/rebase.ts`, como o painel pedia quando um segundo módulo os usasse. "Recarregar" reaplica o rascunho campo a campo: o que a pessoa mexeu fica, o resto passa a ser o atual.
- **Situação relativa ao momento da leitura:** "Atrasada" e "Prazo próximo" usam a hora da última leitura do processo (`dataUpdatedAt`), não o relógio do render. "Atualizar" relê.
- **Endereço do detalhe:** só um UUID. Qualquer outro valor volta a `/processes`. DP sem escopo recebe `404` da API e mostra "Processo não encontrado." (RN-47).

4. Checklist do `AGENTS.md` §6

Build e qualidade
- ✅ `pnpm --filter @zartic360/api typecheck` sem erros.
- ✅ `pnpm --filter @zartic360/api lint` sem erros.
- ✅ `pnpm --filter @zartic360/api test`: 74 arquivos, 917 testes, 8 pulados.
- ✅ Sem `console.log`, `any` ou `TODO` no código novo (os `console.log` restantes estão nos scripts de teste legados, que já existiam). Front: `typecheck`, `lint`, `test`, `build` e `bundle:check` limpos. Nenhuma dependência nova.

Segurança
- ✅ `config.access`: a rota nova tem `can('processes:view')`. Está na tabela `docs/security/rotas-escopos.md` e nos testes de `401`, `403` e consulta.
- ✅ `organization_id`: a contagem filtra pela organização do principal, e os responsáveis elegíveis também. A integração confere uma organização vazia ao lado de outra com processos.
- ✅ Nenhum segredo nem dado pessoal em URL, log, auditoria ou teste:
  - na URL vão só a aba, o setor e o UUID do processo; a busca dos modelos fica na tela;
  - o resumo devolve só números;
  - os testes usam dados fictícios (`*.invalid`).
- ✅ Zod: o schema de resposta do resumo está declarado. No front, os limites são os da API (título, referência, justificativa, notas, horas e 10 MB por anexo).

Banco
- N/A migration: nenhuma tabela, coluna ou índice novo. A contagem lê `processes.payload`.
- N/A nomes e transações: a rota nova só lê.

Contratos e documentação
- ✅ Schema de resposta, `openapi.json` e `schema.d.ts` atualizados; o teste do arquivo OpenAPI confere.
- ✅ Especificação: `docs/spec/processos.md` (RF-53, endpoint e regras de contagem) e o fragmento `docs/changelog/unreleased/feat-web-processos.md`.
- ✅ ADR: nenhum ADR alterado e nenhuma decisão arquitetural nova.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

Operação
- N/A auditoria: a rota nova só lê. Criar, alterar etapa e mexer em anexo já são auditados pela API.
- N/A logs e métricas: nenhuma integração externa nova.
- N/A cache da API: o resumo não usa cache (spec §Cache continua sem chaves). No React Query, criar o processo, salvar a etapa e enviar ou remover anexo invalidam o processo, a lista e o resumo.

5. Pendências e riscos

- **Painel:** depois do merge, numa branch `docs/panel-f04-processos`:
  - marcar a F04 de Processos como feita;
  - registrar a D11 (busca e situação na lista de processos);
  - atualizar os tamanhos do item de +15% da F06.
- **Limite de +15% (F06):** o chunk de Processos tem 8,9 KiB, contra 6,7 KiB do `processes.js` (+33%). A diferença vem do que o legado não tinha: remoção de anexo, `409` com reaplicação, erros de campo e estados de carga e vazio. A carga de `/processes` (114,1 KiB) fica abaixo dos 150 KiB. O mantenedor decide na F06.
- **Envio de arquivo nos testes de tela:** no jsdom, o `FormData` do Node não serializa o `File` do jsdom. O teste de tela confere só o `multipart` e o campo `file`; o conteúdo é coberto pelo E2E e pela integração da API.
- **D11:** até a API ter busca, achar um processo antigo é só pela lista e pelo setor.
- **Revisão independente:** não rodou. A branch adiciona uma rota de leitura e não toca autenticação, sessão nem criptografia.
- **E2E fora da CI**, como nos módulos anteriores.

## Relatório de entrega: `recrutamento`

A F04 de Recrutamento está pronta em `feat/web-recrutamento`. A branch foi **empilhada sobre `feat/web-processos`**, exceção ao AGENTS §2.4 decidida pelo mantenedor: o PR aponta para a `Developer` e só deve ser integrado depois do PR de Processos.

**Verificado no último commit de código:**
- front: `typecheck`, `lint`, `test` (Vitest: 43 arquivos, 447 testes; legados: 3 de 3), `build` e `bundle:check`:
  - o vendor continua com 91,0 KiB (limite 100);
  - a carga inicial de `/recruitment` é de 116,7 KiB (limite 150), com o chunk de Recrutamento (11,7 KiB) só na rota;
  - as outras rotas variaram até 0,3 KiB (`/reports` 125,4, `/admin` 115,0, `/processes` 114,3, `/records` 111,3, `/integrations` 111,1, `/customers` 109,9);
  - os scripts legados carregados caíram de 17,6 KiB para 9,8 KiB (gzip);
- API: `typecheck` e `lint` limpos, e `test` com 74 arquivos, 932 testes, 8 pulados.

**E2E com Playwright (Chrome), contra a API local e um PostgreSQL descartável:** seed e 25 cenários verdes, dois deles novos (`e2e/recruitment.spec.ts`), com banco novo.

**Conferência visual** (desktop 1440 px e celular 390 px): a página, a análise do candidato, o cadastro e a importação. Dela saíram dois ajustes de CSS:
- na janela do candidato, a distância e a evidência de cada base ficam empilhadas, porque o campo de distância estava estreito e cortava o texto de exemplo;
- o seletor "Resultados por vaga" ganhou espaço em relação ao texto anterior.

**Não rodaram nesta entrega:** a revisão independente (fica a critério do mantenedor) e os testes de mutação.

1. Resumo

- **Triagem na API** (RF-62 a RF-64 e RN-54, mudança aditiva decidida pelo mantenedor):
  - `GET /api/recruitment/candidates` recebe seleção, etapa, base e critério. A ordem da versão Sites (grupo de distância até a base, pontuação, nome, id) é calculada numa expressão SQL só, e o cursor guarda a posição, para nenhum dado do candidato ir para a URL;
  - `GET /api/recruitment/candidates/summary` dá os contadores;
  - `GET /api/recruitment/candidates/export.csv` gera o CSV, até 2000 linhas (acima disso, `422`), auditado em `recruitment.candidates_exported`;
  - `GET /api/recruitment/candidates/{id}`, `GET /api/recruitment/assessments` (por vaga) e `GET /api/recruitment/assessments/{id}`;
  - tudo isso substitui a base inteira baixada e ordenada no navegador.
- **Recrutamento em React** em `/recruitment`, carregado sob demanda, com `/#/recruitment` redirecionado.
  - **Questionários:** o catálogo com "Abrir questionário" e os resultados por vaga, com cursor.
  - **Filtros:** seleção, base, critério, etapa e vaga na URL. São só ids e valores fixos; um valor desconhecido vale como o padrão.
  - **Cartões:** os candidatos ranqueados, com "Carregar mais", e o histórico das importações, lido só quando o bloco abre.
  - **Janela do candidato:** análise, fontes (link só por `safeExternalUrl`), texto extraído e histórico. A revisão envia só o que mudou, com a `revision`; as regras da RN-52 são conferidas antes do envio; o `400` vai para o campo e o `409` tem "Recarregar", que guarda o texto digitado.
  - **Janela do resultado de questionário:** competências, respostas abertas, conferência das questões e revisão. "Revisado" exige evidências, e o `409` também tem "Recarregar".
  - **Bases da vaga:** criar sem `revision` e atualizar com ela; `409` com "Recarregar".
  - **Importar resultados:** de 1 a 20 JSON e até 4 MiB, conferidos no navegador. O `400` da API mostra o motivo ao lado do nome de cada arquivo recusado.
  - **Cadastro manual de candidato:** `400` no campo, com o foco no primeiro campo recusado.
- **Somente leitura** sem `recruitment:edit`: sem Bases, Importar e Cadastrar, e a análise abre desabilitada. A API continua decidindo: o E2E força o `403`.
- **Legado removido:** `recruitment.js`, `recruitment-questionnaires.js`, as referências no `internal.js` e o teste `questionnaires-ui.mjs`.

2. Arquivos

Criados
- `apps/api/src/modules/recruitment/recruitment.csv.ts` e `apps/api/src/shared/csv.ts`. O `toCsv` saiu de `reports/report.csv.ts` para ser usado pelos dois módulos.
- `apps/web/src/modules/recruitment/`:
  - `RecruitmentModule.tsx`, `api.ts`, `labels.ts` e `candidate-draft.ts` (rascunho, corpo do `PATCH`, RN-52 e reaplicação depois do `409`);
  - `pages/RecruitmentPage.tsx`;
  - `components/`: `Field.tsx`, `QuestionnairesPanel.tsx`, `CandidateList.tsx`, `ImportHistory.tsx`, `CandidateDialog.tsx`, `AssessmentDialog.tsx`, `SettingsDialog.tsx`, `ImportDialog.tsx` e `CreateCandidateDialog.tsx`;
  - testes: `candidate-draft.test.ts`, `pages/RecruitmentPage.test.tsx` e os dados fictícios `test-recruitment.ts`.
- `apps/web/e2e/recruitment.spec.ts`.
- `docs/changelog/unreleased/feat-web-recrutamento.md`.

Alterados
- `apps/api/`:
  - `src/modules/recruitment/`: `recruitment.repository.ts`, `recruitment.schemas.ts`, `recruitment.service.ts`, `recruitment.routes.ts` e `recruitment.service.test.ts`;
  - `src/modules/reports/report.csv.ts` e `src/cli/d1/d1-report.ts` (importam de `shared/csv.ts`);
  - `test/fakes/recruitment-uow.ts`, `test/integration/recruitment.test.ts`, `test/integration/list-routes.test.ts` e `openapi.json`.
- `apps/web/`:
  - `src/api/schema.d.ts` (gerado);
  - `src/app/App.tsx`, `routes.ts` e `Shell.test.tsx` (o exemplo de módulo legado passou para Artigos, mais o teste de `/#/recruitment`);
  - `src/modules/admin/audit-format.ts` (rótulo de `recruitment.candidates_exported`);
  - `src/styles/recruitment.css` (só as classes que o React usa) e `src/legacy/api-bridge.ts` (comentário);
  - `index.html`, `public/legacy/internal.js`, `tests/legacy-bridge.mjs`, `tests/legacy-session.mjs`, `e2e/env.ts`, `e2e/seed.setup.ts` e `README.md`.
- `docs/spec/recrutamento.md` e `docs/security/rotas-escopos.md` (tabela gerada pelo teste).
- Este prompt (relatório).

Removidos
- `apps/web/public/legacy/recruitment.js` e `recruitment-questionnaires.js`.
- `apps/web/tests/questionnaires-ui.mjs`. O que ele cobria (os links por vaga e uma entrada única de importação com vários arquivos) agora está no teste de tela e no E2E.

3. Decisões que não estavam na documentação

- **Triagem na API** (decidido pelo mantenedor): como no resumo acima. A RN-54 está na spec; a pontuação é uma regra de triagem, não uma previsão de desempenho, e o texto "Como funciona a ordem" diz isso.
- **D12** (decidido pelo mantenedor): a busca livre por nome, bairro, resumo e e-mail saiu. São dados pessoais e não podem ir na URL (AGENTS §2.1). Uma busca na API fica para a D12 do painel.
- **Cadastro manual na tela** (decidido pelo mantenedor). A API já o tinha (RF-60). Os critérios não informados ficam "a confirmar" e pesam zero.
- **Lote de currículos:** o envio pelo usuário saiu. Candidatos entram só pelo robô (RN-53, ADR-013). A janela de importação recusa no navegador um arquivo com `candidates`, com essa explicação.
- **Seleção padrão = todas.** O legado abria na primeira seleção; sem parâmetro na URL, a tela mostra todas, e a seleção escolhida fica em `?selection=`.
- **Texto fixo na "Importação assistida".** O `integration.message` do legado (com o endereço do Gmail) não existe na API.
- **Cursor por posição:** uma revisão entre uma página e outra pode deslocar um candidato. A tela tira os repetidos por id.
- **Rótulos duplicados:** os rótulos de vínculo e formação existem no CSV da API (`recruitment.csv.ts`) e na tela (`labels.ts`), porque a API não expõe rótulos. Mudança em um pede a mudança no outro.
- **Link do questionário:** só caminhos `/questionarios/<arquivo>.html` (com `?vaga=` opcional) viram link; qualquer outro valor do catálogo fica sem link.
- **Endereço de Olinda:** antes do primeiro "Salvar bases", a tela mostra o endereço que a versão Sites mostrava, e a janela já vem preenchida com ele.

4. Checklist do `AGENTS.md` §6

Build e qualidade
- ✅ `pnpm --filter @zartic360/api typecheck` sem erros.
- ✅ `pnpm --filter @zartic360/api lint` sem erros.
- ✅ `pnpm --filter @zartic360/api test`: 74 arquivos, 932 testes, 8 pulados.
- ✅ Sem `console.log`, `any` ou `TODO` no código novo. Front: `typecheck`, `lint`, `test`, `build` e `bundle:check` limpos. Nenhuma dependência nova.

Segurança
- ✅ `config.access`: as seis rotas novas têm `can('recruitment:view')`. Estão na tabela `docs/security/rotas-escopos.md` e nos testes de `401`, `403` e `400`.
- ✅ `organization_id`: a triagem, os contadores, o CSV e as avaliações filtram pela organização do principal. A integração confere o isolamento entre duas organizações.
- ✅ Nenhum segredo nem dado pessoal em URL, log, auditoria ou teste:
  - na URL vão só ids, a base, o critério, a etapa e a vaga; o cursor é uma posição;
  - a auditoria do CSV guarda os filtros e o número de linhas, sem nomes;
  - os testes usam dados fictícios (`*.invalid`).
- ✅ Zod: query e respostas com schema e limites (seleção até 100 caracteres, vaga até 60, cursor até a posição 1.000.000, `limit`). No front, os limites são os da API.

Banco
- N/A migration: nenhuma tabela, coluna ou índice novo. A triagem lê `recruitment_items.payload`.
- ✅ Transação: o CSV grava a auditoria dentro do `uow.run`.

Contratos e documentação
- ✅ Schemas de resposta, `openapi.json` e `schema.d.ts` atualizados; o teste do arquivo OpenAPI confere.
- ✅ Especificação: `docs/spec/recrutamento.md` (RF-62 a RF-64, RN-54, endpoints, contrato e auditoria) e o fragmento `docs/changelog/unreleased/feat-web-recrutamento.md`.
- ✅ ADR: nenhum ADR alterado e nenhuma decisão arquitetural nova.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

Operação
- ✅ Auditoria: a exportação do CSV é auditada (`recruitment.candidates_exported`), e a Administração tem o rótulo dela.
- N/A logs e métricas: nenhuma integração externa nova.
- N/A cache da API: as rotas novas não usam cache. No React Query, revisar, cadastrar, importar e salvar as bases invalidam o prefixo `['recruitment']`.

5. Pendências e riscos

- **Ordem de integração:** este PR inclui os commits de `feat/web-processos`. Integre primeiro o de Processos; depois, o diff deste fica só com Recrutamento.
- **Painel:** depois dos merges, numa branch de painel:
  - marcar a F04 de Recrutamento como feita;
  - registrar a D12 (busca na triagem), junto com a D11;
  - atualizar os tamanhos do item de +15% da F06.
- **Limite de +15% (F06):** o chunk de Recrutamento tem 11,7 KiB, contra 7,7 KiB dos dois scripts legados (+52%). A diferença vem do que o legado não tinha: `409` com reaplicação em três janelas, erros de campo, cadastro manual, importação com erro por arquivo e estados de carga, vazio e erro. A carga de `/recruitment` (116,7 KiB) fica abaixo dos 150 KiB. O mantenedor decide na F06.
- **D12:** até a API ter busca, achar um candidato é pelos filtros e pela ordem.
- **Teto do CSV:** acima de 2000 candidatos, o CSV pede um filtro. Em produção, uma seleção costuma ter bem menos.
- **Revisão independente:** não rodou. A branch adiciona rotas de leitura e um CSV auditado; não toca autenticação, sessão nem criptografia.
- **E2E fora da CI**, como nos módulos anteriores.

## Relatório de entrega: `artigos-visao-geral`

A última F04, a de Visão geral e Artigos 360, está pronta em `feat/web-artigos-visao-geral`. Com ela sai o resto do legado. A branch foi **empilhada sobre `feat/web-recrutamento`** (que está sobre `feat/web-processos`), exceção ao AGENTS §2.4 decidida pelo mantenedor. O PR aponta para a `Developer` e só deve ser integrado depois dos de Processos e de Recrutamento, nessa ordem.

**Verificado no último commit de código:**
- front: `typecheck`, `lint`, `test` (Vitest: 45 arquivos, 456 testes; os testes `node --test` dos scripts legados saíram com eles), `build` e `bundle:check`:
  - o vendor continua com 90,9 KiB (limite 100);
  - a carga inicial de `/` (Visão geral) é de 105,5 KiB e a de `/articles` de 104,5 KiB (limite 150). O chunk da Visão geral tem 1,9 KiB, e o de Artigos 1,5 KiB;
  - o entry caiu, e as rotas dos outros módulos também: `/reports` 125,6, `/recruitment` 116,9, `/admin` 115,2, `/processes` 114,5, `/records` 111,6, `/integrations` 111,4, `/customers` 110,1;
  - nenhum script legado é carregado (antes, 9,8 KiB gzip);
- API: `typecheck` e `lint` limpos, e `test` com 74 arquivos, 932 testes, 8 pulados (a API não muda nesta branch).

**E2E com Playwright (Chrome), contra a API local e um PostgreSQL descartável:** seed e 27 cenários verdes, com banco novo. Dois cenários são novos (`e2e/overview-articles.spec.ts`), e três foram ajustados:
- em `auth.spec.ts`, o `next=/#/home` agora termina em `/`;
- ainda em `auth.spec.ts`, o logout com duas abas espera a Visão geral carregar na segunda aba antes de sair;
- em `admin.spec.ts`, "Ir para uma área autorizada" leva a `/`.

**Conferência visual** (desktop 1440 px e celular 390 px): a Visão geral, a lista de artigos e um artigo aberto. Os indicadores usam uma grade `auto-fit` (cinco cartões no desktop, um por linha no celular), e os cartões que são links ganharam foco visível.

**Não rodaram nesta entrega:** a revisão independente (fica a critério do mantenedor) e os testes de mutação.

1. Resumo

- **Visão geral em React** em `/`, carregada sob demanda (`src/modules/overview/`):
  - os indicadores de `GET /api/overview`: clientes ativos, tarefas e chamados da competência, sincronizações com falha e, só com `processes:view` (a API manda `null` sem ele), processos atrasados;
  - cada indicador é um link para a área dele quando o usuário tem o escopo; sem o escopo, o número aparece sem link;
  - "Atualizar" relê a API, "Relatório mensal" aparece com `reports:view` e "Preparar integração" com `integrations:view`;
  - estados de carga e erro com nova tentativa, e o horário do cálculo ("Números calculados em …").
- **Artigos 360 em React** em `/articles` (`src/modules/articles/`):
  - a lista de `GET /api/articles`, com a busca na tela (título, categoria e resumo, sem acento nem caixa);
  - o artigo abre em `/articles/<id>`, um link que pode ser compartilhado, numa janela com as seções em parágrafo ou em lista. Esc ou "Fechar" voltam à lista;
  - id desconhecido: aviso "Artigo não encontrado." e a lista;
  - estados de carga, vazio, nenhum resultado e erro.
- **Shell sem legado:**
  - `HomeRoute` cuida de `/`: redireciona os endereços antigos (`/#/<módulo>` → `/<módulo>`, `/#/home` → `/`) e, sem `home:view`, leva à primeira área liberada ou mostra "Área sem permissão";
  - o menu aponta para `/` e `/<módulo>`, e o item ativo e a trilha vêm do caminho;
  - `MIGRATED_MODULE_IDS`, `LegacyRoute` e o estado de página do legado saíram.
- **Legado removido** (ADR-013 §2.13):
  - `public/legacy/` inteiro (`internal.js`, `core.js`, `icons.js`) e as tags do `index.html`, que ficou só com o `#root`;
  - `src/legacy/` (`LegacyHost` e as pontes `window.ZarticApi`, `window.ZarticSession` e `window.ZarticLegacyMount`);
  - os testes `tests/core.cjs`, `tests/legacy-bridge.mjs` e `tests/legacy-session.mjs`, e o `node --test` do script `test`;
  - o CSS que só o legado usava (cerca de 230 seletores em `styles.css` e `internal.css`, conferidos contra as classes do `src/`, inclusive as montadas com prefixo, como `attention-${…}`).
- **Para o legado não voltar:**
  - o ESLint recusa `window.Zartic*` e `globalThis['Zartic…']` (`no-restricted-syntax`);
  - `tests/no-legacy-globals.test.ts` confere que o `index.html` só carrega o app, que `public/legacy/` não existe e que nenhum arquivo de `public/` cita um global `Zartic*`.

2. Arquivos

Criados
- `apps/web/src/modules/overview/`: `api.ts`, `pages/OverviewPage.tsx` e `pages/OverviewPage.test.tsx`.
- `apps/web/src/modules/articles/`: `ArticlesModule.tsx`, `api.ts`, `components/ArticleDialog.tsx`, `pages/ArticlesPage.tsx` e `pages/ArticlesPage.test.tsx`.
- `apps/web/src/app/HomeRoute.tsx`.
- `apps/web/tests/no-legacy-globals.test.ts` e `apps/web/e2e/overview-articles.spec.ts`.
- `docs/changelog/unreleased/feat-web-artigos-visao-geral.md`.

Alterados
- `apps/web/src/app/`: `App.tsx`, `routes.ts`, `nav.ts`, `ModuleLink.tsx`, `Shell.tsx`, `shell-context.ts` e `Shell.test.tsx` (reescrito sem a montagem simulada do legado).
- `apps/web/src/components/Icon.tsx`: os ícones dos artigos (`access`, `camera`, `network`, `users`) e a seta, copiados do `icons.js`, e `iconNameOf`, que cai num ícone padrão quando o nome não existe.
- `apps/web/src/main.tsx` (sem pontes e sem esperar o `DOMContentLoaded`) e `index.html`.
- `apps/web/src/api/client.ts` e `client.test.ts` (sem a ponte; o `request` sem tipos continua, para o envio `multipart` de Processos).
- `apps/web/src/modules/admin/pages/UsersPage.test.tsx` (o link de área autorizada agora é `/`).
- `apps/web/src/styles/`: `styles.css` e `internal.css` (podados) e `app.css` (grade dos indicadores e cartões que são links).
- `apps/web/`: `eslint.config.js`, `package.json`, `scripts/check-bundle.mjs` (sem a seção dos scripts legados), `vite.config.ts` (comentário), `e2e/auth.spec.ts`, `e2e/admin.spec.ts` e `README.md`.
- `DEVELOPER.md` (o front sem legado).
- Este prompt (relatório).

Removidos
- `apps/web/public/legacy/core.js`, `icons.js` e `internal.js`.
- `apps/web/src/app/LegacyRoute.tsx` e `apps/web/src/legacy/` (`LegacyHost.tsx`, `api-bridge.ts`, `session-bridge.ts` e `session-bridge.test.ts`).
- `apps/web/tests/core.cjs`, `legacy-bridge.mjs` e `legacy-session.mjs`.

3. Decisões que não estavam na documentação

- **Só agregados na Visão geral.** A lista "Atendimentos em destaque" e as contagens que o `internal.js` fazia sobre os registros baixados (`api('data')`) saíram. A RF-71 diz que a visão geral não devolve registros, e a API não tem esse endpoint.
- **Busca dos artigos na tela, fora da URL.** São 8 artigos fixos, que chegam inteiros numa chamada. O id do artigo aberto vai na URL (`/articles/<id>`), porque não é dado pessoal e deixa o link ser compartilhado.
- **Sem `home:view`, `/` leva à primeira área liberada**, na ordem do menu; sem nenhuma, mostra "Área sem permissão" sem link. Os endereços antigos `/#/<módulo>` continuam redirecionando, para os favoritos da versão Sites.
- **Ícone desconhecido.** Um `icon` que o front não conhece mostra o ícone de livro, em vez de nada.
- **O `request` sem tipos fica** no `client.ts`: era a ponte do legado, e hoje serve ao envio `multipart` de Processos, que o `openapi-fetch` não monta.
- **Regra do ESLint em vez de um script na CI.** A recusa de `window.Zartic*` do ADR-013 §2.3 roda no `lint`, que já está no job `web`. O `index.html` e o `public/`, que o ESLint não lê, ficam com o teste do Vitest, que também roda na CI.

4. Checklist do `AGENTS.md` §6

Build e qualidade
- ✅ `pnpm --filter @zartic360/api typecheck` sem erros.
- ✅ `pnpm --filter @zartic360/api lint` sem erros.
- ✅ `pnpm --filter @zartic360/api test`: 74 arquivos, 932 testes, 8 pulados.
- ✅ Sem `console.log`, `any` ou `TODO` no código novo. Front: `typecheck`, `lint`, `test`, `build` e `bundle:check` limpos. Nenhuma dependência nova.

Segurança
- N/A `config.access`: nenhuma rota da API nova ou alterada. No front, Visão geral e Artigos só aparecem com `home:view` e `articles:view`; o E2E força o `403` de `GET /api/articles` sem o escopo.
- N/A `organization_id`: nenhuma consulta nova.
- ✅ Nenhum segredo nem dado pessoal em URL, log ou teste: na URL vai só o id do artigo, e os testes usam dados fictícios (`*.invalid`).
- ✅ Entradas: a busca tem `maxLength` 100 e não sai do navegador.

Banco
- N/A: nenhuma migration nem escrita.

Contratos e documentação
- N/A schemas de resposta: o contrato não mudou (`schema.d.ts` intocado).
- ✅ Especificação: nenhum requisito, regra ou contrato mudou (`docs/spec/artigos-visao-geral.md` já descreve a API usada). O fragmento `docs/changelog/unreleased/feat-web-artigos-visao-geral.md` registra a mudança no front.
- ✅ ADR: nenhum ADR alterado. Esta entrega cumpre o §2.13 (fim do legado) e a recusa de globais do §2.3.
- N/A `.env.example` e `config/env.ts`: nenhuma variável nova.

Operação
- N/A auditoria: nenhuma ação nova; as duas telas só leem.
- N/A logs e métricas: nenhuma integração externa nova.
- N/A cache da API. No React Query, os artigos ficam em cache durante a sessão (`staleTime: Infinity`, conteúdo versionado junto com a API), e a visão geral é relida por "Atualizar" e ao voltar para a tela depois dos 30 s do `staleTime` padrão.

5. Pendências e riscos

- **Ordem de integração:** este PR inclui os commits de `feat/web-processos` e de `feat/web-recrutamento`. Integre primeiro Processos, depois Recrutamento; então o diff deste fica só com Visão geral, Artigos e a remoção do legado.
- **Limite de +15% da F06** (ADR-013 §2.12): o grupo que vivia no `internal.js` (shell, Clientes, Atendimentos, Integrações, Artigos e Visão geral) é medido junto contra `internal.js` + `core.js` + `icons.js` (19,7 KiB; limite 22,7 KiB). Medido no `dist` (gzip 9, sem o vendor): o entry e os chunks desses módulos, com os compartilhados, somam **35,8 KiB**, ou +82%.
  - O entry (6,4 KiB) traz o que o legado não tinha: o cliente com renovação da sessão e CSRF, o login, o convite e o fim de sessão em React.
  - O chunk `States` (4,1 KiB) traz os estados de carga, vazio e erro e os avisos com o código da requisição.
  - Clientes (6,5 KiB) e Integrações (4,9 KiB) ganharam paginação, filtros na API, erros por campo, `409` com "Recarregar" e importação conferida.
  - Visão geral e Artigos juntos têm 3,4 KiB. A carga de cada rota segue abaixo dos 150 KiB.
  - O mantenedor decide na F06, como o ADR prevê.
- **Painel:** depois dos merges, numa branch de painel:
  - marcar a F04 como concluída em todos os módulos;
  - registrar a D11 e a D12;
  - pôr na linha da F06 os tamanhos de cada módulo, com o do grupo do `internal.js`.
- **CSS:** a poda conferiu os seletores contra as classes do `src/`. Uma classe montada de um jeito que a conferência não reconheça perderia o estilo. Os E2E e a conferência visual das telas novas passaram, mas as telas dos outros módulos não foram revistas uma a uma.
- **Revisão independente:** não rodou. A branch não toca a API, a autenticação, a sessão nem a criptografia; ela remove código e as pontes globais.
- **E2E fora da CI**, como nos módulos anteriores.
