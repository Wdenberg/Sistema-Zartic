# Processos e anexos

> Parte da especificação do Zartic 360°. O [`SPEC.md`](../../SPEC.md) traz o que vale para todos os módulos: atores e escopos (§2), requisitos não funcionais (§4), auditoria (§6), modelo geral de dados (§7), convenções da API (§8.1 a §8.3), cache (§9) e o índice dos módulos.
>
> **Código:** `apps/api/src/modules/processes`. **IDs:** RF-50 a RF-59 e RN-40 a RN-49.

## Requisitos funcionais

| ID | Requisito | Status |
|---|---|---|
| RF-50 | Criar processo a partir do catálogo (`process-catalog.json`), listar e consultar | ✅ |
| RF-51 | Atualizar etapa (status, notas, prazo, horas, responsável) com as regras RN-40 a RN-46 | ✅ |
| RF-52 | Anexar, baixar e remover documentos por etapa (PDF/PNG/JPEG/WebP) | ✅ |
| RF-53 | Resumo dos processos: contadores de etapas e pontualidade calculados na API, sem baixar a base | ✅ |
| RF-54 | Buscar processos por título, referência ou modelo e filtrar por situação, na API, sobre todos os processos | ✅ |

## Regras de negócio

| ID | Regra |
|---|---|
| RN-40 | Status de etapa: `Não iniciada`, `Em andamento`, `Bloqueada`, `Em validação`, `Concluída` |
| RN-41 | Concluir exige ao menos 1 anexo na etapa. O último anexo de uma etapa concluída não pode ser removido: reabre-se a etapa antes |
| RN-42 | Bloquear exige motivo. O tempo bloqueado é acumulado |
| RN-43 | Alterar um prazo existente exige justificativa. O prazo original é preservado |
| RN-44 | Reabrir etapa concluída exige justificativa |
| RN-45 | Horas realizadas: número entre 0 e 100000 |
| RN-46 | Anexos: até 30 por etapa, até 10 MB cada, tipo detectado por *magic bytes* (PDF, PNG, JPEG, WebP), nunca pela extensão |
| RN-47 | Processos do setor "DP e RH" exigem também o escopo `peopleProcesses` correspondente. Sem `peopleProcesses:view`, o processo não existe para o usuário (fora da lista e 404, inclusive nos anexos); com `view` e sem `edit`, alterar → 403 |
| RN-48 | Responsável deve ser usuário `active` da organização, o proprietário ou ninguém |

## Endpoints

| Método e caminho | Escopo | Observações |
|---|---|---|
| `GET /api/processes` ✅ | `processes:view` | `?q&sector&situation&limit&cursor` → `{ items: ProcessSummary[], nextCursor }`; sem DP para quem não tem `peopleProcesses:view` (RN-47) |
| `GET /api/processes/summary` ✅ | `processes:view` | `ProcessesSummary` (RF-53); sem DP para quem não tem `peopleProcesses:view` (RN-47) |
| `GET /api/processes/catalog` ✅ | `processes:view` | `{ templates, indicators }` do `process-catalog.json` |
| `GET /api/processes/assignees` ✅ | `processes:view` | `{ items: [{ id, name, role }] }`: usuários `active` e o proprietário (RN-48), até 500 (SPEC §8.1) |
| `POST /api/processes` ✅ | `processes:edit` | `{ templateId, title (1–180), reference? (≤ 200) }` → 201 `Process` (+ `peopleProcesses:edit` p/ DP) |
| `GET /api/processes/{id}` ✅ | `processes:view` | `Process` (+ `peopleProcesses:view` p/ DP) |
| `PATCH /api/processes/{id}/steps/{stepId}` ✅ | `processes:edit` | `{ revision, status?, assignee?, due?, hours?, notes?, reason? }` (RN-40–45, 48) → 200 `Process` |
| `POST /api/processes/{id}/steps/{stepId}/files` ✅ | `processes:edit` | multipart, campo `file` (RN-46) → 201 `ProcessFile` |
| `GET /api/processes/files/{fileId}` ✅ | `processes:view` | Stream pela API (porta `ObjectStorage`); `Content-Type` de `process_files.mime`, sempre como anexo |
| `DELETE /api/processes/files/{fileId}` ✅ | `processes:edit` | 204 (RN-41: não remove o último anexo de etapa concluída) |

## Contratos e regras

`ProcessSummary` = `{ id, templateId, templateName, sector, title, reference, revision, steps: ProcessStep[], createdAt, updatedAt }`. `Process` = `ProcessSummary` + `{ history: ProcessHistoryEntry[], files: ProcessFile[] }`.
`ProcessStep` = `{ id, title, suggestedRole, guidance, dependency, evidence, status, assignee, assigneeName, due, originalDue, notes, reason, hours, startedAt, completedAt, blockedAt, blockedMs }` (datas ISO-8601 UTC; `blockedMs` em milissegundos).
`ProcessHistoryEntry` = `{ at, actorId, actorName, action, stepId, before, after, reason }`, com `before`/`after` = `{ status, due, assignee, assigneeName, hours }` ou `null`.
`ProcessFile` = `{ id, stepId, name, mime, sizeBytes, uploadedBy, uploadedByName, createdAt }`.

