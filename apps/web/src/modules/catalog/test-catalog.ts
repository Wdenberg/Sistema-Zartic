import type { Category, ImportRow, MarkupGroup, Offer, Product, Supplier } from './api.ts';

/** Registros fictícios para os testes do Catálogo. */
let seq = 0;
const base = () => {
  seq += 1;
  return { id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`, active: true, revision: 1, createdAt: '2026-12-01T12:00:00.000Z', updatedAt: '2026-12-01T12:00:00.000Z' };
};

export const fakeSupplier = (patch: Partial<Supplier> = {}): Supplier => ({ ...base(), code: `${String(seq).padStart(3, '0')}/26`, name: `Fornecedor Fictício ${seq}`, document: null, offersCount: 0, ...patch });
export const fakeCategory = (patch: Partial<Category> = {}): Category => ({ ...base(), name: `Categoria ${seq}`, slug: `categoria-${seq}`, sortOrder: seq, quoteBlock: null, ...patch });
export const fakeMarkup = (patch: Partial<MarkupGroup> = {}): MarkupGroup => {
  const { active: _active, ...record } = base();
  return { ...record, name: `Markup ${seq}`, markupMillis: 1600, productsCount: 0, ...patch };
};
export const fakeOffer = (patch: Partial<Offer> = {}): Offer => {
  const record = base();
  return {
    ...record,
    productId: record.id,
    supplierId: record.id,
    supplierName: `Fornecedor Fictício ${seq}`,
    supplierCode: `COD-${seq}`,
    priceDate: null,
    priceCents: 1000,
    priceUpdatedAt: record.createdAt,
    ...patch,
  };
};
export const fakeProduct = (patch: Partial<Product> = {}): Product => ({
  ...base(),
  name: `Produto Fictício ${seq}`,
  description: null,
  brand: null,
  manufacturerCode: null,
  ean: null,
  primaryCategoryId: '',
  categoryIds: [],
  markupGroupId: null,
  markupMillis: null,
  offers: [],
  ...patch,
});
export const fakeRow = (patch: Partial<ImportRow> = {}): ImportRow => ({
  line: 2,
  status: 'unchanged',
  supplierCode: 'COD',
  name: 'Item Fictício',
  brand: null,
  manufacturerCode: null,
  ean: null,
  category: null,
  categoryId: null,
  priceCents: 1000,
  oldPriceCents: null,
  offerId: null,
  productId: null,
  productName: null,
  matchedBy: null,
  reactivates: false,
  suggestions: [],
  error: null,
  warnings: [],
  ...patch,
});
