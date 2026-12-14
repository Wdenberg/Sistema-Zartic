# Artigos e visão geral

> Parte da especificação do Zartic 360°. O [`SPEC.md`](../../SPEC.md) traz o que vale para todos os módulos: atores e escopos (§2), requisitos não funcionais (§4), auditoria (§6), modelo geral de dados (§7), convenções da API (§8.1 a §8.3), cache (§9) e o índice dos módulos.
>
> **Código:** `apps/api/src/modules/articles` e `overview`. **IDs:** RF-70 a RF-79 e RN-80 a RN-89.

## Requisitos funcionais

| ID | Requisito | Status |
|---|---|---|
| RF-70 | Artigos 360: leitura autorizada (conteúdo estático versionado) | ✅ |
| RF-71 | Visão geral: agregados da operação conforme as permissões de quem pede, sem devolver registros | ✅ |

## Regras de negócio

Sem regras numeradas. As regras dos dois estão em Contratos e regras.

## Endpoints

| Método e caminho | Escopo | Observações |
|---|---|---|
| `GET /api/articles` ✅ | `articles:view` | Conteúdo estático → `{ items: Article[] }` (RF-70) |
| `GET /api/overview` ✅ | `home:view` | Só agregados → `Overview` (RF-71) |

## Contratos e regras

`Overview` = `{ generatedAt, customers: { active }, operations: { period, tasks, tickets }, sync: { failed }, processes: { late } | null }`.

`Article` = `{ id, title, category, icon, color: "gold"|"mint"|null, minutes, summary, intro, sections: ({ title, text } | { title, items: string[] })[] }`.

**Regras dos artigos e da visão geral (B09):**
- **Artigos (RF-70):** porte de `lib/articles.ts` da versão Sites, com o mesmo texto, para `src/modules/articles/content/articles.json`. A seção em tupla vira objeto: `{ title, text }` (parágrafo) ou `{ title, items }` (lista). A cor vazia vira `null`. O arquivo é validado por Zod no boot: campo desconhecido, texto vazio ou longo demais e id repetido impedem a API de subir. Fica em memória e muda só com deploy (SPEC §9). A resposta traz todos os artigos, na ordem do arquivo.
- **Visão geral (RF-71):** só para usuários (`home:view`). Só números, nunca registros, nomes ou ids:
  - `customers.active`: clientes com `active = true`;
  - `operations`: tarefas e chamados com `source_period` = competência atual (`period`, no fuso `AUVO_TIMEZONE`);
  - `sync.failed`: pares (recurso, competência) cuja última sincronização falhou (`sync_state.status = failed`);
  - `processes.late`: processos com ao menos uma etapa não "Concluída" e com prazo vencido (regra "Atrasado" da versão Sites). Prazo fora do formato ISO-8601 UTC gravado pela API (`toISOString()`) não conta e não derruba a consulta. `null` sem `processes:view`; os do setor "DP e RH" só entram com `peopleProcesses:view` (RN-47).
- **Consulta:** uma só, com uma contagem por indicador, todas filtradas pela organização. O `EXPLAIN` (teste de integração) confere que cada tabela é lida por um índice que começa por `organization_id` (`ix_customers__organization_id_name`/`uq_customers__organization_id_id`, `ix_operations__organization_id_source_period`/`uq_operations__…`, `pk_sync_state`, `ix_process_runs__organization_id_sector`/`uq_process_runs__…`), com a organização na condição do índice e sem varredura completa. Nenhum índice novo.
- **Cache:** `overview:v1:{orgId}` guarda os agregados da organização inteira por 60 s; cada resposta filtra pelos escopos de quem pede. `generatedAt` diz quando os números foram calculados. Processos atrasados mudam com o relógio e com as etapas (B07) sem invalidação: valem pelo TTL.

## Modelo de dados

Sem tabelas próprias. A visão geral só lê `customers`, `operations`, `sync_state` e `process_runs`; os artigos ficam num arquivo versionado com a API.

## Auditoria

Nenhuma ação: os dois módulos são só leitura.

## Cache

| Chave | Conteúdo | TTL | Invalidação |
|---|---|---|---|
| `overview:v1:{orgId}` | agregados da visão geral da organização, sem filtro por escopo (cada resposta filtra) | 60 s | Cadastro e importação de clientes; fim da sync, com sucesso ou falha. Processos: só o TTL |
