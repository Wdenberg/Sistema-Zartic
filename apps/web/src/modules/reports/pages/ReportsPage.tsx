import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { flushSync } from 'react-dom';
import { ModuleLink } from '../../../app/ModuleLink.tsx';
import { hasScope, type Me } from '../../../auth/session.ts';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../../components/States.tsx';
import { downloadBlob } from '../../../lib/download.ts';
import { FIRST_PERIOD, isPeriod, periodLabel, periodOf } from '../../../lib/period.ts';
import { useSearchParam } from '../../../lib/use-search-param.ts';
import { uuidOrNull } from '../../../lib/uuid.ts';
import { CustomerFilter } from '../../operations/components/CustomerFilter.tsx';
import { fetchTechnicalDetail, operationsKeys } from '../../operations/api.ts';
import { exportReportCsv, reportQuery, reportsKeys, type Report, type ReportOperation, type ReportPeriod } from '../api.ts';
import { NotesDialog } from '../components/NotesDialog.tsx';
import { ReportDocument } from '../components/ReportDocument.tsx';
import { ReviewDialog } from '../components/ReviewDialog.tsx';
import { NO_LEDGER_FILTERS, type LedgerFilters } from '../labels.ts';
import { periodProblem, selectionOf, type PeriodMode } from '../period.ts';

/** Progresso de "Consultar fichas completas": quantas foram, de quantas, e a falha que interrompeu. */
type Enrichment = { done: number; total: number; error: unknown; running: boolean };

const PRINT_TITLE = 'Zartic 360° · Relatório técnico';

/**
 * Relatórios técnicos (`/reports`, RF-40 a RF-43): o relatório de um cliente num mês ou intervalo, com a análise pronta
 * da API. Cliente e período ficam na URL (UUID e datas, ADR-013 §2.5), então `/reports?customerId=<uuid>` abre o
 * relatório de um cliente (o atalho da lista de Clientes). A revisão das fichas e as notas do período pedem
 * `reports:edit`; a consulta das fichas no Auvo, `records:edit` ou `reports:edit`, como na API.
 */
