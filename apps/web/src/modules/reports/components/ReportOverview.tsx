import type { AnalysisTask, Report, ReportOperation } from '../api.ts';
import { autoConclusion, formatHours, operationNumber, pendingOperationCount, topSystems } from '../labels.ts';
import { ReportTable, ReviewButton, Stat, Text, Unchecked, type OpenReview } from './report-parts.tsx';

type Props = {
  report: Report;
  operations: ReadonlyMap<string, ReportOperation>;
  tasks: ReadonlyMap<string, AnalysisTask>;
  onReview: OpenReview;
};

/** Quantos apontamentos a seção 1 lista, como na versão Sites; o resto fica nas fichas e no plano de ação. */
const ISSUES_SHOWN = 12;

/** Seção 1: leitura gerencial do período (resumo do analista ou o automático, indicadores e pontos de atenção). */
export function ReportManagement({ report, operations, onReview }: Omit<Props, 'tasks'>) {
  const { analysis, notes } = report;
  const { totals, typeCounts, quality, issues } = analysis;
  // O detalhe da pendência é o texto da ficha, sem conferência (RN-70).
  const evidenceOf = new Map(analysis.tasks.map((task) => [task.operationId, task.pendingEvidence]));
  const concentrated = topSystems(analysis).filter((row) => row.count >= 3);
  return (
    <section className="report-section" id="report-overview" aria-labelledby="report-overview-title">
      <h3 id="report-overview-title">1. Leitura gerencial do período</h3>
      <p>
        <Text value={notes?.notes.summary || autoConclusion(analysis)} />
      </p>
      <div className="report-stats report-stats-six">
        <Stat label="OS / tarefas no período" value={totals.count} note="Registros únicos do Auvo" />
        <Stat label="Preventivas" value={typeCounts.preventive} note="Pelo tipo da OS ou revisão" />
        <Stat label="Corretivas" value={typeCounts.corrective} note="Pelo tipo da OS ou revisão" />
        <Stat label="Finalizadas no Auvo" value={totals.finished} note="Status da atividade" />
        <Stat label="OS com pendência identificada" value={pendingOperationCount(analysis)} note="Inclui sugestões; consultar evidências" color="yellow" />
        <Stat label="OS abertas / data passada" value={totals.overdue} note="Exigem confirmar execução; não é SLA" color="red" />
      </div>
      <div className="report-attention">
        <h4>O que exige atenção do analista</h4>
        {(quality.unreviewed > 0 || quality.missingResult > 0) && (
          <p>
            <strong>Conferência necessária:</strong> {quality.unreviewed} fichas sem revisão e {quality.missingResult} OS sem condição final
            documentada. Os campos ausentes estão destacados nas fichas técnicas.
          </p>
        )}
        {issues.length ? (
          <ul>
            {issues.slice(0, ISSUES_SHOWN).map((issue, index) => (
              <li key={`${issue.operationId}:${index}`} className={`attention-${issue.severity}`}>
                <strong>
                  {issue.title} · OS {operationNumber(operations, issue.operationId)}
                </strong>
                <span>{issue.detail && issue.detail === evidenceOf.get(issue.operationId) ? <Unchecked>{issue.detail}</Unchecked> : issue.detail}</span>
                <ReviewButton operationId={issue.operationId} number={operationNumber(operations, issue.operationId)} onReview={onReview} />
              </li>
            ))}
          </ul>
        ) : (
          <p>
            Não foram identificadas OS abertas com programação passada, ações vencidas ou resultados técnicos pendentes nos dados disponíveis.
            Isso não substitui a revisão das fichas.
          </p>
        )}
        {issues.length > ISSUES_SHOWN && <p>Mais {issues.length - ISSUES_SHOWN} apontamentos podem ser consultados nas fichas e no plano de ação.</p>}
        {concentrated.length > 0 && (
          <p>
            <strong>Concentração para investigar:</strong> {concentrated.map((row) => `${row.system} em ${row.count} OS`).join('; ')}. Repetição de
            sistema não comprova a mesma falha ou causa raiz; conferir local, equipamento e diagnóstico.
          </p>
        )}
      </div>
    </section>
  );
}

