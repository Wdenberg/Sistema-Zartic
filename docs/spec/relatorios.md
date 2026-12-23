# Relatórios

> Parte da especificação do Zartic 360°. O [`SPEC.md`](../../SPEC.md) traz o que vale para todos os módulos: atores e escopos (§2), requisitos não funcionais (§4), auditoria (§6), modelo geral de dados (§7), convenções da API (§8.1 a §8.3), cache (§9) e o índice dos módulos.
>
> **Código:** `apps/api/src/modules/reports`. **IDs:** RF-40 a RF-49; RN-30 a RN-39, e as novas em RN-70 a RN-79.

## Requisitos funcionais

| ID | Requisito | Status |
|---|---|---|
| RF-40 | Gerar o relatório de um cliente para um mês ou intervalo de datas (várias competências), indicando a cobertura de sincronização de cada mês | ✅ |
| RF-41 | Salvar a revisão técnica de um atendimento (ocorrências, checklist, materiais, evidências, plano de ação, tempos) | ✅ |
| RF-42 | Salvar resumo, conclusão e escopo do relatório por cliente/período | ✅ |
| RF-43 | Exportar o relatório em CSV de conferência. A impressão/PDF fica no front | ✅ |

## Regras de negócio

| ID | Regra |
|---|---|
| RN-30 | Percentual de SLA só é calculado com amostra explícita e prioridade contratual confirmada; caso contrário, "A conferir" |
| RN-31 | Tempos médios (até o primeiro atendimento e duração) e a amostra de SLA usam apenas horários marcados como conferidos (`timingVerified`). Check-in/check-out da ficha Auvo e abertura do chamado são horários sugeridos: aparecem no relatório, mas não entram nas médias (a versão Sites os contava) |
| RN-32 | Evidências fotográficas são links HTTPS informados pelo analista (sem upload ou cópia automática) |
| RN-33 | Limites da revisão: até 20 itens por lista (ocorrências, checklist, materiais, evidências); textos com limites por campo conforme o schema |
| RN-34 | Sugestões vindas da ficha Auvo não sobrescrevem campos já preenchidos |
| RN-35 | Prazo do primeiro atendimento (SLA), contado da demanda conferida: prioridade `emergency` = 4 horas de expediente; `normal` = 48 horas corridas. Expediente no fuso `AUVO_TIMEZONE`: seg–sex 8h–18h, sábado 9h–17h, domingo e feriado nacional 10h–16h. Feriados: 01/01, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 20/11, 25/12 e Sexta-feira Santa |
| RN-36 | Sistema da OS: o das ocorrências da revisão conferida; senão o herdado de um retorno; senão o sugerido por palavras-chave no título, relato e respostas da ficha (ex.: "cftv"/"câmera" → Câmeras / CFTV; "portão" ≠ "porta"); sem correspondência → "Outros / a classificar". Sugestão é marcada como tal e nunca é gravada |
| RN-37 | Sem revisão conferida, a ficha Auvo gera uma revisão sugerida: diagnóstico, serviço, testes, local e equipamento pelas perguntas do questionário; resultado só quando a resposta diz "normalizado", "parcialmente normalizado" ou "pendente" (pendência informada → pendente). Frase do relato com "precisa", "aguardando", "pendente"... vira possível pendência. O título nunca prova execução |
| RN-38 | Casos: OS ligada a exatamente um chamado (`ticketId` ou tarefas do chamado) forma um caso com ele e usa a abertura como demanda sugerida. Sem chamado, um retorno se liga à OS anterior (até 30 dias) que ele cita pelo número ou, como "retorno provável — confirmar", à única OS anterior com pendência no mesmo componente. Caso resolvido = vínculos confirmados e última visita com todas as ocorrências normalizadas, sem pendência; só ele tem horas totais |
| RN-39 | Pendência na ficha sem ação registrada, em caso não resolvido, gera um plano sugerido (troca/orçamento: orçamento, faturamento, retorno, validação; senão: impedimento, retorno, validação), nunca gravado. Ação aberta de OS anterior ao período com prazo até o fim dele entra como pendência anterior. OS não finalizada com data passada é alerta operacional, não medição de SLA |
| RN-70 | Texto copiado da ficha Auvo só sai no CSV e na impressão/PDF depois de conferido, porque pode trazer dados de moradores (RNF-11). Sem conferência, local, equipamento, diagnóstico, serviço, testes e o texto da pendência (também no motivo do plano sugerido) saem como "A conferir na ficha"; campo vazio continua vazio ou "Não documentado". Na tela, o texto aparece, para a revisão. O título da OS e do chamado sai sempre |

