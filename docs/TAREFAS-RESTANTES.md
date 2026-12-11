# Registro de tarefas restantes · Zartic 360°

**Atualizado em:** 2026-12-11 · **Fonte:** relatórios de entrega do agente, commits e `docs/prompts/`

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
| H01 Organização do repositório | ✅ | `chore/repo-organization` | Na `Developer`; vai para a `main` na próxima release. Branches de trabalho saem da `Developer` |
| B07 Processos e anexos | 🔀 | `feat/processes` · `dacd718`, `08e1363` | **PR 1.** 644 testes verdes (seção 2) |
| B08 Recrutamento | 🔀 | `feat/recruitment` · `a3c215e`, `7f7f975` (local) | **PR 2**, depois do merge do PR 1. Rebaseada sobre o B07; 707 testes verdes. No GitHub ainda está a versão antiga (`a271ffe`) |
| B09 Artigos e visão geral | 🔀 | `feat/articles-overview` · `1649263`, `1b72d31`, `dd4b4fd` | **PR 3**, depois do merge do PR 2. Rebaseada sobre o B08 e já no GitHub. Inclui a classificação das leituras de B07/B08 e o teto de 500 dos responsáveis; 737 testes verdes |
| B10 Migração D1 → PostgreSQL | ⏳ | — | Depende do merge de B07 e B08. D6 com regra provisória no prompt |
| B11 Endurecimento e release | ⏳ | — | Depende de B10 |

### Documentação
| Tarefa | Status | Branch / commit | Observação |
|---|---|---|---|
| Regra de aprovação com mantenedor único | 🔀 | `docs/solo-review-policy` · `29c9cc6` | `DEVELOPER.md` §7.3: 1 aprovação humana + revisão independente do agente nas áreas sensíveis. Fazer o merge **antes** dos PRs 1–3, que mexem em autorização |
| Painel e README no git | 🔀 | `docs/task-panel` | Este arquivo, README, relatórios do `Registro.md` nos prompts e D6 no prompt do B10 |

### Front-end
| Tarefa | Status | Observação |
|---|---|---|
| F00 Estratégia (ADR-013) | ⏳ | Pode começar já; exige sua aprovação ao final |
| F01 Build próprio, sair dos Sites | ⏳ | Front já está em `apps/web`: pular o passo de mover a pasta |
| F02 Cliente HTTP e sessão | ⏳ | Ver contratos novos na seção 3 |
| F03 Login, convite, autorização na UI | ⏳ | Backend pronto (B01) |
| F04 Migrar telas, por módulo | ⏳ | Já liberados pelo backend: `admin`, `clientes`, `atendimentos-integracoes`, `relatorios`. Depois do merge de B07–B09: `processos`, `recrutamento`, `artigos`, `visão geral` |
| F05 XSS e CSP | ⏳ | Depois do primeiro F04 |
| F06 Modularizar, por módulo | ⏳ | Depois do F04 do mesmo módulo |
| F07 E2E e acessibilidade | ⏳ | |
| F08 Corte e desligamento | ⏳ | Último. **Pré-requisito: robô de recrutamento adaptado ao novo contrato (externo ao repositório; seção 3)** |

---

## 2. Próximo passo: PRs de B07, B08 e B09 para a `Developer`

As três branches saíam da mesma `Developer` (`e4fa113`) e conflitavam entre si em `SPEC.md` e `apps/api/src/app.ts`. Em 2026-12-11 elas foram empilhadas: B08 sobre B07, B09 sobre B08. Os conflitos foram resolvidos assim:
- "Não lançado", regras e modelos de cada módulo no SPEC, e imports e registro dos módulos no `app.ts`: os dois lados.
- Tabela de requisitos (RF-50 a RF-71) e tabela de endpoints do §8.6: cada linha vem da branch dona do módulo, sem duplicar.
- O teste de contrato do B09 (`list-routes.test.ts`) falhava com as 8 leituras novas de B07 e B08. O commit `1b72d31` as classifica: as listas de processos e de recrutamento são paginadas; o resto é limitado.
- `GET /api/processes/assignees` não é paginada e passou a ter teto real de 500 no código, com teste (`dd4b4fd`, §8.1): o proprietário vem sempre primeiro, e o corte gera o log `process_assignees_truncated`.
- Sem conflito de comportamento: a visão geral (B09) conta processos atrasados no mesmo formato que o B07 grava.

