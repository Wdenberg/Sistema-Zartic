# B10 — Migração de dados D1 → PostgreSQL

**Pré-requisitos:** B01–B08
**Leitura obrigatória do agente:** `SPEC.md` §11; ADR-002; schema D1 em `db/schema.ts` e `drizzle/*.sql` da versão Sites

---

## Prompt

Crie `apps/api/src/cli/import-d1.ts`: lê um export do D1 (SQL ou JSON gerado por `wrangler d1 export`) e popula o PostgreSQL seguindo o `SPEC.md` §11.

- **Idempotente:** pode rodar de novo sem duplicar, usando uma tabela de correspondência `legacy_id_map(entity, legacy_id, new_id)` criada por migration própria e removível depois.
- **Organização:** preserve `owner_id` como `organizations.id` se for UUID válido; senão gere um novo e **recriptografe** `connection_secrets` (`unseal` com o AAD antigo, `seal` com o novo). O cofre nunca é escrito em claro em disco ou log.
- **Usuários:** proprietário e membros entram como `invited` com a mesma matriz. Gere um CSV `convites.csv` (nome, e-mail, link) num diretório informado por parâmetro, com permissão `600`, e avise que ele contém links sensíveis.
- **Dados de negócio:** converta `payload` texto → colunas + jsonb conforme o `SPEC.md` §7.2; datas texto → `timestamptz` (America/Fortaleza quando sem fuso); booleanos inteiros → `boolean`.
- **Validação ao final:** relatório com contagem por tabela (origem × destino), registros rejeitados com motivo, checagem de 22 tarefas com cliente vinculado e checksum por tabela. Código de saída ≠ 0 se houver divergência.
- Modo `--dry-run` obrigatório, rodando tudo numa transação com rollback.

### Testes obrigatórios
Fixture D1 sintética (sem dados reais), cobrindo: reexecução idempotente, recriptografia e registros inválidos.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, o `SPEC.md` já deve estar atualizado no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
