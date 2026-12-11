# Recrutamento

> Parte da especificação do Zartic 360°. O [`SPEC.md`](../../SPEC.md) traz o que vale para todos os módulos: atores e escopos (§2), requisitos não funcionais (§4), auditoria (§6), modelo geral de dados (§7), convenções da API (§8.1 a §8.3), cache (§9) e o índice dos módulos.
>
> **Código:** `apps/api/src/modules/recruitment`. **IDs:** RF-60 a RF-69 e RN-50 a RN-59.

## Requisitos funcionais

| ID | Requisito | Status |
|---|---|---|
| RF-60 | Recrutamento: listar itens, cadastrar/atualizar candidato, importar questionários (1–20 por lote), revisar avaliação | ✅ |
| RF-61 | Importação por robô via conta de serviço com escopo `recruitment:import` | ✅ |

## Regras de negócio

| ID | Regra |
|---|---|
| RN-50 | Importação de questionários: 1 a 20 arquivos, lote até 4 MB; todos validados antes de qualquer gravação. O id da avaliação é o SHA-256 das respostas normalizadas: reimportar o mesmo arquivo não duplica e preserva a revisão |
| RN-51 | Edições usam `revision`; conflito → 409 |
| RN-52 | Nenhuma decisão é automática. Candidato em "Não avançar" ou "Contratado" exige justificativa; distância até uma base exige a fonte/rota e a data da medição; avaliação "Revisado" exige as evidências e a avaliação das respostas abertas |
| RN-53 | Candidatos entram em lote só pelo robô (conta de serviço com `recruitment:import`). A importação é idempotente por (seleção, id externo): candidato já importado não muda, e a revisão humana fica. A seleção guarda os dados da primeira importação. O id do candidato é um UUID derivado de organização, seleção e id externo, que nunca vai para a URL |

## Endpoints

| Método e caminho | Escopo | Observações |
|---|---|---|
| `GET /api/recruitment` ✅ | `recruitment:view` | `?kind&limit&cursor` → `{ items: RecruitmentItem[], nextCursor }` |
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

`RecruitmentSettings` = `{ Olinda, Paiva, radiusKm: 10, revision, updatedAt }` (`revision` e `updatedAt` `null` antes do primeiro `PUT`).

**Regras do recrutamento (B08):**
- **Porte:** `lib/recruitment.ts` e `lib/questionnaires.ts` da versão Sites, com a mesma análise de questionários. Os catálogos `questionnaire-catalog.json` e `finance-questionnaire-banks.json` são copiados sem mudanças, validados por Zod no boot (JSON inválido impede a API de subir) e mantidos em memória (SPEC §9). Diferença deliberada, como nos outros módulos: texto acima do limite → `400`; a versão Sites cortava.
- **Listagem (RF-60):** candidatos, avaliações, seleções e execuções, em ordem `(updatedAt desc, kind desc, id desc)`. As bases ficam fora (rota própria). `kind` filtra por tipo; `limit` 1–100 (padrão 50); cursor opaco; cursor adulterado → `400`.
- **Cadastro manual:** `name` 1–200 (obrigatório), `email` válido ou vazio (até 254), `location` até 200, `summary` até 10000, `text` até 60000, `preference` até 30, critérios opcionais (ausentes: `stability` e `education` a confirmar, `operations = 0`). `selection`, se vier, precisa existir na organização (`400` "Seleção não encontrada."). Nasce "A revisar", com `origin = manual` e sem fontes. Campo desconhecido → `400`.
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
- **Auditoria:** `recruitment.candidate_created` (`after` = `origin`, `selection`, `reviewStatus`); `recruitment.candidate_updated` (`revision` e `reviewStatus` antes/depois; `notesChanged`, `distanceChanged`, `distanceEvidenceChanged`); `recruitment.questionnaires_imported` (`added`, `existing`, `total` e os ids inseridos); `recruitment.assessment_reviewed` (`revision`, `reviewStatus`, `notesChanged`); `recruitment.settings_updated` (endereços das bases e `revision`); `recruitment.candidates_imported` (`entityType = recruitment_selection`, `entityId` = id da seleção; `selectionCreated`, `added`, `existing`, `total`, `runId`, `source`). Sem nome, e-mail, texto, observações ou distâncias do candidato (RNF-11).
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
| `recruitment.candidate_created` · `recruitment.candidate_updated` · `recruitment.candidates_imported` · `recruitment.questionnaires_imported` · `recruitment.assessment_reviewed` · `recruitment.settings_updated` | RF-60/61. `candidates_imported` tem ator `service` (o robô). Sem nome, e-mail, texto do currículo ou observações do candidato (RNF-11) |

## Cache

Sem chaves no Redis. Os catálogos de questionários ficam na memória do processo e mudam só com deploy.
