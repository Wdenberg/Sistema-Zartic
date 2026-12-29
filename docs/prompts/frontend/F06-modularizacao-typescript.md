# F06 — Acabamento do módulo migrado: acessibilidade, testes e bundle (rodar por módulo)

**Pré-requisitos:** F04 do módulo correspondente
**Leitura obrigatória do agente:** ADR-013 (§2.5, §2.8, §2.9 e §2.12); `AGENTS.md` §4

---

## Prompt

Para `MÓDULO = <...>`, faça o acabamento do módulo que a F04 já reescreveu em React (ADR-013 §2.9):
- Sem estado global: nenhum `window.Zartic*` do módulo, e saem as pontes que só ele usava. Estado de servidor no TanStack Query; estado de UI local ao módulo (ADR-013 §2.5).
- Estrutura conferida: `apps/web/src/modules/<diretório>/` com `pages/`, `components/`, `api.ts` (funções tipadas que usam o cliente do F02) e os testes.
- Funções puras que continuarem no front (formatação, máscaras, validação de formulário espelhando os schemas da API) com testes unitários Vitest.
- Acessibilidade: rótulos em todos os campos, foco gerenciado em modais (`<dialog>`), navegação por teclado, contraste mantido.
- Nenhum `<script>` legado do módulo no `index.html` nem código legado que ele usava.
- Bundle, medido como no ADR-013 §2.12: os *chunks* do módulo (gzip) contra os scripts legados do módulo, sem o vendor. O limite é de +15%; acima disso, o PR mostra a causa e o mantenedor decide. O limite rígido é de 150 KiB gzip na carga inicial de qualquer rota. Reporte os tamanhos antes e depois.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.

---

## Decisão do limite de +15% (mantenedor, 2026-12-21)

- **Decisão:** os tamanhos da migração foram aceitos, como o ADR-013 §2.12 prevê ("acima disso, o PR mostra a causa e o mantenedor decide").
  - Medidos em 2026-12-21 contra o legado: Administração +93%, Processos +34%, Recrutamento +48%, grupo do `internal.js` +82% e Relatórios −16%. No total, 85,3 KiB contra 61,4 KiB.
  - A causa é o que o legado não tinha: sessão com renovação e CSRF, login e convite, estados de carga, vazio e erro, paginação, erros por campo e o `409` com reaplicação.
- **Trava:** os tamanhos de hoje ficam travados no `scripts/check-bundle.mjs`, em `BASELINE`.
  - O shell (o entry sem o vendor) e o código próprio de cada rota (o que ela carrega além do entry) podem chegar a até 10% acima da linha de base.
  - Passar disso, ou criar um módulo sem linha de base, reprova a CI e pede uma decisão nova, registrada ao mudar `BASELINE`.
  - Os limites de 150 KiB por rota e de 100 KiB do vendor continuam.

| Linha de base (KiB gzip) | Shell | Visão geral | Artigos | Administração | Clientes | Atendimentos | Integrações | Relatórios | Processos | Recrutamento |
|---|---|---|---|---|---|---|---|---|---|---|
| 2026-12-21 | 11,25 | 3,30 | 2,33 | 13,07 | 7,93 | 9,68 | 9,19 | 23,49 | 12,32 | 14,73 |

## Relatório de entrega: `admin` (2026-12-21, `feat/web-f06-admin`)

### 1. Resumo
- **Trava do bundle** (a decisão acima): o shell e cada módulo podem chegar a até 10% acima da linha de base. A trava vale para todos os módulos a partir deste PR.
- **Foco depois de cancelar um convite:** ia para o `<body>`, porque o cartão some. Agora vai para o aviso "Convite de … cancelado.", que o leitor de tela anuncia.
- **Botões repetidos nos cartões:** "Editar", "Suspender", "Cancelar convite" e o link "Histórico" agora têm como descrição o nome da pessoa (`aria-describedby`), para quem percorre os botões pelo leitor de tela.
- **Ações da auditoria com tipo na API:** a lista `AUDIT_ACTIONS` e `AUDIT_ENTITY_TYPES`, em `modules/audit/audit-actions.ts`, e o `AuditEntry` só aceitam esses valores. O teste do front importa as listas, no lugar de varrer o código da API com regex, que deixaria escapar uma ação gravada por constante.
- **Código de erro no histórico:** aparece com descrição em PT-BR e o código entre parênteses, por exemplo "Falha no Auvo (UPSTREAM_ERROR)". Um teste confere que todo código de `shared/errors.ts` tem descrição.
- **Conferência visual no navegador**, a 1440 e 390 px: o aviso depois de "Recarregar" e o link "Ver só o que … fez". O "Limpar filtros" do histórico, que ficava abaixo do botão "Filtrar", foi alinhado.
- **Bundle da Administração:** 13,07 KiB antes, 13,5 KiB depois (+3,3%; trava em 14,4 KiB). O aumento vem quase todo das descrições dos códigos de erro.

