import { describe, expect, it } from 'vitest';
import { formatCnpj, moveCategory, offerSummary } from './catalog.ts';
import { fakeCategory, fakeOffer, fakeSupplier } from './test-catalog.ts';

const lista = (...orders: number[]) => orders.map((sortOrder, i) => fakeCategory({ name: String.fromCharCode(65 + i), sortOrder }));
/** Aplica as mudanças e ordena como a API (ordem, depois nome). */
const depois = (list: ReturnType<typeof lista>, changes: ReturnType<typeof moveCategory>) =>
  list
    .map((c) => ({ ...c, sortOrder: changes.find((change) => change.category.id === c.id)?.sortOrder ?? c.sortOrder }))
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name))
    .map((c) => c.name)
    .join('');

describe('moveCategory', () => {
  it('troca só as duas vizinhas', () => {
    const list = lista(1, 5, 9);
    const changes = moveCategory(list, list[2]!.id, -1);
    expect(changes).toHaveLength(2);
    expect(depois(list, changes)).toBe('ACB');
  });

  it.each([[[0, 0, 0]], [[3, 3, 4]], [[9999, 10_000, 10_000]]])('ordens repetidas ou no limite: %j', (orders) => {
    const list = lista(...orders);
    const changes = moveCategory(list, list[0]!.id, 1);
    expect(depois(list, changes)).toBe('BAC');
    expect(changes.every(({ sortOrder }) => sortOrder >= 0 && sortOrder <= 10_000)).toBe(true);
  });

  it('nas pontas não muda nada', () => {
    const list = lista(1, 2);
    expect(moveCategory(list, list[0]!.id, -1)).toEqual([]);
    expect(moveCategory(list, list[1]!.id, 1)).toEqual([]);
  });
});

it('offerSummary ignora oferta e fornecedor desativados', () => {
  const [on, off] = [fakeSupplier(), fakeSupplier({ active: false })];
  const offers = [
    fakeOffer({ supplierId: on.id, priceCents: 500 }),
    fakeOffer({ supplierId: off.id, priceCents: 100 }),
    fakeOffer({ priceCents: 200, active: false }),
    fakeOffer({ priceCents: 700 }),
  ];
  expect(offerSummary({ offers }, [on, off])).toEqual({ lowestCents: 500, suppliers: 2 });
  expect(offerSummary({ offers: [] }, [])).toEqual({ lowestCents: null, suppliers: 0 });
});

it('formatCnpj', () => {
  expect(formatCnpj('00000000000191')).toBe('00.000.000/0001-91');
  expect(formatCnpj('12ABC34501DE35')).toBe('12.ABC.345/01DE-35');
});