Verificado em cada estágio: typecheck, lint e testes (B07 com 644, B07+B08 com 707, os três com 737), `db:check`, o build com os 4 catálogos JSON no `dist` e a imagem Docker.

**Ordem.** O merge na `Developer` é por squash (`DEVELOPER.md` §7.3), então cada branch é rebaseada com `--onto` depois do merge da anterior. Sem o `--onto`, o git tentaria reaplicar os commits da branch anterior.
1. ✅ Envio de `feat/articles-overview` (envio normal, 2026-12-11).
2. **Você:** merge do PR de docs `docs/solo-review-policy`, para os PRs 1–3 já seguirem a regra de revisão. Os três mexem em autorização: RN-47 no B07, `requireService` e a rota só de serviço no B08, e o filtro da visão geral pelos escopos de quem pede no B09.
3. **Você:** PR 1, `feat/processes` → `Developer`. Justificar a dependência `@fastify/multipart` (o texto está no relatório do B07). Squash and merge.
4. **Agente**, depois do merge do PR 1: `git fetch origin`, depois `git rebase --onto origin/Developer 08e1363 feat/recruitment`. Rodar typecheck, lint e testes e fazer `git push --force-with-lease origin feat/recruitment`. **Você:** PR 2, squash and merge.
5. **Agente**, depois do merge do PR 2: `git fetch origin`, depois `git rebase --onto origin/Developer 7f7f975 feat/articles-overview`. Rodar typecheck, lint e testes e fazer `git push --force-with-lease origin feat/articles-overview`. **Você:** PR 3, squash and merge.
6. **Depois dos três merges, antes de qualquer tarefa nova:**
   - **Smoke test** com a API completa no Docker (PostgreSQL e Redis reais): login, processo com anexo, importação de questionário e visão geral. Relatar o resultado.
   - **Plano (sem implementar)** de uma tarefa curta para reduzir conflitos: dividir o `SPEC.md` por módulo (`docs/spec/<módulo>.md`, com índice no `SPEC.md`) e registrar os módulos por uma lista em `modules/index.ts`, no lugar de editar o `app.ts`. Implementar só com sua aprovação.
7. Marcar B07, B08 e B09 como ✅ neste painel e no README.

Os SHAs `08e1363` e `7f7f975` são o topo atual do B07 e do B08. Abrir o PR 2 antes do merge do PR 1 mostra também os commits do B07 no diff.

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
- [ ] **Seleções antigas (D6):** depois da migração, usar os ids novos do `selecoes-renomeadas.csv` nas seleções ativas renomeadas.

### B10 — Migração D1 → PostgreSQL
- [ ] **Recifrar as credenciais Auvo:** o legado usa o `owner_id` antigo no AAD (B04).
- [ ] **Revisões:** remapear do par tipo + id legado para o UUID do atendimento (B06).
- [ ] **Payloads antigos:** datas locais sem fuso (ler em `AUVO_TIMEZONE`), ids com prefixo `auvo:`, datas vazias `''` → `null` (B05, B06).
- [ ] A leitura atual descarta campos fora do formato em vez de falhar: o relatório de validação da migração precisa **contar e listar** o que foi descartado.
- [ ] **Processos (B07):** converter os payloads para `storedRunPayloadSchema`. O responsável `owner`, gravado como texto, vira o UUID do proprietário. Payload ilegível responde 500.
- [ ] **Candidatos (B08):** o id antigo `{seleção}:{idExterno}` vira o UUID derivado (`importedCandidateId`, com o UUID novo da organização), e `externalId` = a parte depois de `{seleção}:`. A regra está no SPEC, em "Migração (B10)" do recrutamento.
- [ ] **Seleções antigas fora do novo padrão (D6):** regra provisória já registrada no prompt do B10. Encerradas mantêm o id; ativas fora do padrão são renomeadas, com `legacy_id_map`, UUID dos candidatos calculado com o id novo e o CSV para o operador do robô.

