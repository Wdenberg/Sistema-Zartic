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


## Relatório de entrega

O B05 está implementado, testado e commitado em feat/auvo-sync (commit d1b2da8), criada a partir do B04 no worktree .claude/worktrees/b04. Não houve push porque não há remoto configurado.

1. Resumo

- POST /api/integrations/auvo/sync sincroniza um recurso (tasks ou tickets) de uma competência:
  - grava running, lê até 40 páginas do Auvo e atualiza os atendimentos sem duplicar;
  - termina em succeeded com a contagem, ou em failed com o status do Auvo e a mensagem;
  - tarefas e chamados são independentes: a falha de um não mexe no outro;
  - início, fim e falha ficam auditados.
- A sincronização preserva o id do atendimento (as revisões continuam ligadas) e nunca sobrescreve uma ficha técnica já gravada.
- O cliente é vinculado só pelo cadastro de origem auvo da mesma organização. Um cliente CSV com o mesmo ID não é vinculado.
- Rotas novas: GET .../sync-state, GET /api/operations (com cursor) e POST /api/operations/{id}/technical-detail.
- normalizeOperation e technicalDetail foram portadas sem mudar a semântica. Datas do Auvo sem fuso passam a ser lidas em AUVO_TIMEZONE, como você escolheu.
- O SyncService recebe a organização e quem pediu explicitamente, então a fila futura pode chamá-lo.
- Typecheck e lint passam. Na suíte completa, 451 testes passam e 12 são pulados (os mesmos de antes: S3 sem as variáveis S3*TEST*\* e testes só-POSIX no Windows).
- Desliguei de propósito quatro regras, uma de cada vez, e os testes falharam em todas: preservar a ficha, vincular só cliente de origem auvo, bloquear execução simultânea e ordenar atendimentos sem data por último.

2. Arquivos

Criados em apps/api/:

- src/modules/operations/: operations.schemas.ts, operations.repository.ts, operations.service.ts, sync.service.ts, operations.routes.ts, sync.routes.ts, e os testes operations.service.test.ts e sync.service.test.ts
- src/modules/integrations/auvo/auvo.operations.ts (+ teste)
- src/shared/time-zone.ts (+ teste)
- test/fakes/operations-uow.ts e test/integration/operations.test.ts

Alterados:

- auvo.gateway.ts e auvo.service.ts: leitura de tarefas, chamados e ficha.
- app.ts, config/env.ts (+ teste) e .env.example: variável AUVO_TIMEZONE.
- infra/cache/cache.ts: chave de versão por competência.
- test/fakes/auvo.ts e um ajuste em auvo.client.test.ts.
- SPEC.md (versão 0.8.0) e DEVELOPER.md.

3. Decisões que não estavam na documentação (todas registradas no SPEC)

- Fuso: AUVO_TIMEZONE, padrão America/Sao_Paulo. Data que já vem com fuso é respeitada; formato desconhecido vira null.
- Chamados: a data de abertura vai para scheduled_at como data de referência para filtrar e ordenar. Na resposta, scheduledAt do chamado continua null.
- Sem migration: o schema já tinha tudo. A "revisão" que o teste preserva é a linha de record_reviews, porque operations não tem coluna revision.
- Ficha vinda da listagem: só é gravada quando o atendimento ainda não tem ficha. O legado a sobrescrevia, o que contradiz a RN-26.
- Encerramento continua nulo: closed_at fica sempre null, como no legado (RN-27, needsMapping).
- Execução simultânea: a mesma combinação de organização, recurso e competência já em execução dá 409. Uma execução parada há mais de 15 min é considerada abandonada e pode ser refeita.
- Falha: grava failed e devolve o próprio erro (502 do Auvo, 422 sem credencial). Erro inesperado grava a mensagem genérica do legado.
- Cache: a sync apaga a visão geral e troca a versão da competência em report-period:v1:{org}:{YYYY-MM}, com TTL de 24 h. O relatório (B06) precisa incluir essas versões na própria chave.
- Ficha técnica:
  - chamado ou ID não numérico dá 422; ficha de outra OS ou de outro cliente dá 502;
  - o pedido substitui a ficha anterior e não é auditado, porque não está na lista do SPEC §6.
- Rate limit por IP: 10 por minuto na sync e 30 por minuto na ficha técnica.

4. Checklist do AGENTS.md §6

Build e qualidade

- ✅ typecheck
- ✅ lint
- ✅ testes (54 unitários e 22 de integração novos)
- ✅ sem console.log, any ou TODO

Segurança

- ✅ config.access com o menor escopo, como o SPEC pede, e a matriz 401/403 está testada.
- ✅ Toda consulta filtra pela organização do principal, inclusive a busca de cliente na sync. Há testes de isolamento.
- ✅ Nenhum segredo em resposta, log, auditoria ou URL; o log de falha registra só recurso, competência, status, código e página.
- ✅ Zod em body, query, params e respostas, com limites; competência e datas são validadas.

Banco

- N/A migration: nenhuma mudança de schema.
- N/A nomes: nenhuma constraint ou índice novo.
- ✅ O upsert, o estado final e a auditoria ficam na mesma transação.

Contratos e documentação

- ✅ Respostas com schema; /docs mostra escopos e o 502 (há teste).
- ✅ SPEC.md 0.8.0: RF-31/32/33/35 marcados como feitos, contratos, regras e cache.
- N/A ADR: o fuso é configuração documentada no SPEC e no DEVELOPER, não uma decisão de arquitetura.
- ✅ .env.example, env.ts e DEVELOPER.md com AUVO_TIMEZONE.

Operação

- ✅ Auditoria auvo.sync_started, auvo.sync_finished e auvo.sync_failed.
- ✅ Log auvo_sync_failed; as métricas do Auvo do B04 cobrem as novas chamadas.
- ✅ Chave nova com TTL e invalidação documentadas.

5. Pendências e riscos

- B06 (relatórios): a chave de cache do relatório precisa incluir a versão de cada competência que ele cobre.
- Formato real das datas do Auvo não verificado: confiei no fixture e no legado. Se alguma conta mandar outro formato (ex.: dd/MM/yyyy), a data vira null.
- Mapeamento dos chamados: primeiro atendimento, encerramento e SLA continuam pendentes (needsMapping).
- Sync síncrona: até 41 chamadas dentro de uma requisição. O proxy precisa tolerar respostas de alguns minutos até a fila (RF-34).
- Migração do D1: os payloads antigos (datas locais, ids auvo:) precisam ser convertidos. A leitura descarta campos fora do formato em vez de falhar.
- Versão do SPEC em conflito: esta branch está em 0.8.0, igual a feat/auth-change-password. Será preciso renumerar no merge.
- Front: os ids passam a ser UUID, as datas vêm em UTC e o contrato de Operation é novo.