### 2. Arquivos
- **Criados:**
  - `apps/api/src/modules/audit/audit-actions.ts`;
  - `apps/api/src/modules/audit/audit-actions.test.ts`.
- **Alterados:**
  - API: `audit.service.ts`, `operations/sync.service.ts` (o tipo do registro como constante) e `cli/d1/d1-convert.ts` (as ações da trilha migrada com o tipo novo);
  - front:
    - `scripts/check-bundle.mjs` e `README.md`;
    - da Administração: `pages/UsersPage.tsx` e o teste dele, `components/UserCard.tsx`, `audit-format.ts` e o teste dele;
    - `src/styles/app.css`;
  - este arquivo.

### 3. Decisões fora da documentação
- **Trava de +10%:** a decisão do mantenedor, registrada acima e no `scripts/check-bundle.mjs`.
- **"Código próprio" de uma rota:** o que ela carrega além do entry, inclusive os chunks que divide com outras rotas (`Dialog`, `PageHead`). Uma mudança num chunk compartilhado pesa em todas as rotas que o carregam.
- **`AuditEntry.action` só com valores da lista:** a coluna e a leitura continuam texto, porque a trilha migrada do D1 ou uma versão anterior pode ter outro valor. A rota de listagem também segue aceitando qualquer texto no filtro `action`. Não muda contrato, por isso a spec não mudou.
- **Foco no aviso só depois de cancelar:** nas outras ações o cartão continua na tela, e a janela devolve o foco ao botão que a abriu.

### 4. Checklist do `AGENTS.md` §6
**Build e qualidade**
- ✅ API:
  - `typecheck` e `lint` limpos;
  - `test`: 78 arquivos, 954 testes e 8 pulados.
- ✅ Front:
  - `typecheck` e `lint` limpos;
  - `test`: 46 arquivos, 463 testes;
  - `build` e `bundle:check` ok.
- ✅ E2E: 28 de 28.
- ✅ Bug corrigido com teste que falhava antes: o foco depois de cancelar o convite (conferido com a página antiga).
- ✅ Sem `console.log`, `any` ou `TODO`. Nenhuma dependência nova.

**Segurança**
- N/A: nenhuma rota, consulta ou entrada nova; nada muda em sessão, CSRF ou CSP.

**Banco**
- N/A: nenhuma migration.

**Contratos e documentação**
- N/A: os contratos não mudaram (o tipo das ações é interno à API), então não há spec, fragmento de changelog nem ADR. O §2.12 do ADR-013 prevê a decisão do mantenedor; ela está registrada acima.

**Operação**
- N/A: a auditoria grava o mesmo de antes.

### 5. Pendências e riscos
- **Rótulo do registro em algumas ações:** "Usuário suspenso · Usuário" e "Convite aceito · Usuário" mostram o tipo do registro porque essas gravações não levam o nome da pessoa (visto na conferência visual). Corrigir pede gravar o nome no `after` da API ou buscar o nome pelo id no front.
- **Folga pequena nos módulos pequenos:** Artigos e Visão geral têm cerca de 0,3 KiB de folga. Uma mudança pequena pode pedir decisão.
- **Acessibilidade sem ferramenta:** foi revisada à mão (rótulos, foco, teclado). O axe entra na F07, que pode achar o que a revisão manual não viu, como contraste.
- **Próximos módulos da F06:** clientes, atendimentos-integracoes, relatorios, processos, recrutamento e artigos-visao-geral, com as sobras de cada um no painel (seção 3, "F06").