## Endpoints

| Método e caminho | Escopo | Observações |
|---|---|---|
| `GET /api/reports/{customerId}` ✅ | `reports:view` | `?from=YYYY-MM-DD&to=YYYY-MM-DD` → `Report` |
| `PUT /api/reports/reviews/{operationId}` ✅ | `reports:edit` | `{ revision?, review }` (RN-30–34) → 200 `ReportReview` |
| `PUT /api/reports/{customerId}/notes` ✅ | `reports:edit` | `{ startDate, endDate, revision?, notes }` → 200 `ReportNotes` |
| `GET /api/reports/{customerId}/export.csv` ✅ | `reports:view` | `?from&to` → `text/csv; charset=utf-8`, anexo |

## Contratos e regras

`Report` = `{ customer: { id, name, source, sourceId, address, city }, from, to, months, generatedAt, coverage, notes, operations, analysis }`:
- `customer.address` e `customer.city` = os do cadastro (ou `null`), para a identificação do relatório impresso;
- `coverage` = `{ tasks, tickets, months }`. Cada recurso: `{ available, status: "succeeded"|"failed"|"not_synced", count, error, upstreamStatus, missingMonths, updatedAt }`; disponível só se todas as competências do período tiverem sync `succeeded` (RN-25). `months` = `[{ period, tasks, tickets }]` com o status de cada competência;
- `notes` = `ReportNotes` do período exato, ou `null`;
- `operations` = `Operation` + `review` (`ReportReview` ou `null`) dos atendimentos citados na análise: do período e anteriores ligados a ele;
- `analysis` = resultado do calculador (porte de `reporting.js`/`report360.js`, RN-30–39): `period`, `cutoff` (mín. entre fim do período e agora), `tickets` (abertos, fechados, saldo anterior, SLA de chamados), `visits` (realizadas, programadas, sem data), `tasks` (tipo, sistemas, caso, vínculo, origem da análise, horários em uso), `totals`, `typeCounts`, `systems`, `locations`, `occurrences`, `actions`, `issues`, `cases`, `timing` (`slaPercent: null` = "A conferir") e `quality`.

`ReportReview` = `{ operationId, revision, review, updatedAt }`. `review` = `{ reviewedBy, type, priority, demandAt, firstServiceAt, startedAt, endedAt, timingVerified, occurrences[], checklist[], materials[], evidence[], action }`.
`ReportNotes` = `{ customerId, startDate, endDate, revision, notes: { responsible, scope, summary, conclusion, reviewedBy }, updatedAt }`.

