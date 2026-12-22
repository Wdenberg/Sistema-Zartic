import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useId } from 'react';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { ErrorState, LoadingState, LoadMore } from '../../../components/States.tsx';
import { assessmentsQuery, loadedItems, questionnairesQuery } from '../api.ts';
import { questionnaireHref } from '../labels.ts';

/**
 * Questionários por vaga e os resultados importados (RF-64): o catálogo com o link da prova e os resultados por vaga,
 * em ordem de vaga, nota e nome, vindos da API por cursor.
 */
export function QuestionnairesPanel({ role, onRole, onOpen }: { role: string; onRole: (role: string) => void; onOpen: (id: string) => void }) {
  const selectId = useId();
  const catalog = useQuery(questionnairesQuery());
  const results = useInfiniteQuery(assessmentsQuery(role));
  const rows = loadedItems(results.data);
  const titleOf = (id: string) => catalog.data?.find((q) => q.id === id)?.title ?? id;

  return (
    <section className="rq-panel" aria-labelledby={`${selectId}-title`}>
      <div className="rq-heading">
        <div>
          <span className="eyebrow">AVALIAÇÕES POR VAGA</span>
          <h2 id={`${selectId}-title`}>Questionários e resultados</h2>
          <p>Abra a prova no computador de aplicação. Use “Importar resultados” para trazer os arquivos de todas as vagas.</p>
        </div>
        <span className="chip yellow">Prioridade: equipe técnica</span>
      </div>
      {catalog.isError ? (
        <ErrorNotice error={catalog.error} />
      ) : (
        <div className="rq-grid">
          {(catalog.data ?? []).map((q) => {
            const href = questionnaireHref(q.url);
            return (
              <article key={q.id}>
                <h3>{q.title}</h3>
                <p>
                  {q.count} questões · {q.version}
                </p>
                {href ? (
                  <a className="button secondary" href={href} target="_blank" rel="noopener noreferrer" aria-label={`Abrir questionário: ${q.title}`}>
                    Abrir questionário
                  </a>
                ) : (
                  <span className="rc-muted">Link indisponível</span>
                )}
              </article>
            );
          })}
        </div>
      )}
      <p className="rc-muted">
        Links privados para aplicação interna. Os novos modelos de auxiliar e supervisor devem ser revisados pela supervisão. Resultados apoiam a entrevista; não
        há aprovação automática.
      </p>
      <div className="field rq-role">
        <label htmlFor={selectId}>Resultados por vaga</label>
        <select id={selectId} value={role} onChange={(event) => onRole(event.target.value)}>
          <option value="">Todas as vagas</option>
          {(catalog.data ?? []).map((q) => (
            <option key={q.id} value={q.id}>
              {q.title}
            </option>
          ))}
        </select>
      </div>
      {results.isPending ? (
        <LoadingState label="Carregando os resultados…" />
      ) : results.isError && !results.data ? (
        <ErrorState error={results.error} onRetry={() => void results.refetch()} retrying={results.isFetching} />
      ) : rows.length === 0 ? (
        <p className="rc-muted">Nenhum resultado importado para esta vaga. Importe os arquivos JSON concluídos para iniciar a análise.</p>
      ) : (
        <>
          {rows.map((a) => (
            <article key={a.id} className="rq-result">
              <div>
                <strong>{a.name}</strong>
                <p>
                  {titleOf(a.role)} · {a.date.slice(0, 10)} · {a.reviewStatus}
                </p>
                <p>{a.summary}</p>
                <small>{a.scope}</small>
              </div>
              <div>
                <strong>{a.score}%</strong>
                <p>
                  {a.points}/{a.max} pontos
                </p>
                <button type="button" className="button secondary" aria-label={`Ver análise do resultado de ${a.name}`} onClick={() => onOpen(a.id)}>
                  Ver análise
                </button>
              </div>
            </article>
          ))}
          <LoadMore hasNextPage={results.hasNextPage} isFetchingNextPage={results.isFetchingNextPage} fetchNextPage={results.fetchNextPage} error={results.isFetchNextPageError ? results.error : null} />
        </>
      )}
    </section>
  );
}
