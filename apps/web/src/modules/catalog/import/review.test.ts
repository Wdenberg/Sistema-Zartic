import { describe, expect, it } from 'vitest';
import { fakeRow } from '../test-catalog.ts';
import { errorsCsv, fileProblem, groupRows, keepDecisions, mappingErrors, MAX_IMPORT_BYTES, planTotals, repeatedLinks, toApplyBody, undecided, variation, withoutCategory, type Decisions } from './review.ts';

const rows = [
  fakeRow({ line: 2, status: 'new_product' }),
  fakeRow({ line: 3, status: 'new_product', categoryId: 'cat' }),
  fakeRow({ line: 4, status: 'new_product' }),
  fakeRow({ line: 5, status: 'new_offer' }),
  fakeRow({ line: 6, status: 'price_changed', reactivates: true }),
  fakeRow({ line: 7, status: 'unchanged' }),
  fakeRow({ line: 8, status: 'unchanged', reactivates: true }),
  fakeRow({ line: 9, status: 'error', error: 'Preço inválido.', priceCents: null }),
];
const groups = groupRows(rows);

it('arquivo: extensão, vazio e tamanho', () => {
  const problem = (name: string, size = 10) => fileProblem({ name, size });
  expect([problem('a.XLSX'), problem('a.csv', MAX_IMPORT_BYTES)]).toEqual([null, null]);
  expect(problem('a.xls')).toMatch('formato antigo');
  expect(problem('a.pdf')).toMatch('.xlsx ou .csv');
  expect(problem('a.csv', 0)).toMatch('vazio');
  expect(problem('a.csv', MAX_IMPORT_BYTES + 1)).toMatch('5 MB');
});

it('colunas: obrigatória faltando e repetida', () => {
  expect(mappingErrors({ supplierCode: 'A', name: 'B', price: 'C' })).toEqual({});
  expect(mappingErrors({ supplierCode: 'A', name: 'A', ean: 'A' })).toEqual({ name: 'Esta coluna já está em outro campo.', price: 'Escolha a coluna.', ean: 'Esta coluna já está em outro campo.' });
});

describe('decisões', () => {
  const decisions: Decisions = { 2: { action: 'create' }, 3: { action: 'create' }, 5: { action: 'skip' } };

  it('separa os grupos e aponta o que falta', () => {
    expect(Object.fromEntries(Object.entries(groups).map(([key, list]) => [key, list.map((r) => r.line)]))).toEqual({
      unmatched: [2, 3, 4], newOffers: [5], priceChanged: [6], reactivated: [8], errors: [9], unchanged: [7],
    });
    expect(undecided(groups, decisions).map((r) => r.line)).toEqual([4]);
    // A linha 3 tem a categoria da planilha.
    expect(withoutCategory(groups, decisions)).toBe(1);
    expect(withoutCategory(groups, { 2: { action: 'create', categoryId: 'x' } })).toBe(0);
  });

  it('corpo e totais da aplicação', () => {
    const all: Decisions = { ...decisions, 4: { action: 'link', productId: 'p', productName: 'Não vai para a API' } };
    expect(toApplyBody(rows, all, 'deactivate', 'padrao')).toEqual({
      decisions: [{ row: 2, action: 'create' }, { row: 3, action: 'create' }, { row: 4, action: 'link', productId: 'p' }, { row: 5, action: 'skip' }],
      missingOffers: 'deactivate',
      defaultCategoryId: 'padrao',
    });
    expect(planTotals(groups, all, 2, 'deactivate')).toEqual({ productsCreated: 2, offersCreated: 3, pricesChanged: 1, offersReactivated: 2, offersDeactivated: 2, unchanged: 1, skipped: 1, errors: 1 });
    expect(planTotals(groups, all, 2, 'keep').offersDeactivated).toBe(0);
  });

  it('refazer mantém só o que ainda cabe', () => {
    const next = [fakeRow({ line: 2, status: 'price_changed' }), fakeRow({ line: 3, status: 'new_product' }), fakeRow({ line: 5, status: 'unchanged' })];
    expect(keepDecisions({ ...decisions, 99: { action: 'skip' } }, { rows: next })).toEqual({ 3: { action: 'create' }, 5: { action: 'skip' } });
  });
});

it('variação do preço', () => {
  expect([variation(1000, 1125), variation(1000, 900), variation(1000, 1000), variation(0, 5), variation(null, 5)]).toEqual(['+12,5%', '-10%', '0%', '—', '—']);
});

it('CSV de erros: aspas escapadas e fórmula neutralizada', () => {
  const csv = errorsCsv([fakeRow({ line: 9, supplierCode: '=1+1', name: 'Cabo "azul"; 5 m', error: 'Preço inválido.' })]);
  expect(csv).toBe('\uFEFF"Linha";"Código";"Nome";"Motivo"\r\n"9";"\'=1+1";"Cabo ""azul""; 5 m";"Preço inválido."\r\n');
});

it('vínculo repetido: com outra linha, com oferta reconhecida e com oferta ausente; linha ignorada libera', () => {
  const link = (productId: string) => ({ action: 'link', productId, productName: productId }) as const;
  const preview = {
    rows: [...[2, 3, 4, 5].map((line) => fakeRow({ line, status: 'new_product' })), fakeRow({ line: 6, status: 'new_offer', productId: 'q' })],
    missingOffers: [{ offerId: 'o', productId: 'z', productName: 'Z', supplierCode: 'Z', priceCents: 1 }],
  };
  const decisions: Decisions = { 2: link('p'), 3: link('p'), 4: link('q'), 5: link('z') };
  expect([...repeatedLinks(preview, decisions)]).toEqual([
    [3, 'Este produto já está na linha 2.'],
    [4, 'Este produto já está na linha 6.'],
    [5, 'Este produto já tem oferta deste fornecedor.'],
  ]);
  expect([...repeatedLinks(preview, { 3: link('p'), 4: link('q'), 6: { action: 'skip' } }).keys()]).toEqual([]);
});
