# B08 — Recrutamento e importação por conta de serviço

**Pré-requisitos:** B02
**Leitura obrigatória do agente:** `SPEC.md` RF-60, RF-61, RN-50, RN-51; ADR-006; legado `lib/recruitment.ts`, `lib/questionnaires.ts`, `app/api/recruitment-service/route.ts` (paths `candidate`, `import`, `questionnaire-import`, `assessment-review`, `settings`)

---

## Prompt

1. Porte `lib/recruitment.ts` e `lib/questionnaires.ts` para `src/modules/recruitment/`, com validação Zod e a mesma análise de questionários.
2. Rotas para usuários:
   - `GET /api/recruitment` (`recruitment:view`, paginado);
   - `POST /api/recruitment/candidates` e `PATCH /api/recruitment/candidates/{id}` (`recruitment:edit`, com `revision`);
   - `POST /api/recruitment/questionnaires/import` (`recruitment:edit`, RN-50: 1–20 arquivos, lote até 4 MB, todos validados antes de gravar);
   - `POST /api/recruitment/assessments/{id}/review` (`recruitment:edit`).
3. **Novo endpoint** usado pelo legado (`settings`): `GET`/`PUT /api/recruitment/settings` (`recruitment:view`/`:edit`). **Adicione-o ao `SPEC.md` §8.6.**
4. **Importação por robô** (substitui `/api/recruitment-service`): `POST /api/recruitment/import` com `config.access = { scopes: { allOf: ['recruitment:import'] }, principals: ['service'] }`. Idempotente por id externo, auditado com ator `service`.
5. Auditoria `recruitment.*` para criação, alteração, importação e revisão.

### Testes obrigatórios
- Usuário com `recruitment:edit` não acessa `/api/recruitment/import` (403).
- Conta de serviço com `recruitment:import` não acessa rotas de usuário (403).
- Lote com 1 arquivo inválido não grava nenhum.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
