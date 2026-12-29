# Recrutamento

> Parte da especificação do Zartic 360°. O [`SPEC.md`](../../SPEC.md) traz o que vale para todos os módulos: atores e escopos (§2), requisitos não funcionais (§4), auditoria (§6), modelo geral de dados (§7), convenções da API (§8.1 a §8.3), cache (§9) e o índice dos módulos.
>
> **Código:** `apps/api/src/modules/recruitment`. **IDs:** RF-60 a RF-69 e RN-50 a RN-59.

## Requisitos funcionais

| ID | Requisito | Status |
|---|---|---|
| RF-60 | Recrutamento: listar itens, cadastrar/atualizar candidato, importar questionários (1–20 por lote), revisar avaliação | ✅ |
| RF-61 | Importação por robô via conta de serviço com escopo `recruitment:import` | ✅ |
| RF-62 | Triagem de candidatos na API: filtros por seleção, etapa, base e critério de distância, na ordem da RN-54, paginada | ✅ |
| RF-63 | Resumo da triagem (contadores da seleção) e CSV com os filtros da tela, até 2000 linhas | ✅ |
| RF-64 | Avaliações de questionário por vaga, em ordem de vaga, nota e nome, paginadas | ✅ |
| RF-65 | Buscar candidatos na triagem por nome, local, resumo ou e-mail, com os filtros e a ordem dela, sem o texto na URL | ✅ |

## Regras de negócio

| ID | Regra |
|---|---|
| RN-50 | Importação de questionários: 1 a 20 arquivos, lote até 4 MB; todos validados antes de qualquer gravação. O id da avaliação é o SHA-256 das respostas normalizadas: reimportar o mesmo arquivo não duplica e preserva a revisão |
| RN-51 | Edições usam `revision`; conflito → 409 |
| RN-52 | Nenhuma decisão é automática. Candidato em "Não avançar" ou "Contratado" exige justificativa; distância até uma base exige a fonte/rota e a data da medição; avaliação "Revisado" exige as evidências e a avaliação das respostas abertas |
| RN-53 | Candidatos entram em lote só pelo robô (conta de serviço com `recruitment:import`). A importação é idempotente por (seleção, id externo): candidato já importado não muda, e a revisão humana fica. A seleção guarda os dados da primeira importação. O id do candidato é um UUID derivado de organização, seleção e id externo, que nunca vai para a URL |
| RN-54 | Triagem (versão Sites, agora calculada na API): pontuação = vínculo de 24 meses 40 + experiência operacional 15 por nível (até 45) + superior concluído 15 ou cursando 10, de 0 a 100. Grupo de distância até a base escolhida: confirmada até 10 km, sem medição, acima de 10 km. Ordem: grupo, pontuação (maior primeiro), nome, id. É regra de triagem, não previsão de desempenho, e nenhuma decisão é automática (RN-52) |

## Endpoints

