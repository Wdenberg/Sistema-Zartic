import { keepPreviousData, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { EmptyState, ErrorState, LoadingState, LoadMore } from '../../../components/States.tsx';
import { formatBrl } from '../../../lib/money.ts';
import { useDebouncedValue } from '../../../lib/use-debounced-value.ts';
import { useSearchParam } from '../../../lib/use-search-param.ts';
import { uuidOrNull } from '../../../lib/uuid.ts';
import { categoriesQuery, listProductIds, productsQuery, suppliersQuery, type Product } from '../api.ts';
import { offerSummary } from '../catalog.ts';
import { ActiveChip, CatalogHead, CatalogTable, Flash } from '../components/parts.tsx';
import { BulkBar, PickCell, useSelection } from '../components/bulk.tsx';
import { ProductDeleteDialog } from '../components/ProductDeleteDialog.tsx';
import { ProductFormDialog } from '../components/ProductFormDialog.tsx';

const parseActive = (value: string | null): boolean | null => (value === 'true' ? true : value === 'false' ? false : null);

/**
 * RF-103: busca e filtros na API, paginação por cursor. Os filtros ficam na URL; a busca, texto livre, não (ADR-013 §2.5).
 */
export function ProductsPage({ canEdit }: { canEdit: boolean }) {
  const searchId = useId();
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParam] = useSearchParam();
  const [search, setSearch] = useState('');
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState<{ kind: 'edit' | 'delete'; product: Product } | null>(null);
  const deleted = (name: string) => `Produto ${name} excluído.`;
  const [flash, setFlash] = useState(() => {
    const name = (location.state as { deleted?: string } | null)?.deleted;
    return name ? deleted(name) : null;
  });
  const q = useDebouncedValue(search.trim());
  const filters = { q, categoryId: uuidOrNull(params.get('categoryId')), supplierId: uuidOrNull(params.get('supplierId')), active: parseActive(params.get('active')) };
  const selection = useSelection(JSON.stringify(filters));
  const products = useInfiniteQuery({ ...productsQuery(filters), placeholderData: keepPreviousData });
  const categories = useQuery(categoriesQuery());
  const suppliers = useQuery(suppliersQuery());
  const list = products.data?.pages.flatMap((page) => page.items) ?? [];
  const filtered = q !== '' || filters.categoryId !== null || filters.supplierId !== null || filters.active !== null;
  const searching = products.isPlaceholderData || search.trim() !== q;
  const categoryName = (id: string) => categories.data?.find((category) => category.id === id)?.name ?? '—';
  const lookupError = categories.error ?? suppliers.error;

  const filter = (key: 'categoryId' | 'supplierId' | 'active', label: string, all: string, options: readonly { id: string; name: string }[]) => (
    <label className="toolbar-field">
      <span>{label}</span>
      <select value={filters[key] === null ? '' : String(filters[key])} onChange={(event) => setParam(key, event.target.value)}>
        <option value="">{all}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </label>
  );

  return (
    <>
      <CatalogHead
        subtitle="Produtos e o preço de cada fornecedor, usados para montar os projetos."
        actions={
          canEdit && (
            <>
              <Link className="button secondary" to="/catalog/importar-tabela">
                Importar planilha
              </Link>
              <button type="button" className="button primary" disabled={!categories.data} onClick={() => setCreating(true)}>
                <Icon name="plus" size={15} /> Novo produto
              </button>
            </>
          )
        }
      />
      <Flash>{flash}</Flash>
      <div className="toolbar">
        <label className="search-wrap" htmlFor={searchId}>
          <Icon name="search" size={18} />
          <span className="sr-only">Buscar produtos</span>
          <input
            id={searchId}
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            maxLength={120}
            placeholder="Buscar por nome, marca, modelo, EAN ou código…"
            autoComplete="off"
          />
        </label>
        {filter('categoryId', 'Categoria', 'Todas', categories.data ?? [])}
        {filter('supplierId', 'Fornecedor', 'Todos', suppliers.data ?? [])}
        {filter('active', 'Situação', 'Todas', [
          { id: 'true', name: 'Ativos' },
          { id: 'false', name: 'Desativados' },
        ])}
      </div>
      {!products.isPending && searching && (
        <p className="search-status" role="status">
          Buscando…
        </p>
      )}
      {lookupError && (
        <ErrorState
          error={lookupError}
          retrying={categories.isFetching || suppliers.isFetching}
          onRetry={() => {
            if (categories.isError) void categories.refetch();
            if (suppliers.isError) void suppliers.refetch();
          }}
        />
      )}
      {products.isRefetchError && <ErrorNotice error={products.error} />}
      {products.isPending ? (
        <LoadingState label="Carregando produtos…" />
      ) : products.isError && !products.data ? (
        <ErrorState error={products.error} onRetry={() => void products.refetch()} retrying={products.isFetching} />
      ) : list.length === 0 ? (
        filtered ? (
          <EmptyState title="Nenhum produto encontrado." icon="search">
            Confira a busca e os filtros.
          </EmptyState>
        ) : (
          <EmptyState title="O catálogo está vazio." icon="camera">
            {canEdit ? 'Cadastre os fornecedores e depois o primeiro produto, com o preço de cada um.' : 'Ainda não há produtos cadastrados.'}
          </EmptyState>
        )
      ) : (
        <>
          {canEdit && <BulkBar kind="products" selection={selection} loadIds={() => listProductIds(filters)} busy={searching} onDone={setFlash} />}
          <CatalogTable caption="Produtos" head={[...(canEdit ? [<span className="sr-only">Marcar</span>] : []), 'Produto', 'Marca', 'Categoria principal', 'Menor preço', 'Fornecedores', 'Situação', ...(canEdit ? [<span className="sr-only">Ações</span>] : [])]}>
            {list.map((product) => {
              const summary = offerSummary(product, suppliers.data ?? []);
              return (
                <tr key={product.id}>
                  {canEdit && <PickCell selection={selection} id={product.id} name={product.name} />}
                  <td>
                    <Link className="catalog-link" to={`/catalog/produtos/${product.id}`} state={{ search: location.search }}>
                      {product.name}
                    </Link>
                    {product.manufacturerCode && <small>{product.manufacturerCode}</small>}
                  </td>
                  <td>{product.brand ?? '—'}</td>
                  <td>{categoryName(product.primaryCategoryId)}</td>
                  <td>{summary.lowestCents === null ? 'Sem preço' : formatBrl(summary.lowestCents)}</td>
                  <td>{summary.suppliers}</td>
                  <td>
                    <ActiveChip active={product.active} />
                  </td>
                  {canEdit && (
                    <td>
                      <div className="catalog-actions">
                        <button
                          type="button"
                          className="button secondary"
                          aria-label={`Editar ${product.name}`}
                          disabled={!categories.data}
                          onClick={() => {
                            setFlash(null);
                            setOpen({ kind: 'edit', product });
                          }}
                        >
                          Editar
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </CatalogTable>
          <LoadMore
            hasNextPage={products.hasNextPage}
            isFetchingNextPage={products.isFetchingNextPage}
            fetchNextPage={products.fetchNextPage}
            error={products.isFetchNextPageError ? products.error : null}
          />
        </>
      )}
      {open?.kind === 'edit' && (
        <ProductFormDialog
          product={open.product}
          categories={categories.data ?? []}
          onDelete={() => setOpen({ kind: 'delete', product: open.product })}
          onClose={() => setOpen(null)}
          onSaved={(product) => {
            setFlash(`Produto ${product.name} salvo.`);
            setOpen(null);
          }}
        />
      )}
      {open?.kind === 'delete' && (
        <ProductDeleteDialog
          product={open.product}
          onClose={() => setOpen(null)}
          onDeleted={() => {
            setFlash(deleted(open.product.name));
            selection.clear();
            setOpen(null);
          }}
        />
      )}
      {creating && (
        <ProductFormDialog
          product={null}
          categories={categories.data ?? []}
          onClose={() => setCreating(false)}
          onSaved={(product) => void navigate(`/catalog/produtos/${product.id}`, { state: { search: location.search, created: true } })}
        />
      )}
    </>
  );
}
