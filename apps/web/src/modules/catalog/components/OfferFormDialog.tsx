import { useId } from 'react';
import { Field } from '../../../components/Field.tsx';
import { parsePrice, toPriceInput } from '../../../lib/money.ts';
import { createOffer, getProduct, updateOffer, type Offer, type Product, type Supplier } from '../api.ts';
import { CheckField } from './parts.tsx';
import { RecordFormDialog, useRecordForm } from './RecordForm.tsx';

const draftOf = (o: Offer) => ({ supplierId: o.supplierId, supplierCode: o.supplierCode, price: toPriceInput(o.priceCents), active: o.active });
const EMPTY = { supplierId: '', supplierCode: '', price: '', active: true };

/** RF-105. O preço é texto só no campo: vai para a API em centavos. O fornecedor de uma oferta não muda. */
export function OfferFormDialog({
  product,
  offer,
  suppliers,
  onClose,
  onSaved,
}: {
  product: Product;
  offer: Offer | null;
  suppliers: readonly Supplier[];
  onClose: () => void;
  onSaved: (offer: Offer) => void;
}) {
  const id = useId();
  const form = useRecordForm({
    record: offer,
    empty: EMPTY,
    draftOf,
    parts: [['supplierCode', 'Código'], ['price', 'Preço'], ['active', 'Situação']],
    check: ({ supplierId, price }) => ({
      ...(supplierId ? {} : { supplierId: 'Escolha o fornecedor.' }),
      ...(parsePrice(price) === null ? { priceCents: 'Informe um preço como 1.234,56, com vírgula nos centavos.' } : {}),
    }),
    save: ({ supplierId, supplierCode, price, active }, opened) => {
      const body = { supplierCode, priceCents: parsePrice(price)!, active };
      return opened ? updateOffer(opened.id, { ...body, revision: opened.revision }) : createOffer(product.id, { ...body, supplierId });
    },
    reload: async (offerId) => {
      const found = (await getProduct(product.id)).offers.find((item) => item.id === offerId);
      if (!found) throw new Error('Oferta ausente no produto.');
      return found;
    },
    onSaved,
  });
  const { draft, set, errors } = form;
  // Uma oferta por fornecedor em cada produto.
  const available = suppliers.filter((s) => s.active && !product.offers.some((o) => o.supplierId === s.id));

  return (
    <RecordFormDialog form={form.state} title={offer ? 'Editar oferta' : 'Nova oferta'} subtitle={offer ? `${offer.supplierName} · ${product.name}` : product.name} submitLabel="Salvar oferta" onClose={onClose}>
      <div className="form-grid">
        {!offer && (
          <Field id={`${id}-supplier`} label="Fornecedor" error={errors.supplierId} hint="Só os ativos que ainda não têm oferta deste produto." full required>
            {(props) => (
              <select {...props} value={draft.supplierId} onChange={(event) => set({ supplierId: event.target.value })}>
                <option value="">Escolha…</option>
                {available.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        )}
        <Field id={`${id}-code`} label="Código no fornecedor" error={errors.supplierCode} hint="É por ele que a planilha do fornecedor reconhece o produto." required>
          {(props) => <input {...props} maxLength={80} autoComplete="off" value={draft.supplierCode} onChange={(event) => set({ supplierCode: event.target.value })} />}
        </Field>
        <Field id={`${id}-price`} label="Preço (R$)" error={errors.priceCents} hint="A mudança entra no histórico. Projetos existentes não mudam." required>
          {(props) => <input {...props} inputMode="decimal" maxLength={20} autoComplete="off" placeholder="1.234,56" value={draft.price} onChange={(event) => set({ price: event.target.value })} />}
        </Field>
      </div>
      {offer && <CheckField label="Ativa. Desativada, ela não aparece em projetos novos." checked={draft.active} onChange={(active) => set({ active })} />}
    </RecordFormDialog>
  );
}