export function ReportsPage({ me }: { me: Me }) {
  const queryClient = useQueryClient();
  const ids = { mode: useId(), month: useId(), from: useId(), to: useId(), problem: useId() };
  const [params, setParam] = useSearchParam();
  const [now] = useState(() => new Date());
  const currentMonth = periodOf(now);
  const customerId = uuidOrNull(params.get('customerId'));
  const selection = selectionOf(params, now);
  const { from, to } = selection.period;
  const period = useMemo<ReportPeriod>(() => ({ from, to }), [from, to]);
  const problem = periodProblem(period);
  // O aviso do período recusado aparece com um cliente escolhido; as datas apontam para ele.
  const periodInvalid = customerId !== null && problem !== null ? { 'aria-invalid': true, 'aria-describedby': ids.problem } : {};
  const report = useQuery({ ...reportQuery(customerId ?? '', period), enabled: customerId !== null && problem === null });
  const [chosenName, setChosenName] = useState<{ id: string; name: string } | null>(null);
  const customerName = customerId === null ? null : chosenName?.id === customerId ? chosenName.name : (report.data?.customer.name ?? null);

  const canEdit = hasScope(me.scopes, 'reports', 'edit');
  const canFetchDetail = canEdit || hasScope(me.scopes, 'records', 'edit');
  const canSeeIntegrations = hasScope(me.scopes, 'integrations');

  // Filtros do registro consolidado: valem para o relatório aberto e voltam ao padrão ao trocar de cliente ou período.
  const reportKey = `${customerId ?? ''}:${from}:${to}`;
  const [ledger, setLedger] = useState<{ key: string; filters: LedgerFilters }>({ key: reportKey, filters: NO_LEDGER_FILTERS });
  const filters = ledger.key === reportKey ? ledger.filters : NO_LEDGER_FILTERS;
  const setFilters = (next: LedgerFilters) => setLedger({ key: reportKey, filters: next });

  const [reviewing, setReviewing] = useState<ReportOperation | null>(null);
  const [notesOpen, setNotesOpen] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [enrichment, setEnrichment] = useState<Enrichment | null>(null);

  const exportCsv = useMutation({
    mutationFn: () => exportReportCsv(customerId ?? '', period),
    onSuccess: ({ fileName, blob }) => downloadBlob(fileName, blob),
  });

  // Impressão: o relatório inteiro, sem os filtros do registro (que só valem na tela), desenhado antes de abrir a
  // impressão do navegador. O título vira o nome sugerido do PDF.
  function printReport() {
    flushSync(() => setFilters(NO_LEDGER_FILTERS));
    const title = document.title;
    document.title = PRINT_TITLE;
    window.print();
    document.title = title;
  }

  function changeMode(mode: PeriodMode) {
    if (mode === selection.mode) return;
    if (mode === 'month') {
      const month = from.slice(0, 7);
      setParam({ month: isPeriod(month) && month <= currentMonth ? month : currentMonth, from: '', to: '' });
    } else {
      setParam({ month: '', from, to });
    }
  }

  /**
   * "Consultar fichas completas e reanalisar": consulta no Auvo, uma por vez, a ficha de cada OS que o relatório cita
   * (do período e as anteriores ligadas a ele) e relê o relatório. Para na primeira falha, como na versão Sites.
   */
  async function enrich(data: Report) {
    const tasks = data.operations.filter((operation) => operation.kind === 'task').map((operation) => operation.id);
    let done = 0;
    let error: unknown = null;
    setEnrichment({ done, total: tasks.length, error, running: true });
    for (const id of tasks) {
      try {
        await fetchTechnicalDetail(id);
        done += 1;
        setEnrichment({ done, total: tasks.length, error, running: true });
      } catch (failure) {
        error = failure;
        break;
      }
    }
    setEnrichment({ done, total: tasks.length, error, running: false });
    void queryClient.invalidateQueries({ queryKey: reportsKeys.all });
    void queryClient.invalidateQueries({ queryKey: operationsKeys.all });
  }

  const data = report.data;
  const ready = data !== undefined && !data.analysis.future;
  const running = enrichment?.running ?? false;

  return (
    <>
      <PageHead
        eyebrow="RELACIONAMENTO E CONTINUIDADE TÉCNICA"
        title="Relatórios técnicos"
        subtitle="Visão gerencial, rastreabilidade das OS e ações de continuidade por cliente e período."
      />
      <div className="report-controls report360-controls">
        <CustomerFilter
          selected={customerId === null ? null : { id: customerId, name: customerName }}
          label="Buscar cliente"
          placeholder="Buscar cliente por nome, documento, cidade ou ID…"
          clearLabel="Trocar cliente"
          onSelect={(customer) => {
            setChosenName(customer ? { id: customer.id, name: customer.name } : null);
            setSaved(null);
            setEnrichment(null);
            setParam('customerId', customer?.id ?? '');
          }}
        />
        <div className="field">
          <label htmlFor={ids.mode}>Período</label>
          <select id={ids.mode} value={selection.mode} onChange={(event) => changeMode(event.target.value as PeriodMode)}>
            <option value="month">Mês</option>
            <option value="range">Intervalo de datas</option>
          </select>
        </div>
        {selection.mode === 'month' ? (
          <div className="field">
            <label htmlFor={ids.month}>Competência</label>
            <input
              id={ids.month}
              type="month"
              value={from.slice(0, 7)}
              min={FIRST_PERIOD}
              max={currentMonth}
              onChange={(event) => {
                if (isPeriod(event.target.value)) setParam('month', event.target.value);
              }}
            />
          </div>
        ) : (
          <>
            <div className="field">
              <label htmlFor={ids.from}>De</label>
              <input id={ids.from} type="date" value={from} onChange={(event) => setParam('from', event.target.value)} {...periodInvalid} />
            </div>
            <div className="field">
              <label htmlFor={ids.to}>Até</label>
              <input id={ids.to} type="date" value={to} onChange={(event) => setParam('to', event.target.value)} {...periodInvalid} />
            </div>
          </>
        )}
        {ready && (
          <div className="report-control-actions">
            {canFetchDetail && (
              <button type="button" className="button secondary" disabled={running} onClick={() => void enrich(data)}>
                <Icon name="refresh" size={15} /> Consultar fichas completas e reanalisar
              </button>
            )}
            {canEdit && (
              <button type="button" className="button secondary" onClick={() => setNotesOpen(true)}>
                <Icon name="edit" size={15} /> Revisar resumo / conclusão
              </button>
            )}
            <button type="button" className="button secondary" disabled={exportCsv.isPending} onClick={() => exportCsv.mutate()}>
              {exportCsv.isPending ? 'Exportando…' : 'Exportar dados'}
            </button>
            <button
              type="button"
              className="button primary"
              onClick={printReport}
            >
              Relatório completo / PDF
            </button>
          </div>
        )}
      </div>

      <div className="report-page-notice">
        {enrichment && <EnrichmentStatus enrichment={enrichment} />}
        {exportCsv.isError && <ErrorNotice error={exportCsv.error} />}
        {saved && (
          <div className="notice blue" role="status">
            <Icon name="circlecheck" size={16} />
            <span>{saved}</span>
          </div>
        )}
      </div>

      {customerId === null ? (
        <EmptyState title="Escolha um cliente para gerar o relatório." icon="search">
          Busque pelo nome, documento, cidade ou ID do Auvo. O relatório reúne os atendimentos sincronizados do Auvo e as fichas conferidas pela equipe.
        </EmptyState>
      ) : problem ? (
        <div className="notice" role="alert" id={ids.problem}>
          <Icon name="alert" size={17} />
          <span>{problem}</span>
        </div>
      ) : report.isPending ? (
        <LoadingState label="Gerando o relatório…" />
      ) : report.isError && !data ? (
        <ErrorState error={report.error} onRetry={() => void report.refetch()} retrying={report.isFetching} />
      ) : data && data.analysis.future ? (
        <div className="notice" role="status">
          <Icon name="info" size={17} />
          <span>O período selecionado ainda não começou.</span>
        </div>
      ) : data ? (
        <>
          <div className="report-page-notice">
            {report.isRefetchError && <ErrorNotice error={report.error} />}
            <CoverageNotice report={data} canSeeIntegrations={canSeeIntegrations} />
          </div>
          <ReportDocument
            report={data}
            onReview={canEdit ? (id) => setReviewing(data.operations.find((operation) => operation.id === id) ?? null) : null}
            filters={filters}
            onFilters={setFilters}
          />
        </>
      ) : null}

      {reviewing && data && (
        <ReviewDialog
          key={reviewing.id}
          report={data}
          period={period}
          opened={reviewing}
          canFetchDetail={canFetchDetail}
          onClose={() => setReviewing(null)}
          onSaved={(message) => {
            setReviewing(null);
            setSaved(message);
          }}
        />
      )}
      {notesOpen && data && (
        <NotesDialog
          report={data}
          onClose={() => setNotesOpen(false)}
          onSaved={(message) => {
            setNotesOpen(false);
            setSaved(message);
          }}
        />
      )}
    </>
  );
}

