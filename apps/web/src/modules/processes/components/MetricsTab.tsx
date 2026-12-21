import type { UseQueryResult } from '@tanstack/react-query';
import { ErrorState, LoadingState } from '../../../components/States.tsx';
import type { ProcessesSummary, ProcessIndicator } from '../api.ts';
import { punctuality } from '../status.ts';

/**
 * Prazos e produtividade: o resumo da API (RF-53) sobre todos os processos que a pessoa vê e os indicadores sugeridos
 * do catálogo, que ainda não são calculados.
 */
export function MetricsTab({ summary, indicators }: { summary: UseQueryResult<ProcessesSummary>; indicators: ProcessIndicator[] | undefined }) {
  return (
    <>
      <div className="p-metrics-note">Resultados acumulados dos processos iniciados. Modelos ainda não utilizados não entram nos indicadores.</div>
      {summary.isPending ? (
        <LoadingState label="Carregando os indicadores…" />
      ) : summary.isError ? (
        <ErrorState error={summary.error} onRetry={() => void summary.refetch()} retrying={summary.isFetching} />
      ) : (
        <>
          <div className="p-stats">
            {(
              [
                [summary.data.steps.completed.toLocaleString('pt-BR'), 'Etapas concluídas'],
                [punctuality(summary.data), 'Pontualidade original'],
                [summary.data.steps.late.toLocaleString('pt-BR'), 'Etapas vencidas abertas'],
                [summary.data.hours.toLocaleString('pt-BR'), 'Horas registradas'],
              ] as const
            ).map(([value, label]) => (
              <div key={label}>
                <strong>{value}</strong>
                <span>{label}</span>
              </div>
            ))}
          </div>
          <p className="p-muted">
            Pontualidade considera somente conclusões com prazo original ({summary.data.steps.completedWithOriginalDue} de {summary.data.steps.completed}). Horas
            são informadas na etapa. Leia volume junto com esforço e complexidade.
          </p>
        </>
      )}
      {indicators && (
        <section className="panel p-metric-definitions">
          <h2>Indicadores sugeridos por setor</h2>
          <p className="p-muted">
            {indicators.length} definições para aprofundarmos durante o uso. As métricas abaixo ainda não são calculadas automaticamente, além do resumo acima.
          </p>
          {indicators.map((m) => (
            <details key={`${m.sector}-${m.name}`}>
              <summary>
                <span>{m.name}</span>
                <small>
                  {m.sector} · {m.frequency}
                </small>
              </summary>
              <p>{m.definition}</p>
              <p>
                <b>Dados necessários:</b> {m.inputs}
              </p>
              <p>{m.note}</p>
            </details>
          ))}
        </section>
      )}
    </>
  );
}