| Método e caminho | Escopo | Observações |
|---|---|---|
| `GET /api/recruitment` ✅ | `recruitment:view` | `?kind&limit&cursor` → `{ items: RecruitmentItem[], nextCursor }` |
| `GET /api/recruitment/candidates` ✅ | `recruitment:view` | Triagem (RF-62, RN-54): `?selection&reviewStatus&base&criterion&limit&cursor` → `{ items: RecruitmentTriageCandidate[], nextCursor }` |
| `POST /api/recruitment/candidates/search` ✅ | `recruitment:view` | Triagem com busca (RF-65), só leitura: `{ q, selection?, reviewStatus?, base?, criterion?, limit?, cursor? }` → `{ items: RecruitmentTriageCandidate[], nextCursor }` |
| `GET /api/recruitment/candidates/summary` ✅ | `recruitment:view` | `?selection&base` → `{ total, stable, directOperations, distancePending }` (RF-63) |
| `GET /api/recruitment/candidates/export.csv` ✅ | `recruitment:view` | Os filtros da triagem, sem paginação → CSV (RF-63); acima de 2000 linhas, `422` |
| `GET /api/recruitment/candidates/{id}` ✅ | `recruitment:view` | `?base` → `RecruitmentTriageCandidate`; `404` |
| `GET /api/recruitment/assessments` ✅ | `recruitment:view` | `?role&limit&cursor` → `{ items: RecruitmentAssessment[], nextCursor }` (RF-64) |
| `GET /api/recruitment/assessments/{id}` ✅ | `recruitment:view` | `RecruitmentAssessment`; `404` |
| `GET /api/recruitment/questionnaires` ✅ | `recruitment:view` | `{ items: [{ id, title, version, count, url }] }` (catálogo da versão Sites) |
| `POST /api/recruitment/candidates` ✅ | `recruitment:edit` | Cadastro manual → 201 `RecruitmentCandidate` |
| `PATCH /api/recruitment/candidates/{id}` ✅ | `recruitment:edit` | `{ revision, reviewStatus?, notes?, distance?, distanceEvidence? }` (RN-51/52) → 200 `RecruitmentCandidate` |
| `POST /api/recruitment/questionnaires/import` ✅ | `recruitment:edit` | `{ responses: [...] }` (RN-50) → 200 `{ added, existing, total, ids }` |
| `POST /api/recruitment/assessments/{id}/review` ✅ | `recruitment:edit` | `{ revision, reviewStatus, notes }` (RN-52) → 200 `RecruitmentAssessment` |
| `GET /api/recruitment/settings` ✅ | `recruitment:view` | `RecruitmentSettings` |
| `PUT /api/recruitment/settings` ✅ | `recruitment:edit` | `{ revision?, Olinda, Paiva }` → 200 `RecruitmentSettings` |
| `POST /api/recruitment/import` ✅ | `recruitment:import` (**só serviço**) | Substitui `/api/recruitment-service`: `{ selection, candidates, source? }` (RN-53) → 200 `{ selection, selectionCreated, added, existing, total, runId }` |

## Contratos e regras

`RecruitmentItem` = um destes, pelo campo `kind`, todos com `{ kind, id, revision, createdAt, updatedAt }`:
- `RecruitmentCandidate` (`kind = "candidate"`, `id` UUID) = `{ origin: "import"|"manual", externalId, selection, name, email, location, summary, stability: 0|1|null, operations: 0–3, education: 0|1|2|null, sources: [{ url, subject, received, files }], text, preference, reviewStatus, notes, distance: { Olinda, Paiva }, distanceEvidence: { Olinda, Paiva }, history: [{ at, actor, action, status?, notes?, distance? }] }`. Texto sem valor vem `""` (como na versão Sites); `externalId` e `selection` vêm `null` no cadastro manual sem seleção; distância sem medição vem `null`.
- `RecruitmentAssessment` (`kind = "assessment"`, `id` = SHA-256 hex) = a análise da versão Sites: `{ response, name, role, title, schema, date, score, points, max, exact, totalQuestions, dimensions[], details[], open[], summary, notes, reviewStatus: "A revisar"|"Revisado", scope, importedAt, actor, reviewedBy, reviewedAt }`.
- `RecruitmentSelection` (`kind = "selection"`, `id` enviado pelo robô) = `{ title, since, periodLabel, messageCount, notes }`.
- `RecruitmentImportRun` (`kind = "run"`, `id` UUID) = `{ selection, added, existing, actor, at, source }`: o histórico de importações.

`RecruitmentTriageCandidate` = `RecruitmentCandidate` + `{ score: 0–100, distanceGroup: 0|1|2 }` (RN-54; o grupo é o da `base` pedida).

`RecruitmentSettings` = `{ Olinda, Paiva, radiusKm: 10, revision, updatedAt }` (`revision` e `updatedAt` `null` antes do primeiro `PUT`).

