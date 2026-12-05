# B06 — Relatórios mensais e revisões

**Pré-requisitos:** B05
**Leitura obrigatória do agente:** `SPEC.md` RF-40–43, RN-25, RN-30–34; legado `lib/report-review.ts`, `public/reporting.js`, `public/report360*.js`, fixtures `tests/report*.json`

---

## Prompt

1. Porte `lib/report-review.ts` para `src/modules/reports/review.schema.ts` como **schemas Zod**, com os mesmos limites (RN-33) e mensagens.
2. `PUT /api/reports/reviews/{operationId}` (`reports:edit`): `{ revision?, review }`. Cria ou atualiza `record_reviews` com concorrência otimista (sem `revision` = criação; existente sem `revision` → 409). Audita `report.review_saved`.
3. `PUT /api/reports/{customerId}/notes` (`reports:edit`): `{ startDate, endDate, revision?, notes }`. Valida `start ≤ end`, intervalo máximo de 12 meses, upsert por período. Audita `report.notes_saved`.
4. `GET /api/reports/{customerId}?from&to` (`reports:view`): devolve atendimentos do intervalo com revisões, notas e **cobertura por competência** (status de `sync_state` de tasks e tickets em cada mês; RN-25).
   - Porte para o domínio do backend (`report.calculator.ts`) as agregações hoje feitas em `public/reporting.js`/`report360.js` que o `SPEC.md` define como regra (RN-30: SLA "A conferir" sem amostra explícita; RN-31: médias só com `timingVerified`).
   - Funções puras, sem I/O, testadas com as fixtures `report.json`/`report360.json` da versão Sites como golden tests.
   - Cache `report:v1:...` com TTL de 10 min, invalidado pelos PUTs deste módulo e pela sincronização (B05).
5. `GET /api/reports/{customerId}/export.csv` (`reports:view`): CSV de conferência UTF-8 com BOM, separador `;`, sem dados internos (RNF-11).
6. Se descobrir regra no front que não está no `SPEC.md`, **adicione-a ao SPEC (RN nova) no mesmo trabalho** e cite no resumo.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
