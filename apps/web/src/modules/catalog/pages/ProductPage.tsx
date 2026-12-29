import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router';
import { ErrorNotice } from '../../../components/ErrorNotice.tsx';
import { Icon } from '../../../components/Icon.tsx';
import { PageHead } from '../../../components/PageHead.tsx';
import { EmptyState, ErrorState, LoadingState } from '../../../components/States.tsx';
import { formatDateTime } from '../../../lib/format.ts';
import { formatBrl } from '../../../lib/money.ts';
import { isOldCost } from '../catalog.ts';
import { ConfirmDialog } from '../../projects/components/parts.tsx';
import { catalogKeys, categoriesQuery, deleteProduct, productQuery, suppliersQuery, type Offer } from '../api.ts';
import { OfferFormDialog } from '../components/OfferFormDialog.tsx';
import { ActiveChip, CatalogTable, Flash } from '../components/parts.tsx';
import { PriceHistoryDialog } from '../components/PriceHistoryDialog.tsx';
import { ProductFormDialog } from '../components/ProductFormDialog.tsx';

type Open = { kind: 'product' | 'delete' } | { kind: 'offer'; offer: Offer | null } | { kind: 'history'; offer: Offer };

/** Um produto, com as ofertas de cada fornecedor (RF-104 a RF-106). */
export function ProductPage({ canEdit }: { canEdit: boolean }) {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const from = useLocation().state as { search?: string; created?: boolean } | null;
  const product = useQuery(productQuery(id));
  const categories = useQuery(categoriesQuery());
  const suppliers = useQuery(suppliersQuery());
  const [open, setOpen] = useState<Open | null>(null);
  const [flash, setFlash] = useState<string | null>(from?.created ? 'Produto cadastrado. Agora inclua o preço de cada fornecedor.' : null);
  const show = (next: Open) => {
    setFlash(null);
    setOpen(next);
  };
  const saved = (message: string) => {
    setFlash(message);
    setOpen(null);
  };
  const back = (
    <Link className="text-link catalog-back" to={`/catalog${from?.search ?? ''}`}>
      ← Todos os produtos
    </Link>
  );

  if (product.isPending) return <LoadingState label="Carregando produto…" />;
  if (!product.data) {
    return (
      <>
        {back}
        <ErrorState error={product.error} onRetry={() => void product.refetch()} retrying={product.isFetching} />
      </>
    );
  }
  const { data } = product;
  const names = data.categoryIds.filter((c) => c !== data.primaryCategoryId).map((c) => categories.data?.find((item) => item.id === c)?.name ?? '—');
  const details: readonly (readonly [string, string | null])[] = [
    ['Categoria principal', categories.data?.find((item) => item.id === data.primaryCategoryId)?.name ?? '—'],
    ['Outras categorias', names.join(', ') || null],
    ['Marca', data.brand],
    ['Modelo', data.manufacturerCode],
    ['EAN', data.ean],
    ['Descrição', data.description],
  ];
  const inactiveSupplier = (offer: Offer) => suppliers.data?.some((s) => s.id === offer.supplierId && !s.active);

  return (
    <>
      {back}
      <PageHead
        eyebrow="CATÁLOGO"
        title={data.name}
        subtitle={data.active ? 'Dados do produto e o custo em cada fornecedor.' : 'Produto desativado: não aparece em projetos novos.'}
        actions={
          canEdit && (
            <>
              <button type="button" className="button secondary" disabled={!categories.data} onClick={() => show({ kind: 'product' })}>
                <Icon name="edit" size={15} /> Editar produto
              </button>
              <button type="button" className="button primary" disabled={!suppliers.data} onClick={() => show({ kind: 'offer', offer: null })}>
                <Icon name="plus" size={15} /> Nova oferta
              </button>
            </>
          )
        }
      />
      <Flash>{flash}</Flash>
      {product.isRefetchError && <ErrorNotice error={product.error} />}
      {(categories.error ?? suppliers.error) && <ErrorNotice error={categories.error ?? suppliers.error} />}
      <dl className="panel catalog-details">
        {details
          .filter(([, value]) => value)
          .map(([label, value]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
      </dl>
      <h2 className="catalog-heading">Ofertas por fornecedor</h2>
      {data.offers.length === 0 ? (
        <EmptyState title="Nenhum fornecedor ainda.">{canEdit ? 'Use “Nova oferta” para incluir o preço de um fornecedor.' : 'Este produto ainda não tem preço.'}</EmptyState>
      ) : (
        <CatalogTable caption="Ofertas" head={['Código', 'Fornecedor', 'Custo', 'Cotação', 'Situação', <span className="sr-only">Ações</span>]}>
          {data.offers.map((offer) => (
            <tr key={offer.id}>
              <td>{suppliers.data?.find((s) => s.id === offer.supplierId)?.code ?? '—'}</td>
              <td>
                <strong>{offer.supplierName}</strong>
                {inactiveSupplier(offer) && <small>Fornecedor desativado</small>}
              </td>
              <td>
                <strong>{formatBrl(offer.priceCents)}</strong>
              </td>
              <td>
                {offer.priceDate ? offer.priceDate.split('-').reverse().join('/') : 'Sem data'}
                <small>Gravado em {formatDateTime(offer.priceUpdatedAt)}</small>
                {isOldCost(offer) && <span className="chip yellow">Custo antigo</span>}
              </td>
              <td>
                <ActiveChip active={offer.active} feminine />
              </td>
              <td>
                <div className="catalog-actions">
                  <button type="button" className="button secondary" aria-label={`Histórico de preços de ${offer.supplierName}`} onClick={() => show({ kind: 'history', offer })}>
                    Histórico
                  </button>
                  {canEdit && (
                    <button type="button" className="button secondary" aria-label={`Editar oferta de ${offer.supplierName}`} onClick={() => show({ kind: 'offer', offer })}>
                      Editar
                    </button>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </CatalogTable>
      )}

      {open?.kind === 'product' && (
        <ProductFormDialog product={data} categories={categories.data ?? []} onDelete={() => setOpen({ kind: 'delete' })} onClose={() => setOpen(null)} onSaved={() => saved('Produto salvo.')} />
      )}
      {open?.kind === 'delete' && (
        <ConfirmDialog
          title={`Excluir o produto ${data.name}?`}
          confirmLabel="Excluir produto"
          danger
          action={() => deleteProduct(id)}
          onDone={() => {
            void navigate(`/catalog${from?.search ?? ''}`, { replace: true, state: { deleted: data.name } });
            // Este produto não existe mais: só o resto do Catálogo é relido.
            void queryClient.invalidateQueries({ queryKey: catalogKeys.all, predicate: ({ queryKey }) => !queryKey.includes(id) });
          }}
          onClose={() => setOpen(null)}
        >
          {data.offers.length > 0 && 'Os custos dele em todos os fornecedores e o histórico também serão excluídos. '}
          Não dá para desfazer. Um produto que já está em algum projeto não pode ser excluído, só desativado.
        </ConfirmDialog>
      )}
      {open?.kind === 'offer' && (
        <OfferFormDialog product={data} offer={open.offer} suppliers={suppliers.data ?? []} onClose={() => setOpen(null)} onSaved={(offer) => saved(`Oferta de ${offer.supplierName} salva.`)} />
      )}
      {open?.kind === 'history' && <PriceHistoryDialog offer={open.offer} productName={data.name} onClose={() => setOpen(null)} />}
    </>
  );
}