/** Seção 2: tempos de atendimento (RN-31: só horários conferidos) e os casos e retornos vinculados (RN-38). */
export function ReportTimes({ report, operations, tasks }: Omit<Props, 'onReview'>) {
  const { totals, timing, cases } = report.analysis;
  const number = (id: string) => operationNumber(operations, id);
  return (
    <>
      <section className="report-section" aria-labelledby="report-times-title">
        <h3 id="report-times-title">2. Tempos de atendimento e rastreabilidade</h3>
        <div className="report-stats">
          <Stat
            label="Média até o 1º atendimento"
            value={formatHours(timing.averageFirstHours)}
            note={`${timing.firstResponse.length} casos com demanda e primeiro atendimento registrado`}
          />
          <Stat
            label="Duração média da visita"
            value={formatHours(timing.averageDurationHours)}
            note={`${timing.duration.length}/${totals.count} OS com início e término confirmados`}
          />
          <Stat
            label="1º atendimento no prazo"
            value={timing.slaPercent === null ? 'Não calculável' : `${timing.slaPercent}%`}
            note={`${timing.sla.length} OS com prioridade e horários confirmados`}
          />
          <Stat label="Programadas após o corte" value={totals.future} note="Separadas dos atendimentos já previstos até o corte" />
        </div>
        <p>
          Tempo até o atendimento = recebimento da demanda → primeiro atendimento remoto ou presencial. Duração da visita = início → término
          efetivos. As médias usam horas corridas e somente horários conferidos pelo analista; horários sugeridos pela ficha do Auvo aparecem nas
          fichas, mas não entram nas médias. A abertura do AuvoDesk é usada quando o vínculo é explícito; sem vínculo, o indicador permanece
          indisponível. Data de criação ou agendamento da OS não substitui o recebimento ou a execução. O SLA usa o calendário contratual:
          emergencial 4 horas úteis; demais 48 horas corridas.
        </p>
      </section>
      <section className="report-section" aria-labelledby="report-cases-links-title">
        <h4 id="report-cases-links-title">Casos e retornos vinculados</h4>
        <p>
          Atendimentos permanecem individuais. Vínculos prováveis não comprovam um único caso e não encerram pendências. Histórico anterior
          disponível é considerado; datas programadas não substituem execução. Tempos de resolução são separados do SLA de primeiro atendimento.
        </p>
        {cases.length ? (
          <ReportTable heads={['Caso / OS', 'Vínculo e retorno', 'Intervalos entre atendimentos', 'Tempo total / situação']}>
            {cases.map((item) => {
              const evidence = item.operationIds
                .map((id) => tasks.get(id)?.pendingEvidence ?? '')
                .filter(Boolean)
                .join(' · ');
              return (
                <tr key={item.key}>
                  <td>{item.operationIds.map(number).join(' → ')}</td>
                  <td>
                    {item.operationIds.map((id) => (
                      <span key={id} className="report-line">
                        {tasks.get(id)?.linkMethod ?? ''}
                      </span>
                    ))}
                    <small>{evidence && <Unchecked>{evidence}</Unchecked>}</small>
                  </td>
                  <td>
                    {item.gaps.length
                      ? item.gaps.map((gap) => (
                          <span key={`${gap.from}:${gap.to}`} className="report-line">
                            {number(gap.from)} → {number(gap.to)}: {formatHours(gap.hours)}
                          </span>
                        ))
                      : 'Sem retorno vinculado'}
                  </td>
                  <td>
                    {item.resolved
                      ? `Resolução documentada: ${formatHours(item.totalHours)}`
                      : `Resolução não comprovada${item.openHours !== null ? ` · aberto até o corte: ${formatHours(item.openHours)}` : ''}`}
                    {!item.confirmed && <small>Correlação provável; confirmar antes de calcular resolução</small>}
                  </td>
                </tr>
              );
            })}
          </ReportTable>
        ) : (
          <p>Nenhum caso com OS vinculadas nesta seleção.</p>
        )}
      </section>
    </>
  );
}

