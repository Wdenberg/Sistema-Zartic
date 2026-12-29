import { useId } from 'react';
import type { AnalysisTask, Report, ReportOperation } from '../api.ts';
import {
  LEDGER_STATUSES,
  ledgerRows,
  operationStatus,
  RESULT_COLORS,
  RESULT_LABELS,
  reportDateTime,
  SYSTEMS,
  TYPE_LABELS,
  type LedgerFilters,
  type LedgerStatus,
} from '../labels.ts';
import { Chip, OccurrenceText, ReportTable, ReviewButton, Text, Unchecked, type OpenReview } from './report-parts.tsx';

type Props = {
  report: Report;
  operations: ReadonlyMap<string, ReportOperation>;
  onReview: OpenReview;
};

/** Limite da busca do registro consolidado, que só filtra o relatório já carregado. */
const QUERY_MAX = 120;

function Status({ operation, cutoff }: { operation: ReportOperation | undefined; cutoff: string }) {
  if (!operation) return <Chip>Situação a conferir</Chip>;
  const status = operationStatus(operation, cutoff);
  return <Chip color={status.color}>{status.label}</Chip>;
}

/**
 * Seção 4: registro consolidado das OS do período. Os filtros (sistema, situação e busca) valem só dentro do
 * relatório carregado, como na versão Sites, e não mudam os indicadores; a impressão sai sem filtro.
 */
