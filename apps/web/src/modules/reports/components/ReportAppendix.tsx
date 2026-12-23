import { safeExternalUrl } from '../../../lib/safe-url.ts';
import type { Report, ReportOperation, ReviewContent } from '../api.ts';
import { autoConclusion, openActions, SUGGESTED_PLAN_PREFIX, operationNumber, reportDateTime, RESULT_COLORS, RESULT_LABELS, STAGE_LABELS } from '../labels.ts';
import { Chip, OccurrenceText, ReportTable, ReviewButton, Text, Unchecked, type OpenReview } from './report-parts.tsx';

type Props = {
  report: Report;
  operations: ReadonlyMap<string, ReportOperation>;
};

/** Itens de uma lista das revisões gravadas das OS do período, com o número da OS. */
function reviewItems<K extends 'checklist' | 'materials' | 'evidence'>(report: Report, operations: Props['operations'], key: K) {
  return report.analysis.tasks.flatMap((task) => {
    const operation = operations.get(task.operationId);
    const items: ReviewContent[K] = operation?.review?.review[key] ?? [];
    return items.map((item, index) => ({ item: item as ReviewContent[K][number], number: operation?.sourceId ?? '—', key: `${task.operationId}:${index}` }));
  });
}

/** Seções 6 e 7: inspeções preventivas documentadas e corretivas (falha, intervenção e condição final). */
export function ReportMaintenance({ report, operations }: Props) {
  const checklist = reviewItems(report, operations, 'checklist');
  const corrective = report.analysis.occurrences.filter((o) => o.type === 'corrective');
  return (
    <>
      <section className="report-section report-activity" aria-labelledby="report-preventive-title">
        <h3 id="report-preventive-title">6. Manutenção preventiva — inspeções documentadas</h3>
        {checklist.length ? (
          <ReportTable heads={['OS', 'Item inspecionado', 'Condição encontrada', 'Ação realizada', 'Resultado']}>
            {checklist.map(({ item, number, key }) => (
              <tr key={key}>
                <td>{number}</td>
                <td>{item.item}</td>
                <td>
                  <Text value={item.condition} />
                </td>
                <td>
                  <Text value={item.action} />
                </td>
                <td>
                  <Text value={item.result} />
                </td>
              </tr>
            ))}
          </ReportTable>
        ) : (
          <p>
            Checklist de alimentação, cabeamento, limpeza, fixação, rede, firmware, armazenamento, sensores e testes funcionais ainda não documentado
            nas fichas deste período. Nenhum item foi marcado como OK automaticamente.
          </p>
        )}
      </section>
      <section className="report-section report-activity" aria-labelledby="report-corrective-title">
        <h3 id="report-corrective-title">7. Manutenção corretiva — falha, intervenção e condição final</h3>
        {corrective.length ? (
          <ReportTable heads={['Data / OS', 'Local e equipamento', 'Falha / diagnóstico', 'Correção / testes', 'Resultado']}>
            {corrective.map((o, index) => {
              const operation = operations.get(o.operationId);
              return (
                <tr key={`${o.operationId}:${index}`}>
                  <td>
                    {reportDateTime(operation?.scheduledAt)}
                    <strong>{operation?.sourceId ?? '—'}</strong>
                  </td>
                  <td>
                    <OccurrenceText occurrence={o} field="location" empty="Local a confirmar" />
                    <small>
                      {o.system} · <OccurrenceText occurrence={o} field="equipment" empty="" />
                    </small>
                  </td>
                  <td>
                    <Text value={o.problem} />
                    <small>
                      <OccurrenceText occurrence={o} field="diagnosis" />
                    </small>
                  </td>
                  <td>
                    <OccurrenceText occurrence={o} field="service" />
                    <small>
                      <OccurrenceText occurrence={o} field="tests" />
                    </small>
                  </td>
                  <td>
                    <Chip color={RESULT_COLORS[o.result]}>{RESULT_LABELS[o.result]}</Chip>
                  </td>
                </tr>
              );
            })}
          </ReportTable>
        ) : (
          <p>Nenhuma OS classificada como corretiva nesta seleção.</p>
        )}
      </section>
    </>
  );
}

