import { useInfiniteQuery } from '@tanstack/react-query';
import { Dialog } from '../../../components/Dialog.tsx';
import { ErrorState, LoadingState, LoadMore } from '../../../components/States.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { formatBrl } from '../../../lib/money.ts';
import { historyQuery, type Offer, type PriceChange } from '../api.ts';
import { CatalogTable } from './parts.tsx';

const SOURCES: Record<PriceChange['source'], string> = { manual: 'Digitado na tela', import: 'Planilha do fornecedor' };

/** RF-106. O cadastro da oferta é a primeira linha, sem preço anterior. */
export function PriceHistoryDialog({ offer, productName, onClose }: { offer: Offer; productName: string; onClose: () => void }) {
  const history = useInfiniteQuery(historyQuery(offer.id));
  return (
    <Dialog title="Histórico de preços" subtitle={`${offer.supplierName} · ${productName}`} onClose={onClose}>
      {history.isPending ? (
        <LoadingState label="Carregando histórico…" />
      ) : history.isError && !history.data ? (
        <ErrorState error={history.error} onRetry={() => void history.refetch()} retrying={history.isFetching} />
      ) : (
        <>
          <CatalogTable caption="Histórico de preços" head={['Quando', 'Preço anterior', 'Preço novo', 'Origem', 'Quem']}>
            {history.data?.pages
              .flatMap((page) => page.items)
              .map((change) => (
                <tr key={change.id}>
                  <td>{formatDateTime(change.changedAt)}</td>
                  <td>{change.oldPriceCents === null ? 'Cadastro' : formatBrl(change.oldPriceCents)}</td>
                  <td>
                    <strong>{formatBrl(change.newPriceCents)}</strong>
                  </td>
                  <td>{SOURCES[change.source]}</td>
                  <td>{change.changedByName ?? '—'}</td>
                </tr>
              ))}
          </CatalogTable>
          <LoadMore
            hasNextPage={history.hasNextPage}
            isFetchingNextPage={history.isFetchingNextPage}
            fetchNextPage={history.fetchNextPage}
            error={history.isFetchNextPageError ? history.error : null}
          />
        </>
      )}
    </Dialog>
  );
}
