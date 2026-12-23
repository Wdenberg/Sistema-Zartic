import { useMemo, type MouseEvent } from 'react';
import type { AnalysisTask, Report, ReportOperation } from '../api.ts';
import { dayLabel, reportDateTime, type LedgerFilters } from '../labels.ts';
import { ReportActions, ReportClosing, ReportMaintenance, ReportMaterials } from './ReportAppendix.tsx';
import { ReportManagement, ReportSystems, ReportTimes } from './ReportOverview.tsx';
import { ReportCaseSheets, ReportLedger, ReportTickets } from './ReportRecords.tsx';
import type { OpenReview } from './report-parts.tsx';

const INDEX = [
  ['report-overview', 'Resumo'],
  ['report-systems', 'Sistemas e locais'],
  ['report-register', 'Histórico'],
  ['report-cases', 'Fichas técnicas'],
  ['report-actions', 'Plano de ação'],
  ['report-conclusion', 'Conclusão'],
] as const;

/** Índice das seções: rola até a seção sem mudar o endereço (o fragmento da URL é das rotas do legado). */
function jump(event: MouseEvent<HTMLAnchorElement>, id: string) {
  event.preventDefault();
  document.getElementById(id)?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/**
 * O relatório técnico de manutenção (RF-40), na estrutura da versão Sites: capa, identificação e as 12 seções. Os
 * números, casos, sugestões e pontos de atenção vêm prontos da análise da API; a tela só os apresenta.
 */
export function ReportDocument({
  report,
  onReview,
  filters,
  onFilters,
}: {
  report: Report;
  onReview: OpenReview;
  filters: LedgerFilters;
  onFilters: (filters: LedgerFilters) => void;
}) {
  const { customer, analysis, coverage, notes } = report;
  const operations = useMemo(() => new Map<string, ReportOperation>(report.operations.map((op) => [op.id, op])), [report.operations]);
  const tasks = useMemo(() => new Map<string, AnalysisTask>(analysis.tasks.map((task) => [task.operationId, task])), [analysis.tasks]);
  const period = `${dayLabel(report.from)} a ${dayLabel(report.to)}`;
  const incomplete = !coverage.tasks.available || !coverage.tickets.available;
  const watermark = incomplete ? 'CONSULTAS INCOMPLETAS · CONFERIR COBERTURA DO PERÍODO' : 'PRÉVIA TÉCNICA PARA CONFERÊNCIA';

  return (
    <article className="report-paper report360" id="print-report" aria-label={`Relatório técnico de ${customer.name}`}>
      <header className="report-cover">
        <div>
          <div className="report-mark">
            <span className="brand-icon" aria-hidden="true">
              Z
            </span>
            ZARTIC <sup>360°</sup>
          </div>
          <div className="report-kicker">TECNOLOGIA COM INTELIGÊNCIA_</div>
        </div>
        <div className="report-date">
          <strong>{period}</strong>
          <p>Emitido em {reportDateTime(report.generatedAt)} · Recife</p>
        </div>
      </header>
      <div className="report-title">
        <div className="eyebrow">RELATÓRIO TÉCNICO DE MANUTENÇÃO</div>
        <h2>{customer.name}</h2>
        <p>Manutenções preventivas e corretivas · Controle • Segurança • Disponibilidade • Confiabilidade</p>
      </div>
      <div className="report-watermark">
        {watermark} · {analysis.totals.reviewed}/{analysis.totals.count} fichas conferidas
      </div>
      {analysis.quality.unreviewed > 0 && (
        <p className="report-screen-only report-provenance">
          No PDF e no CSV, os textos copiados das fichas ainda não conferidas saem como “A conferir na ficha”. Confira as fichas antes de enviar o
          relatório ao cliente.
        </p>
      )}
      <div className="report-identification">
        <div>
          <small>Identificação</small>
          <strong>
            ZT-{report.from.replaceAll('-', '')}-{customer.sourceId || customer.id}
          </strong>
        </div>
        <div>
          <small>Endereço</small>
          <strong>{customer.address || customer.city || 'Não informado no cadastro'}</strong>
        </div>
        <div>
          <small>Responsável técnico</small>
          <strong>{notes?.notes.responsible || 'A informar na revisão'}</strong>
        </div>
        <div>
          <small>Última consulta de tarefas</small>
          <strong>{coverage.tasks.updatedAt ? reportDateTime(coverage.tasks.updatedAt) : 'Não documentada'}</strong>
        </div>
      </div>
      <nav className="report-index report-screen-only" aria-label="Seções do relatório">
        {INDEX.map(([id, label]) => (
          <a key={id} href={`#${id}`} onClick={(event) => jump(event, id)}>
            {label}
          </a>
        ))}
      </nav>

      <ReportManagement report={report} operations={operations} onReview={onReview} />
      <ReportTimes report={report} operations={operations} tasks={tasks} />
      <ReportSystems report={report} tasks={tasks} />
      <ReportLedger report={report} operations={operations} onReview={onReview} filters={filters} onFilters={onFilters} />
      <ReportTickets report={report} operations={operations} />
      <ReportCaseSheets report={report} operations={operations} onReview={onReview} />
      <ReportMaintenance report={report} operations={operations} />
      <ReportActions report={report} operations={operations} onReview={onReview} />
      <ReportMaterials report={report} operations={operations} />
      <ReportClosing report={report} />

      <footer className="report-footer">
        <span>ZARTIC · Tecnologia com Inteligência_</span>
        <span>Prévia técnica para revisão · {period}</span>
      </footer>
    </article>
  );
}
