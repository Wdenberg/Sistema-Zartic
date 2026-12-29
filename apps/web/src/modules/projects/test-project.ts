import type { FoundProduct, Photo, Project } from './api.ts';

/** Projetos fictícios para os testes. */
export const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
type Item = Project['groups'][number]['items'][number];

export const fakeItem = (n: number, patch: Partial<Item> = {}): Item => {
  const item = {
    id: uuid(n + 5000),
    productId: uuid(n),
    productName: `Produto ${n}`,
    productCode: null,
    brand: null,
    supplierOfferId: uuid(n + 1000),
    supplierId: uuid(9000),
    supplierName: 'Alfa Fictícia',
    supplierCode: `A-${n}`,
    quantity: 1,
    unitCostCents: patch.catalogUnitPriceCents ?? 1000,
    markupMillis: 1000,
    markupGroupName: null,
    catalogUnitPriceCents: 1000,
    unitPriceCents: 1000,
    priceOverridden: false,
    includedGold: true,
    includedPremium: false,
    sortOrder: 0,
    ...patch,
  };
  const total = item.quantity * item.unitPriceCents;
  return { ...item, totalGoldCents: item.includedGold ? total : 0, totalPremiumCents: item.includedPremium ? total : 0 };
};

export const fakeProject = (items: Item[] = [], patch: Partial<Project> = {}): Project => ({
  id: uuid(1),
  number: '2026-001',
  name: 'Condomínio Fictício',
  status: 'draft',
  archivedAt: null,
  subtotalGoldCents: items.reduce((sum, item) => sum + item.totalGoldCents, 0),
  subtotalPremiumCents: items.reduce((sum, item) => sum + item.totalPremiumCents, 0),
  revision: 1,
  createdAt: '2026-12-01T12:00:00.000Z',
  updatedAt: '2026-12-01T12:00:00.000Z',
  customer: { customerId: null, name: 'Cliente Fictício', address: null, contact: null, attention: null, email: null, apartmentsCount: null },
  notes: null,
  groups: items.length ? [{ categoryId: uuid(8001), categoryName: 'CFTV', items }] : [],
  photos: [],
  exports: [],
  ...patch,
});

/** Produto do catálogo; as ofertas vêm da mais barata para a mais cara, como na API. */
export const fakeFound = (n: number, prices: number[] = [1000], patch: Partial<FoundProduct> = {}): FoundProduct => {
  const offers = prices.map((priceCents, i) => ({ offerId: uuid(n + 1000 * (i + 1)), supplierId: uuid(9000 + i), supplierName: ['Alfa Fictícia', 'Beta Fictícia'][i] ?? `Fornecedor ${i}`, supplierCode: `F${i}-${n}`, priceCents }));
  const cheapest = [...offers].sort((a, b) => a.priceCents - b.priceCents)[0]!;
  return { productId: uuid(n), name: `Produto ${n}`, brand: null, manufacturerCode: null, categoryId: uuid(8001), categoryName: 'CFTV', cheapestOfferId: cheapest.offerId, markupMillis: 1000, markupGroupName: null, offers, ...patch };
};

export const fakePhoto = (n: number, patch: Partial<Photo> = {}): Photo => ({
  id: uuid(n + 7000),
  fileName: `foto-${n}.jpg`,
  mime: 'image/jpeg',
  sizeBytes: 1024 * 1024,
  width: 800,
  height: 600,
  includeInProposal: false,
  sortOrder: n - 1,
  createdAt: '2026-12-01T12:00:00.000Z',
  ...patch,
});
