import { describe, expect, it } from 'vitest';
import { MAX_CENTS, MAX_TOTAL_CENTS } from '../../shared/money.js';
import { cheapest, fitsTotals, formatProjectNumber, groupByCategory, planItems, refreshPrices, subtotals, type ItemInput, type ItemValues, type OfferSource } from './projects.rules.js';

const offer = (patch: Partial<OfferSource> = {}): OfferSource => ({
  offerId: 'o1', productId: 'p1', productName: 'Câmera', productCode: 'C-1', brand: 'Marca', categoryId: 'cftv', categoryName: 'CFTV', categorySort: 1,
  supplierId: 's1', supplierName: 'Alfa', supplierCode: 'A-1', priceCents: 1000, markupMillis: 1000, markupGroupName: null, ...patch,
});
const input = (patch: Partial<ItemInput> = {}): ItemInput => ({ productId: 'p1', quantity: 2, includedGold: true, includedPremium: false, ...patch });
function plan(current: ItemValues[], inputs: ItemInput[], offers: OfferSource[]) {
  const { items, errors } = planItems(current, inputs, offers);
  expect(errors).toEqual([]);
  return items;
}
const [item] = plan([], [input()], [offer()]) as [ItemValues];

describe('número do projeto (RN-120)', () => {
  it('três dígitos, e mais quando passa de 999', () => {
    expect([formatProjectNumber(2026, 1), formatProjectNumber(2026, 999), formatProjectNumber(2027, 1000)]).toEqual(['2026-001', '2026-999', '2027-1000']);
  });
});

describe('inclusão de itens (RN-124, RN-125, RN-126)', () => {
  it('sem oferta informada, copia a mais barata; no empate, pelo nome do fornecedor', () => {
    const offers = [offer({ offerId: 'o3', supplierName: 'Beta', priceCents: 900 }), offer(), offer({ offerId: 'o2', supplierName: 'Ágil', priceCents: 900 })];
    expect(cheapest(offers)?.offerId).toBe('o2');
    expect(plan([], [input()], offers)[0]).toMatchObject({ supplierOfferId: 'o2', supplierName: 'Ágil', catalogUnitPriceCents: 900, unitPriceCents: 900 });
    expect(plan([], [input({ supplierOfferId: 'o1' })], offers)[0]).toMatchObject({ supplierOfferId: 'o1', catalogUnitPriceCents: 1000 });
  });

  it('item que continua preserva a cópia depois do reajuste, e até com a oferta desativada', () => {
    const adjusted = [offer({ priceCents: 5000, productName: 'Outro nome', categoryName: 'Outra' })];
    for (const offers of [adjusted, []]) {
      for (const supplierOfferId of [undefined, 'o1']) {
        expect(plan([item], [input({ quantity: 7, includedPremium: true, supplierOfferId })], offers)).toEqual([{ ...item, quantity: 7, includedPremium: true }]);
      }
    }
  });

  it('trocar o fornecedor é nova inclusão: nova cópia da oferta', () => {
    const other = offer({ offerId: 'o2', supplierId: 's2', supplierName: 'Beta', supplierCode: 'B-9', priceCents: 1500, productName: 'Câmera nova' });
    expect(plan([{ ...item, unitPriceCents: 800 }], [input({ supplierOfferId: 'o2' })], [other])[0]).toMatchObject({
      supplierOfferId: 'o2', supplierId: 's2', supplierCode: 'B-9', productName: 'Câmera nova', catalogUnitPriceCents: 1500, unitPriceCents: 1500,
    });
  });

  it('preço editado convive com o de catálogo; sem preço no envio, volta ao de catálogo', () => {
    const edited = plan([item], [input({ unitPriceCents: 700 })], []);
    expect(edited[0]).toMatchObject({ catalogUnitPriceCents: 1000, unitPriceCents: 700 });
    expect(plan(edited, [input()], [])[0]).toMatchObject({ unitPriceCents: 1000 });
  });

  it('produto ou oferta indisponível vira erro no campo do item', () => {
    const { errors } = planItems([], [input(), input({ productId: 'p2', supplierOfferId: 'x' }), input({ supplierOfferId: 'x' })], [offer()]);
    expect(errors.map((e) => e.field)).toEqual(['body.items.1.productId', 'body.items.2.supplierOfferId']);
  });
});

