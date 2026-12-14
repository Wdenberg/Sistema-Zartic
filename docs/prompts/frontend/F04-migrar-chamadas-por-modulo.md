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