### B11 — Endurecimento e release
- [ ] **Retenção de logs de 30 dias (RNF-14):** coletor com retenção ou logrotate. Hoje há só limite por tamanho.
- [ ] **Timeout do proxy:** a sincronização é síncrona (até 41 chamadas ao Auvo), então o Caddy precisa tolerar respostas de alguns minutos em `/api/integrations/auvo/sync` até existir a fila (RF-34).
- [ ] **`TRUST_PROXY`** correto: o rate limit por IP (credenciais, preview, sync, ficha, anexos de processo) depende dele. O envio de anexo lê o arquivo inteiro na memória (até 10 MB), e o limite de 30 envios por minuto é o que segura isso (B07).
- [ ] **Rate limit das rotas de lote por principal, não por IP (B08):** hoje `POST /api/recruitment/questionnaires/import` e `POST /api/recruitment/import` só têm limite de corpo (4 MiB) e ficam no global (300/min por IP).
  - A contagem é por principal autenticado (id do usuário ou da conta de serviço). Vários usuários atrás do mesmo IP não dividem a cota, e trocar de IP não renova a cota.
  - Sugestão: importação de questionários, 10/min por usuário; importação do robô, 60/min por conta de serviço.
  - Conferir a ordem dos hooks: a chave depende do principal, então a contagem precisa acontecer depois da autenticação.
- [ ] **Anexos órfãos (B07):** se apagar o arquivo do armazenamento falhar, a remoção vale e o arquivo fica no disco, só com o log `process_file_object_delete_failed`. Não há rotina de limpeza.
- [ ] **Desempenho do relatório:** sem cache, cada relatório lê todo o histórico do cliente. Medir o p95 com um cliente antigo e, se passar da meta (RNF-07), limitar o histórico (depende da decisão D2).
- [ ] Backup conjunto banco + volume de uploads e alerta de disco (ADR-015).
- [ ] Testar `docker compose up -d --build api` com o `depends_on` atual (não testado desde a troca para o storage local).

### F02 / F04 — Front (contratos que mudaram)
- [ ] Credencial Auvo ausente → **422**. Falhas do Auvo → **502** com `details: { resource, upstreamStatus }`.
- [ ] Pré-visualização Auvo: `{ customers, count }`, até 4000 itens, **importar em lotes de até 1000**.
- [ ] IDs passam a ser **UUID**. Datas vêm em **UTC** (exibir no fuso local). O contrato de `Operation` é novo.
- [ ] Relatório: **a análise vem pronta da API**. Remover `reporting.js`/`report360.js` do cálculo, sem manter duas implementações.
- [ ] Revisão e notas: campos vazios são `null`, texto acima do limite dá 400 (o legado cortava em silêncio), `revision` é obrigatório ao editar e 409 indica conflito.
- [ ] POST sem corpo (logout, refresh, reenvio de convite) **sem** `Content-Type`.
- [ ] Sincronização pode levar minutos: mostrar progresso/estado e não disparar de novo (409 se já estiver em execução).
- [ ] **Processos (B07):** `processes.js` usa o contrato antigo (lista com catálogo, `members`, gravação do processo inteiro). Agora: lista paginada, `GET /api/processes/catalog`, `GET /api/processes/assignees` (até 500), `PATCH` por etapa com `revision` e anexos por multipart.
- [ ] **Recrutamento (B08):**
  - candidato: `POST candidate` → `PATCH /api/recruitment/candidates/{id}`. Distâncias como número e vazio como `null` (hoje vão como texto, e `''` quando vazias);
  - lista paginada (`{ items, nextCursor }`). Bases e catálogo saíram da lista: `GET`/`PUT /api/recruitment/settings` e `GET /api/recruitment/questionnaires`;
  - bases: `POST` → `PUT`. Na primeira gravação, sem `revision` (hoje o front manda 0);
  - `questionnaire-import` → `POST /api/recruitment/questionnaires/import`; `assessment-review` → `POST /api/recruitment/assessments/{id}/review`, com o id na URL;
  - remover o upload de lote de candidatos pelo usuário, em `recruitment.js` e em `recruitment-questionnaires.js`. Só o robô importa candidatos.