/** Motivo do plano sugerido (RN-39): o trecho copiado da ficha não sai na impressão (RN-70). */
function SuggestedReason({ reason, evidence }: { reason: string; evidence: string }) {
  const quoted = SUGGESTED_PLAN_PREFIX + evidence;
  if (!evidence || !reason.startsWith(quoted)) return <Unchecked>{reason}</Unchecked>;
  return (
    <>
      {SUGGESTED_PLAN_PREFIX}
      <Unchecked>{evidence}</Unchecked>
      {reason.slice(quoted.length)}
    </>
  );
}

/** Seção 8: pendências e plano de ação, inclusive ações anteriores com prazo até o fim do período e as sugeridas. */
export function ReportActions({ report, operations, onReview }: Props & { onReview: OpenReview }) {
  const { actions, tasks } = report.analysis;
  const evidenceOf = new Map(tasks.map((task) => [task.operationId, task.pendingEvidence]));
  return (
    <section className="report-section report-activity" id="report-actions" aria-labelledby="report-actions-title">
      <h3 id="report-actions-title">8. Pendências e plano de ação</h3>
      <p>
        Plano na situação atual da emissão. Inclui pendências anteriores com prazo até o fim do período. Ações abertas ou em andamento:{' '}
        {openActions(report.analysis).length}; com prazo vencido: {actions.filter((action) => action.overdue).length}. Planos automáticos são
        sugestões internas: responsáveis e prazos precisam ser definidos; nenhuma cobrança ou OS é enviada ao Auvo. Etapas condicionais não
        significam aprovação ou execução comprovada.
      </p>
      {actions.length ? (
        <ReportTable heads={['OS', 'Providência / motivo', 'Responsável', 'Prazo', 'Situação']}>
          {actions.map((action, index) => (
            <tr key={`${action.operationId}:${index}`}>
              <td>
                {operationNumber(operations, action.operationId)}
                <ReviewButton operationId={action.operationId} number={operationNumber(operations, action.operationId)} onReview={onReview} />
              </td>
              <td>
                <strong>{action.description}</strong>
                <small>{action.suggested ? <SuggestedReason reason={action.reason} evidence={evidenceOf.get(action.operationId) ?? ''} /> : action.reason}</small>
              </td>
              <td>{action.owner}</td>
              <td>{action.dueAt ? reportDateTime(action.dueAt) : 'A definir · prioridade alta'}</td>
              <td>
                {action.suggested && <Chip color="yellow">Sugerida / condicionada</Chip>}{' '}
                <Chip color={action.status === 'done' ? 'green' : action.overdue ? 'red' : 'yellow'}>
                  {action.status === 'done' ? 'Concluída' : action.overdue ? 'Prazo vencido' : action.status === 'doing' ? 'Em andamento' : 'Aberta'}
                </Chip>
              </td>
            </tr>
          ))}
        </ReportTable>
      ) : (
        <p>
          Nenhuma providência foi registrada pelo analista. Pontos de atenção automáticos permanecem na seção 1 e precisam ser avaliados antes de
          concluir que não existem pendências.
        </p>
      )}
    </section>
  );
}

/** Seções 9 e 10: materiais e evidências das fichas conferidas. Evidência só vira link se for `https:` (RN-32). */
export function ReportMaterials({ report, operations }: Props) {
  const materials = reviewItems(report, operations, 'materials');
  const evidence = reviewItems(report, operations, 'evidence');
  return (
    <>
      <section className="report-section report-activity" aria-labelledby="report-materials-title">
        <h3 id="report-materials-title">9. Materiais e componentes</h3>
        {materials.length ? (
          <ReportTable heads={['OS', 'Material / componente', 'Quantidade', 'Equipamento / local', 'Observação']}>
            {materials.map(({ item, number, key }) => (
              <tr key={key}>
                <td>{number}</td>
                <td>{item.description}</td>
                <td>{[item.quantity, item.unit].filter(Boolean).join(' ')}</td>
                <td>{item.equipment}</td>
                <td>{item.note}</td>
              </tr>
            ))}
          </ReportTable>
        ) : (
          <p>Materiais e quantidades ainda não documentados nas fichas deste período.</p>
        )}
      </section>
      <section className="report-section report-activity" aria-labelledby="report-evidence-title">
        <h3 id="report-evidence-title">10. Evidências fotográficas e referências</h3>
        {evidence.length ? (
          <ReportTable heads={['OS', 'Momento', 'Registro', 'Referência']}>
            {evidence.map(({ item, number, key }) => {
              const href = safeExternalUrl(item.url);
              return (
                <tr key={key}>
                  <td>{number}</td>
                  <td>{STAGE_LABELS[item.stage]}</td>
                  <td>{item.label}</td>
                  <td>
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer">
                        Abrir evidência
                      </a>
                    ) : (
                      <span className="report-missing">Link inválido</span>
                    )}
                  </td>
                </tr>
              );
            })}
          </ReportTable>
        ) : (
          <p>
            Nenhuma fotografia ou referência foi vinculada. Registre links de evidências reais nas fichas, distinguindo antes e depois. Não foram
            criadas imagens de comprovação.
          </p>
        )}
      </section>
    </>
  );
}

