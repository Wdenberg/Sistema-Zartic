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


## Relatório de entrega

A B10 está pronta em feat/d1-migration (criada a partir da Developer), em dois commits. Typecheck, lint, db:check e a suíte inteira passam: 65 arquivos, 779 testes. Não fiz push.

1. Resumo

- CLI `import:d1` (`src/cli/import-d1.ts` e `src/cli/d1/`). Lê o export do D1 em SQL (`wrangler d1 export`) ou em JSON e migra um proprietário para uma organização, numa única transação. Com `--dry-run`, faz tudo e desfaz no fim.
- É idempotente: a tabela nova `legacy_id_map` (migration `0006`) guarda os ids. Rodar de novo não insere nada e não gera convite novo.
- Se o `owner_id` for UUID, ele vira o id da organização. Senão, a organização ganha um id novo, e a credencial do Auvo é aberta com o AAD antigo e fechada com o novo, só em memória.
- Usuários entram como convidados, com a mesma matriz de permissões. Os links vão para `convites.csv`, com permissão 600. Membros suspensos ficam sem link.
- Payloads viram colunas + jsonb. As datas do Auvo sem fuso são lidas no `AUVO_TIMEZONE`. Revisões, notas, processos, anexos e recrutamento são convertidos, e `system_access_audit` vai para o `audit_log`.
- D6: o CLI recebe `--active-selections`. A renomeação vai para o `legacy_id_map` e para `selecoes-renomeadas.csv` (600), e o UUID dos candidatos é calculado com o id novo.
- Relatório: contagem e checksum por tabela, rejeitados com o motivo, descartes listados e a amostra de 22 tarefas. Sai com código 1 em qualquer divergência. Se um registro gravado na própria execução não bater na releitura, tudo é desfeito.

2. Arquivos

Criados
- `apps/api/src/cli/import-d1.ts`.
- Em `apps/api/src/cli/d1/`:
  - `d1-export.ts`: leitor do SQL e do JSON;
  - `d1-legacy.ts`: colunas do D1, leitura e registro de rejeições e descartes;
  - `d1-convert.ts`: conversões por tabela;
  - `d1-selections.ts`: regra D6;
  - `d1-import.ts`: transação, ids e conferência;
  - `d1-report.ts`: relatório e CSVs.
- Testes unitários: `d1-export.test.ts`, `d1-selections.test.ts`, `d1-convert.test.ts`.
- Teste de integração: `test/integration/import-d1.test.ts`, com o D1 fictício em `test/fixtures/d1-export.ts`.
- Banco: `src/infra/db/schema/migration.ts`, `migrations/0006_legacy_id_map.sql` e `meta/0006_snapshot.json`.
- `docs/changelog/unreleased/feat-d1-migration.md`.

Alterados
- `src/infra/db/schema/index.ts`, `migrations/meta/_journal.json`, `apps/api/package.json` (script `import:d1`).
- `SPEC.md`: §7 (tabela `legacy_id_map`) e §11.
- `docs/spec/recrutamento.md` e `docs/spec/processos.md`: "Migração (B10)".
- `DEVELOPER.md`: §5 e §7.6.
- `docs/TAREFAS-RESTANTES.md` e este prompt.

3. Decisões que não estavam nos documentos

Todas já estão no SPEC §11 e nos arquivos de módulo. As três primeiras foram confirmadas com você.
- Membro suspenso no D1 entra como convidado, sem link. O relatório lista esses membros, e a Administração decide se reenvia ou cancela o convite.
- `system_access_audit` vai para o `audit_log` (`user.invited`, `user.updated`, `user.suspended`, `user.reactivated`), com a data e o ator originais. `import_history` não é migrada.
- Datas sem fuso são lidas no `AUVO_TIMEZONE`, o mesmo fuso da sincronização.
- Escopo da execução:
  - um proprietário por execução; `--owner-id` é obrigatório quando o D1 tem mais de um;
  - as linhas de outros proprietários são só contadas.
- Rejeição e descarte:
  - **rejeição**: o registro inteiro fica de fora, com o motivo;
  - **descarte**: o registro entra sem o campo, que é listado;
  - os dois aparecem no relatório.
- Rollback automático só quando um registro inserido na própria execução não bate na releitura. A divergência de um registro que já existia vai só para o relatório.
- Amostra de 22 tarefas:
  - sorteio determinístico, pelo SHA-256 do id, entre as tarefas cujo cliente foi migrado;
  - com menos de 22 elegíveis, confere todas ("N de 22"), sem contar como divergência.