export function ReportLedger({ report, operations, onReview, filters, onFilters }: Props & { filters: LedgerFilters; onFilters: (filters: LedgerFilters) => void }) {
  const ids = { system: useId(), status: useId(), query: useId() };
  const { analysis, coverage } = report;
  const rows = ledgerRows(report, operations, filters);
  return (
    <section className="report-section report-activity" id="report-register" aria-labelledby="report-register-title">
      <h3 id="report-register-title">4. Registro consolidado de atendimentos</h3>
      <div className="report-filters report-screen-only">
        <label htmlFor={ids.system}>
          Sistema
          <select id={ids.system} value={filters.system} onChange={(event) => onFilters({ ...filters, system: event.target.value })}>
            <option value="">Todos os sistemas</option>
            {SYSTEMS.map((system) => (
              <option key={system} value={system}>
                {system}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor={ids.status}>
          Situação
          <select id={ids.status} value={filters.status} onChange={(event) => onFilters({ ...filters, status: event.target.value as LedgerStatus })}>
            {LEDGER_STATUSES.map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label htmlFor={ids.query}>
          Pesquisar
          <input
            id={ids.query}
            type="search"
            value={filters.query}
            maxLength={QUERY_MAX}
            placeholder="OS, local, equipamento ou descrição"
            onChange={(event) => onFilters({ ...filters, query: event.target.value })}
          />
        </label>
      </div>
      <p role="status">
        {rows.length} de {analysis.totals.count} OS nesta lista. A ficha completa e os indicadores abrangem todo o período selecionado.
      </p>
      <p className="report-table-hint">No celular, deslize as tabelas para ver as demais colunas.</p>
      {rows.length ? (
        <ReportTable heads={['Data programada', 'OS', 'Sistema / local', 'Tipo', 'Demanda informada', 'Responsável', 'Situação Auvo', 'Ficha']}>
          {rows.map((task) => (
            <LedgerRow key={task.operationId} task={task} report={report} operation={operations.get(task.operationId)} onReview={onReview} />
          ))}
        </ReportTable>
      ) : (
        <p>
          {coverage.tasks.available
            ? 'Nenhuma OS corresponde ao cliente, período e filtros selecionados.'
            : 'A consulta de tarefas ainda precisa ser concluída para este período.'}
        </p>
      )}
    </section>
  );
}

function LedgerRow({ task, report, operation, onReview }: { task: AnalysisTask; report: Report; operation: ReportOperation | undefined; onReview: OpenReview }) {
  const occurrences = report.analysis.occurrences.filter((o) => o.operationId === task.operationId);
  const reviewed = occurrences.filter((o) => o.method === 'reviewed');
  return (
    <tr>
      <td>{reportDateTime(operation?.scheduledAt)}</td>
      <td>
        <strong>{operation?.sourceId ?? '—'}</strong>
      </td>
      <td>
        {task.systems.join(', ')}
        <small>{occurrences[0] ? <OccurrenceText occurrence={occurrences[0]} field="location" empty="Local a confirmar" /> : 'Local a confirmar'}</small>
      </td>
      <td>{TYPE_LABELS[task.type]}</td>
      <td>
        {operation?.title}
        <small>{task.analysisOrigin}</small>
        {reviewed.map((o, index) => (
          <small key={index}>
            Diagnóstico: <Text value={o.diagnosis} /> · Execução: <Text value={o.service} /> ·{' '}
            <Chip color={RESULT_COLORS[o.result]}>{RESULT_LABELS[o.result]}</Chip>
          </small>
        ))}
        {task.pendingEvidence && (
          <small>
            Pendência: <Unchecked>{task.pendingEvidence}</Unchecked>
          </small>
        )}
        <small>{task.linkMethod}</small>
      </td>
      <td>{operation?.owner || 'Não informado'}</td>
      <td>
        <Status operation={operation} cutoff={report.analysis.cutoff} />
      </td>
      <td>
        {task.classification === 'reviewed' ? <Chip color="green">Conferida</Chip> : <Chip>A conferir</Chip>}
        <ReviewButton operationId={task.operationId} number={operation?.sourceId ?? '—'} onReview={onReview} />
      </td>
    </tr>
  );
}

/** Chamados do AuvoDesk do período (complementar): chamados e OS são registros diferentes e não se somam. */
export function ReportTickets({ report, operations }: Omit<Props, 'onReview'>) {
  const relevant = report.analysis.tickets.relevant;
  if (!relevant.length) return null;
  return (
    <section className="report-section report-activity" aria-labelledby="report-tickets-title">
      <h3 id="report-tickets-title">Chamados AuvoDesk — histórico complementar</h3>
      <p>Chamados e OS são registros diferentes e seus totais não são somados. Os horários abaixo são os campos existentes na origem.</p>
      <ReportTable heads={['Protocolo', 'Demanda', 'Abertura', 'Primeiro atendimento', 'Encerramento', 'Responsável']}>
        {relevant.map((id) => {
          const ticket = operations.get(id);
          return (
            <tr key={id}>
              <td>{ticket?.sourceId ?? '—'}</td>
              <td>{ticket?.title}</td>
              <td>{reportDateTime(ticket?.openedAt)}</td>
              <td>{reportDateTime(ticket?.firstAt)}</td>
              <td>{ticket?.stage === 'cancelled' ? 'Cancelado' : reportDateTime(ticket?.closedAt)}</td>
              <td>{ticket?.owner}</td>
            </tr>
          );
        })}
      </ReportTable>
    </section>
  );
}

const PROVENANCE = {
  reviewed: (by: string) => `Informações conferidas por ${by || 'analista'}`,
  extracted: () => 'Campos extraídos automaticamente das perguntas e respostas Auvo; conferir ambiguidades.',
  suggested: () => 'Sistema / local sugeridos pelo conteúdo disponível.',
} as const;

/** Seção 5: a ficha técnica de cada OS do período, com os horários em uso, a ficha do Auvo e as ocorrências. */
export function ReportCaseSheets({ report, operations, onReview }: Props) {
  const { analysis } = report;
  return (
    <section className="report-section report-activity" id="report-cases" aria-labelledby="report-cases-title">
      <h3 id="report-cases-title">5. Fichas técnicas por OS</h3>
      <p>Problema informado, diagnóstico, intervenção, testes e resultado são informações distintas. Campos ausentes permanecem identificados.</p>
      {analysis.tasks.length ? (
        analysis.tasks.map((task) => {
          const operation = operations.get(task.operationId);
          const saved = operation?.review ?? null;
          const detail = operation?.technicalDetail ?? null;
          const occurrences = analysis.occurrences.filter((o) => o.operationId === task.operationId);
          const anyTiming = Boolean(task.demandAt || task.firstServiceAt || task.startedAt || task.endedAt);
          return (
            <article className="report-case" key={task.operationId}>
              <div className="report-case-head">
                <h4>
                  OS {operation?.sourceId ?? '—'} · {TYPE_LABELS[task.type]}
                </h4>
                <Status operation={operation} cutoff={analysis.cutoff} />
                <ReviewButton operationId={task.operationId} number={operation?.sourceId ?? '—'} onReview={onReview} />
              </div>
              <p>
                <strong>Demanda:</strong> {operation?.title}
              </p>
              <div className="report-case-facts">
                {(
                  [
                    ['Programação', reportDateTime(operation?.scheduledAt)],
                    ['Técnico da OS', operation?.owner || 'Não informado'],
                    ['Recebimento da demanda', reportDateTime(task.demandAt)],
                    ['Primeiro atendimento', reportDateTime(task.firstServiceAt)],
                    ['Início efetivo', reportDateTime(task.startedAt)],
                    ['Término efetivo', reportDateTime(task.endedAt)],
                  ] as const
                ).map(([label, value]) => (
                  <div key={label}>
                    <small>{label}</small>
                    <strong>{value}</strong>
                  </div>
                ))}
              </div>
              {detail ? (
                <details className="review-source report-screen-only">
                  <summary>Relato e questionário originais · {reportDateTime(detail.collectedAt)}</summary>
                  <p>
                    <Text value={detail.report} />
                  </p>
                  {detail.answers.map((answer, index) => (
                    <p key={index}>
                      <strong>{answer.question}</strong>
                      <br />
                      <Text value={answer.answer} />
                    </p>
                  ))}
                </details>
              ) : (
                <p className="report-missing">Ficha completa ainda não consultada. Ausência de dados não comprova ausência de pendências.</p>
              )}
              {occurrences.map((o, index) => (
                <div className="report-occurrence" key={index}>
                  <h5>
                    {o.system} · <OccurrenceText occurrence={o} field="location" empty="Local a confirmar" /> ·{' '}
                    <OccurrenceText occurrence={o} field="equipment" empty="Equipamento não individualizado" />
                  </h5>
                  <p className="report-provenance">{PROVENANCE[o.method](saved?.review.reviewedBy ?? '')}</p>
                  <dl>
                    {(
                      [
                        ['Problema / condição encontrada', <Text value={o.problem} />],
                        ['Diagnóstico / causa identificada', <OccurrenceText occurrence={o} field="diagnosis" />],
                        ['Serviço executado', <OccurrenceText occurrence={o} field="service" />],
                        ['Testes realizados', <OccurrenceText occurrence={o} field="tests" />],
                      ] as const
                    ).map(([label, value]) => (
                      <div key={label}>
                        <dt>{label}</dt>
                        <dd>{value}</dd>
                      </div>
                    ))}
                    <div>
                      <dt>Resultado técnico</dt>
                      <dd>
                        <Chip color={RESULT_COLORS[o.result]}>{RESULT_LABELS[o.result]}</Chip>
                      </dd>
                    </div>
                  </dl>
                </div>
              ))}
              <p className="report-provenance">
                {saved?.review.reviewedBy
                  ? `Conferência: ${saved.review.reviewedBy} · ${reportDateTime(saved.updatedAt)}`
                  : 'Ficha técnica ainda não conferida.'}{' '}
                · Horários{' '}
                {task.timingVerified
                  ? 'confirmados pelo analista'
                  : anyTiming
                    ? 'extraídos dos registros Auvo, ainda não conferidos (fora das médias)'
                    : 'não disponíveis para indicadores'}
                .
              </p>
            </article>
          );
        })
      ) : (
        <p>Sem fichas nesta seleção.</p>
      )}
    </section>
  );
}
