# B02 — Contas de serviço e consulta da auditoria

**Pré-requisitos:** B01
**Leitura obrigatória do agente:** `SPEC.md` RF-13, RF-14, RN-10, §6, §8.5; ADR-006, 007

---

## Prompt

Implemente:
1. **`src/modules/service-accounts/`**:
   - `GET /api/admin/service-accounts` (`admin:view`): sem chave nem hash;
   - `POST /api/admin/service-accounts` (`admin:edit`): `{ name, scopes, expiresAt? }`, aceita somente escopos de `allScopes`, gera `zsk_<prefixo 12 alfanum>_<segredo 43 base64url>`, guarda o SHA-256 e devolve a chave uma única vez;
   - `DELETE /api/admin/service-accounts/{id}` (`admin:edit`): status `revoked`.
   - Auditoria `service_account.created` / `.revoked`, sem a chave.
   - Reaproveite a geração de chave no CLI `create-service-account.ts`, eliminando a duplicação.
2. **`GET /api/admin/audit`** (`admin:view`):
   - filtros `action`, `entityType`, `entityId`, `actorId`, `from`, `to` (ISO);
   - cursor por `(created_at desc, id desc)`;
   - `limit` máximo de 100;
   - sempre filtrado pela organização do principal.
3. Rota de exemplo para validar o modelo: nenhuma. A primeira rota de serviço real virá no B08.

### Testes obrigatórios
- Chave revogada ou expirada → 401.
- Conta de serviço com escopo correto em rota que **não** declara `principals: ['service']` → 403.
- A listagem nunca expõe `keyHash`.
- A consulta de auditoria respeita o tenant e a paginação.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
