# B14 — Projetos: numeração, itens, congelamento e totais

**Pré-requisitos:** B12
**Leitura obrigatória do agente:** `docs/spec/catalogo-projetos.md` RF-120–127, RN-120–132, §5 (`project_number_counters`, `projects`, `project_items`), §6.2

---

## Prompt

1. Migration de `project_number_counters`, `projects` e `project_items`, com as **colunas geradas** `total_gold`/`total_premium` e os checks do §5.
2. **Numeração (RN-120):** `UPDATE ... SET last_seq = last_seq + 1 ... RETURNING` com inserção do contador do ano se não existir, dentro da transação de criação. Formatação `AAAA-NNN` em função pura. Teste com 20 criações simultâneas: nenhum número repetido nem pulado.
3. **Módulo `src/modules/projects/`** com as rotas do §6.2:
   - criar e listar (busca por nome, número `2026-001` ou cliente; filtro de status e arquivados; cursor por `updated_at desc, id`);
   - `GET` completo com itens agrupados pela categoria principal (ordem da categoria, depois `sort_order`) e subtotais.
4. **`PUT /api/projects/{id}`** (RN-121–128, 131):
   - substitui a lista de itens numa transação;
   - item que continua **preserva os snapshots** (RN-125) e só atualiza quantidade, oferta, pacotes e preço editado;
   - item novo copia os snapshots da oferta escolhida (ou da mais barata ativa, se `supplierOfferId` não vier);
   - trocar o fornecedor de um item é tratado como nova inclusão daquele item: novo snapshot da oferta;
   - `unitPriceCents` diferente do `catalog_unit_price` marca `price_overridden` e audita `project.item_price_overridden`;
   - oferta inativa, produto inativo ou de outra organização → 400;
   - projeto `finalized` → 422;
   - totais nunca vêm do cliente.
5. `GET /api/projects/product-search` (escopo `projects:edit`): só produtos e ofertas ativos, com a oferta mais barata indicada e agrupamento pela categoria principal.
6. `refresh-prices` (RN-127), `finalize`, `reopen` com justificativa (RN-129), `archive` e `DELETE` só em rascunho (RN-130). Remoção de fotos e arquivos fica preparada para o B15 (porta de storage), com teste quando o B15 existir.
7. **Testes:**
   - unitários: totais (quantidade × preço; item só no Gold, só no Premium, nos dois), preservação de snapshot após reajuste do catálogo, refresh com item editado;
   - integração: 401/403/400/409/422; isolamento; reajuste no catálogo **não altera** projeto salvo; reabrir sem justificativa → 400.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na especificação. Se alguma mudou requisito ou contrato, `docs/spec/catalogo-projetos.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Área sensível (`DEVELOPER.md` §7.3)? Se sim, a revisão independente da branch inteira é feita **antes** do PR.
Se algo neste prompt contradisser o `AGENTS.md`, o SPEC ou um ADR, **pare e pergunte** antes de implementar.