/** Seção 3: distribuição por sistema, retornos por sistema e locais / equipamentos. */
export function ReportSystems({ report, tasks }: Pick<Props, 'report' | 'tasks'>) {
  const { analysis } = report;
  const { systems, locations, cases, totals } = analysis;
  const returnIds = new Set(cases.filter((item) => item.operationIds.length > 1).flatMap((item) => item.operationIds.slice(1)));
  const caseOf = (id: string) => cases.find((item) => item.operationIds.includes(id));
  const reason = (task: AnalysisTask) => {
    const first = caseOf(task.operationId)?.operationIds[0];
    const evidence = task.pendingEvidence || (first ? tasks.get(first)?.pendingEvidence : '');
    return evidence ? <Unchecked>{evidence}</Unchecked> : 'Motivo não documentado';
  };
  return (
    <section className="report-section" id="report-systems" aria-labelledby="report-systems-title">
      <h3 id="report-systems-title">3. Distribuição por sistema</h3>
      <p>
        Uma OS pode citar vários sistemas ou atender vários equipamentos. O total de OS únicas permanece {totals.count}; as linhas abaixo não devem
        ser somadas como chamados distintos. Classificações por texto são sugestões para revisão.
      </p>
      {systems.length ? (
        <ReportTable
          heads={['Sistema', 'OS únicas', 'Itens / menções', 'Finalizadas no Auvo', 'Abertas no Auvo', 'Itens com pendência', 'OS com classificação sugerida']}
        >
          {systems.map((row) => (
            <tr key={row.system}>
              <td>
                <strong>{row.system}</strong>
                <div className="report-mini-track" aria-hidden="true">
                  <span style={{ width: `${totals.count ? (100 * row.count) / totals.count : 0}%` }} />
                </div>
              </td>
              <td>{row.count}</td>
              <td>{row.items}</td>
              <td>{row.finished}</td>
              <td>{row.open}</td>
              <td>{row.pending}</td>
              <td>{row.suggested}</td>
            </tr>
          ))}
        </ReportTable>
      ) : (
        <p>Nenhuma atividade para distribuir nesta seleção.</p>
      )}

      <h4 className="report-subheading">Retornos por sistema</h4>
      {systems.length ? (
        <ReportTable heads={['Sistema', 'Retornos vinculados / prováveis', 'Motivo ou dependência']}>
          {systems.map((row) => {
            const returns = analysis.tasks.filter((task) => (task.parentId || returnIds.has(task.operationId)) && task.systems.includes(row.system));
            return (
              <tr key={row.system}>
                <td>{row.system}</td>
                <td>{returns.length}</td>
                <td>
                  {returns.length
                    ? returns.map((task) => (
                        <span key={task.operationId} className="report-line">
                          {reason(task)} · {task.linkMethod}
                        </span>
                      ))
                    : '—'}
                </td>
              </tr>
            );
          })}
        </ReportTable>
      ) : (
        <p>Nenhum retorno nesta seleção.</p>
      )}

      <h4 className="report-subheading">Local / equipamento</h4>
      {locations.length ? (
        <ReportTable heads={['Local / equipamento', 'OS únicas', 'Itens / menções', 'Origem']}>
          {locations.map((location) => (
            <tr key={location.label}>
              <td>{location.confirmed ? location.label : <Unchecked>{location.label}</Unchecked>}</td>
              <td>{location.operations}</td>
              <td>{location.count}</td>
              <td>{location.confirmed ? 'Ficha conferida' : 'Sugestão / localização a confirmar'}</td>
            </tr>
          ))}
        </ReportTable>
      ) : (
        <p>Local e equipamento não documentados.</p>
      )}
    </section>
  );
}
