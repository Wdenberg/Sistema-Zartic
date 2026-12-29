# Registro de tarefas restantes · Zartic 360°

**Atualizado em:** 2026-12-29 (SPEC 0.15.0 na `main`, tag `api-v0.15.0`, e no servidor; instalação de teste no servidor feita; migração da versão Sites não se aplica; F07 na `Developer`, PR #49, com as correções da revisão no PR #52; decisões D8, D9, D11 e D12 implementadas, PRs #54 a #57; CI parada pela cobrança do GitHub; F06 concluída: os sete módulos na `Developer`, PRs #40 e #42 a #47, com a trava do bundle; F05, PR #38; D10, PR #36; F04 concluída, PR #34; D3 concluída, PRs #29, #59 e #60, conferida com dezembro de 2026) · **Fonte:** relatórios de entrega do agente, commits e `docs/prompts/`

> Este arquivo é o **painel de controle** do projeto e fica no git: cada atualização entra por PR. A cada tarefa concluída:
> - mude o status na seção 1;
> - mova as pendências resolvidas para a seção 6;
> - acrescente as novas pendências do relatório do agente na tarefa onde elas devem ser resolvidas.
>
> **Relatórios de entrega:** o texto completo de cada relatório fica no fim do prompt da tarefa, em `docs/prompts/backend/` (B04 em diante), na seção "Relatório de entrega" (no B08, logo depois do prompt). Aqui ficam só a situação e as pendências.
>
> Legenda: ✅ concluída · 🔀 concluída, aguardando merge · 🔧 em andamento · ⏳ a fazer · ⚠️ bloqueada / precisa de decisão

---

## 1. Situação geral

### Backend
| Tarefa | Status | Branch / commit | Observação |
|---|---|---|---|
| B00 Fundação | ✅ | — | Inclui as correções posteriores: FKs de `organization_id`, contador de bloqueio, portas parametrizadas |
| B01 Usuários e convites | ✅ | — | |
| B02 Contas de serviço e auditoria | ✅ | — | Inclui RF-09 (cancelar convite), FKs compostas, storage local (ADR-014/015), máscara de e-mail no log |
| Correção de auditoria do ADR-003 | ✅ | `fix/auth-adr-003-audit` | Na `main`, SPEC 0.7.0 |
| Troca de senha (RF-08) | ✅ | `feat/auth-change-password` | Na `main`, SPEC 0.8.0 |
| B03 Clientes | ✅ | `feat/customers` | Na `main`, SPEC 0.9.0 |
| B04 Auvo: cliente e credenciais | ✅ | `feat/auvo-credentials` | Na `main`, SPEC 0.10.0 |
| B05 Sincronização e atendimentos | ✅ | `feat/auvo-sync` | Na `main`, SPEC 0.11.0 |
| B06 Relatórios | ✅ | `feat/reports` | Na `main`, SPEC 0.12.0 |
| H01 Organização do repositório | ✅ | `chore/repo-organization` | Na `main`, SPEC 0.13.0. Branches de trabalho saem da `Developer` |
| B07 Processos e anexos | ✅ | PR #2 | Na `main`, SPEC 0.13.0 |
| B08 Recrutamento | ✅ | PR #4 | Na `main`, SPEC 0.13.0 |
| B09 Artigos e visão geral | ✅ | PR #5 | Na `main`, SPEC 0.13.0. Inclui a classificação das leituras de B07/B08 e o teto de 500 dos responsáveis. 737 testes verdes; smoke test no Docker OK (seção 5) |
| H02 Reduzir conflitos (SPEC por módulo, registro de módulos) | ✅ | PRs #7, #8 | Na `main`, SPEC 0.13.0. Especificação por módulo em `docs/spec/`, changelog por fragmentos e registro de módulos em `src/modules/index.ts` (ADR-017) |
| B10 Migração D1 → PostgreSQL | ✅ | PR #10 | Na `main`, SPEC 0.13.0. CLI `import:d1` testado com um export fictício. **Não será executada:** a versão Sites nunca foi usada, então não há dados a migrar (mantenedor, 2026-12-23). O código continua no repositório (D14, seção 4) |
| B11 Endurecimento e release | ✅ | PR #11 | Na `main`, SPEC 0.13.0 (entrou na `Developer` em `3725791`, 2026-12-11). Revisão independente feita em 2026-12-25, com as correções na `fix/b11-review` ([relatório](reviews/2026-12-25-b11-endurecimento-e-release.md)). Revisão de segurança (`docs/security/`), rate limit antes do guard e por principal, papel `zartic_app`, `deploy/` (Caddy, Compose de produção, backup, restauração, alerta de disco, journald), CI e teste de carga (`docs/perf/`). Ensaio de ponta a ponta local e instalação de teste no servidor em 2026-12-23 (seção 5). 807 testes verdes |

### Catálogo e Projetos (CFTV/INFRA)
Especificação em [`docs/spec/catalogo-projetos.md`](spec/catalogo-projetos.md); prompts em `docs/prompts/`. Premissas P1 a P4 confirmadas pelo mantenedor em 2026-12-25.

| Tarefa | Status | Depende de | Observação |
|---|---|---|---|
| B12 Catálogo: fornecedores, categorias, produtos e ofertas | ✅ | — | PR #68. Revisão independente feita por duas sessões ([primeira](reviews/2026-12-25-feat-catalog-base.md), [correção](reviews/2026-12-25-feat-catalog-base-correcao.md)), com todos os achados corrigidos. O [ADR-020](ADR/020-bibliotecas-planilhas-imagens-pdf.md) (bibliotecas de planilha, imagem e PDF) foi aceito em 2026-12-25 |
| B13 Importação de planilha de preços | ✅ | B12 (ADR-020 ✅) | PR #72. Testada com planilhas reais dos fornecedores pelo mantenedor (informado em 2026-12-29) |
| B14 Projetos: numeração, itens, congelamento e totais | ✅ | B12 | PR #71 |
| B15 Fotos do projeto | ✅ | B14 (ADR-020 ✅) | PR #73 |
| B16 Exportação: PDF Gold/Premium e Excel interno | ✅ | B14, B15 (ADR-020 ✅) | PR #74. Com a logo da Zartic. Faltam os textos da empresa: identificação, validade, prazo, pagamento e garantia; os dois últimos dependem do chefe (`export/pdf/proposal-template.ts`) |
| F09 Telas do catálogo | ✅ | B12 (F02 e F03 já concluídas) | PR #75 |
| F10 Tela de importação de planilha | ✅ | B13, F09 | PR #76 |
| F11 Área de projetos e tela do projeto | ✅ | B14, F09 | PR #77 |
| F12 Envio e organização das fotos | ✅ | B15, F11 | PR #78. Revisão independente feita por duas sessões ([primeira](reviews/2026-12-25-feat-web-project-photos.md), [correção](reviews/2026-12-25-feat-web-project-photos-correcao.md)), com todos os achados corrigidos |

**No fim da feature, antes de ir para a `main`** (decisões do mantenedor em 2026-12-25):
- [x] Testar a importação com uma planilha real de cada fornecedor (B13): feito pelo mantenedor, que informou o resultado em 2026-12-29.
- [x] Revisão independente de markup, tabela de preços geral, código do fornecedor e exclusão (PRs #81 a #83): sem pendências, informado pelo mantenedor em 2026-12-29. O relatório não está em `docs/reviews/`.
- [x] Revisão independente das tarefas B13 a B16 e F09 a F11: [relatório](reviews/2026-12-25-catalogo-projetos-b13-b16-f09-f11.md), sem achado alto; o médio e os cinco baixos corrigidos na branch `fix/catalog-projects-review`. As do B12 e da F12 já foram feitas.

### Documentação
| Tarefa | Status | Branch / commit | Observação |
|---|---|---|---|
| Regra de aprovação com mantenedor único | ✅ | PR #1 | `DEVELOPER.md` §7.3: 1 aprovação humana + revisão independente do agente nas áreas sensíveis |
| Painel e README no git | ✅ | PR #3 | Este arquivo, README, relatórios do `Registro.md` nos prompts e D6 no prompt do B10 |
| Limpeza de branches | ✅ | — | 2026-12-11: todas as branches de trabalho já mescladas foram apagadas (GitHub e local); restam `main` e `Developer` |

### Front-end
| Tarefa | Status | Observação |
|---|---|---|
| F00 Estratégia (ADR-013) | ✅ | PR #13, com a F01. ADR-013 **aceito** em 2026-12-13: Vite + React + TypeScript, módulo a módulo, corte único. Prompts F01 a F04, F06 e o README dos prompts ajustados a ele |
| F01 Build próprio, sair dos Sites | ✅ | PR #13 (`chore/web-vite-build`). Vite + React + TS em `apps/web`; Next, vinext, wrangler, `app/api/*`, `components/ui` e `public/demo` fora; legado em `public/legacy/`. Caddy com *fallback* por lista, cache e questionários só com sessão (`forward_auth`); `deploy.sh` gera o `dist` num container. Job `web` na CI. Ensaio local do `deploy.sh` (duas implantações) com o smoke test verde. Toca o proxy e o acesso: revisão independente antes da aprovação |
| F02 Cliente HTTP e sessão | ✅ | PR #14 (`feat/web-api-client`) e PR #15 (`fix/web-session-end`). **Revisão independente do #14**, feita depois do merge ([relatório](reviews/2026-12-13-pr14-f02.md)): um achado médio, a aba que já tinha renovado a sessão ficava presa em `403 CSRF_INVALID` quando o logout era feito em outra aba. O #15 corrige esse achado, os de gravidade baixa e as notas. A revisão da branch do #15 ([relatório](reviews/2026-12-13-fix-web-session-end.md)) não achou nada de gravidade alta ou média. O #15 também traz a errata do ADR-013 (§7), a regra de errata para ADR aceito (`AGENTS.md` §2.4) e o ADR-018 proposto. O `requestId` em "detalhes" ficou para a F03 (adiamento aceito pelo mantenedor). Cliente único em `apps/web/src/api/` (`openapi-fetch` + `fetch` de sessão: CSRF, `X-Request-Id`, refresh *single-flight*, `ApiError`, `session:ended`). OpenAPI versionado em `apps/api/openapi.json` e tipos em `src/api/schema.d.ts`, conferidos na CI. Os três `api()` legados delegam à ponte `window.ZarticApi`. Renovação também em `401 UNAUTHENTICATED` com cookie CSRF (decisão do mantenedor; `SPEC.md` §8.2). Validado no navegador contra a API local |
| F03 Login, convite, autorização na UI | ✅ | PR #18 (`feat/web-login-shell`). **Entrou por engano na `main`** em 2026-12-14, e não na `Developer`: o link de PR abre contra a branch padrão do GitHub. Levou junto H01, B07 a B11, H02, F00 a F02, e a `main` foi mergeada de volta na `Developer`. A release 0.13.0 consolidou os fragmentos. Revisão independente da branch ([relatório](reviews/2026-12-13-feat-web-login-shell.md)): dois achados de gravidade baixa, corrigidos. Revisão da correção ([relatório](reviews/2026-12-14-feat-web-login-shell-correcao.md)): nenhum achado. `/login` e `/convite` em React; bootstrap pelo `/me` com `next` seguro; logout, que vai para `/login?saida=erro` quando o servidor não confirma a saída; shell em React com menu por escopo; legado só na área de conteúdo (`window.ZarticLegacyMount`, ponte `window.ZarticSession`); avisos com o `requestId` em "Detalhes"; o modo ChatGPT e o seletor de demonstração saíram. E2E com Playwright (9 de 9) contra a API local, fora da CI até a F07 |
| F04 Migrar telas, por módulo | ✅ | **`admin` (piloto) ✅: PR #22** (`feat/web-admin`). Administração em React em `/admin` (usuários) e `/admin/auditoria` (histórico), com `/#/admin` redirecionado e o `admin.js` apagado. Peças compartilhadas para os próximos módulos: janela, estados de carga, vazio e erro, "Carregar mais", `MutationError` com o `409`, `fieldErrors()` e datas no fuso da empresa. Revisão independente da branch ([relatório](reviews/2026-12-14-feat-web-admin.md)): um achado médio (depois do `409` e "Recarregar", salvar desfazia a outra sessão) e três baixos, corrigidos. Revisão da correção ([relatório](reviews/2026-12-14-feat-web-admin-correcao.md)): três achados baixos no "Recarregar", corrigidos sem uma terceira revisão. E2E 12 de 12. **`clientes` ✅: PR #24** (`feat/web-clientes`). Clientes em React em `/customers`, com `/#/customers` redirecionado e o código de Clientes fora do `internal.js` (o `parseCsv` saiu do `reporting.js`). Lista por cursor, busca na API fora da URL, situação na URL, cadastro manual e importação por CSV ou pelo Auvo em lotes de até 1000. `409`: não se aplica, porque a API não tem edição de cliente. Revisão independente da branch ([relatório](reviews/2026-12-14-feat-web-clientes.md)): nenhum achado alto ou médio, e quatro baixos, corrigidos sem segunda revisão (não toca área sensível). E2E 15 de 15. **`atendimentos-integracoes` ✅: PR #26** (`feat/web-atendimentos-integracoes`). Atendimentos em React em `/records` e Integrações em `/integrations`, com `/#/records` e `/#/integrations` redirecionados e as duas telas fora do `internal.js` (saíram as chamadas a `auvo/configure`, `auvo/operations` e a ficha técnica dos atendimentos). Atendimentos: lista por cursor, filtros de tipo, período e cliente na API e na URL (só tipo, datas e UUID), ficha técnica sob demanda. Integrações: estado da conexão, credenciais que não ficam no navegador, sincronização por etapa (chamados e visitas), conferência por competência e "Importar clientes" abrindo a importação direto. A API passou a devolver `customerName` em cada `Operation` (aditivo, decisão do mantenedor). Revisão independente da branch ([relatório](reviews/2026-12-15-feat-web-atendimentos-integracoes.md)): um achado médio (a credencial ficava nas `variables` da mutação, no cache do React Query, com a janela aberta) e quatro baixos, corrigidos. Revisão curta da correção, no mesmo relatório: três baixos, corrigidos sem uma terceira revisão. O E2E pegou um defeito que o Vitest não via (dois filtros seguidos se desfaziam), corrigido com `useSearchParam`. E2E 18 de 18. **`relatorios` ✅: PR #32** (`feat/web-relatorios`). Relatórios em React em `/reports`, com `/#/reports` redirecionado, a análise pronta da API e o legado apagado (`reporting.js`, `report360.js`, `report360-ui.js`, `report360-forms.js` e a tela no `internal.js`). Cliente e período na URL (só UUID e datas), filtros do registro dentro do relatório carregado, ficha conferida e revisão do período com `revision` e `409` que reaplica o rascunho parte a parte, consulta das fichas no Auvo uma por vez, CSV da API, impressão e "Ver relatório" de volta na lista de Clientes. O `Report` passou a trazer o endereço e a cidade do cliente (aditivo, cache `report:v3`, aprovado pelo mantenedor). Sem revisão independente nem testes de mutação. E2E 21 de 21. **`processos`, `recrutamento` e `artigos-visao-geral` ✅: PR #34** (`feat/web-artigos-visao-geral`, empilhada sobre `feat/web-recrutamento` e `feat/web-processos`, exceção ao AGENTS §2.4 decidida pelo mantenedor; as três entraram juntas). **Processos** em React em `/processes`: lista por cursor e setor, resumo na API (`GET /api/processes/summary`, RF-53, decisão do mantenedor), início pelo modelo, etapa com responsável, prazo, justificativa (RN-42 a RN-44), `revision` e `409` com "Recarregar" campo a campo (`lib/rebase.ts`), anexos PDF por `multipart` com download e remoção; a busca livre saiu (D11). **Recrutamento** em React em `/recruitment`: a triagem passou para a API (RF-62 a RF-64, RN-54, aditivo, decisão do mantenedor), com ordem, critério, base e seleção na URL, contadores, CSV auditado (até 2000 linhas), avaliações por vaga, revisão do candidato e da avaliação com `409`, bases da vaga, importação de resultados de questionário e cadastro manual; a busca livre saiu (D12) e o lote de currículos pelo usuário também (só o robô, RN-53). **Visão geral** em `/` (só os agregados de `GET /api/overview`, RF-71, cada indicador levando à área dele) e **Artigos 360** em `/articles` (busca na tela, artigo em `/articles/<id>`). **Fim do legado** (ADR-013 §2.13): saíram `internal.js`, `core.js`, `icons.js`, `processes.js`, `recruitment.js`, `recruitment-questionnaires.js`, o `LegacyHost`, as pontes `window.ZarticApi`, `window.ZarticSession` e `window.ZarticLegacyMount`, os testes `node --test` e o CSS sem uso; o ESLint recusa `window.Zartic*` (ADR-013 §2.3) e um teste confere `index.html` e `public/`. Os endereços `/#/<módulo>` continuam redirecionando. Sem revisão independente nem testes de mutação nas três. E2E 27 de 27. Os relatórios das sete entregas estão no fim do prompt da F04 |
| F05 XSS e CSP | ✅ | PR #38 (`feat/web-xss-csp`). CSP do ADR-013 §2.7 aplicada pelo Caddy às respostas do front, sem `'unsafe-inline'` nem `'unsafe-eval'` e sem exceções (texto em `apps/web/csp.ts`, conferido contra o Caddyfile). Testada no E2E, que roda contra o build e reprova qualquer violação (errata E4 do ADR-013, decisão do mantenedor). Fontes do próprio app, questionários com scripts e estilos em arquivos e rascunho do FIN-2 no `sessionStorage`. ESLint contra `innerHTML` e afins. RNF-15. [Relatório](prompts/frontend/F05-seguranca-xss-e-csp.md) |
| F06 Modularizar, por módulo | ✅ | **Limite de +15% decidido em 2026-12-21:** tamanhos da migração aceitos, e o `bundle:check` trava o shell e cada módulo em até 10% acima da linha de base desse dia. **`admin` ✅: PR #40** (`feat/web-f06-admin`): foco depois de cancelar convite, botões dos cartões descritos pelo nome, ações da auditoria com tipo na API, códigos de erro com descrição no histórico. **`clientes` ✅: PR #42** (`feat/web-f06-clientes`): nome obrigatório anunciado, erro do CSV ligado ao campo, tabelas que rolam com foco pelo teclado, `initials()` num lugar só. **`atendimentos-integracoes` ✅: PR #43** (`feat/web-f06-atendimentos`): foco no filtro de cliente (também em Relatórios) e no resultado da sincronização, período invertido ligado ao aviso, credenciais obrigatórias anunciadas. **`relatorios` ✅: PR #44** (`feat/web-f06-relatorios`): a ficha reaberta logo depois de salvar usa a `revision` nova (sem `409`), período recusado ligado às datas. **`processos` ✅: PR #45** (`feat/web-f06-processos`): foco na remoção de documento, erro do anexo ligado ao campo, obrigatórios anunciados, tabela com foco. **`recrutamento` ✅: PR #46** (`feat/web-f06-recrutamento`): obrigatórios anunciados, erro da importação ligado ao campo, rótulos da API conferidos contra os da tela por teste. **`artigos-visao-geral` ✅: PR #47** (`feat/web-f06-artigos`): erro do "Atualizar" da Visão geral com os números na tela, resultado da busca de Artigos anunciado. **F06 concluída em 2026-12-21.** [Relatório](prompts/frontend/F06-modularizacao-typescript.md) |
| F07 E2E e acessibilidade | ✅ | PR #49 (`feat/web-f07-e2e-acessibilidade`). `pnpm --filter web e2e` sobe PostgreSQL, Redis e um Auvo simulado e roda 76 testes, com a sessão em Chromium, Firefox e WebKit e o axe nas telas principais. Corrigiu a repetição depois do `409 refresh_race`, que levava `401` com os cookies novos atrasados. Cores de texto nos tons do `design.md`. Job `e2e` na CI. **Entrou sem a CI rodar** (seção 2). Revisão independente feita depois do merge |
| F08 Entrada em produção | ⏳ | Último. Sem migração de dados nem versão antiga para desligar. **Pré-requisito: robô de recrutamento adaptado ao novo contrato (externo ao repositório; seção 3)** |

---

## 2. Próximo passo: uso de teste no servidor

- **CI parada pela cobrança do GitHub:** continua assim até o mantenedor regularizar o pagamento (informado em 2026-12-23). Os jobs param em 2 s, com "The job was not started because your account is locked due to a billing issue", então o vermelho nos PRs não diz nada sobre o código. Até lá, rode as verificações do `ci.yml` localmente antes de cada PR. Depois do pagamento, rode a CI na `Developer`: o que entrou nesse período ainda não passou por ela.
- **Revisão independente da F07: feita**, sem achado alto ou médio ([relatório](reviews/2026-12-23-feat-web-f07-e2e-acessibilidade.md)). Os dois achados baixos foram corrigidos no PR #52, revisado depois do merge por duas sessões, sem achados ([primeira](reviews/2026-12-23-fix-web-refresh-race-deadline.md), [segunda](reviews/2026-12-23-fix-web-refresh-race-deadline-2.md)). Nada pendente.
- **Próxima tarefa do plano: F08** (entrada em produção), que depende do robô de recrutamento (seção 3) e do que falta no servidor (seção 5).
- **Sincronizar de novo as competências com chamados** (operação, não código): desde a D10, a sync lê o responsável do chamado em `userResponsableName`. Os chamados gravados antes continuam "Não informado" até a competência deles ser sincronizada de novo, e só então a busca por responsável os acha. Se ainda não foi feito, marque o job `web` da CI como obrigatório na proteção da `Developer` e da `main`.
- **Branch padrão do GitHub:** mude para `Developer` (Settings → General → Default branch). O PR #18 entrou na `main` porque o link de PR que o `git push` mostra abre contra a branch padrão.
- **B11**: revisão independente feita e corrigida (`fix/b11-review`). Marque o job `deploy` como obrigatório quando a CI voltar a rodar (o `shellcheck` foi corrigido no PR #51).
- **D3 concluída** e conferida com dados reais (seção 4). Falta sincronizar as competências antigas (seção 3) e decidir a D13.
- **Servidor:** a instalação de teste está no ar desde 2026-12-23 e na versão 0.15.0 (commit `aaab9fc`) desde 2026-12-29, com o smoke test aprovado. Antes do uso definitivo faltam, principalmente, a cópia do backup fora do servidor e o canal de alerta (seção 5).

---

## 3. Pendências por tarefa futura

Inclua estes itens no prompt da tarefa indicada, como "Pendências herdadas".

### Robô de recrutamento (fora deste repositório; pré-requisito do F08)
- [ ] **URL:** `/api/recruitment-service` → `POST /api/recruitment/import`.
- [ ] **Autenticação:** chave Bearer de uma conta de serviço com `recruitment:import`. Usuário recebe 403. Criar a conta com:
      `pnpm --filter @zartic360/api service-account:create -- --org-id <uuid> --name "Importador" --scopes recruitment:import`
- [ ] **Contrato estrito:**
  - campo desconhecido → 400;
  - id de candidato repetido no lote → 400, com `details.duplicates` (o legado ficava com o primeiro);
  - id de seleção só com letras sem acento, números, `.`, `_`, `:` e `-`, até 100 caracteres. Acento, espaço, `@` ou outra pontuação → 400 (o legado aceitava qualquer texto).
- [ ] **Resposta:** `{ saved, added, existing }` → `{ selection, selectionCreated, added, existing, total, runId }`.

### F05 — sobras (sem tarefa definida)
- [ ] **Trusted Types** (ADR-013 §2.7, "depois do último script legado"): avaliar `require-trusted-types-for 'script'`, primeiro no E2E. Antes, os dois questionários estáticos (`public/questionarios/form.js` e `financeiro.js`) precisam trocar os 3 `innerHTML` por DOM; a lista de exceções está em `apps/web/tests/csp.test.ts`.
- [ ] **Atualizar as fontes** é manual: os woff2 de `apps/web/src/assets/fonts/` e as versões anotadas em `src/styles/fonts.css`.

### Front — peças para reaproveitar (herdado das F04)
- [ ] **Reaproveitar as peças dos módulos** (F06 e telas novas):
  - `Dialog`, `States`, `MutationError`, `fieldErrors()`, `lib/format.ts`, `ModuleRoute` e a lista `MODULE_IDS` (`src/app/routes.ts`);
  - de Clientes: `useDebouncedValue` (busca enviada à API), `downloadText` (arquivo gerado no navegador) e, nos testes, a API simulada `stubModuleApi`, `callsOf` e `validationError` (`src/test/api-stub.ts`);
  - de Atendimentos e Integrações: `useSearchParam` (filtros seguidos na URL sem que um desfaça o outro; o `setSearchParams` do React Router parte da URL do último desenho), `lib/period.ts` (competência e mês no fuso da empresa), o pedido por `state` de navegação para abrir uma janela em outro módulo (`customers/open-import.ts`), a conferência por competência (`SyncSummary`) e, nos testes, `deferred` e o `data-state` do `LocationProbe`;
  - de Relatórios: `safeExternalUrl` (`lib/safe-url.ts`, link vindo de dado só se for `https:`), `uuidOrNull` (`lib/uuid.ts`), `downloadBlob` (arquivo que veio da API), `toZonedInput`/`fromZonedInput` (`datetime-local` no fuso da empresa, ida e volta em UTC), o `useSearchParam` com várias chaves numa só navegação, o `CustomerFilter` com rótulos por parâmetro e, nos testes, um relatório fictício completo (`modules/reports/test-report.ts`);
  - o `409` segue o padrão da Administração: "Recarregar" reaplica o rascunho sobre a versão atual. O `rebaseDraft` é dela; para formulário longo, `rebaseParts` e `reloadedMessage` (`lib/rebase.ts`, usados por Relatórios, Processos e Recrutamento) reaplicam parte a parte e dizem o que mudou em cada sessão;
  - de Processos e Recrutamento: o envio `multipart` pelo `request` sem tipos do `client.ts`, o rascunho com corpo de `PATCH` só com o que mudou (`recruitment/candidate-draft.ts`) e, nos testes, o `loadedDialog` (a janela que troca a carga pelo formulário é outro `<dialog>`);
  - de Visão geral e Artigos: `iconNameOf` (`components/Icon.tsx`, ícone vindo de dado com reserva) e o `HomeRoute` (endereços antigos e início sem `home:view`);
  - segredo digitado (como a credencial do Auvo) não vira `variables` de mutação: ele fica no cache do React Query. Use o padrão da `CredentialsDialog` (referência zerada no envio, `gcTime: 0` e `networkMode: 'always'`).

### F06 — Modularização (herdado das F04)
- [ ] **Folga do bundle nos módulos pequenos:** depois da F06, Visão geral tem 3,3 KiB (trava 3,6). O de administração teve a linha de base aumentada para 14,4 KiB (trava 15,8) em 2026-12-25, por decisão do mantenedor, para caber os rótulos de auditoria do catálogo e dos projetos. Uma mudança pequena na Visão geral pode pedir decisão sua (`BASELINE` em `apps/web/scripts/check-bundle.mjs`).
- [ ] **Rótulo do registro no histórico** (Administração): "Usuário suspenso · Usuário" e "Convite aceito · Usuário" mostram o tipo, porque essas gravações não levam o nome no `before`/`after`. Corrigir pede gravar o nome na API ou buscá-lo pelo id no front.
- [ ] **Teste que importa os perfis da API:** o `permissions.test.ts` do front importa os perfis de `apps/api/src/modules/access/permissions.ts`, como o teste da trilha importa a lista de ações. Uma mudança de caminho na API quebra o teste do front (o que é o objetivo, mas fica a dependência).
- [ ] **CSS podado na última F04:** cerca de 230 seletores saíram de `styles.css` e `internal.css`, conferidos contra as classes do `src/` (inclusive as montadas com prefixo, como `attention-${…}`). As telas novas e os E2E passaram, mas as telas dos outros módulos não foram revistas uma a uma no navegador.
- [x] **Rótulos duplicados no Recrutamento:** resolvido na F06 de `recrutamento` (PR #46). As duas cópias continuam (a API não expõe rótulos), mas os da API foram para `recruitment.labels.ts`, sem dependências, e o `labels.test.ts` do front os compara valor a valor: mudança só de um lado quebra o teste.
- [ ] **Envio de arquivo nos testes de tela de Processos:** no jsdom, o `FormData` do Node não serializa o `File` do jsdom. O teste confere só o `multipart` e o campo `file`; o conteúdo é coberto pelo E2E e pela integração da API.
- [x] **Ficha reaberta logo depois de salvar** (Relatórios): resolvido na F06 de `relatorios` (PR #44). A revisão que a API devolve entra no relatório em cache antes da releitura, e a ficha reaberta salva com a `revision` nova, sem `409`.
- [ ] **Tempo do `findBy` nos testes de tela:** numa rodada da suíte inteira, `AuditPage` e `RecordsPage` passaram de 1 s sob carga (passaram sozinhos e em duas rodadas seguidas). Se voltar, aumentar o tempo nesses testes.
- [ ] **Tabela de Clientes no celular: decisão sua.** Rola na horizontal (largura mínima de 620 px), como no legado; desde a F06 de `clientes`, também pelo teclado. Virar cartões no celular é mudança de layout, numa tarefa própria se você quiser.
- [ ] **Polyfill do `showModal` nos testes:** foca o primeiro elemento da janela, e o navegador prefere `[autofocus]`. Hoje nenhuma janela usa `autofocus`; se passar a usar, o teste pode divergir do navegador (nota 5).

### F07 — E2E e acessibilidade (herdado da F03 e da F04)
- [x] **E2E na CI, banco, ambiente e idioma do E2E:** resolvidos na F07 (PR #49). Serviços descartáveis em `apps/web/e2e/compose.yml`, sem `E2E_DATABASE_URL`; variáveis da API fixadas em `e2e/env.ts`; `pt-BR` e fuso de Recife.
- [ ] **Job `e2e` obrigatório:** ainda não rodou no GitHub. Depois do primeiro verde, marque-o na proteção da `Developer` e da `main`.
- [ ] **`403 CSRF_INVALID` no refresh com o cookie presente:** se a outra aba troca o cookie entre a leitura e o envio, a chamada termina em erro (`SPEC.md` §8.2). Tratar como a corrida do `409` é uma mudança pequena no cliente, com revisão independente.
- [ ] **Notas da revisão do PR #52** (sem urgência, junto com a próxima mudança no cliente ou na rota): dizer no comentário de `waitForOtherTabCookies` que o relógio precisa ser monotônico (`performance.now()`, não `Date.now()`), e completar a descrição do refresh no OpenAPI com o limite de 2 s e o caso do cookie que some (`SPEC.md` §8.2).
- [ ] **axe fora das telas principais:** os questionários estáticos e as violações *moderate* e *minor* não são conferidos.
- [ ] **Volta do `forward_auth`:** o `/login?next=/questionarios/…` foi testado no componente e no E2E, sem o Caddy. Conferir no ensaio com o proxy.

### CI — job `deploy` (herdado do B11, visto na F01)
- [x] **`shellcheck` falha na base:** resolvido na branch `fix/deploy-shellcheck`: diretiva `shell=bash` no `common.sh`, um `if` no `restore-test.sh` e `disable` comentado onde as variáveis são do contêiner. Marque o job `deploy` como obrigatório depois do primeiro verde na CI.

### Anexos órfãos (B07, sem tarefa definida)
- [ ] Se apagar o arquivo do armazenamento falhar, a remoção vale e o arquivo fica no disco, só com o log `process_file_object_delete_failed`. Não há rotina de limpeza, e o backup também copia esses arquivos.

### D3, etapa 3 — mapeamento dos chamados (feita; falta sincronizar os meses antigos)
- [x] **Campos que a sync lia com o nome do sistema antigo:** a situação do chamado vem de `statusDescription` e as OS vinculadas de `taskIds` (branch `fix/auvo-ticket-fields`). Os chamados já gravados se corrigem ao sincronizar a competência de novo.
- [x] **Mapeamento decidido na etapa 2:** etapa, encerramento, primeiro atendimento, prioridade e prazo do chamado, com a migration 0008 (`stage`, `first_at`, `sla_due`), o filtro de situação em Atendimentos e a RN-27 reescrita (branch `feat/ticket-sla`).
- [ ] **Sincronizar de novo as competências passadas** (dezembro de 2026 feito em 2026-12-23), para os chamados antigos ganharem os campos (operação, não migration). A mesma sincronização corrige o responsável que a D10 passou a ler.
- [x] **OS sem chamado mostrava "Chamado vinculado 0":** o 0 do Auvo virou vazio, e a lista de Atendimentos ganhou o total do filtro (PR #62).

### Futuro (sem tarefa definida)
- [ ] **Caractere nulo (`\u0000`) em texto ou busca dá 500 em vez de 400** (nota da revisão do B12): acontece no catálogo e já acontecia em `/api/customers`. Recusar na validação ou tratar em `pg-errors.ts`, para todos os módulos.
- [ ] **Índice de trigramas na busca de produtos (`pg_trgm`), adiado pelo mantenedor em 2026-12-25:** a busca por nome usa `ILIKE` e percorre os produtos da organização. Reavaliar quando o catálogo passar de dezenas de milhares de itens ou a busca ficar lenta. A extensão exige aprovação e uma migration.
- [ ] **API sem cookie de refresh, [ADR-018](ADR/018-csrf-refresh-logout-sem-sessao.md) (proposto, prioridade baixa):**
  - a proposta: `POST /api/auth/refresh` responderia `401 UNAUTHENTICATED` e `POST /api/auth/logout` responderia `204`, em vez de `403 CSRF_INVALID`. Com cookie de refresh, o CSRF continua obrigatório;
  - conflita com o ADR-005 §2.3, por isso espera a sua aprovação do ADR antes de qualquer código;
  - o front já convive com a resposta atual: `SPEC.md` §8.2, e a F03 navega para o login no logout qualquer que seja a resposta.
- [ ] **`hasCsrfCookie()` do cliente (nota da revisão da correção da F03):** usa `!== null`, e o refresh trata o cookie CSRF vazio como ausente. Só diferem num cookie vazio, que a API nunca grava; aí o logout mostra o aviso de saída não confirmada. Trocar para `Boolean(...)` na próxima mudança do cliente, com revisão independente (mexe no logout).
- [ ] **Contas de serviço sem tela no front:** a F04 da Administração não as trouxe (o legado também não tinha). Seguem pelo CLI `service-account:create` e pela API. Se for preciso uma tela, vira tarefa nova.
- [x] **`eslint .` local lê arquivos ignorados pelo git:** resolvido na F07 (PR #49), com `playwright-report/` e `test-results/` nos `ignores`.
- [ ] **Testes de integração da API em paralelo nesta máquina:** em 2026-12-14, com 0,3 GB de 7,7 GB de memória livre, o `beforeAll` de alguns arquivos passou dos 10 s (arquivos diferentes a cada rodada). Arquivo a arquivo (`vitest run --no-file-parallelism`), os 71 passam. Medir a memória de novo antes de mexer nos tempos.
- [ ] **Índice para a busca de Atendimentos (D10):** a busca roda sem índice, dentro do recorte da organização (`translate()` + `ilike` no responsável e no nome do cliente). Se ficar lenta com muitos atendimentos, um índice de trigramas pede a extensão `pg_trgm`, que é serviço de infraestrutura e decisão sua (`AGENTS.md` §7).
- [ ] **RF-34 — fila de sincronização** (BullMQ/Redis) para tirar a sync da requisição e o limite de 40 páginas.
- [ ] Mais de uma réplica da API: rever o cache do token Auvo em memória (ADR-009) e o storage local (ADR-015 → S3).
- [ ] Cache do relatório pode ficar defasado por até 10 min quando um mês **anterior** ao período é sincronizado. Aceito por ora; rever se incomodar.

---

## 4. Decisões pendentes com você (produto/negócio)

| # | Decisão | Origem | Impacto se adiar |
|---|---|---|---|
| D13 | **Chamado aberto depois da visita:** em 34 dos 176 encerrados de dezembro, o check-in da OS ligada é anterior à abertura do chamado. Hoje eles ficam sem primeiro atendimento e fora da conta do prazo. Manter assim ou contar como atendidos no prazo? | Conferência da D3 | Baixo: não aparecem como atrasados |
| D4 | **Ficha técnica:** o pedido manual substitui a ficha anterior sem auditoria. Deve ser auditado? | B05 | Baixo |
| D7 | **Como fazer o merge dos PRs na `Developer`:** o `DEVELOPER.md` §7.3 pede *Squash and merge* e apagar a branch depois, mas os PRs #1 a #5 entraram com *merge commit*. Seguir o documento ou ajustá-lo ao que está sendo feito? | PRs #1–#5 | Baixo: os dois funcionam, mas o documento e a prática divergem |
| D14 | **Código da migração do D1:** remover o CLI `import:d1`, os testes dele, a tabela `legacy_id_map` (migration nova) e o SPEC §11, já que a versão Sites nunca foi usada? Recomendação: remover, numa branch própria | Mantenedor, 2026-12-23 | Baixo: código sem uso para manter |

### D3: decisões, valores da API e conferência (concluída)

Decidido pelo mantenedor em 2026-12-23:

| O que o sistema precisa | Regra |
|---|---|
| Encerramento (`closedAt`) | `endDate` do AuvoDesk, só quando `statusType` = "Encerramento" |
| Primeiro atendimento (`firstAt`) | O check-in mais cedo entre as OS ligadas ao chamado, a partir da abertura. Muda a RN-27 |
| Prazo (`slaDue`) | Contado da abertura, pela RN-35: prioridade Alta = 4 h de expediente; Média e Baixa = 48 h corridas |
| Prioridade não reconhecida | O chamado continua "A conferir", sem prazo |
| Cancelado, ou finalizado sem visita | Fora da conta do prazo: nem no prazo, nem atrasado |
| Relatório do cliente | Só horários conferidos na revisão (RN-31 continua). O check-in automático vale só na tela de Atendimentos |

Visto na tela do AuvoDesk em 2026-12-23: 434 chamados no filtro de um ano (344 finalizados, 18 cancelados), e todos os visíveis com prioridade Média. Uma emergência só conta como 4 h se a equipe marcar o chamado como Alta.

**Valores da API**, vistos com `auvo:ticket-fields --period 2026-12 --pages 40` (243 chamados, rodado pelo mantenedor em 2026-12-23):
- `priority`: texto, "Média" nos 243. "Alta" e "Baixa" não apareceram; serão reconhecidas pelo nome, sem diferenciar maiúsculas nem acentos;
- `statusType`: "Encerramento" 176, "Abertura" 54, "Cancelamento" 13. É ele que diz se o chamado acabou ou foi cancelado; `statusDescription` é só o rótulo da tela;
- `endDate`: preenchido nos 243, inclusive nos 54 em aberto. **Só vale como encerramento com `statusType` = "Encerramento"**, e se não for anterior à abertura;
- `taskIds`: 179 dos 243 têm OS ligada;
- `sla` zerado, `userResponsableName` e `requestTypeDescription` vazios em todos: o prazo é calculado aqui, o responsável fica "Não informado" e não há tipo de chamado para mostrar.

**Conferência com dados reais** (dezembro de 2026, sincronizado em 2026-12-23, contado no banco): 244 chamados, com 176 encerrados, 55 em aberto e 13 cancelados, e nenhum "A conferir". Dos encerrados, 98 foram atendidos no prazo, 29 fora dele e 49 não têm primeiro atendimento (34 deles pela D13). Em aberto, 28 estão atrasados. O primeiro atendimento de um chamado foi comparado com o check-in da ficha da OS dele, e é igual.

---

## 5. Validações em homologação

Nenhum teste automatizado chama o Auvo real nem o bucket de homologação, por regra. Antes da entrada em produção (F08), faça os testes manuais abaixo e registre o resultado aqui.

**Auvo real** (credenciais reais num ambiente de homologação):
- [ ] Credencial errada: que status o Auvo devolve (404? 401?) e a mensagem exibida faz sentido?
- [ ] Paginação: o formato de `pageInformation` bate com o que o cliente espera?
- [ ] **Formato das datas:** existe conta que manda `dd/MM/yyyy` ou outro formato? Hoje um formato desconhecido vira `null` silenciosamente.
- [ ] Sincronizar um mês real de tarefas e chamados e comparar contagens com o painel do Auvo.
- [ ] Gerar o relatório mensal de um cliente e conferir com o painel do Auvo.

**Armazenamento:**
- [ ] Rodar o teste opcional dos anexos contra o bucket R2 de homologação: `pnpm --filter @zartic360/api test:s3-staging` (variáveis `S3_STAGING_*` no `DEVELOPER.md` §6.1). Não roda na CI (B07).

**Implantação no servidor real (B11)**, roteiro no `DEVELOPER.md` §7.4. Instalação de teste feita pelo mantenedor em 2026-12-23 (Debian, SSD de 32 GB, branch `Developer`, `TLS_MODE=internal`, acesso só pela rede da empresa):
- [x] `deploy/deploy.sh --first-install` com o smoke test inteiro OK, proprietário criado e sistema aberto em várias máquinas da rede.
- [x] Dados do Auvo baixados: 220 clientes e 707 atendimentos (visitas e chamados).
- [x] Certificado raiz do Caddy importado num computador; o aviso do navegador sumiu.
- [x] Rotinas do cron instaladas, `backup.sh` com a cópia local e `restore-test.sh` OK no próprio servidor (`DEVELOPER.md` §7.7).
- [x] Nos logs da API, o `remoteAddress` é o IP do computador na rede, e não o do proxy nem o do gateway.
- [x] Disco: 2,7 GB usados e 22 GB livres depois do `docker builder prune -f`.

Falta:
- [ ] Guardar `.env`, `apps/api/.env` e `deploy/ops.env` fora do servidor (não entram no backup).
- [ ] Enviar e baixar um anexo real e repetir o smoke test, que passa a usar a chave dele. Até aqui não havia nenhum anexo.
- [ ] Se um dia houver acesso de **fora** da rede interna: `/docs` e `/metrics` → 404.
- [ ] **CSP pelo Caddy (F05):** `curl -sI https://<SITE_ADDRESS>/` traz o `Content-Security-Policy` de `apps/web/csp.ts`, e o console do navegador fica sem violação no login, em uma tela de cada módulo e nos dois questionários. O E2E testou a política com o `vite preview`, não com o Caddy.
- [ ] **Canal de alerta real:** `ALERT_WEBHOOK_URL` (ou `ALERT_EMAIL`) em `deploy/ops.env`, testado com um aviso forçado (`DISK_WARN_PERCENT=1 deploy/disk-alert.sh`).
- [ ] **Cópia fora do servidor:** `BACKUP_REMOTE` configurado e o primeiro `backup.sh` com saída 0. Hoje a cópia fica no mesmo SSD do sistema, o que só serve para o teste. Em 2026-12-29, o backup de antes das migrations da 0.14.0 foi copiado à mão para outro computador, com o `SHA256SUMS` conferido. O `rsync` ainda não foi exercitado.
- [ ] `restore-test.sh` em outra máquina, registrado no `DEVELOPER.md` §7.7.
- [ ] `journalctl --disk-usage` depois de uma semana, para ajustar o `SystemMaxUse`.
- [ ] Com `TLS_MODE=files` (certificado da CA da empresa), anotar a validade do certificado e criar o lembrete de renovação. O Caddy só renova sozinho com `internal` e `acme` (ADR-011, risco "certificado expirado").
- [ ] Repetir o teste de carga (`docs/perf/`) no servidor, com a massa fictícia num projeto separado.

**Smoke test da API completa no Docker** (2026-12-11, `Developer` em `c6a7839`): ✅
- Pilha isolada (projeto, volumes e porta próprios), com a imagem da API, PostgreSQL 16 e Redis 7, nas mesmas condições do serviço de produção: `NODE_ENV=production`, sistema de arquivos só leitura e `cap_drop: ALL`. Migrations e proprietário criados pelos CLIs, como no `DEVELOPER.md` §7.4.
- **Login:** aceite do convite, logout, login com e-mail e senha, `/api/auth/me`; senha errada → 401.
- **Processo com anexo:** criar processo, enviar PDF, baixar com os mesmos bytes e concluir a etapa (RN-41).
- **Questionário:** importação com análise (score 100% com o gabarito); reimportar não duplica.
- **Visão geral:** agregados corretos; o segundo pedido vem do cache no Redis.
- Conferido na infraestrutura: `/health/ready` com banco, cache e storage `ok`; chaves de cache, rate limit e revogação de sessão no Redis; dez tipos de evento na auditoria do PostgreSQL; anexo no volume com dono `node` e permissão `0600`; nenhum warn ou error no log da API. A pilha foi removida depois do teste.

---

## 6. Resolvidas (histórico)

| Pendência | Resolvida em |
|---|---|
| Release `Developer` → `main` com o Excel de cotação no modelo da empresa, com senha, e o bloco na cotação das categorias (PR #92, ADR-021); fragmento consolidado no SPEC 0.16.0 | 2026-12-29 |
| Release `Developer` → `main` com a exclusão em lote de produtos, fornecedores e categorias (PR #87); fragmento consolidado no SPEC 0.15.0. PRs #88 a #90, tag `api-v0.15.0`, servidor atualizado no mesmo dia | 2026-12-29 |
| Release `Developer` → `main` com F04 a F07, B12 a B16, F09 a F12, markup, tabela de preços geral, código do fornecedor e exclusão de produto e fornecedor (PRs #81 a #83); fragmentos consolidados no SPEC 0.14.0. PRs #84 e #85, tag `api-v0.14.0`, servidor atualizado no mesmo dia | 2026-12-29 |
| F06: limite de +15% sobre o legado (decisão: tamanhos aceitos, trava de +10% sobre a linha de base de 2026-12-21 no `bundle:check`); foco depois de cancelar um convite; conferência visual do aviso depois de "Recarregar" e do "Ver só o que … fez"; teste dos rótulos da trilha sem ler o código da API (lista `AUDIT_ACTIONS` com tipo); código de erro com descrição no histórico | F06 `admin` (PR #40) |
| Cabeçalhos do front (CSP e `frame-ancestors`), fontes fora do Google Fonts e fonte de reserva da marca no celular (`Manrope, system-ui, sans-serif`), herdados do B11, da F01 e da F03 | F05 (PR #38) |
| D1, privacidade do relatório: texto copiado da ficha Auvo só sai no CSV e na impressão/PDF depois de conferido; antes disso, sai "A conferir na ficha" (RN-70). Na tela nada muda, e o título da OS continua saindo (decisão do mantenedor em 2026-12-23) | D1 (`fix/report-unreviewed-text`) |
| D3, prazo dos chamados: situação, encerramento, prioridade, primeiro atendimento (check-in da OS ligada) e prazo, com o filtro de situação em Atendimentos e a migration 0008 (RN-27, RF-35) | D3 (PRs #59 e #60) |
| D12, busca na triagem do Recrutamento: `POST /api/recruitment/candidates/search`, só de leitura, por nome, local, resumo ou e-mail, sem acentos, com os filtros e a ordem da triagem. O texto vai no corpo, por ser dado pessoal (RF-65). O CSV e os contadores não aplicam a busca | D12 (PR #56) |
| D11, busca em Processos: `GET /api/processes?q` (título, referência ou modelo, sem acentos) e `?situation` (atrasado, atenção, em dia, concluído, sem responsável), calculados no banco sobre todos os processos e com a RN-47 (RF-54) | D11 (PR #57) |
| D9, colunas extras do CSV de clientes: a importação preserva `attributes` quando o item não traz o campo, então o CSV não apaga o `externalId` do Auvo; o CSV continua ignorando colunas desconhecidas | D9 (PR #55) |
| D8, busca de clientes: `GET /api/customers?q` também acha o ID de origem exato e parte da cidade, e ignora acentos no nome e na cidade (RF-20). Vale para Clientes e para a escolha de cliente em Atendimentos e Relatórios. O contato fica de fora, por ser nome de pessoa (decisão do mantenedor em 2026-12-23) | D8 (PR #54) |
| D10, busca em Atendimentos: `GET /api/operations?q`, pelo número exato da OS ou do chamado, ou por parte do responsável ou do nome do cliente, sem maiúsculas nem acentos (o título fica de fora); campo de busca em `/records`, fora da URL. Coluna `operations.owner` (migration `0007_operations_owner`, com a cópia do `payload` aceita pelo mantenedor), gravada pela sync e pela migração do D1. O responsável do chamado vem de `userResponsableName` (campo do AuvoDesk; item da D3, etapa 3). As requisições vão para o log sem a query string | D10 (PR #36) |
| Fim do legado (ADR-013 §2.13): saíram `internal.js`, `core.js`, `icons.js`, o `LegacyHost`, as pontes `window.ZarticApi`, `window.ZarticSession` e `window.ZarticLegacyMount`, os testes `node --test` e o CSS sem uso. Com isso saíram também os avisos do legado sem `requestId`, as chamadas às rotas antigas (`/api/internal/data` e outras), o modo demonstração, os dados fictícios e a tela legada que aparecia por um instante antes do redirecionamento. O ESLint recusa `window.Zartic*`, e `tests/no-legacy-globals.test.ts` confere `index.html` e `public/` | F04 `artigos-visao-geral` (PR #34) |
| Visão geral em React (`/`): só os agregados de `GET /api/overview` (RF-71), cada indicador levando à área dele com o escopo; "Atendimentos em destaque" saiu. Artigos 360 em React (`/articles`, artigo em `/articles/<id>`, busca na tela). `/#/<módulo>` e `/#/home` redirecionam; sem `home:view`, `/` leva à primeira área liberada | F04 `artigos-visao-geral` (PR #34) |
| Recrutamento no contrato do B08: `PATCH /api/recruitment/candidates/{id}` com distâncias numéricas e `null`, lista paginada, `GET`/`PUT /api/recruitment/settings` (primeira gravação sem `revision`), `GET /api/recruitment/questionnaires`, importação em `/questionnaires/import`, revisão em `/assessments/{id}/review`; o lote de currículos pelo usuário saiu (só o robô). Triagem na API (RF-62 a RF-64, RN-54); `recruitment.js` e `recruitment-questionnaires.js` apagados | F04 `recrutamento` (PR #34) |
| Processos no contrato do B07: lista paginada, `GET /api/processes/catalog`, `GET /api/processes/assignees`, `PATCH` por etapa com `revision` e `409`, anexos por `multipart` (com remoção, RF-52); resumo na API (RF-53); `processes.js` apagado. O `rebaseParts` subiu para `lib/rebase.ts` | F04 `processos` (PR #34) |
| IDs em UUID e datas em UTC exibidas no fuso da empresa em todas as telas | F04 (PRs #22 a #34) |
| Relatórios sem o legado: saíram `reporting.js`, `report360.js`, `report360-ui.js` e `report360-forms.js`, a tela, a revisão, as notas, a consulta das fichas (`/api/internal/auvo/technical-detail`) e o CSV do `internal.js`, com os testes legados deles e o CSS sem uso. O cálculo fica só na API; o gerador dos golden tests lê o código da versão Sites do histórico (`dac471a`) | F04 `relatorios` (PR #32) |
| Relatórios em React (`/reports`): análise pronta da API, cliente e período na URL (só UUID e datas), ficha conferida e revisão do período com datas vazias em `null`, `400` no campo, `revision` e `409` que reaplica o rascunho, consulta das fichas pela rota nova, CSV da API, impressão e "Ver relatório" na lista de Clientes (`/reports?customerId=<uuid>`); `/#/reports` redirecionado. O `Report` traz o endereço e a cidade do cliente (aditivo, cache `report:v3`) | F04 `relatorios` (PR #32) |
| D3, etapa 1: comando `auvo:ticket-fields`, somente leitura, que mostra a estrutura dos chamados do AuvoDesk (com interações, mudanças de situação e campos personalizados) sem os dados. Valores só em campos de opção, repetidos em 3 chamados ou mais. Quatro revisões independentes (`docs/reviews/2026-12-15-chore-auvo-ticket-fields*.md`) | D3 (PR #29) |
| D2, histórico do relatório: o histórico inteiro do cliente, como o legado, com cache. O vínculo das OS perdeu o laço quadrático sem mudar o resultado (teste de equivalência contra a versão antiga). O período fechado fica 24 h em cache, e uma chave de dados por organização, trocada a cada sync e ficha técnica, invalida também o histórico anterior ao período. Sem cache, o relatório do cliente antigo caiu de 2,1 s para 0,33 s (p50; `docs/perf/2026-12-15-relatorio-historico.md`) | D2 (PR #28) |
| Atendimentos e Integrações sem o legado: saíram do `internal.js` as duas telas, a ficha técnica dos atendimentos, a configuração da credencial, a sincronização e as chamadas a `/api/internal/auvo/configure` e `/api/internal/auvo/operations`, com o CSS que só elas usavam. Os avisos das duas telas mostram o `requestId` em "Detalhes" | F04 `atendimentos-integracoes` (PR #26) |
| Atendimentos e Integrações em React (`/records`, `/integrations`): contrato novo de `Operation` (com `customerName`), credencial ausente → `422` e falhas do Auvo → `502` com `details: { resource, upstreamStatus }` mostrados na etapa, sincronização com progresso por etapa e sem disparo duplo (o `409` aparece na etapa), conferência que separa falha de zero (RN-25); `/#/records` e `/#/integrations` redirecionados | F04 `atendimentos-integracoes` (PR #26) |
| "Importar clientes" em Integrações abre a importação de Clientes direto, pelo `state` da navegação (fora da URL e do histórico) | F04 `atendimentos-integracoes` (PR #26) |
| Clientes sem o legado: saíram do `internal.js` a tela, o cadastro, a importação e as chamadas a `/api/internal/customers` e `/api/internal/auvo/customers-preview`, e o `parseCsv` saiu do `reporting.js`. Na tela legada de Integrações, os dois botões de importação viraram o link "Importar clientes" | F04 `clientes` (PR #24) |
| Clientes em React (`/customers`): lista por cursor, busca na API fora da URL, situação na URL, cadastro com `400` no campo, importação por CSV (com reserva para Windows-1252) ou pelo Auvo, com conferência antes e **lotes de até 1000** (contrato da pré-visualização: `{ customers, count }`, até 4000 itens); `/#/customers` redirecionado | F04 `clientes` (PR #24) |
| Administração sem o legado: o `admin.js` saiu, com as chamadas a `/api/internal/admin/users`, os textos do acesso pela hospedagem antiga ("Conta vinculada no primeiro acesso", "O acesso ao site privado continua necessário.") e o CSS que só ele usava. Os avisos da Administração mostram o `requestId` em "Detalhes" | F04 `admin` (PR #22) |
| Administração em React (`/admin`, `/admin/auditoria`): lista por cursor, convite com link para copiar, edição com `revision` e `409` que não desfaz a outra sessão, suspensão, novo link, cancelamento e histórico com filtros na API; `/#/admin` redirecionado | F04 `admin` (PR #22) |
| Release `Developer` → `main` com H01, B07 a B11, H02 e F00 a F03; fragmentos consolidados no SPEC 0.13.0. A F03 entrou primeiro na `main` (PR #18), e a `main` foi mergeada de volta na `Developer` | 2026-12-14 |
| Telas legadas sem sessão: saíram o "Recurso não encontrado." do acesso e o link "Entrar com o ChatGPT". O shell e o bootstrap são React, e o legado lê a sessão pela ponte `window.ZarticSession` | F03 (PR #18) |
| `/login?next=` validado (ADR-013 §2.6): só rotas do app e `/questionarios/`; com sessão válida, `/login` segue direto para o `next` | F03 (PR #18) |
| Avisos em React com a `message` da API e o `requestId` em "Detalhes" (login, convite, bootstrap, logout, 403); a falha de rede mostra o id enviado | F03 (PR #18) |
| Login e aceite do convite pelo cliente da F02, sem outro redirecionamento de fim de sessão | F03 (PR #18) |
| Cliente HTTP único do front: CSRF, `X-Request-Id`, refresh *single-flight* com uma repetição, `409 refresh_race`, `session:ended`, `ApiError`; POST sem corpo e upload `FormData` sem `Content-Type` JSON; só `src/api/` chama `fetch` (lint) | F02 |
| Sessão de 15 min no front: o cookie do access vence com o token, e a API responde `UNAUTHENTICATED`, não `TOKEN_EXPIRED`. O cliente renova também nesse caso, quando há cookie CSRF (`SPEC.md` §8.2) | F02 |
| Fim de sessão numa aba que já renovou: logout em outra aba ou sessão vencida levam ao login, sem ficar preso em `403 CSRF_INVALID`. Também: GET sem corpo; `SESSION_REVOKED` na repetição; requisição para outra origem recusada; em HTTPS só o `__Host-zartic_csrf`; a ponte `window.ZarticApi` não pode ser trocada e, quando falta, os `api()` dão mensagem em PT-BR. Tudo da revisão independente do PR #14 | PR #15 |
| O texto de ADR aceito não é editado: correção vai na "Errata", com marcador junto ao trecho, e mudança de decisão vai num ADR novo (`AGENTS.md` §2.4, `docs/ADR/README.md`). ADR-013 com errata E1 a E3 | PR #15 e `docs/f02-followups` |
| MinIO sem imagem pública → SeaweedFS (ADR-014) → disco local com troca por variável (ADR-015) | B02 |
| Portas do Compose parametrizadas | B02 |
| Corpo JSON vazio sai no envelope padrão | B02 |
| Cancelar convite (RF-09) | B02 |
| E-mail mascarado no log; retenção definida como RNF-14 | B02 |
| FKs compostas com `organization_id` | B02 |
| FKs de `organization_id` faltantes e contador de bloqueio | B02 |
| Git, Node 22, pnpm e nome do pacote do front | antes do B03 |
| Chave do cache do relatório com a versão de cada competência | B06 |
| Repositório remoto, merge de B03–B06 e das duas branches de auth, versão do SPEC definida no merge (changelog "Não lançado") | H01 |
| Testes de integração em paralelo (snapshot PGlite migrado + 3 workers), script do `golden.json` commitado, worktrees removidos, pipeline de CI | H01 |
| Fluxo `Developer` → `main` adotado (`DEVELOPER.md` §7.1) | depois do H01 |
| Anexos pela porta `ObjectStorage` com o driver local (ADR-015) | B07 |
| `GET /api/processes/assignees` (o `members` do legado) no SPEC | B07 |
| FK composta `process_files → process_runs` com `organization_id` | B02 (`f2ae69d`), conferida no B07 |
| `GET`/`PUT /api/recruitment/settings` no SPEC | B08 |
| `POST /api/recruitment/import` só para conta de serviço | B08 |
| Visão geral com invalidação de cache (`overview:v1`, limpa também na falha de sincronização) | B09 |
| `Registro.md` consolidado: pendências neste painel, relatórios no fim de cada prompt | PR #3 |
| Conflitos entre B07, B08 e B09 (`SPEC.md`, `app.ts`), resolvidos empilhando as branches | PRs #2, #4, #5 |
| Teto real de 500 em `GET /api/processes/assignees` (§8.1), com teste | B09 (PR #5) |
| Regra de aprovação para mantenedor único (`DEVELOPER.md` §7.3) | PR #1 |
| Smoke test da API completa no Docker com PostgreSQL e Redis reais | 2026-12-11 (seção 5) |
| Conflitos de `SPEC.md` e `app.ts` entre branches de módulo: especificação por módulo, changelog por fragmentos e registro de módulos (ADR-017). OpenAPI idêntico antes e depois | H02 (PRs #7, #8) |
| Rate limit por IP antes do guard (as recusas contam), limite por principal nas rotas de lote (10/min por usuário, 60/min por conta de serviço), `TRUST_PROXY` = IP fixo do proxy | B11 |
| Timeout do proxy de 15 min só na sincronização do Auvo (`deploy/Caddyfile`) | B11 |
| Retenção de logs de 30 dias (RNF-14): driver journald com `MaxRetentionSec=30day` | B11 |
| Backup conjunto banco + uploads, teste de restauração e alerta de disco (ADR-015, RNF-09) | B11 |
| `docker compose up -d --build api` com o `depends_on` opcional do `seaweedfs-init`, testado em projeto separado | B11 |
| Papel `zartic_app` sem `UPDATE`/`DELETE` em `audit_log`; tabela rota × escopo gerada do OpenAPI; `pnpm audit` na CI | B11 |
| Pendências do B10: recriptografia das credenciais do Auvo, revisões pelo UUID do atendimento, payloads antigos (datas sem fuso no `AUVO_TIMEZONE`, prefixo `auvo:`, `''` → `null`), relatório que conta e lista descartes, processos no `storedRunPayloadSchema`, candidatos com `importedCandidateId` e a regra D6 das seleções | B10 (`feat/d1-migration`) |
| D5: ADR-013 aceito com os 6 pontos do §2.14 (opção B; questionários só com sessão, por `forward_auth`; fim do modo demonstração e de `public/demo`; F04 reescreve em React, F06 é o acabamento e o shell vai para React na F03; medição do limite de +15% da F06; ordem de migração) | F00 |
| Vulnerabilidades do front legado (18, na pilha Next/vinext): saíram com ela; `pnpm audit --prod` limpo na raiz e no `apps/web`, e a CI audita o front (job `web`) | F01 |
| Build estático no proxy: o `deploy.sh` gera e publica `apps/web/dist`, montado com caminho fixo. A variável `WEB_ROOT` e a página provisória (`deploy/web-placeholder`) saíram | F01 |