## Relatório de entrega: `clientes` (2026-12-21, `feat/web-f06-clientes`)

### 1. Resumo
- **Nome obrigatório anunciado:** o campo "Nome do cliente" tem `aria-required`, e os campos opcionais não. A validação continua na API (`400` no campo), porque o formulário usa `noValidate`.
- **Teclado certo no celular:** e-mail (`type="email"`) e telefone (`type="tel"`).
- **Erro do CSV ligado ao campo:** a mensagem ("Inclua as colunas id (ou auvo_id) e nome.") agora é a descrição do campo de arquivo, com `aria-invalid`.
- **Tabelas que rolam acessíveis pelo teclado:** a tabela da carteira (rola na horizontal no celular) e a lista de conferência da importação (rola na vertical) são regiões com nome e foco. O Tab chega a elas, e as setas rolam.
- **`initials()` num lugar só:** havia três cópias (menu do usuário, cartão da Administração e tabela de Clientes). Agora fica em `src/lib/initials.ts`, com teste. A de Clientes não punha em maiúscula; agora põe ("condomínio residencial" → "CR").
- **Bundle:** Clientes foi de 7,93 para 8,0 KiB (+0,8%; trava em 8,7 KiB). O shell ficou igual (+0,1%).
- **Sem mudança na estrutura:** o módulo já tinha `pages/`, `components/`, `api.ts` e os testes das funções puras (`csv.ts` e `import.ts`), sem global nem ponte.

### 2. Arquivos
- **Criados:** `apps/web/src/lib/initials.ts` e `initials.test.ts`.
- **Alterados:**
  - de Clientes: `components/CustomerFormDialog.tsx`, `ImportDialog.tsx`, `CustomerTable.tsx` e `pages/CustomersPage.test.tsx`;
  - `src/app/UserMenu.tsx` e `src/modules/admin/components/UserCard.tsx`, que passam a usar o `initials()` compartilhado;
  - este arquivo.

### 3. Decisões fora da documentação
- **A tabela no celular continua rolando na horizontal** (sobra do painel), como no legado, agora com foco pelo teclado. Virar cartões no celular é uma mudança de layout que fica com o mantenedor.
- **Regiões com `tabIndex={0}`:** o Tab para nelas mesmo quando não há o que rolar (tela larga), um passo a mais para quem usa teclado. Esse é o padrão que o axe pede para conteúdo que rola.
- **`initials()` em módulo próprio, fora do `lib/format.ts`:** o menu do usuário faz parte do shell, e importar o `format.ts` levaria o chunk inteiro dele para a carga inicial de todas as rotas.

### 4. Checklist do `AGENTS.md` §6
**Build e qualidade**
- N/A typecheck, lint e test da API: nenhum arquivo da API mudou.
- ✅ Front:
  - `typecheck` e `lint` limpos;
  - `test`: 47 arquivos, 465 testes;
  - `build` e `bundle:check` ok.
- ✅ E2E: 28 de 28.
- ✅ Sem `console.log`, `any` ou `TODO`. Nenhuma dependência nova.

**Segurança**
- N/A: nenhuma rota, consulta ou entrada nova.

**Banco**
- N/A: nenhuma migration.

**Contratos e documentação**
- N/A: os contratos e a especificação não mudaram.

**Operação**
- N/A: nada de backend.

### 5. Pendências e riscos
- **Tabela de Clientes no celular:** decisão de layout do mantenedor (acima).
- **Acessibilidade revisada à mão:** o axe da F07 confere o resto, como o contraste.
- **Próximo módulo:** atendimentos-integracoes.

## Relatório de entrega: `atendimentos-integracoes` (2026-12-21, `feat/web-f06-atendimentos`)