**Regras do recrutamento (B08):**
- **Porte:** `lib/recruitment.ts` e `lib/questionnaires.ts` da versão Sites, com a mesma análise de questionários. Os catálogos `questionnaire-catalog.json` e `finance-questionnaire-banks.json` são copiados sem mudanças, validados por Zod no boot (JSON inválido impede a API de subir) e mantidos em memória (SPEC §9). Diferença deliberada, como nos outros módulos: texto acima do limite → `400`; a versão Sites cortava.
- **Páginas dos questionários** (`apps/web/public/questionarios/`, ADR-013 §2.13): estáticas, nas URLs do catálogo, só com sessão. Scripts e estilos em arquivos, por causa da CSP (RNF-15). O questionário financeiro (FIN-2) guarda o rascunho (nome e respostas) só no `sessionStorage` da aba, que some ao fechá-la, e apaga ao abrir o rascunho que a versão anterior deixava no `localStorage`: num computador compartilhado, nada fica para o próximo candidato (decisão do mantenedor na F05, 2026-12-21). Recuperar depois de fechar a aba é pelo arquivo parcial, como antes.
- **Listagem (RF-60):** candidatos, avaliações, seleções e execuções, em ordem `(updatedAt desc, kind desc, id desc)`. As bases ficam fora (rota própria). `kind` filtra por tipo; `limit` 1–100 (padrão 50); cursor opaco; cursor adulterado → `400`.
- **Cadastro manual:** `name` 1–200 (obrigatório), `email` válido ou vazio (até 254), `location` até 200, `summary` até 10000, `text` até 60000, `preference` até 30, critérios opcionais (ausentes: `stability` e `education` a confirmar, `operations = 0`). `selection`, se vier, precisa existir na organização (`400` "Seleção não encontrada."). Nasce "A revisar", com `origin = manual` e sem fontes. Campo desconhecido → `400`.
- **Triagem (RF-62, RN-54):**
  - A pontuação e o grupo de distância saem de uma única expressão SQL sobre o `payload`, e a resposta e o CSV leem esse resultado. Valor fora do formato (migração, edição manual) conta como "a confirmar" na conta; o payload ilegível continua dando `500` ao montar a resposta.
  - `base` é `Olinda` (padrão) ou `Paiva`. `criterion`: `all` (padrão), `near` (confirmada até 10 km), `pending` (sem medição), `far` (acima de 10 km) e `stable` (vínculo de 24 meses).
  - `selection` usa o formato do id de seleção; seleção inexistente devolve lista vazia. `reviewStatus` é uma das etapas. Valor fora do formato → `400`.
  - **Busca livre (RF-65, D12, decidida pelo mantenedor em 2026-12-23):** nome, local, resumo e e-mail são dados pessoais e não vão para a URL, então a busca é um `POST` só de leitura, com o texto no corpo. `q` aparado, de 1 a 120 caracteres (fora disso → `400`), é parte de um dos quatro campos, sem diferenciar maiúsculas nem acentos, com `%`, `_` e `\` literais. O texto do currículo e as observações ficam de fora. Filtros, ordem e cursor são os da triagem; o cursor não leva o texto. No front, o texto fica só na tela. O resumo e o CSV não aplicam a busca, e a tela avisa.
  - Cursor opaco **por posição** (`["p", "<n>"]`), para o nome do candidato não ir para a URL. Um candidato revisado entre uma página e outra pode mudar de lugar (a tela tira os repetidos). Cursor adulterado → `400`.
- **Resumo e CSV (RF-63):**
  - O resumo conta os candidatos da seleção (ou de todas), sem aplicar etapa e critério, como na versão Sites: `total`, `stable` (vínculo de 24 meses), `directOperations` (experiência operacional 3) e `distancePending` (sem medição até `base`).
  - O CSV tem as colunas da versão Sites (Nome, Local, Base, Pontuação, 24 meses, Formação, Distância km, Etapa, Resumo), na ordem e com os filtros da triagem. UTF-8 com BOM, separador `;`, prefixo `'` contra fórmula, nome `zartic-recrutamento-<base>.csv`. Sem e-mail, texto do currículo, observações nem identificadores (RNF-11).
  - Até 2000 linhas. Acima, `422` "O CSV passa de 2000 candidatos. Escolha uma seleção ou filtre por etapa e critério.", sem auditar.
  - Cada exportação é auditada (`recruitment.candidates_exported`).
