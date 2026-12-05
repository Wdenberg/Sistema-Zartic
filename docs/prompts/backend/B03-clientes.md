# B03 — Clientes

**Pré-requisitos:** B01
**Leitura obrigatória do agente:** `SPEC.md` RF-20–22, RN-20–21, §7.2 (`customers`), §8.6; código legado `lib/` e `app/api/internal/[...path]/route.ts` (paths `customers`, `data`)

---

## Prompt

Porte o módulo de clientes da versão Sites para `src/modules/customers/`, lendo o comportamento atual em `app/api/internal/[...path]/route.ts` (ramo `customers`) e as validações existentes. Preserve mensagens e limites.

- `GET /api/customers` (`customers:view` ∨ `reports:view`): `q` (nome/documento, `ILIKE` com escape de `%`/`_`), `active`, cursor por `(name, id)`.
- `POST /api/customers` (`customers:edit`): cadastro manual (`source='manual'`).
- `POST /api/customers/import` (`customers:edit`): `{ source: 'csv'|'auvo', customers: [...] }`. Regras RN-20 (1–1000 clientes, nome obrigatório, `sourceId` obrigatório, IDs repetidos no lote rejeitam o lote inteiro com `details.duplicates`) e RN-21 (upsert por organização+source+sourceId; CNPJ igual não mescla). Execute em uma transação, com `INSERT ... ON CONFLICT ... DO UPDATE` em blocos de até 500 linhas. Responda `{ created, updated, total }`.
- Mapeie os campos do antigo `payload` para colunas (`document`, `active`, `address`, `city`, `contact`, `email`, `phone`); o restante vai para `attributes`.
- Auditoria: `customer.created`, `customer.imported` (só contagens e source, sem a lista completa).
- Invalide `CacheKeys.overview(orgId)` após importar.

### Testes obrigatórios
- Unitários das regras de importação, usando os cenários de `tests/api.mjs` da versão Sites como especificação (IDs duplicados, falta de `sourceId`, limite de 1000).
- Integração: upsert idempotente (importar duas vezes não duplica), isolamento entre organizações, 403 para quem só tem `records:view`.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