- Arquivos de saída:
  - `--out-dir` é obrigatório no modo real;
  - os CSVs só levam linhas novas e nunca sobrescrevem um arquivo existente;
  - se o commit falhar, os arquivos são apagados.
- Anexos mantêm a chave antiga, e os arquivos são copiados do R2 pelo `storage:migrate`, sem código novo.
- `uploaded_by` é o usuário de nome único. O responsável de etapa que não foi migrado vira `null` e é listado.
- Seleções:
  - o `created_at` vem do `createdAt` do payload antigo;
  - o id renomeado não tem `-` nas pontas;
  - uma seleção mantida fora do padrão numa execução anterior conserva a decisão, mesmo sem a lista.
- Credencial que não abre com a chave atual é rejeitada e precisa ser configurada de novo.
- Auditoria nova: `migration.d1_imported`.

4. Checklist AGENTS.md §6

Build e qualidade
- ✅ typecheck sem erros.
- ✅ lint sem erros.
- ✅ test: 779 passaram. Os 12 pulados já existiam (testes que só rodam no Linux e o contrato S3 sem `S3_TEST_*`).
- ✅ Sem `console.log`, `any` ou `TODO`. O relógio entra por injeção (`clock`).

Segurança
- N/A `config.access`: não há rota nova; é um CLI.
- ✅ `organization_id`: tudo é gravado e relido com o `organization_id` da organização migrada. Duas consultas não filtram por organização, por desenho:
  - o e-mail do usuário, que é único no sistema todo;
  - a organização no `legacy_id_map`, buscada antes de o id existir.
- ✅ Segredos:
  - a credencial existe só em memória;
  - relatório e auditoria saem sem link, token, `sealed` ou e-mail completo, e o teste confere;
  - `convites.csv` tem permissão 600, e o CLI avisa que o arquivo é sensível.
- ✅ Entradas: payloads validados pelos schemas Zod dos módulos e pelos limites das colunas. O export é lido por um leitor próprio, sem executar SQL.

Banco
- ✅ A migration `0006` só cria a tabela. Uma migration seguinte a remove depois do aceite. db:check ok.
- ✅ Nomes `pk_`, `ck_` e `fk_legacy_id_map__organization_id`. A PK começa por `organization_id` e cobre a FK; o `schema-constraints` passa.
- ✅ Tudo numa transação, com a auditoria dentro dela.

Contratos e documentação
- N/A schemas de resposta: não há rota nova.
- ✅ Especificação: SPEC §7 e §11, `docs/spec/recrutamento.md` e `processos.md`, e o fragmento do changelog.
- N/A ADR: não há decisão arquitetural nova; os anexos seguem o ADR-015.
- N/A `.env`: não há variável nova. O CLI usa `AUVO_TIMEZONE`, `INTEGRATION_VAULT_KEY`, `PUBLIC_APP_URL` e `INVITE_TTL_SECONDS`.

Operação
- ✅ Auditoria: `organization.created`, `user.invited` (com `source: "d1"`), `migration.d1_imported` e a trilha antiga.
- N/A métrica: o CLI não chama o Auvo nem o armazenamento.
- N/A cache: o CLI não grava cache (ver riscos).

5. Pendências e riscos

- **Sem dados reais:** só rodei com o D1 fictício. É preciso ensaiar com o export real em homologação (painel, seção 5).
- **Teste com banco:** o caminho com banco foi testado no PGlite. O teste do CLI de ponta a ponta parou na conexão, porque não há PostgreSQL local.
- **D6:** falta a lista das seleções abertas no corte.
- **Cache:** o CLI não invalida cache. Rode a migração antes de liberar o acesso. Como todos entram como convidados, ninguém usa a organização antes disso. Numa reexecução com usuários ativos, a visão geral se corrige em 60 s.
- **Formato do export:** o leitor cobre o dump do SQLite (`replace`/`char`/`unistr`, `X''`, `||`). Se aparecer outra construção, o CLI para com "Export SQL inválido na linha N". A alternativa é exportar em JSON.
- **Colisão de e-mail:** e-mail já usado em outra organização rejeita o membro e para a execução no caso do proprietário (`--owner-email` resolve).
- **Autoria por nome:** a autoria dos anexos depende do nome. Nome repetido deixa o anexo sem autor.
- **Depois do aceite:** remover o `legacy_id_map` e apagar o export e os CSVs.
- **Entrega:** a branch não foi enviada ao remoto. O PR para a Developer fica com você.