- **Avaliações por vaga (RF-64):** ordem vaga, nota (maior primeiro), nome, id. `role` é o id da vaga no catálogo (letras, números, `_` e `-`, até 60). Cursor por posição, como na triagem.
- **Revisão do candidato (RN-51/52):** `PATCH` parcial, com a `revision` atual e ao menos um campo. Ordem: `404` → `409 REVISION_CONFLICT` → `400`. Etapas: "A revisar", "Solicitar informações", "Entrevistar", "Em entrevista", "Banco de talentos", "Não avançar", "Contratado". `notes` até 5000; distância em km de 0 a 20000 (`null` remove); evidência até 1000. As regras valem para o resultado (o que veio mais o que já estava): "Não avançar"/"Contratado" sem `notes` → `400` "Registre a justificativa da decisão humana."; distância sem evidência da mesma base → `400` "Informe a fonte/rota e a data da distância.". Cada revisão entra no histórico do candidato (últimas 100). Sem mudança efetiva → `200` sem gravar nem auditar. A revisão não muda os dados importados (nome, resumo, critérios).
- **Questionários (RN-50):** `responses` com 1 a 20 arquivos JSON exportados pelos questionários (V7, ZARTIC-360-1, FIN-1, FIN-2), em lote de até 4 MiB (`413` acima). Até 10 importações por minuto **por usuário**, independente do IP (`429` acima; RNF-04). Arquivo inválido → `400` com a mensagem da versão Sites e o número do arquivo ("Arquivo 2: …"); `details.fields` traz cada arquivo recusado (`body.responses.<índice>`). Nada é gravado. O mesmo arquivo duas vezes no lote conta uma vez. `ids` traz o id de cada arquivo, na ordem enviada.
- **Revisão da avaliação:** `reviewStatus` "A revisar" ou "Revisado", `notes` até 5000, `revision` atual. Ordem: `404` → `409` → `400` ("Revisado" sem `notes`: "Registre as evidências e a avaliação das respostas abertas."). Grava `reviewedBy` (nome) e `reviewedAt`. Sem mudança → `200` sem gravar.
- **Bases (settings):** `Olinda` e `Paiva` até 500 caracteres cada (vazio aceito). Sem `revision` cria; já existe → `409`. Com `revision` atualiza se for a atual; senão, ou se ainda não existe, `409`. O raio é fixo em 10 km.
- **Importação pelo robô (RF-61, RN-53):**
  - `access = { scopes: { allOf: ["recruitment:import"] }, principals: ["service"] }`: usuário, mesmo com `recruitment:edit`, recebe `403`; a conta de serviço recebe `403` nas rotas de usuário, mesmo que tenha escopos `recruitment:view`/`:edit` (RN-10). Sem cookie, CSRF ou Origin.
  - Até 60 lotes por minuto **por conta de serviço**, independente do IP (`429` acima; RNF-04).
  - Corpo (estrito, até 4 MiB): `selection` = `{ id (letras sem acento, números, `.`, `:`, `-`, `_`; até 100), title (1–200), since (data `YYYY-MM-DD` ou data e hora com fuso), periodLabel? (≤ 120), messageCount? (≥ 0), notes? (≤ 2000) }`; `candidates` com 0 a 250 itens `{ id (`[-a-zA-Z0-9_:.@]`, até 200), name (1–200), email? (≤ 254), location? (≤ 200), summary (≤ 10000), stability (0, 1 ou null), operations (0–3), education (0, 1, 2 ou null), sources (1–40: `{ url (https://mail.google.com/…, ≤ 2000), subject? (≤ 300), received? (≤ 60), files? (até 20, ≤ 200 cada) }`), text? (≤ 60000), preference? (≤ 30) }`; `source?` (≤ 120, padrão "Importação assistida"). Mensagens da versão Sites ("Importe até 250 candidatos por lote.", "Seleção obrigatória.", "Nome e data inicial obrigatórios.", "Candidato inválido.", "Origem de e-mail inválida.", "Critérios inválidos.").
  - Id externo repetido no lote → `400` "O lote contém candidatos repetidos. Corrija antes de importar." com `details` = `{ duplicates (até 50), duplicateCount }` (a versão Sites ignorava o segundo).
  - O lote é validado inteiro antes de gravar e gravado numa transação: seleção (se nova), candidatos novos (os existentes ficam como estão) e uma execução no histórico (`kind = run`), mesmo sem candidato novo. O candidato nasce "A revisar", com o histórico "Análise importada" no nome da conta de serviço.
- **Auditoria:** `recruitment.candidate_created` (`after` = `origin`, `selection`, `reviewStatus`); `recruitment.candidate_updated` (`revision` e `reviewStatus` antes/depois; `notesChanged`, `distanceChanged`, `distanceEvidenceChanged`); `recruitment.questionnaires_imported` (`added`, `existing`, `total` e os ids inseridos); `recruitment.assessment_reviewed` (`revision`, `reviewStatus`, `notesChanged`); `recruitment.settings_updated` (endereços das bases e `revision`); `recruitment.candidates_exported` (`entityType = recruitment_candidate`, sem `entityId`; `after` = `rows`, `base`, `criterion` e, se vierem, `selection` e `reviewStatus`); `recruitment.candidates_imported` (`entityType = recruitment_selection`, `entityId` = id da seleção; `selectionCreated`, `added`, `existing`, `total`, `runId`, `source`). Sem nome, e-mail, texto, observações ou distâncias do candidato (RNF-11).
- **Payload ilegível** (migração, edição manual) → `500`, com log `recruitment_payload_unreadable` (tipo, id e caminhos dos campos, sem o conteúdo).
- **Migração (B10):** os itens da versão Sites mantêm o tipo e o payload, convertidos aos schemas de `recruitment.schemas.ts`. Campo fora do schema é descartado e listado no relatório (SPEC §11).
  - Candidato: `origin = import`, `externalId` = parte do id antigo depois de `{seleção}:`, `id` = UUID derivado (`importedCandidateId`, com o UUID da organização e o id da seleção **depois** da regra abaixo) e texto ausente como `""`. Id antigo fora do formato `{seleção}:{id externo}` é rejeitado.
  - Avaliações mantêm o id (SHA-256); execuções mantêm o UUID; `settings` mantém `Olinda` e `Paiva`. A seleção usa o `createdAt` do payload antigo como `created_at`.
  - **Ids de seleção fora do padrão (D6, regra provisória).** O CLI recebe `--active-selections <arquivo>`, um id antigo por linha: as seleções abertas no corte.
    - Seleção fora da lista é encerrada: mantém o id antigo, mesmo fora de `^[A-Za-z0-9._:-]{1,100}$`. Fica só para leitura; o robô não importa nela.
    - Seleção da lista fora do padrão recebe um id novo: sem acento, cada trecho de caracteres inválidos vira `-` (sem `-` nas pontas), até 100 caracteres, com sufixo `-2`, `-3`… se colidir com outra seleção. A troca vai para o `legacy_id_map` (`entity = recruitment_selection`) e para o relatório. Os candidatos e as execuções dela passam a apontar para o id novo, e o UUID dos candidatos é calculado com ele. Assim, o robô que reimportar com o id novo não duplica candidatos.
    - O CLI grava `selecoes-renomeadas.csv` (id antigo, id novo, título) em `--out-dir`, com permissão 600, para o operador do robô.
    - Seleção da lista já dentro do padrão não muda. Id da lista que não está no D1 é só avisado no relatório.
    - Sem a lista, a execução real para com erro pedindo `--active-selections` se houver seleção fora do padrão ainda sem decisão; o `--dry-run` só lista essas seleções. Seleção já gravada numa execução anterior (renomeada ou mantida) conserva a decisão, com ou sem a lista.

## Modelo de dados

| Tabela | Colunas principais | Restrições/índices | Origem no D1 |
|---|---|---|---|
| `recruitment_items` | PK (`organization_id`, `kind`, `id`), `kind` (`candidate`, `assessment`, `selection`, `run`, `settings`), `payload` jsonb (formato por tipo nos schemas de `recruitment.schemas.ts`), `revision` | `ix_recruitment_items__organization_id_updated_at` | `recruitment_items` |

## Auditoria

| Ação | Quando |
|---|---|
| `recruitment.candidate_created` · `recruitment.candidate_updated` · `recruitment.candidates_imported` · `recruitment.questionnaires_imported` · `recruitment.assessment_reviewed` · `recruitment.settings_updated` · `recruitment.candidates_exported` | RF-60 a RF-63. `candidates_imported` tem ator `service` (o robô). Sem nome, e-mail, texto do currículo ou observações do candidato (RNF-11) |

## Cache

Sem chaves no Redis. Os catálogos de questionários ficam na memória do processo e mudam só com deploy.