### 1. Resumo
- **Filtro de cliente** (`CustomerFilter`, usado em Atendimentos e em Relatórios): escolher um cliente e "Limpar cliente" tiram da tela o botão clicado, e o foco caía no `<body>`. Agora o foco vai para o controle que aparece: "Limpar cliente" depois de escolher, e o campo de busca depois de limpar. Ao abrir a tela, o foco não muda.
- **Período invertido:** os dois campos de data recebem `aria-invalid` e apontam para o aviso "A data inicial precisa ser anterior ou igual à final.".
- **Sincronização:** o botão "Iniciar sincronização" some quando o resultado aparece. Agora o foco vai para o título do resultado, e "Sincronizar outra competência" devolve o foco ao campo da competência.
- **Credenciais do Auvo:** os dois campos são anunciados como obrigatórios (`aria-required`).
- **Bundle:** Atendimentos 9,8 KiB (+1,0%, trava 10,6 KiB), Integrações 9,3 KiB (+1,0%, trava 10,1 KiB), Relatórios 23,5 KiB (+0,2%; o filtro de cliente é compartilhado).
- **Sem mudança na estrutura:** os dois módulos já tinham `pages/`, `components/`, `api.ts` e os testes das funções puras (`status.ts` e `sync-state.ts`), sem global nem ponte.
- **Painel:** o commit do painel de Clientes (PR #42) foi junto nesta branch, em vez de abrir um PR só para ele.

### 2. Arquivos
- **Alterados:**
  - `src/modules/operations/components/CustomerFilter.tsx` e `pages/RecordsPage.tsx`, com o teste;
  - `src/modules/integrations/components/SyncDialog.tsx` e `CredentialsDialog.tsx`, com o `pages/IntegrationsPage.test.tsx`;
  - `docs/TAREFAS-RESTANTES.md` (depois de Clientes) e este arquivo.

### 3. Decisões fora da documentação
- **Foco por ref de callback estável** (`useCallback`), ligado só depois de uma ação da pessoa (um `useRef` marca a ação). Assim o foco não muda ao abrir a tela nem a cada nova renderização. A regra de hooks do React recusa `setState` dentro de efeito, por isso o padrão é o mesmo da Administração.
- **O título do resultado da sincronização recebe o foco** (`tabIndex={-1}`), para o leitor de tela ler o resultado logo que ele aparece.

### 4. Checklist do `AGENTS.md` §6
**Build e qualidade**
- N/A typecheck, lint e test da API: nenhum arquivo da API mudou.
- ✅ Front:
  - `typecheck` e `lint` limpos;
  - `test`: 47 arquivos, 465 testes;
  - `build` e `bundle:check` ok.
- ✅ E2E: 28 de 28.
- ✅ Bug corrigido com teste que falhava antes: os 5 testes alterados falharam com os componentes antigos.
- ✅ Sem `console.log`, `any` ou `TODO`. Nenhuma dependência nova.

**Segurança**
- N/A: nada muda em rota, consulta ou entrada.

**Banco**
- N/A: nenhuma migration.

**Contratos e documentação**
- N/A: os contratos e a especificação não mudaram.

**Operação**
- N/A: nada de backend.

### 5. Pendências e riscos
- **O `findBy` lento do `RecordsPage`** (sobra do painel) não voltou nas rodadas desta tarefa. O item continua no painel.
- **Próximo módulo:** relatorios. O filtro de cliente já recebeu o ajuste de foco nesta tarefa.

## Relatório de entrega: `relatorios` (2026-12-21, `feat/web-f06-relatorios`)

### 1. Resumo
- **Ficha reaberta logo depois de salvar** (sobra do painel): a janela lia a `revision` antiga até o relatório ser relido, e salvar de novo dava `409`. Agora a revisão que a API devolve entra no relatório em cache na hora (`withSavedReview` em `api.ts`), e a releitura continua para trazer os indicadores recalculados.
- **Período recusado:** as datas "De" e "Até" recebem `aria-invalid` e apontam para o aviso da API ("O fim do período deve ser posterior ao início.").
- **Já estava certo, sem mudança:**
  - o foco no filtro de cliente (ajustado na F06 de atendimentos-integracoes);
  - as tabelas do relatório como regiões com foco;
  - o campo obrigatório "Conferido por" (`required`);
  - os erros de campo ligados por `aria-describedby`.
- **Bundle:** Relatórios foi de 23,49 para 23,7 KiB (+0,7%; trava em 25,8 KiB). O shell ficou igual.
- **Sem mudança na estrutura:** o módulo já tinha `pages/`, `components/`, `api.ts` e os testes das funções puras (`period`, `labels` e `draft`), sem global nem ponte.
- **Painel:** o commit do painel de atendimentos-integracoes (PR #43) vai junto, no começo da branch.

### 2. Arquivos
- **Criado:** `apps/web/src/modules/reports/api.test.ts`.
- **Alterados:**
  - `src/modules/reports/api.ts`, `components/ReviewDialog.tsx`, `pages/ReportsPage.tsx` e o `pages/ReportsPage.test.tsx`;
  - `docs/TAREFAS-RESTANTES.md` e este arquivo.

### 3. Decisões fora da documentação
- **Escrever no cache, em vez de esperar a releitura para abrir a ficha:** o painel sugeria abrir a ficha só depois da releitura. Isso deixaria o botão travado por alguns segundos. A resposta do `PUT` já traz a revisão nova, então o cache recebe esse valor, e a releitura o substitui quando chega.

### 4. Checklist do `AGENTS.md` §6
**Build e qualidade**
- N/A typecheck, lint e test da API: nenhum arquivo da API mudou.
- ✅ Front:
  - `typecheck` e `lint` limpos;
  - `test`: 48 arquivos, 468 testes;
  - `build` e `bundle:check` ok.
- ✅ E2E: 28 de 28.
- ✅ Bug corrigido com teste que falhava antes: o teste "ficha reaberta antes da releitura" falhou com o `ReviewDialog` antigo.
- ✅ Sem `console.log`, `any` ou `TODO`. Nenhuma dependência nova.

**Segurança**
- N/A: nada muda em rota, consulta ou entrada.

**Banco**
- N/A: nenhuma migration.

**Contratos e documentação**
- N/A: os contratos e a especificação não mudaram.

**Operação**
- N/A: nada de backend.

### 5. Pendências e riscos
- **Releitura que falha depois de salvar:** a ficha continua com a revisão salva, que é a correta. O aviso de erro de releitura que já existia continua aparecendo.
- **Próximo módulo:** processos.

## Relatório de entrega: `processos` (2026-12-21, `feat/web-f06-processos`)

### 1. Resumo
- **Remover documento da etapa:** cada passo tirava da tela o botão clicado, e o foco caía no `<body>`. Agora:
  - "Remover" leva o foco a "Manter", a escolha segura;
  - "Manter" devolve o foco ao "Remover" do documento;
  - depois de remover, o foco vai para o campo de anexo, quando ele volta a ficar habilitado.
- **Erro do anexo ligado ao campo:** o arquivo acima de 10 MB e o erro da API viram a descrição do campo de arquivo, com `aria-invalid`.
- **Campos obrigatórios anunciados:**
  - "Nome do processo" (a referência continua opcional);
  - o motivo da etapa, quando a mudança o exige (bloqueio, alteração de prazo ou reabertura, RN-42).
- **Tabela de processos:** rola na horizontal em tela estreita (largura mínima de 800 px) e agora é uma região com nome e foco pelo teclado.
- **Já estava certo, sem mudança:** as abas com setas (`tablist`), os erros de campo ligados e o foco no campo recusado pela API.
- **Bundle:** Processos foi de 12,32 para 12,5 KiB (+1,2%; trava em 13,6 KiB). O shell ficou igual.
- **Sem mudança na estrutura:** o módulo já tinha `pages/`, `components/`, `api.ts` e os testes das funções puras (`status.ts` e `step-draft.ts`), sem global nem ponte.
- **Painel:** o commit do painel de Relatórios (PR #44) vai no começo da branch.

### 2. Arquivos
- **Alterados:**
  - `src/modules/processes/components/StepFiles.tsx`, `StepDialog.tsx`, `CreateProcessDialog.tsx` e `RunsTab.tsx`;
  - os testes `pages/ProcessDetailPage.test.tsx` e `pages/ProcessesPage.test.tsx`;
  - `docs/TAREFAS-RESTANTES.md` e este arquivo.

### 3. Decisões fora da documentação
- **Foco no campo de anexo por efeito sobre `remove.isSuccess`:** o campo não é recriado e fica desabilitado durante a remoção. Uma ref de callback não dispararia de novo, e o foco num campo desabilitado não pega. O efeito só chama `focus()`, sem `setState`.

### 4. Checklist do `AGENTS.md` §6
**Build e qualidade**
- N/A typecheck, lint e test da API: nenhum arquivo da API mudou.
- ✅ Front:
  - `typecheck` e `lint` limpos;
  - `test`: 48 arquivos, 468 testes;
  - `build` e `bundle:check` ok.
- ✅ E2E: 28 de 28.
- ✅ Bug corrigido com teste que falhava antes: os 5 testes alterados falharam com os componentes antigos.
- ✅ Sem `console.log`, `any` ou `TODO`. Nenhuma dependência nova.

**Segurança**
- N/A: nada muda em rota, consulta ou entrada.

**Banco**
- N/A: nenhuma migration.

**Contratos e documentação**
- N/A: os contratos e a especificação não mudaram.

**Operação**
- N/A: nada de backend.

### 5. Pendências e riscos
- **Envio de arquivo nos testes de tela** (sobra do painel): sem mudança. O conteúdo continua coberto pelo E2E e pela integração da API.
- **Próximo módulo:** recrutamento.

## Relatório de entrega: `recrutamento` (2026-12-21, `feat/web-f06-recrutamento`)

### 1. Resumo
- **Rótulos duplicados** (sobra do painel): vínculo e formação têm cópia no CSV da API e na tela, porque a API não expõe rótulos. Os da API foram para `recruitment.labels.ts`, um arquivo sem dependências, e o novo `labels.test.ts` do front compara os dois lados em todos os valores. Mudar um lado sem o outro quebra o teste, conferido com um rótulo trocado de propósito.
- **Obrigatórios anunciados:** o componente `Field` ganhou `required`, que põe `aria-required` no controle. Ficam obrigatórios:
  - o nome no cadastro de candidato;
  - a justificativa da decisão, só quando a etapa é uma decisão (RN-52);
  - as evidências do questionário, só com "Revisado".
- **Importação de questionários:** quando a API recusa arquivos (`400` por arquivo), o campo de arquivos aponta para a lista dos recusados.
- **Já estava certo, sem mudança:**
  - os botões de base com `aria-pressed`;
  - os erros de campo ligados ao campo;
  - o foco no campo recusado;
  - os links de questionário restritos a `/questionarios/`, agora também com teste unitário.
- **Bundle:** Recrutamento foi de 14,73 para 14,8 KiB (+0,3%; trava em 16,2 KiB). O shell ficou igual.
- **Sem mudança na estrutura:** o módulo já tinha `pages/`, `components/`, `api.ts` e os testes das funções puras (`candidate-draft.ts`), sem global nem ponte.
- **Painel:** o commit do painel de Processos (PR #45) vai no começo da branch.

### 2. Arquivos
- **Criados:**
  - `apps/api/src/modules/recruitment/recruitment.labels.ts`;
  - `apps/web/src/modules/recruitment/labels.test.ts`.
- **Alterados:**
  - `apps/api/src/modules/recruitment/recruitment.csv.ts`, que passa a importar os rótulos;
  - `src/modules/recruitment/components/Field.tsx`, `CreateCandidateDialog.tsx`, `CandidateDialog.tsx`, `AssessmentDialog.tsx`, `ImportDialog.tsx` e o `pages/RecruitmentPage.test.tsx`;
  - `docs/TAREFAS-RESTANTES.md` e este arquivo.

### 3. Decisões fora da documentação
- **Arquivo de rótulos da API sem `import`:** o teste do front lê o arquivo da API, como os testes de auditoria e de perfis já fazem. Pelo `recruitment.csv.ts`, o tsc do front chegaria aos schemas e ao `Buffer` do Node, que o tsconfig do front não conhece. Os tipos do arquivo novo são os literais (`0 | 1 | null` e `0 | 1 | 2 | null`), que são os dos schemas.

### 4. Checklist do `AGENTS.md` §6
**Build e qualidade**
- ✅ API:
  - `typecheck` e `lint` limpos;
  - `test`: 78 arquivos, 954 testes e 8 pulados.
  - A API só teve um refactor, sem mudança de comportamento: o CSV sai igual.
- ✅ Front:
  - `typecheck` e `lint` limpos;
  - `test`: 49 arquivos, 470 testes;
  - `build` e `bundle:check` ok.
- ✅ E2E: 28 de 28.
- ✅ Testes que falhavam antes: os 4 testes de tela alterados falharam com os componentes antigos, e o de rótulos falhou com um rótulo trocado.
- ✅ Sem `console.log`, `any` ou `TODO`. Nenhuma dependência nova.

**Segurança**
- N/A: nenhuma rota, consulta ou entrada nova.

**Banco**
- N/A: nenhuma migration.

**Contratos e documentação**
- N/A: os contratos e a especificação não mudaram, e o CSV é o mesmo.

**Operação**
- N/A: nenhuma ação nova a auditar.

### 5. Pendências e riscos
- **Próximo e último módulo:** artigos-visao-geral.

## Relatório de entrega: `artigos-visao-geral` (2026-12-21, `feat/web-f06-artigos`), o último módulo da F06

### 1. Resumo
- **Visão geral, "Atualizar" que falha** (defeito): com os números já na tela, a falha da releitura não aparecia, porque a tela só tratava o erro sem dados. Agora o aviso aparece e os números anteriores continuam, como nas outras telas (`isRefetchError`).
- **Busca de Artigos anunciada:** a lista muda a cada tecla. Um `role="status"` invisível diz quantos artigos a busca encontrou ("1 artigo encontrado.", "0 artigos encontrados.").
- **Foco ao fechar o artigo:** já voltava ao cartão que o abriu, mesmo com a troca de rota de `/articles/<id>` para `/articles`. Agora um teste garante isso.
- **Bundle,** nos módulos com pouca folga (sobra do painel): Visão geral foi de 3,30 para 3,3 KiB (+0,4%; trava em 3,6) e Artigos de 2,33 para 2,4 KiB (+1,8%; trava em 2,6). A trava não precisou mudar.
- **Sem mudança na estrutura:** os dois módulos já tinham `pages/`, `components/` e `api.ts`. A função pura (`matchesArticle`) já tinha teste, e não há global nem ponte.
- **Com este PR, os sete módulos da F06 estão feitos:** admin, clientes, atendimentos-integracoes, relatorios, processos, recrutamento e artigos-visao-geral.
- **Painel:** o commit do painel de Recrutamento (PR #46) vai no começo da branch.

### 2. Arquivos
- **Alterados:**
  - `src/modules/overview/pages/OverviewPage.tsx` e o teste;
  - `src/modules/articles/pages/ArticlesPage.tsx` e o teste;
  - `docs/TAREFAS-RESTANTES.md` e este arquivo.

### 3. Decisões fora da documentação
- **O contador "07" da Visão geral continua com o zero à esquerda,** como no legado. Um texto só para leitor de tela custaria bytes num módulo com pouca folga, para um ganho pequeno.

### 4. Checklist do `AGENTS.md` §6
**Build e qualidade**
- N/A typecheck, lint e test da API: nenhum arquivo da API mudou.
- ✅ Front:
  - `typecheck` e `lint` limpos;
  - `test`: 49 arquivos, 470 testes;
  - `build` e `bundle:check` ok.
- ✅ E2E: 28 de 28.
- ✅ Bug corrigido com teste que falhava antes: os testes de Visão geral e de Artigos falharam com o código antigo.
- ✅ Sem `console.log`, `any` ou `TODO`. Nenhuma dependência nova.

**Segurança**
- N/A: nada muda em rota, consulta ou entrada.

**Banco**
- N/A: nenhuma migration.

**Contratos e documentação**
- N/A: os contratos e a especificação não mudaram.

**Operação**
- N/A: nada de backend.

### 5. Pendências e riscos
- **Painel depois do merge:** marcar a F06 como concluída. A sobra da folga do bundle continua: Artigos tem 0,2 KiB até a trava.
- **Acessibilidade revisada à mão:** o axe da F07 confere o resto, como o contraste.
