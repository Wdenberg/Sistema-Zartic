# B10 — Migração de dados D1 → PostgreSQL

**Pré-requisitos:** B01–B08
**Leitura obrigatória do agente:** `SPEC.md` §11; ADR-002; schema D1 em `db/schema.ts` e `drizzle/*.sql` da versão Sites

---

## Prompt

Crie `apps/api/src/cli/import-d1.ts`: lê um export do D1 (SQL ou JSON gerado por `wrangler d1 export`) e popula o PostgreSQL seguindo o `SPEC.md` §11.

- **Idempotente:** pode rodar de novo sem duplicar, usando uma tabela de correspondência `legacy_id_map(entity, legacy_id, new_id)` criada por migration própria e removível depois.
- **Organização:** preserve `owner_id` como `organizations.id` se for UUID válido; senão gere um novo e **recriptografe** `connection_secrets` (`unseal` com o AAD antigo, `seal` com o novo). O cofre nunca é escrito em claro em disco ou log.
- **Usuários:** proprietário e membros entram como `invited` com a mesma matriz. Gere um CSV `convites.csv` (nome, e-mail, link) num diretório informado por parâmetro, com permissão `600`, e avise que ele contém links sensíveis.
- **Dados de negócio:** converta `payload` texto → colunas + jsonb conforme o modelo de dados de cada módulo em `docs/spec/`; datas texto → `timestamptz` (America/Fortaleza quando sem fuso); booleanos inteiros → `boolean`.
- **Validação ao final:** relatório com contagem por tabela (origem × destino), registros rejeitados com motivo, checagem de 22 tarefas com cliente vinculado e checksum por tabela. Código de saída ≠ 0 se houver divergência.
- Modo `--dry-run` obrigatório, rodando tudo numa transação com rollback.

### Recrutamento: ids de seleção antigos (D6, regra provisória)
Vale até o mantenedor confirmar quais seleções estarão abertas no corte. O legado aceitava qualquer texto no id da seleção; a API aceita só `^[A-Za-z0-9._:-]{1,100}$` (`SELECTION_ID_PATTERN`).
- **Quais são ativas:** o CLI recebe a lista das seleções ativas num arquivo passado por parâmetro (ex.: `--active-selections <arquivo>`, um id antigo por linha). A seleção que não está na lista conta como encerrada.
- **Seleção encerrada:** mantém o id antigo, mesmo fora do padrão. A leitura funciona; o robô não importa mais nela.
- **Seleção ativa com id fora do padrão:** recebe um id novo dentro do padrão (sem acento, com os caracteres inválidos trocados por `-` e um sufixo `-2`, `-3`… se colidir). A seleção ativa que já está no padrão mantém o id.
  - A correspondência antigo → novo vai para `legacy_id_map` (entity `recruitment_selection`) e para o relatório da migração.
  - Os candidatos dela gravam o id novo em `selection`, e o UUID de cada um é calculado com o id novo (`importedCandidateId`). Com o id antigo, a próxima importação do robô duplicaria os candidatos.
  - O CLI gera `selecoes-renomeadas.csv` (id antigo, id novo, título) no diretório de saída, com permissão `600`, para comunicar o id novo ao operador do robô.
- Seleção fora do padrão sem a lista de ativas: o modo real para com erro e pede a lista; o `--dry-run` só lista as seleções afetadas.

### Testes obrigatórios
Fixture D1 sintética (sem dados reais), cobrindo: reexecução idempotente, recriptografia e registros inválidos. No recrutamento:
- seleção encerrada fora do padrão mantém o id;
- seleção ativa fora do padrão é renomeada, entra no `legacy_id_map` e no CSV, e seus candidatos recebem o UUID derivado do id novo;
- uma reimportação do robô com o id novo não duplica candidatos;
- seleção ativa já no padrão não muda.

## Formato da entrega (obrigatório)
1. Resumo em até 10 linhas: o que mudou e por quê.
2. Lista de arquivos criados/alterados.
3. Decisões tomadas que não estavam na documentação. Se alguma mudou requisito ou contrato, a especificação (`docs/spec/` ou `SPEC.md`) já deve estar atualizada no mesmo trabalho.
4. Checklist do `AGENTS.md` §6, item a item (✅ / N/A com motivo).
5. Pendências e riscos para a próxima tarefa.

Se algo neste prompt contradisser o `AGENTS.md`, o `SPEC.md` ou um ADR, **pare e pergunte** antes de implementar.
