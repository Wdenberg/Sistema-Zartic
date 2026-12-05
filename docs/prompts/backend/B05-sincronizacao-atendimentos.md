# B05 — Sincronização Auvo e atendimentos

**Pré-requisitos:** B04
**Leitura obrigatória do agente:** `SPEC.md` RF-31–33, RF-35, RN-24–27, §7.2 (`operations`, `sync_state`); legado ramos `auvo/operations`, `auvo/technical-detail`, `data`

---

## Prompt

1. `POST /api/integrations/auvo/sync` (`integrations:edit`) `{ resource: 'tasks'|'tickets', period: 'YYYY-MM' }`:
   - grava `sync_state` como `running`, busca as páginas do período e faz upsert em `operations` por `(organization_id, kind, source, source_id)`;
   - extrai `customer_id` (pela correspondência `customers.source='auvo' AND source_id`), `status`, `scheduled_at` e `closed_at`, e o restante vai para `payload`;
   - RN-26: o upsert **não** sobrescreve `technical_detail` nem afeta `record_reviews`;
   - termina com `succeeded` + `count` ou `failed` + `upstreamStatus`/`errorMessage`;
   - RN-24: tarefas e chamados são independentes;
   - audita `auvo.sync_started` / `finished` / `failed`;
   - invalida `overview` e os `report:*` do período (use uma chave de versão por organização+período em vez de varrer chaves).
   Execução síncrona na v1. Isole a lógica num `SyncService` chamável por uma futura fila (RF-34).
2. `GET /api/integrations/auvo/sync-state` (`integrations:view` ∨ `records:view`): por recurso/competência, com filtro `from`/`to`.
3. `GET /api/operations` (`records:view` ∨ `reports:view`): `customerId`, `from`, `to`, `kind`, cursor por `(scheduled_at desc, id)`. Usa o índice `ix_operations__organization_id_customer_id_scheduled_at`.
4. `POST /api/operations/{id}/technical-detail` (`records:edit` ∨ `reports:edit`): chama `GET /v2/tasks/{id}` e grava em `technical_detail`.
5. RN-27: não derive campos de chamado a partir de dados de tarefa. Porte as funções de normalização existentes sem mudar a semântica.

### Testes obrigatórios
- Sincronizar duas vezes não duplica e preserva a revisão.
- Falha de `tickets` não altera o estado de `tasks`.
- Vínculo de cliente correto com IDs mistos.
- Período inválido → 400.
- Isolamento entre organizações.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