### Futuro (sem tarefa definida)
- [ ] **RF-34 — fila de sincronização** (BullMQ/Redis) para tirar a sync da requisição e o limite de 40 páginas.
- [ ] Mais de uma réplica da API: rever o cache do token Auvo em memória (ADR-009) e o storage local (ADR-015 → S3).
- [ ] Cache do relatório pode ficar defasado por até 10 min quando um mês **anterior** ao período é sincronizado. Aceito por ora; rever se incomodar.

---

## 4. Decisões pendentes com você (produto/negócio)

| # | Decisão | Origem | Impacto se adiar |
|---|---|---|---|
| D1 | **CSV do relatório (RNF-11):** o motivo do plano sugerido inclui trecho do relato do Auvo, e há campos extraídos do questionário. Isso pode expor dados de moradores? Manter, resumir ou remover? | B06 | Risco de privacidade em arquivo enviado a clientes |
| D2 | **Histórico do relatório:** carregar todo o histórico do cliente (como o legado) ou limitar o período anterior (ex.: 24 meses)? | B06 | Desempenho em clientes antigos |
| D3 | **Chamados (needsMapping):** qual campo do AuvoDesk é o primeiro atendimento, qual é o encerramento, e qual é a regra de SLA por prioridade? Enquanto não houver definição, o SLA de chamados fica "A conferir" | B05, B06 | Relatório sem SLA de chamados |
| D4 | **Ficha técnica:** o pedido manual substitui a ficha anterior sem auditoria. Deve ser auditado? | B05 | Baixo |
| D5 | **Aprovar o ADR-013** (estratégia do front) quando o F00 terminar | F00 | Bloqueia todo o front |
| D6 | ⚠️ **Seleções antigas do recrutamento: regra provisória** (prompt do B10). Encerradas mantêm o id. Ativas com id fora do padrão são renomeadas, com tabela de correspondência, e o id novo é comunicado ao operador do robô. **Falta você confirmar quais seleções estarão abertas no corte**: a lista vira o parâmetro `--active-selections` da migração | B08 | Sem a lista, a migração real para nas seleções fora do padrão |

---

## 5. Validações em homologação

Nenhum teste automatizado chama o Auvo real nem o bucket de homologação, por regra. Antes do corte (F08), faça os testes manuais abaixo e registre o resultado aqui.

**Auvo real** (credenciais reais num ambiente de homologação):
- [ ] Credencial errada: que status o Auvo devolve (404? 401?) e a mensagem exibida faz sentido?
- [ ] Paginação: o formato de `pageInformation` bate com o que o cliente espera?
- [ ] **Formato das datas:** existe conta que manda `dd/MM/yyyy` ou outro formato? Hoje um formato desconhecido vira `null` silenciosamente.
- [ ] Sincronizar um mês real de tarefas e chamados e comparar contagens com o painel do Auvo.
- [ ] Gerar o relatório de um cliente e comparar com o relatório da versão Sites do mesmo mês.

**Armazenamento:**
- [ ] Rodar o teste opcional dos anexos contra o bucket R2 de homologação: `pnpm --filter @zartic360/api test:s3-staging` (variáveis `S3_STAGING_*` no `DEVELOPER.md` §6.1). Não roda na CI (B07).

---

## 6. Resolvidas (histórico)

| Pendência | Resolvida em |
|---|---|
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
| `Registro.md` consolidado: pendências neste painel, relatórios no fim de cada prompt | `docs/task-panel` |