function EnrichmentStatus({ enrichment: { done, total, error, running } }: { enrichment: Enrichment }) {
  if (running) {
    return (
      <p className="state-loading" role="status">
        Consultando {Math.min(done + 1, total)}/{total} OS no Auvo…
      </p>
    );
  }
  if (error) {
    return (
      <ErrorNotice error={error}>
        <p>
          Consulta interrompida depois de {done} de {total} fichas; parte delas pode estar desatualizada.
        </p>
      </ErrorNotice>
    );
  }
  return (
    <div className="notice blue" role="status">
      <Icon name="circlecheck" size={16} />
      <span>
        {done} {done === 1 ? 'ficha consultada' : 'fichas consultadas'}. Análise atualizada com as informações disponíveis.
      </span>
    </div>
  );
}

/** RN-25: competência sem sincronização concluída não vira zero; o relatório avisa e leva a Integrações. */
function CoverageNotice({ report, canSeeIntegrations }: { report: Report; canSeeIntegrations: boolean }) {
  const { tasks, tickets } = report.coverage;
  if (tasks.available && tickets.available) return null;
  const missing = (months: string[]) => months.map(periodLabel).join(', ');
  return (
    <div className="notice" role="status">
      <Icon name="alert" size={17} />
      <div className="notice-stack">
        <span>
          A sincronização com o Auvo não está completa neste período, e os números podem estar incompletos.
          {!tasks.available && ` Visitas / tarefas: ${missing(tasks.missingMonths)}.`}
          {!tickets.available && ` Chamados: ${missing(tickets.missingMonths)}.`}
        </span>
        {canSeeIntegrations && (
          <ModuleLink id="integrations" className="text-link">
            Sincronizar em Integrações
          </ModuleLink>
        )}
      </div>
    </div>
  );
}

