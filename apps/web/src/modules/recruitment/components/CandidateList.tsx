import { useInfiniteQuery } from '@tanstack/react-query';
import { EmptyState, ErrorState, LoadingState, LoadMore } from '../../../components/States.tsx';
import { candidatesQuery, loadedItems, type TriageFilters } from '../api.ts';
import { distanceLabel, educationLabel, stabilityLabel } from '../labels.ts';

/**
 * Candidatos ranqueados (RF-62): a ordem, a pontuação e o grupo de distância vêm da API (RN-54); a tela só mostra.
 * "Carregar mais" traz a página seguinte, com a busca e os filtros da tela.
 */
export function CandidateList({ filters, q, onOpen }: { filters: TriageFilters; q: string; onOpen: (id: string) => void }) {
  const query = useInfiniteQuery(candidatesQuery(filters, q));
  const rows = loadedItems(query.data);

  if (query.isPending) return <LoadingState label="Carregando os candidatos…" />;
  if (query.isError && !query.data) return <ErrorState error={query.error} onRetry={() => void query.refetch()} retrying={query.isFetching} />;
  if (rows.length === 0) {
    return (
      <EmptyState title={q ? 'Nenhum candidato corresponde à busca e aos filtros.' : 'Nenhum candidato corresponde aos filtros.'}>
        <p>Distâncias ainda não medidas aparecem em “Distância pendente”.</p>
      </EmptyState>
    );
  }

  return (
    <div>
      <p className="rc-muted" aria-live="polite">
        {rows.length.toLocaleString('pt-BR')} resultado(s) carregado(s){query.hasNextPage ? ', há mais' : ''} · Classificação preliminar para revisão
      </p>
      <ol className="rc-results">
        {rows.map((c, index) => (
          <li key={c.id} className="rc-card">
            <div className="rc-rank" aria-hidden="true">
              {String(index + 1).padStart(2, '0')}
            </div>
            <div className="rc-card-body">
              <div className="rc-card-title">
                <h3>{c.name}</h3>
                <span className="rc-score" aria-label={`Pontuação ${c.score} de 100`}>
                  {c.score}
                  <small>/100</small>
                </span>
              </div>
              <p className="rc-muted">
                {c.location || 'Local não informado'}
                {c.preference ? ` · Preferência declarada: ${c.preference}` : ''}
              </p>
              <div className="rc-tags">
                <span className={c.stability === 1 ? 'good' : 'pending'}>{stabilityLabel(c.stability)}</span>
                <span>{educationLabel(c.education)}</span>
                <span className={c.distanceGroup === 0 ? 'good' : 'pending'}>{distanceLabel(c, filters.base)}</span>
                <span>{c.reviewStatus}</span>
              </div>
              {c.summary && <p>{c.summary}</p>}
            </div>
            <button type="button" className="button secondary" aria-label={`Ver análise de ${c.name}`} onClick={() => onOpen(c.id)}>
              Ver análise
            </button>
          </li>
        ))}
      </ol>
      <LoadMore hasNextPage={query.hasNextPage} isFetchingNextPage={query.isFetchingNextPage} fetchNextPage={query.fetchNextPage} error={query.isFetchNextPageError ? query.error : null} />
    </div>
  );
}
