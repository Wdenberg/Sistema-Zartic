import { memo, useId } from 'react';
import { applyMarkup, formatMarkup } from '../../../lib/markup.ts';
import { formatBrl } from '../../../lib/money.ts';
import type { FoundProduct } from '../api.ts';
import { isPriceEdited, itemErrors, itemTotal, newItem, offerOf, reprice, salePrice, type DraftItem, type GridGroup } from '../draft.ts';

type RowProps = {
  /** Solto, e não a linha inteira: a linha é montada de novo a cada tecla, e o `memo` só vale com o mesmo item. */
  name: string;
  item: DraftItem | null;
  /** O produto do catálogo, na linha que ainda não é item. */
  candidate: FoundProduct | null;
  /** O item como está salvo: voltar ao fornecedor dele volta ao preço congelado (RN-125). */
  saved: DraftItem | undefined;
  /** As ofertas de hoje; `undefined` se ainda não carregaram ou se o produto saiu do catálogo. */
  product: FoundProduct | undefined;
  serverError: string | undefined;
  readOnly: boolean;
  onItem: (item: DraftItem) => void;
};

function SupplierSelect({ item, saved, product, onItem, label }: { item: DraftItem; saved: DraftItem | undefined; product: FoundProduct | undefined; onItem: (item: DraftItem) => void; label: string }) {
  const offers = product?.offers ?? [];
  const frozen = saved?.offer;
  const options = offers.map((offer) => {
    const kept = frozen?.id === offer.offerId && frozen.priceCents !== offer.priceCents;
    const price = kept ? `${formatBrl(frozen.priceCents)}, hoje ${formatBrl(offer.priceCents)}` : formatBrl(offer.priceCents);
    return { id: offer.offerId, text: `${offer.supplierName}: ${price}${offer.offerId === product?.cheapestOfferId && offers.length > 1 ? ' (mais barata)' : ''}` };
  });
  // Oferta desativada, ou ainda sem a lista de hoje: o item continua com a cópia dele.
  for (const own of [item.offer, frozen]) {
    if (own && !options.some((option) => option.id === (own.id ?? ''))) options.unshift({ id: own.id ?? '', text: `${own.supplierName}: ${formatBrl(own.priceCents)}${product ? ' (oferta desativada)' : ''}` });
  }
  return (
    <select
      aria-label={label}
      value={item.offer.id ?? ''}
      onChange={(event) => {
        const id = event.target.value;
        if (saved && (saved.offer.id ?? '') === id) return onItem({ ...item, offer: saved.offer, markup: saved.markup, defaultMarkup: saved.defaultMarkup, price: saved.price });
        const chosen = offers.find((offer) => offer.offerId === id);
        // Trocar de fornecedor é incluir de novo: sem markup enviado, a API usaria o de hoje no catálogo.
        if (chosen) onItem(reprice({ ...item, defaultMarkup: product!.markupMillis }, { offer: offerOf(chosen) }));
      }}
    >
      {options.map((option) => (
        <option key={option.id} value={option.id}>
          {option.text}
        </option>
      ))}
    </select>
  );
}

