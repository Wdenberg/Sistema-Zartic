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


## Relatório de entrega

O B06 está implementado e commitado em feat/reports (commit e83e4f1), empilhada sobre o B05 no worktree .claude/worktrees/b04. Typecheck e lint passam. A suíte completa passa só com --hookTimeout=30000, explicado no checklist.

1. Resumo

- Revisão técnica (RF-41): PUT /api/reports/reviews/{operationId}. lib/report-review.ts virou schemas Zod com os mesmos limites (RN-33) e mensagens. Usa revision, devolve 409 em conflito e audita report.review_saved.
- Notas (RF-42): PUT /api/reports/{customerId}/notes, uma nota por cliente e período, no máximo 12 meses, também com revision. Audita report.notes_saved.
- Relatório (RF-40): GET /api/reports/{customerId}?from&to devolve os atendimentos com revisões, as notas, a cobertura da sincronização mês a mês (RN-25) e a análise.
- Cálculo: report.calculator.ts é o porte puro de reporting.js e report360.js. Os testes golden rodam o código antigo sobre report.json e report360.json e comparam a saída inteira.
- Única diferença de cálculo: pela RN-31, médias e SLA (RN-30) usam só horários conferidos. O legado também contava check-in/check-out da ficha Auvo.
- CSV (RF-43): GET .../export.csv repete as seções do legado. UTF-8 com BOM, separador ;, proteção contra fórmula, OS pelo número do Auvo e nenhum UUID.
- Cache: a chave do relatório inclui as versões do cliente e de cada mês coberto. Salvar revisão ou notas troca a do cliente; sincronização e ficha técnica (B05) trocam a do mês.
- Regras novas no SPEC: encontrei no front regras que não estavam documentadas e as registrei como RN-35 a RN-39. Cobrem prazo em horário comercial com feriados, classificação por texto, extração da ficha, vínculo de casos e retornos, e plano sugerido.

2. Arquivos

Criados:

- apps/api/src/modules/reports/: review.schema.ts, report.calculator.ts, report.csv.ts, reports.schemas.ts, reports.repository.ts, reports.service.ts, reports.routes.ts
- Testes: report.calculator.test.ts, review.schema.test.ts, reports.service.test.ts
- apps/api/test/fakes/reports-uow.ts e apps/api/test/integration/reports.test.ts
- apps/api/test/fixtures/reports/: report.json e report360.json (cópias das fixtures do legado) e golden.json

Alterados:

- apps/api/src/app.ts
- apps/api/src/infra/cache/cache.ts: chave do relatório com as versões e a nova report-customer:v1
- apps/api/src/shared/time-zone.ts: zonedWallTime
- SPEC.md, agora 0.9.0

3. Decisões que não estavam na documentação (todas registradas no SPEC)

- Porte completo da análise: inclui classificação, extração da ficha, casos e plano sugerido. Sem isso os testes golden e o CSV não reproduzem o legado. Tudo que é sugestão vem marcado como tal e nunca é gravado.
- Validação mais rígida que o legado:
  - texto acima do limite, opção fora da lista ou tipo errado dão 400; o legado cortava ou trocava em silêncio;
  - data vazia é gravada como null, não ''.
- Limite de 12 meses: o fim vai até a véspera do mesmo dia, 12 meses depois. Vale também para o GET e o CSV, não só para as notas.
- revision:
  - informada sem registro existente dá 409;
  - os PUT sempre respondem 200;
  - revisão é aceita para qualquer atendimento da organização, tarefa ou chamado;
  - reviewed_by guarda o usuário que salvou.
- Auditoria: grava só a revision e o período, nunca o texto (RNF-11).
- Histórico: o relatório carrega todo o histórico do cliente até o fim do período, como o legado, sem limite para trás. Isso liga retornos e ações anteriores.
- Chamados: o SLA de chamados fica "A conferir" enquanto houver needsMapping.
- Fuso: prazos e horário comercial usam AUVO_TIMEZONE; o legado usava −03:00 fixo.
- CSV:
  - datas em hora local AAAA-MM-DD HH:mm e horas com vírgula decimal;
  - a situação da ação só aparece quando existe ação;
  - arquivo relatorio-{from}-{to}.csv.
- OpenAPI: os corpos com transformação não têm id de componente. Com id, o /docs dava erro de colisão.

4. Checklist do AGENTS.md §6

Build e qualidade

- ✅ typecheck sem erros
- ✅ lint sem erros
- ✅ testes, com ressalva:
  - rodei em série (--no-file-parallelism);
  - com o timeout padrão de 10 s nos hooks, cada rodada falhava um arquivo diferente que o B06 não toca (admin-users, login-lockout), sempre por beforeAll, e cada um passa sozinho;
  - com --hookTimeout=30000 passam os 42 arquivos: 503 testes, 12 pulados, os mesmos de antes;
  - o B06 acrescenta 58 testes;
  - desliguei de propósito a checagem de revision, o filtro por organização e a invalidação do cache, um de cada vez, e os testes falharam em todos.
- ✅ Sem console.log, any ou TODO

Segurança

- ✅ reports:view e reports:edit, como o SPEC pede; a matriz 401/403 está testada.
- ✅ Filtro por organização em todas as consultas; o cache é separado por organização e testado.
- ✅ Nenhum segredo em resposta, log ou auditoria.
- ✅ Zod com limites em body, query e respostas.

Banco

- N/A migration: as tabelas já existiam.
- N/A nomes: nenhuma constraint ou índice novo.
- ✅ A escrita e a auditoria ficam na mesma transação.

Contratos e documentação

- ✅ Schemas de resposta declarados; /docs testado.
- ✅ SPEC.md 0.9.0: RF-40–43 concluídos, RN-31 esclarecida, RN-35–39 novas, contratos e §9.
- N/A ADR: o cache estende o protocolo do B05, documentado no SPEC §9.
- N/A env: nenhuma variável nova.

Operação

- ✅ Auditoria sem conteúdo.
- ✅ Log report_review_unreadable para revisão gravada que não pode ser lida.
- N/A métrica: nenhuma integração externa nova.
- ✅ Chaves de cache com TTL e invalidação documentados.

5. Pendências e riscos

- Desempenho: sem cache, cada relatório lê o histórico inteiro do cliente. Pode passar da meta de p95 em clientes antigos; talvez valha limitar o período anterior.
- Cache defasado: sincronizar um mês anterior ao período pode mudar casos e ações anteriores sem invalidar o relatório. A defasagem dura no máximo 10 min.
- RNF-11 no CSV: o motivo do plano sugerido inclui um trecho do relato do Auvo, e os campos extraídos vêm do questionário. Vale confirmar com o produto que isso não expõe dados de moradores.
- Script dos testes golden: o que gerou golden.json não foi commitado. O teste explica como regenerar, e posso adicionar o script se quiser.
- Migração do D1: as revisões antigas estão ligadas por tipo e id do legado e precisam ser remapeadas para o UUID do atendimento. Datas '' já são lidas.
- Front: a análise agora vem pronta da API, e o contrato de revisão e notas mudou (null, 400, revision).
- Testes: a máquina estoura o timeout de 10 s nos hooks; atualizei a nota de memória sobre isso.
- Merge: a versão do SPEC conflita com as branches de autenticação. A ordem é feat/auvo-credentials → feat/auvo-sync → feat/reports.