/** Seções 11 e 12: conclusão e assinatura; escopo, metodologia e qualidade dos dados, com a cobertura do período. */
export function ReportClosing({ report }: { report: Report }) {
  const { analysis, notes, coverage } = report;
  const meta = notes?.notes;
  const missing = [...new Set([...coverage.tasks.missingMonths, ...coverage.tickets.missingMonths])].sort();
  const quality = [
    ['Fichas sem conferência', analysis.quality.unreviewed],
    ['Sem tempo de resposta confirmado', analysis.quality.missingTiming],
    ['Sem duração confirmada', analysis.quality.missingDuration],
    ['Resultado técnico não documentado', analysis.quality.missingResult],
    ['Sistema a classificar', analysis.totals.unclassified],
    ['Sem data programada reconhecida', analysis.quality.undated],
  ] as const;
  return (
    <>
      <section className="report-section" id="report-conclusion" aria-labelledby="report-conclusion-title">
        <h3 id="report-conclusion-title">11. Conclusão técnica e recomendações</h3>
        <p>
          <Text value={meta?.conclusion || autoConclusion(analysis)} />
        </p>
        <div className="report-signoff">
          <div>
            <small>Responsável técnico informado</small>
            <strong>{meta?.responsible || 'A informar'}</strong>
          </div>
          <div>
            <small>Revisão do relatório</small>
            <strong>{meta?.reviewedBy || 'Pendente de identificação'}</strong>
          </div>
        </div>
      </section>
      <section className="report-section report-method" aria-labelledby="report-method-title">
        <h3 id="report-method-title">12. Escopo, metodologia e qualidade dos dados</h3>
        <p>
          <strong>Objetivo:</strong> registrar a operação e permitir análise, rastreabilidade e continuidade dos serviços do cliente no período
          selecionado.
        </p>
        <p>
          <strong>Escopo informado:</strong>{' '}
          <Text
            value={
              meta?.scope ||
              'Contrato não transcrito nesta prévia. A distribuição por sistema descreve o histórico observado e não comprova todo o escopo contratado.'
            }
          />
        </p>
        <p>
          <strong>Fluxo de registro:</strong> recebimento da demanda → inspeção → diagnóstico → intervenção → testes → registro do resultado e
          continuidade. A descrição de uma solicitação não é tratada como comprovação de execução.
        </p>
        <div className="report-quality-grid">
          {quality.map(([label, value]) => (
            <div key={label}>
              <span>{label}</span>
              <strong>{value}</strong>
            </div>
          ))}
        </div>
        <p>
          Análise automática por regras e extração de respostas. Não há modelo de IA semântica conectado nesta versão. Textos copiados da ficha
          só saem na impressão e no CSV depois de conferidos; inferências e vínculos prováveis exigem conferência. Ausência de registro não equivale a ausência de pendência.
        </p>
        <p>
          Fonte: Auvo para OS e tarefas; AuvoDesk para chamados; fichas de análise preenchidas na Zartic. A situação é a registrada na última
          extração, inclusive em meses anteriores.{' '}
          {coverage.tickets.available ? 'A consulta de chamados está concluída para o período.' : 'Há competência de chamados sem consulta concluída.'}{' '}
          {coverage.tasks.available ? 'A consulta de tarefas está concluída para o período.' : 'Há competência de tarefas sem consulta concluída.'}
          {missing.length > 0 && ` Competências a conferir: ${missing.join(', ')}.`}
        </p>
        <p>
          Fuso: Recife (UTC−3). Dados sem data reconhecida ficam sinalizados e precisam ter a pertinência ao intervalo conferida. OS finalizada,
          encerramento de chamado e resultado normalizado são medidas distintas. O relatório não infere causa raiz, resolução definitiva ou
          cumprimento de SLA a partir do status da tarefa.
        </p>
      </section>
    </>
  );
}