**Regras dos relatórios (B06):**
- **Período:** `from`/`to` (e `startDate`/`endDate` das notas) são dias `20AA-MM-DD` existentes, inclusivos, no fuso `AUVO_TIMEZONE`. Início ≤ fim ("O fim do período deve ser posterior ao início.") e no máximo 12 meses ("O período pode ter no máximo 12 meses."): o fim vai até o dia anterior ao mesmo dia, 12 meses depois. Data inválida → "Período inválido.".
- **Revisão (RF-41):** schemas portados de `lib/report-review.ts`, com os mesmos limites (RN-33) e mensagens. Diferenças: texto acima do limite, opção fora da lista e tipo errado → `400` (a versão Sites cortava ou trocava em silêncio); data vazia → `null`. Data e hora exigem fuso explícito e são gravadas em UTC. Linhas vazias de checklist, materiais e evidências são descartadas. Horário conferido no futuro → `400` "Horários confirmados de atendimento não podem estar no futuro.".
- **Concorrência:** sem `revision` cria (revisão ou nota já existente → `409 REVISION_CONFLICT`); com `revision` atualiza só se for a atual (senão `409`). A resposta traz a nova `revision`.
- **Revisão de qualquer atendimento da organização** (tarefa ou chamado), com ou sem cliente vinculado. `record_reviews.reviewed_by` guarda o usuário que salvou; `review.reviewedBy` é o nome de quem conferiu, informado pelo analista.
- **Notas (RF-42):** uma por cliente e período exato; outro intervalo é outra nota.
- **Auditoria:** `report.review_saved` (`entityType = "operation"`) e `report.notes_saved` (`entityType = "report_notes"`, `entityId = "{customerId}:{startDate}:{endDate}"`) gravam só a `revision` antes/depois e o período, nunca o texto (RNF-11).
- **Histórico carregado:** todo o histórico do cliente, sem limite de meses, como na versão Sites (decisão D2 do mantenedor, 2026-12-15): atendimentos com data de referência antes do fim do período, mais os sem data das competências do período. O histórico liga retornos, casos e ações anteriores; o que conta no período segue RN-36–39 e as regras de visita: realizada = data no período e já passada; programada = data futura no período; sem data = competência do período.
- **Chamados:** o SLA de chamados fica "A conferir": o primeiro atendimento e o prazo automáticos (RN-27) não entram no relatório (RN-31). O encerramento vem do AuvoDesk e tira o chamado dos períodos seguintes. Cancelado só aparece no período em que foi aberto e não conta como em aberto. Com `needsMapping`, o chamado aparece em `tickets.unknown`.
- **Cache (seção Cache, abaixo):**
  - a chave do relatório inclui um resumo da versão do cliente (`report-customer:v1`) e da versão dos dados da organização (`report-data:v1`), lidas antes dos dados;
  - salvar revisão ou notas troca a versão do cliente. Sync (no início e no fim, com sucesso ou falha), ficha técnica e importação de clientes trocam a dos dados. A dos dados vale para a organização inteira porque o relatório lê o histórico antes do período: a sync de uma competência antiga também muda os relatórios seguintes;
  - leitura repetida com as mesmas versões vem do cache, com o mesmo `generatedAt`: por até 10 min com o período em curso ou futuro, porque "agora" entra no cálculo; por até 24 h com ele encerrado, ou até o prazo mais próximo de ação aberta ainda não vencida, quando ela passa a vencida.
- **CSV (RF-43):** porte de `Zartic360UI.csv`, com as mesmas seções e colunas. UTF-8 com BOM, separador `;`, CRLF, todas as células entre aspas, prefixo `'` em célula que começa com `=`, `+`, `-`, `@`, tab ou CR. A OS aparece pelo número do Auvo. Datas na hora local (`AAAA-MM-DD HH:mm`) e horas com vírgula decimal. RNF-11: sem UUIDs, usuário, organização, contato ou documento do cliente, sem o relato e o questionário completos da ficha e com o texto sem conferência trocado por "A conferir na ficha" (RN-70). Arquivo `relatorio-{from}-{to}.csv`.

## Modelo de dados

| Tabela | Colunas principais | Restrições/índices | Origem no D1 |
|---|---|---|---|
| `record_reviews` | PK `operation_id`, `payload` jsonb, `reviewed_by`, `revision` | `fk_record_reviews__organization_id_operation_id` (cascade), `fk_record_reviews__organization_id_reviewed_by` (SET NULL só em `reviewed_by`); `fk_record_reviews__organization_id` | `record_reviews` |
| `report_notes` | `customer_id`, `start_date`, `end_date`, `payload` jsonb, `revision` | `uq_report_notes__organization_id_customer_id_period`, `ck_report_notes__period`; `fk_report_notes__organization_id_customer_id` (cascade); `fk_report_notes__organization_id` | `report_notes` |

## Auditoria

| Ação | Quando |
|---|---|
| `report.review_saved` · `report.notes_saved` | RF-41/42 |

## Cache

| Chave | Conteúdo | TTL | Invalidação |
|---|---|---|---|
| `report:v3:{orgId}:{customerId}:{from}:{to}:{versões}` | relatório completo (`Report`); `{versões}` = resumo (sha256) da versão do cliente e da versão dos dados da organização | 10 min com o período em curso ou futuro; com ele encerrado, 24 h ou até o prazo mais próximo de ação aberta ainda não vencida | Troca de versão: revisão e notas (cliente); sync, ficha técnica e importação de clientes (dados) |
| `report-customer:v1:{orgId}:{customerId}` | versão (aleatória) das revisões e notas do cliente | 48 h (maior que a do relatório) | Trocada após salvar revisão de atendimento do cliente ou notas |
| `report-data:v1:{orgId}` | versão (aleatória) dos dados que os relatórios da organização leem: atendimentos, estado das sincronizações e nome, endereço e cidade dos clientes | 48 h (maior que a do relatório) | Trocada no início e no fim de cada sync (sucesso ou falha), na ficha técnica e na importação de clientes; relatórios com a versão antiga deixam de ser lidos, sem varrer chaves |