**Regras de processos e anexos (B07):**
- **Catálogo (RF-50):** `process-catalog.json` da versão Sites, sem mudanças, validado por Zod no boot (JSON inválido impede a API de subir) e mantido em memória (SPEC §9). Ids de modelo e de etapa são únicos no catálogo. As etapas são copiadas para o processo na criação: mudar o catálogo não altera processos já iniciados. `templateId` inexistente → `400` "Modelo não encontrado.".
- **Criação:** `title` 1–180 e `reference` até 200 caracteres, aparados; texto acima do limite → `400` (a versão Sites cortava). Todas as etapas nascem "Não iniciada", sem responsável, prazo ou horas. O histórico começa com "Processo criado com responsáveis em aberto.".
- **Listagem:** ordem `(updatedAt desc, id desc)`; `limit` 1–100 (padrão 50); cursor opaco (adulterado → `400`); `sector` filtra por igualdade. Os itens trazem as etapas; histórico e anexos ficam no detalhe.
- **Busca e situação (RF-54, D11, decidida pelo mantenedor em 2026-12-23):** combinam entre si, com o setor e com o cursor, e respeitam a RN-47.
  - `q` aparado, até 120 caracteres (acima → `400`; só espaços = sem busca): parte do título, da referência ou do nome do modelo, sem diferenciar maiúsculas nem acentos, com `%`, `_` e `\` literais. O título pode ter nome de pessoa: a query string não vai para o log das requisições (`SPEC.md` §10), e no front a busca fica só na tela, fora da URL.
  - `situation`, no momento da consulta (valor desconhecido → `400`):
    - `late`: alguma etapa aberta com `due` vencido;
    - `attention`: nenhuma atrasada e alguma aberta bloqueada, em validação, sem responsável elegível (RN-48), sem prazo ou com prazo em menos de 24 h;
    - `on_track`: há etapa aberta e nenhuma nos casos acima;
    - `completed`: nenhuma etapa aberta;
    - `unassigned`: alguma etapa aberta sem responsável elegível. Pode coincidir com `late` ou `attention`.
  - São as regras que a tela usa em cada linha; mudar uma exige mudar a outra.
- **Resumo (RF-53):** só agregados, sobre todos os processos da organização que a pessoa vê (RN-47), numa consulta no banco. É o que a versão Sites contava no navegador sobre a base inteira:
  - `runs`: processos iniciados;
  - `steps.open`: etapas não concluídas; `steps.unassigned`: as não concluídas sem responsável elegível (sem responsável, ou com um que não é mais usuário `active` nem o proprietário, RN-48); `steps.late`: as não concluídas com `due` anterior ao momento da consulta;
  - `steps.completed`: etapas concluídas; `steps.completedWithOriginalDue`: as concluídas com `originalDue` (a base da pontualidade); `steps.completedOnTime`: as concluídas com `completedAt` até o `originalDue` (RN-43);
  - `hours`: horas realizadas, somadas em todas as etapas (RN-45);
  - data gravada fora do formato UTC da API não entra nas contas de prazo e nunca derruba a consulta (mesma regra do "atrasado" da visão geral). Sem cache: a contagem é feita a cada pedido.
- **Acesso (RN-47):** o guard exige `processes:view`/`:edit`; o service confere o setor do registro. Sem `peopleProcesses:view`, os processos de DP ficam fora da lista e respondem `404` com a mesma mensagem de inexistente, inclusive nos anexos. Com `view` e sem `edit`, alterar etapa, anexar e remover → `403`. Criar processo de DP exige `peopleProcesses:edit` (`403`).
- **Etapa (RF-51):**
  - `PATCH` parcial: campo ausente fica como está; corpo sem nenhum campo da etapa → `400`. Exige a `revision` do processo. Ordem das checagens: `404` processo → RN-47 → `404` etapa → `409 REVISION_CONFLICT` → `400` → `422`;
  - `due`: data e hora com fuso, gravada em UTC; `null` remove o prazo. O primeiro prazo definido vira `originalDue` e é preservado (RN-43);
  - `reason` é a justificativa desta alteração, obrigatória ao entrar em "Bloqueada" (RN-42), ao alterar ou remover um prazo já definido (RN-43) e ao reabrir uma etapa concluída (RN-44). Faltou → `400` em `body.reason`. Fica gravada na etapa e no histórico. Etapa que já estava bloqueada não pede o motivo de novo;
  - concluir (ou manter concluída) sem anexo na etapa → `422 UNPROCESSABLE` (RN-41). Faltas que o próprio pedido corrige (`400`) vêm antes;
  - `startedAt` é marcado na primeira saída de "Não iniciada"; ao sair de "Bloqueada", o tempo desde `blockedAt` soma em `blockedMs` (RN-42); `completedAt` é preservado enquanto a etapa segue concluída;
  - `notes` até 3000 e `reason` até 1000 caracteres; `hours` número de 0 a 100000 (RN-45). Fora disso → `400`;
  - RN-48: `assignee` (UUID ou `null`) é conferido sempre que vem no corpo, mesmo igual ao atual. Convidado, suspenso, de outra organização ou inexistente → `400` "Selecione um usuário ativo ou deixe em aberto.". O proprietário vale mesmo antes de aceitar o convite. `assigneeName` guarda o nome na atribuição;
  - sem mudança efetiva → `200` com o registro atual, sem gravar nem auditar. Cada alteração entra no histórico do processo, que guarda as últimas 500 (a auditoria guarda todas).
- **Anexos (RF-52, RN-46):**
  - `multipart/form-data` com um arquivo no campo `file`; outros campos são ignorados. Sem multipart → `415`; corpo declarado acima de 11 MB → `413` antes da leitura. Limite de 30 envios por minuto por IP;
  - ordem: `404`/RN-47 → arquivo ausente ou vazio `400` → acima de 10 MB `413` → tipo fora de PDF/PNG/JPEG/WebP pelos primeiros bytes `415` → etapa com 30 anexos `422`;
  - o nome é só um rótulo: último segmento do caminho, sem caracteres de controle nem marcas de direção, até 180 caracteres (vazio → "Documento"). A chave é `processes/<org>/<run>/<fileId>`, só com IDs do servidor;
  - grava o objeto e depois, numa transação que trava o processo, reconta os anexos, grava `process_files` e a auditoria. Se a transação falhar, o objeto é apagado. Falha do armazenamento → `503`;
  - anexar e remover não mudam a `revision` do processo;
  - download: `Content-Type` de `process_files.mime` (o driver local não guarda o tipo), `Content-Disposition: attachment` com nome ASCII e `filename*` UTF-8, `nosniff` e `private, no-store`. Registro sem objeto → `404` "Documento não disponível." com log `process_file_object_missing`;
  - remoção: registro e auditoria numa transação com o processo travado; depois do commit, o objeto. Se apagar o objeto falhar, a remoção vale e o órfão fica no log (`process_file_object_delete_failed`). O último anexo de etapa concluída → `422` (RN-41).
- **Auditoria:** `process.created` (`entityType = process`; `after` = `templateId`, `sector`, `title`); `process.step_updated` (`before`/`after` com `stepId` e só o que mudou entre `status`, `due`, `assignee` e `hours`; notas e justificativas aparecem só como `notesChanged`/`reasonChanged`, RNF-11); `process.file_uploaded` e `process.file_deleted` (`entityType = process_file`; `runId`, `stepId`, `name`, `mime`, `sizeBytes`).
- **Migração (B10):** os payloads da versão Sites são convertidos para o formato de `storedRunPayloadSchema`. Payload que não converte é rejeitado no relatório da migração (SPEC §11). Payload ilegível gravado por outro caminho responde `500`, com log `process_payload_unreadable` sem o conteúdo.
  - Processo: mantém o id (UUID) e a `revision`. Responsável `owner` → UUID do proprietário; id de membro → UUID do usuário migrado; responsável que não foi migrado → etapa sem responsável, listada no relatório.
  - Histórico: `actor` vira `actorName` (`actorId = null`, porque a versão Sites guardava só o nome). `stepId` é preenchido quando o título da etapa identifica uma única etapa. Snapshots sem `assigneeName`/`due` ficam `null` e sem `hours` ficam `0`.
  - Anexo: mantém o id e a chave antiga (`processes/<owner_id antigo>/<run>/<id>`), porque os arquivos são copiados do R2 com as mesmas chaves (`storage:migrate`, ADR-015). O nome passa pela mesma limpeza do envio. `uploaded_by` é o usuário cujo nome corresponde a um único usuário migrado; senão, `null`, listado no relatório. Anexo de processo não migrado ou de etapa inexistente é rejeitado.

## Modelo de dados

| Tabela | Colunas principais | Restrições/índices | Origem no D1 |
|---|---|---|---|
| `process_runs` | `sector`, `template_id`, `title`, `payload` jsonb (`{ templateName, reference, steps[], history[] }`, formato em `storedRunPayloadSchema`), `revision` | `uq_process_runs__organization_id_id`, `ix_process_runs__organization_id_sector`, `ix_process_runs__organization_id_updated_at_id` | `process_runs` |
| `process_files` | `run_id`, `step_id`, `object_key`, `name`, `mime`, `size_bytes`, `uploaded_by` | `ck_process_files__size` (≤10 MiB), `ck_process_files__mime`; `fk_process_files__organization_id_run_id` (cascade), `fk_process_files__organization_id_uploaded_by` (SET NULL só em `uploaded_by`); `fk_process_files__organization_id` | `process_files` |

## Auditoria

| Ação | Quando |
|---|---|
| `process.created` · `process.step_updated` · `process.file_uploaded` · `process.file_deleted` | RF-50–52 |

## Cache

Sem chaves no Redis. O catálogo de processos fica na memória do processo e muda só com deploy.