/** Uma linha. Marcar Gold ou Premium num produto de fora já o inclui naquele pacote. */
const Row = memo(function Row({ name, item, candidate, saved, product, serverError, readOnly, onItem }: RowProps) {
  const id = useId();
  const included = item?.included ?? false;
  const errors = item ? itemErrors(item) : {};
  const base = () => item ?? newItem(candidate!);
  const cheapest = candidate?.offers.find((offer) => offer.offerId === candidate.cheapestOfferId);
  const total = item && included ? itemTotal(item) : null;
  const sale = item ? salePrice(item) : null;
  const input = (key: 'quantity' | 'markup' | 'price', label: string, mode: 'numeric' | 'decimal') =>
    item && included ? (
      <>
        <input
          className={`project-${key}`}
          aria-label={`${label} de ${name}`}
          inputMode={mode}
          autoComplete="off"
          maxLength={key === 'price' ? 20 : 6}
          readOnly={readOnly}
          value={item[key]}
          aria-invalid={errors[key] ? true : undefined}
          aria-describedby={errors[key] ? `${id}-${key}` : undefined}
          onChange={(event) => onItem(key === 'markup' ? reprice(item, { markup: event.target.value }) : { ...item, [key]: event.target.value })}
        />
        {errors[key] && (
          <p className="form-error" id={`${id}-${key}`}>
            {errors[key]}
          </p>
        )}
      </>
    ) : null;
  const tier = (key: 'gold' | 'premium', label: string) => (
    <td>
      <input
        type="checkbox"
        aria-label={`${label}: ${name}`}
        checked={included && item![key]}
        disabled={readOnly}
        aria-invalid={errors.packages ? true : undefined}
        aria-describedby={errors.packages ? `${id}-packages` : undefined}
        onChange={(event) => onItem(included ? { ...item!, [key]: event.target.checked } : { ...base(), included: true, gold: false, premium: false, [key]: true })}
      />
    </td>
  );
  return (
    <tr className={included ? 'project-in' : undefined}>
      {!readOnly && (
        <td>
          <input type="checkbox" aria-label={`Incluir ${name}`} checked={included} onChange={(event) => onItem({ ...base(), included: event.target.checked })} />
        </td>
      )}
      <td>
        <strong>{name}</strong>
        <small>{[(item ?? candidate)?.brand, item ? item.code : candidate?.manufacturerCode].filter(Boolean).join(' · ')}</small>
        {errors.packages && (
          <p className="form-error" id={`${id}-packages`}>
            {errors.packages}
          </p>
        )}
        {serverError && <p className="form-error">{serverError}</p>}
      </td>
      <td>
        {item && included && !readOnly ? (
          <SupplierSelect item={item} saved={saved} product={product} onItem={onItem} label={`Fornecedor de ${name}`} />
        ) : (
          <>
            {item?.offer.supplierName ?? cheapest?.supplierName}
            {!item && candidate!.offers.length > 1 && <small>mais barata de {candidate!.offers.length} ofertas</small>}
          </>
        )}
      </td>
      <td>{input('quantity', 'Quantidade', 'numeric')}</td>
      <td>{item && included ? input('markup', 'Markup', 'decimal') : item ? item.markup : formatMarkup(candidate!.markupMillis)}</td>
      <td>
        {item && included ? input('price', 'Valor unitário', 'decimal') : formatBrl(item ? (sale ?? 0) : applyMarkup(cheapest?.priceCents ?? 0, candidate!.markupMillis))}
        {item && included && sale !== null && !errors.price && isPriceEdited(item) && <small>Calculado: {formatBrl(sale)}</small>}
      </td>
      <td className="project-total">{total === null ? '—' : formatBrl(total)}</td>
      {tier('gold', 'Gold')}
      {tier('premium', 'Premium')}
    </tr>
  );
});

/** A grade: uma tabela por categoria principal, que abre e fecha. As colunas têm a mesma largura em todas. */
export function ItemsGrid({
  groups,
  closed,
  onToggle,
  savedById,
  productsById,
  serverErrors,
  readOnly,
  onItem,
}: {
  groups: readonly GridGroup[];
  closed: ReadonlySet<string>;
  onToggle: (categoryId: string, open: boolean) => void;
  savedById: ReadonlyMap<string, DraftItem>;
  productsById: ReadonlyMap<string, FoundProduct>;
  serverErrors: ReadonlyMap<string, string>;
  readOnly: boolean;
  onItem: (item: DraftItem) => void;
}) {
  return groups.map((group) => (
    <details key={group.categoryId} className="panel project-group" open={!closed.has(group.categoryId)} onToggle={(event) => onToggle(group.categoryId, event.currentTarget.open)}>
      <summary>
        {group.categoryName} <span className="chip blue">{group.included === 1 ? '1 item' : `${group.included} itens`}</span>
      </summary>
      {!closed.has(group.categoryId) && (
        <div className="table-overflow" tabIndex={0} role="region" aria-label={`Itens de ${group.categoryName}`}>
          <table className={`client-table project-grid${readOnly ? ' fixed' : ''}`}>
            <caption className="sr-only">{group.categoryName}</caption>
            <thead>
              <tr>
                {!readOnly && <th scope="col">Incluir</th>}
                <th scope="col">Descrição</th>
                <th scope="col">Fornecedor</th>
                <th scope="col">Quantidade</th>
                <th scope="col">Markup</th>
                <th scope="col">Valor unitário</th>
                <th scope="col">Valor total</th>
                <th scope="col">Gold</th>
                <th scope="col">Premium</th>
              </tr>
            </thead>
            <tbody>
              {group.rows.map((row) => (
                <Row
                  key={row.productId}
                  name={row.name}
                  item={row.item}
                  candidate={row.product}
                  saved={savedById.get(row.productId)}
                  product={productsById.get(row.productId) ?? row.item?.product}
                  serverError={serverErrors.get(row.productId)}
                  readOnly={readOnly}
                  onItem={onItem}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}
    </details>
  ));
}