describe('markup (RN-134, RN-135)', () => {
  const geral = offer({ markupMillis: 1600, markupGroupName: 'Geral' });
  const [sold] = plan([], [input()], [geral]) as [ItemValues];

  it('item novo entra com o markup do catálogo: venda = custo × markup, com a metade para cima', () => {
    expect(sold).toMatchObject({ unitCostCents: 1000, markupMillis: 1600, markupGroupName: 'Geral', catalogUnitPriceCents: 1600, unitPriceCents: 1600 });
    // 0,05 × 1,5 = 0,075; 0,01 × 1,449 = 0,01449.
    expect(plan([], [input({ markupMillis: 1500 })], [offer({ priceCents: 5 })])[0]?.unitPriceCents).toBe(8);
    expect(plan([], [input({ markupMillis: 1449 })], [offer({ priceCents: 1 })])[0]?.unitPriceCents).toBe(1);
  });

  it('digitar outro markup recalcula a venda a partir do custo congelado; sem ele, o do item fica', () => {
    const catalog = [offer({ priceCents: 9999, markupMillis: 3000 })];
    expect(plan([sold], [input({ markupMillis: 1750 })], catalog)[0]).toMatchObject({ unitCostCents: 1000, markupMillis: 1750, catalogUnitPriceCents: 1750, unitPriceCents: 1750 });
    expect(plan([sold], [input()], catalog)).toEqual([sold]);
    expect(plan([sold], [input({ markupMillis: 1750, unitPriceCents: 1700 })], catalog)[0]).toMatchObject({ catalogUnitPriceCents: 1750, unitPriceCents: 1700 });
  });

  it('atualizar preços relê o custo e mantém o markup do item', () => {
    const { items } = refreshPrices([{ ...sold, markupMillis: 2000, catalogUnitPriceCents: 2000, unitPriceCents: 2000 }], [offer({ priceCents: 1200, markupMillis: 3000 })]);
    expect(items[0]).toMatchObject({ unitCostCents: 1200, markupMillis: 2000, catalogUnitPriceCents: 2400, unitPriceCents: 2400 });
  });

  it('venda que não cabe no banco: erro no campo, ou recusa ao atualizar preços', () => {
    const { errors } = planItems([], [input({ markupMillis: 1001 })], [offer({ priceCents: MAX_CENTS })]);
    expect(errors.map((e) => e.field)).toEqual(['body.items.0.markupMillis']);
    expect(fitsTotals(refreshPrices([sold], [offer({ priceCents: MAX_CENTS })]).items)).toBe(false);
  });
});

describe('totais (RN-123, RN-128)', () => {
  it('quantidade × preço, só nos pacotes em que o item está', () => {
    const items = [
      { quantity: 3, unitPriceCents: 1999, includedGold: true, includedPremium: false },
      { quantity: 2, unitPriceCents: 500, includedGold: false, includedPremium: true },
      { quantity: 1, unitPriceCents: 10, includedGold: true, includedPremium: true },
    ];
    expect(subtotals(items)).toEqual({ subtotalGoldCents: 6007, subtotalPremiumCents: 1010 });
    expect(subtotals([])).toEqual({ subtotalGoldCents: 0, subtotalPremiumCents: 0 });
  });

  it('recusa o que não cabe no banco', () => {
    expect(fitsTotals([{ ...item, quantity: 1, unitPriceCents: MAX_CENTS }])).toBe(true);
    expect(fitsTotals([{ ...item, quantity: 100_000, unitPriceCents: MAX_CENTS }])).toBe(false);
    expect(MAX_TOTAL_CENTS).toBeLessThan(Number.MAX_SAFE_INTEGER);
  });
});

describe('atualizar preços (RN-127)', () => {
  it('atualiza o de catálogo de todos e o usado só dos não editados', () => {
    const edited: ItemValues = { ...item, productId: 'p2', supplierOfferId: 'o2', unitPriceCents: 700 };
    const result = refreshPrices([item, edited], [offer({ priceCents: 1200, productName: 'Outro nome' }), offer({ offerId: 'o2', productId: 'p2', priceCents: 1200 })]);
    expect(result.items).toEqual([{ ...item, unitCostCents: 1200, catalogUnitPriceCents: 1200, unitPriceCents: 1200 }, { ...edited, unitCostCents: 1200, catalogUnitPriceCents: 1200 }]);
    expect(result.changed).toMatchObject([
      { productId: 'p1', oldCatalogUnitPriceCents: 1000, oldUnitPriceCents: 1000, unitPriceCents: 1200 },
      { productId: 'p2', oldUnitPriceCents: 700, unitPriceCents: 700 },
    ]);
  });

  it('oferta desativada: preço mantido e item listado; preço igual não conta como mudança', () => {
    const gone: ItemValues = { ...item, productId: 'p2', productName: 'Sem oferta', supplierOfferId: 'o9' };
    const result = refreshPrices([item, gone, { ...gone, productId: 'p3', supplierOfferId: null }], [offer()]);
    expect(result.items[1]).toBe(gone);
    expect([result.changed, result.unavailable.map((u) => u.productId)]).toEqual([[], ['p2', 'p3']]);
  });
});

describe('agrupamento pela categoria principal', () => {
  it('categorias pela ordem, itens pela posição; a mesma categoria nunca se divide', () => {
    const at = (sortOrder: number, categoryId: string, categorySort: number, categoryName = categoryId) => ({ sortOrder, categoryId, categorySort, categoryName });
    const groups = groupByCategory([at(3, 'infra', 2), at(2, 'cftv', 9, 'CFTV renomeada'), at(1, 'cftv', 1), at(0, 'infra', 2)]);
    expect(groups.map((g) => [g.categoryName, g.items.map((i) => i.sortOrder)])).toEqual([['cftv', [1, 2]], ['infra', [0, 3]]]);
  });
});
