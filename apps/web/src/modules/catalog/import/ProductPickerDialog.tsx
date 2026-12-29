import { keepPreviousData, useInfiniteQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Dialog } from '../../../components/Dialog.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { EmptyState, ErrorState, LoadingState, LoadMore } from '../../../components/States.tsx';
import { useDebouncedValue } from '../../../lib/use-debounced-value.ts';
import { productsQuery, type Product } from '../api.ts';

/** Procura no catálogo o produto de uma linha sem correspondência. Um produto só tem uma oferta por fornecedor (RN-101). */
export function ProductPickerDialog({ row, supplierId, onClose, onPick }: { row: { line: number; name: string }; supplierId: string | null; onClose: () => void; onPick: (product: Product) => void }) {
  const searchId = useId();
  const [search, setSearch] = useState('');
  const q = useDebouncedValue(search.trim());
  const products = useInfiniteQuery({ ...productsQuery({ q, categoryId: null, supplierId: null, active: null }), placeholderData: keepPreviousData });
  const list = products.data?.pages.flatMap((page) => page.items) ?? [];
  return (
    <Dialog title="Buscar produto" subtitle={`Linha ${row.line}: ${row.name}`} onClose={onClose}>
      <div className="toolbar">
        <label className="search-wrap" htmlFor={searchId}>
          <Icon name="search" size={18} />
          <span className="sr-only">Buscar no catálogo</span>
          <input id={searchId} type="search" autoFocus value={search} onChange={(event) => setSearch(event.target.value)} maxLength={120} placeholder="Nome, marca, modelo, EAN ou código…" autoComplete="off" />
        </label>
      </div>
      {products.isPending ? (
        <LoadingState label="Carregando produtos…" />
      ) : !products.data ? (
        <ErrorState error={products.error} onRetry={() => void products.refetch()} retrying={products.isFetching} />
      ) : list.length === 0 ? (
        <EmptyState title="Nenhum produto encontrado." icon="search" />
      ) : (
        <ul className="import-picker" aria-label="Produtos encontrados">
          {list.map((product) => {
            const taken = product.offers.some((offer) => offer.supplierId === supplierId);
            return (
              <li key={product.id}>
                <span>
                  <strong>{product.name}</strong>
                  <small>{[product.brand, product.manufacturerCode, taken && 'já tem oferta deste fornecedor'].filter(Boolean).join(' · ')}</small>
                </span>
                <button type="button" className="button secondary" disabled={taken} aria-label={`Vincular a ${product.name}`} onClick={() => onPick(product)}>
                  Vincular
                </button>
              </li>
            );
          })}
        </ul>
      )}
      <LoadMore hasNextPage={products.hasNextPage} isFetchingNextPage={products.isFetchingNextPage} fetchNextPage={products.fetchNextPage} error={products.isFetchNextPageError ? products.error : null} />
    </Dialog>
  );
}
