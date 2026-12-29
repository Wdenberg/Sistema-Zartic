import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { ErrorState, LoadingState, LoadMore } from '../../../components/States.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { loadedItems, runsQuery, type Selection } from '../api.ts';

/** Histórico das importações do robô: busca só quando a pessoa abre o bloco. */
export function ImportHistory({ selections }: { selections: readonly Selection[] }) {
  const [open, setOpen] = useState(false);
  return (
    <details className="rc-history" onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary>Histórico das importações</summary>
      {open && <Runs selections={selections} />}
    </details>
  );
}

function Runs({ selections }: { selections: readonly Selection[] }) {
  const runs = useInfiniteQuery(runsQuery());
  const rows = loadedItems(runs.data);
  if (runs.isPending) return <LoadingState label="Carregando o histórico…" />;
  if (runs.isError && !runs.data) return <ErrorState error={runs.error} onRetry={() => void runs.refetch()} retrying={runs.isFetching} />;
  if (rows.length === 0) return <p>Nenhuma importação ainda.</p>;
  const titleOf = (id: string) => selections.find((s) => s.id === id)?.title ?? id;
  return (
    <>
      {rows.map((r) => (
        <p key={r.id}>
          {formatDateTime(r.at)} · {titleOf(r.selection)} · {r.added} novos · {r.existing} já existentes · {r.actor}
        </p>
      ))}
      <LoadMore hasNextPage={runs.hasNextPage} isFetchingNextPage={runs.isFetchingNextPage} fetchNextPage={runs.fetchNextPage} error={runs.isFetchNextPageError ? runs.error : null} />
    </>
  );
}
