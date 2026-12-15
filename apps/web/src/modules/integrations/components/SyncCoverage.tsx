import { useQuery } from '@tanstack/react-query';
import { useId, type ReactNode } from 'react';
import { EmptyState, ErrorState, LoadingState } from '../../../components/States.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { periodLabel } from '../../../lib/period.ts';
import { syncStatesQuery, type SyncResource, type SyncState } from '../api.ts';
import { coverageByPeriod, RESOURCE_LABELS, SYNC_ORDER, syncStateChip } from '../sync-state.ts';

/** Um recurso numa competência: o selo, quando terminou e, na falha, a mensagem gravada. */
function StateCell({ state }: { state: SyncState | undefined }) {
  if (!state) return <span className="chip blue">Não sincronizado</span>;
  const chip = syncStateChip(state);
  return (
    <>
      <span className={`chip ${chip.color}`}>{chip.label}</span>
      <small>{formatDateTime(state.finishedAt ?? state.updatedAt)}</small>
      {state.status === 'failed' && <p className="sync-error">{state.errorMessage || 'Consulta não concluída.'}</p>}
    </>
  );
}

/**
 * Conferência da sincronização em Integrações (RF-32, RN-24 e RN-25): uma linha por competência, com chamados e
 * visitas lado a lado, porque um pode ter falhado sem o outro. Recurso nunca sincronizado aparece como tal, e falha
 * não vira zero.
 */
export function SyncCoverage({ emptyHint }: { emptyHint: ReactNode }) {
  const titleId = useId();
  const states = useQuery(syncStatesQuery());
  const rows = coverageByPeriod(states.data ?? []);
  return (
    <section className="panel sync-overview" aria-labelledby={titleId}>
      <div className="panel-head">
        <div>
          <h2 id={titleId}>Conferência da sincronização</h2>
          <p>Chamados e visitas são consultados separadamente. Uma etapa com falha não conta como zero registros.</p>
        </div>
      </div>
      {states.isPending ? (
        <LoadingState label="Carregando a conferência…" />
      ) : states.isError ? (
        <ErrorState error={states.error} onRetry={() => void states.refetch()} retrying={states.isFetching} />
      ) : rows.length === 0 ? (
        <EmptyState title="Nenhuma competência sincronizada." icon="calendar">
          {emptyHint}
        </EmptyState>
      ) : (
        <div className="sync-table-wrap">
          <table className="client-table sync-table">
            <caption className="sr-only">Estado da sincronização por competência</caption>
            <thead>
              <tr>
                <th scope="col">Competência</th>
                {SYNC_ORDER.map((resource) => (
                  <th key={resource} scope="col">
                    {RESOURCE_LABELS[resource]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.period}>
                  <th scope="row">{periodLabel(row.period)}</th>
                  {SYNC_ORDER.map((resource) => (
                    <td key={resource} data-label={RESOURCE_LABELS[resource]}>
                      <StateCell state={row[resource]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

/** Estado de tarefas ou chamados (a versão Sites também registrava a carteira de clientes). */
const isOperationsState = (state: SyncState): state is SyncState & { resource: SyncResource } => state.resource !== 'customers';

/** Quantas etapas o resumo de Atendimentos mostra, como o legado. */
const SUMMARY_SIZE = 6;

/**
 * Resumo da sincronização na tela de Atendimentos: as etapas mais recentes, para quem lê a lista saber o que já veio
 * do Auvo. Sem nada sincronizado, não aparece (a lista vazia já orienta). Falha ao ler fica no aviso, sem tirar a lista.
 */
export function SyncSummary({ footer }: { footer?: ReactNode }) {
  const titleId = useId();
  const states = useQuery(syncStatesQuery());
  const latest = (states.data ?? []).filter(isOperationsState).slice(0, SUMMARY_SIZE);
  if (states.isError) return <ErrorState error={states.error} onRetry={() => void states.refetch()} retrying={states.isFetching} />;
  if (latest.length === 0) return null;
  return (
    <section className="panel sync-overview" aria-labelledby={titleId}>
      <div className="panel-head">
        <div>
          <h2 id={titleId}>Conferência da sincronização</h2>
          <p>Chamados e visitas são consultados separadamente.</p>
        </div>
        {footer}
      </div>
      {latest.map((state) => {
        const chip = syncStateChip(state);
        return (
          <div className="sync-result" key={`${state.resource}:${state.period}`}>
            <span>
              <strong>{RESOURCE_LABELS[state.resource]}</strong>
              <small>
                {periodLabel(state.period)} · {formatDateTime(state.updatedAt)}
              </small>
              {state.status === 'failed' && <p>{state.errorMessage || 'Consulta não concluída.'}</p>}
            </span>
            <span className={`chip ${chip.color}`}>{chip.label}</span>
          </div>
        );
      })}
    </section>
  );
}
