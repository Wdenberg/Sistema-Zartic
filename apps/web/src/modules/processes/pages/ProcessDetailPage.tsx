import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation } from 'react-router';
import { isApiError } from '../../../api/errors.ts';
import type { Me } from '../../../auth/session.ts';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../../components/States.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { canEditSector } from '../access.ts';
import { assigneesQuery, processQuery, type Assignee, type Process, type ProcessHistoryEntry } from '../api.ts';
import { StepDialog } from '../components/StepDialog.tsx';
import { assigneeLabel, completedLate, eligibleIds, isDone, processSituation, stepSituation } from '../status.ts';

const dueLabel = (iso: string | null) => (iso ? formatDateTime(iso) : 'Sem prazo definido');

/**
 * Um processo (`GET /api/processes/{id}`): etapas com a situação, o responsável, o prazo e os anexos, e o histórico.
 * "Editar etapa" abre o formulário da etapa; sem permissão de alterar o setor (RN-47), "Consultar". Processo de outra
 * organização, inexistente ou de DP sem acesso responde `404`, e a tela diz que não o encontrou.
 */
export function ProcessDetailPage({ me, id }: { me: Me; id: string }) {
  const location = useLocation();
  const process = useQuery(processQuery(id));
  const assignees = useQuery(assigneesQuery());
  const [openStep, setOpenStep] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(() =>
    (location.state as { created?: boolean } | null)?.created ? 'Processo criado com responsáveis em aberto.' : null,
  );

  const back = (
    <>
      <PageHead
        eyebrow="GESTÃO DA EMPRESA"
        title="Processos e prazos"
        subtitle="Cada etapa com seu próximo passo. Defina os responsáveis conforme começar a usar."
        actions={
          <button type="button" className="button secondary" disabled={process.isFetching} onClick={() => void process.refetch()}>
            <Icon name="refresh" size={15} /> Atualizar
          </button>
        }
      />
      <Link className="button secondary" to="/processes?tab=runs">
        ← Todos os processos
      </Link>
    </>
  );

  if (process.isPending) {
    return (
      <>
        {back}
        <LoadingState label="Carregando o processo…" />
      </>
    );
  }
  if (process.isError && !process.data) {
    if (isApiError(process.error) && process.error.status === 404) {
      return (
        <>
          {back}
          <EmptyState title="Processo não encontrado." icon="search">
            Ele pode ter sido removido, ou você não tem acesso a ele.
          </EmptyState>
        </>
      );
    }
    return (
      <>
        {back}
        <ErrorState error={process.error} onRetry={() => void process.refetch()} retrying={process.isFetching} />
      </>
    );
  }

  const run: Process = process.data;
  const editable = canEditSector(me.scopes, run.sector);
  const eligible = eligibleIds(assignees.data);
  // A situação é a do momento da leitura do processo.
  const now = process.dataUpdatedAt;
  const situation = processSituation(run.steps, eligible, now);
  const done = run.steps.filter(isDone).length;
  const step = openStep ? run.steps.find((s) => s.id === openStep) : undefined;

  return (
    <>
      {back}
      {flash && (
        <div className="notice blue" role="status">
          <Icon name="info" size={15} />
          <span>{flash}</span>
        </div>
      )}
      {process.isRefetchError && <ErrorNotice error={process.error} />}
      <section className="p-detail-head">
        <div>
          <span className="eyebrow">{run.sector}</span>
          <h2>{run.title}</h2>
          <p>{run.reference || run.templateName}</p>
        </div>
        <div>
          <span className={`chip ${situation.tone}`}>{situation.label}</span>
          <p>
            {done} de {run.steps.length} etapas concluídas
          </p>
        </div>
      </section>
      <div className="p-legend">
        <span>🟢 Em dia / concluída</span>
        <span>🟡 Atenção / a definir</span>
        <span>🔴 Prazo vencido</span>
      </div>
      <div className="p-steps">
        {run.steps.map((s, index) => {
          const state = stepSituation(s, eligible, now);
          const files = run.files.filter((f) => f.stepId === s.id).length;
          return (
            <article key={s.id} className="p-step">
              <div className={`p-step-number${isDone(s) ? ' done' : ''}`} aria-hidden="true">
                {isDone(s) ? '✓' : index + 1}
              </div>
              <div className="p-step-main">
                <div className="p-step-title">
                  <h3>{s.title}</h3>
                  <span className={`chip ${state.tone}`}>{state.label}</span>
                </div>
                <div className="p-step-info">
                  <span>
                    <b>Responsável:</b> {assigneeLabel(s.assignee, s.assigneeName, assignees.data)}
                  </span>
                  <span>
                    <b>Prazo:</b> {dueLabel(s.due)}
                  </span>
                  <span>
                    <b>Status:</b> {s.status}
                  </span>
                </div>
                <p className="p-muted">{s.guidance}</p>
                <p className="p-proof">
                  <b>Documento para concluir:</b> {s.evidence}
                </p>
                {s.reason && <p className="p-muted">Motivo / justificativa: {s.reason}</p>}
                <small>
                  {files} {files === 1 ? 'anexo' : 'anexos'} · {s.hours.toLocaleString('pt-BR')} h registradas
                  {completedLate(s) ? ' · Concluída fora do prazo original' : ''}
                </small>
              </div>
              <button
                type="button"
                className="button secondary"
                onClick={() => {
                  setFlash(null);
                  setOpenStep(s.id);
                }}
                aria-label={`${editable ? 'Editar etapa' : 'Consultar etapa'} ${s.title}`}
              >
                {editable ? 'Editar etapa' : 'Consultar'}
              </button>
            </article>
          );
        })}
      </div>
      <details className="panel p-history">
        <summary>Histórico do processo ({run.history.length})</summary>
        {[...run.history].reverse().map((entry, index) => (
          <HistoryRow key={`${entry.at}-${index}`} entry={entry} assignees={assignees.data} />
        ))}
      </details>
      {step && (
        <StepDialog
          process={run}
          step={step}
          editable={editable}
          onClose={() => setOpenStep(null)}
          onSaved={(message) => {
            setOpenStep(null);
            setFlash(message);
          }}
        />
      )}
    </>
  );
}

function HistoryRow({ entry, assignees }: { entry: ProcessHistoryEntry; assignees: Assignee[] | undefined }) {
  return (
    <div>
      <strong>{entry.action}</strong>
      <small>
        {formatDateTime(entry.at)} · {entry.actorName}
      </small>
      {entry.after && (
        <p>
          {entry.before ? `${entry.before.status} → ` : ''}
          {entry.after.status} · {assigneeLabel(entry.after.assignee, entry.after.assigneeName, assignees)} · {dueLabel(entry.after.due)}
        </p>
      )}
      {entry.reason && <p>{entry.reason}</p>}
    </div>
  );
}
