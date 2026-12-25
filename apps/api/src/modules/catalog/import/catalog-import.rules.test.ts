import { describe, expect, it } from 'vitest';
import type { SheetCell, SheetRow } from '../../../infra/spreadsheet/spreadsheet.js';
import { cellText, classifyRows, columnTitles, createSuggester, findHeader, parsePrice, summarize, type CatalogProduct, type CatalogSnapshot, type SupplierOffer } from './catalog-import.rules.js';
import type { ApplyInput } from './catalog-import.schemas.js';
import { planApply } from './catalog-import.service.js';

const sheet = (...rows: SheetCell[][]): SheetRow[] => rows.map((cells, i) => ({ line: i + 1, cells }));
const HEADER = ['Código', 'Nome', 'Preço', 'Marca', 'Modelo', 'EAN', 'Categoria'];

describe('preço (RN-112)', () => {
  it.each<[SheetCell, number]>([
    ['1.234,56', 123_456], ['R$ 1.234,56', 123_456], ['1234.56', 123_456], ['1,234.56', 123_456], ['12,5', 1250],
    ['R$\u00a01.234.567,89', 123_456_789], ['1.234', 123_400], ['1.234.567', 123_456_700], ['0,125', 13], ['0.124', 12], ['1234,567', 123_457], ['10', 1000], ['0', 0], ['12,', 1200],
    [{ number: '12.5' }, 1250], [{ number: '1.0049999999999999' }, 101], [{ number: '0.1' }, 10], [{ number: '1.2E3' }, 120_000], [{ number: '1234.5649999999998' }, 123_457], [{ number: '4.35' }, 435], [{ number: '1E-7' }, 0],
    ['9.999.999.999,99', 999_999_999_999],
  ])('%j → %i centavos', (cell, cents) => expect(parsePrice(cell)).toEqual({ cents }));

  it.each<[SheetCell, string]>([
    [null, 'empty'], ['  ', 'empty'], ['R$', 'empty'], ['-5,00', 'negative'], ['R$ -5,00', 'negative'], ['(5,00)', 'negative'], [{ number: '-1' }, 'negative'],
    ['consultar', 'unreadable'], ['12,5 un', 'unreadable'], ['1.2.3', 'unreadable'], ['1.23,4,5', 'unreadable'], ['1,234', 'ambiguous'],
    ['99999999999,00', 'too_large'], [{ number: '1E15' }, 'too_large'], [{ number: 'NaN' }, 'unreadable'],
  ])('%j → %s', (cell, problem) => expect(parsePrice(cell)).toEqual({ problem }));
});

describe('colunas (RN-111, RN-117)', () => {
  it('títulos únicos, e código numérico sem notação científica', () => {
    expect(columnTitles({ line: 1, cells: ['Preço', null, 'Preço', { number: '10' }] })).toEqual(['Preço', 'Coluna 2', 'Preço (2)', '10']);
    expect([cellText({ number: '7.891234567895E12' }), cellText({ number: '1.5' })]).toEqual(['7891234567895', '1.5']);
  });

  it('acha o cabeçalho depois do título da planilha', () => {
    expect(findHeader(sheet(['Tabela de preços', null, null], ['Cód. Fornecedor', 'DESCRIÇÃO', 'Preço (R$)'], ['1', 'x', '2']))).toMatchObject({
      index: 1,
      mapping: { supplierCode: 'Cód. Fornecedor', name: 'DESCRIÇÃO', price: 'Preço (R$)' },
    });
  });

  it('a associação preferida vale se a planilha tiver todas as colunas; senão, detecta', () => {
    const rows = sheet(['Código', 'Nome', 'Preço', 'Preço promocional']);
    const preferred = { supplierCode: 'Código', name: 'Nome', price: 'Preço promocional' };
    expect(findHeader(rows, preferred)?.mapping).toBe(preferred);
    expect(findHeader(rows, { ...preferred, price: 'Sumiu' })?.mapping.price).toBe('Preço');
  });

  it('nada reconhecido: mostra as colunas da primeira linha com três ou mais; vazia → nulo', () => {
    expect(findHeader(sheet(['x'], ['aaa', 'bbb', 'ccc']))).toMatchObject({ index: 1, columns: ['aaa', 'bbb', 'ccc'], mapping: {} });
    expect(findHeader([])).toBeNull();
  });
});

const product = (id: string, patch: Partial<CatalogProduct> = {}): CatalogProduct => ({ id, name: `Produto ${id}`, brand: null, manufacturerCode: null, ean: null, active: true, ...patch });
const offer = (id: string, productId: string, patch: Partial<SupplierOffer> = {}): SupplierOffer => ({ id, productId, supplierCode: id, priceCents: 1000, active: true, revision: 1, ...patch });
const catalog = (products: CatalogProduct[], offers: SupplierOffer[] = []): CatalogSnapshot => ({ products, offers, categories: [{ id: 'cftv', name: 'CFTV', slug: 'cftv' }] });
function classify(snapshot: CatalogSnapshot, ...rows: SheetCell[][]) {
  const all = sheet(HEADER, ...rows);
  const header = findHeader(all);
  if (!header) throw new Error('sem cabeçalho');
  return classifyRows(all, header, snapshot);
}

describe('classificação (RN-113, RN-114)', () => {
  it('reconhece por código, depois EAN, depois marca + código do fabricante', () => {
    const snapshot = catalog(
      [product('p1'), product('p2', { ean: '7891234567895' }), product('p3', { brand: 'Marca', manufacturerCode: 'M-3' }), product('p4', { ean: '12345678' })],
      [offer('A1', 'p1')],
    );
    const { rows, missing } = classify(
      snapshot,
      ['A1', 'x', '10,00', null, null, '7891234567895'],
      ['B2', 'x', '5', null, null, { number: '7.891234567895E12' }],
      ['B3', 'x', '5', 'MARCA', 'm-3'],
      ['B4', 'x', '5', 'Marca', 'M-3', '12345678'],
      ['B5', 'Coisa nova', '5', null, null, 'n/a', 'cftv'],
    );
    expect(rows.map((r) => [r.status, r.productId, r.matchedBy])).toEqual([
      ['unchanged', 'p1', 'supplierCode'],
      ['new_offer', 'p2', 'ean'],
      ['new_offer', 'p3', 'manufacturerCode'],
      ['new_offer', 'p4', 'ean'],
      ['new_product', null, null],
    ]);
    expect(rows[4]).toMatchObject({ ean: null, categoryId: 'cftv', warnings: [], line: 6 });
    expect(missing).toEqual([]);
  });

  it('preço alterado com antigo e novo; oferta desativada que volta; ausentes só as ativas', () => {
    const { rows, missing } = classify(
      catalog([product('p1'), product('p2'), product('p3'), product('p4')], [offer('A1', 'p1'), offer('A2', 'p2', { active: false }), offer('A3', 'p3'), offer('A4', 'p4', { active: false })]),
      ['A1', 'x', '12,00'],
      ['A2', 'x', '10,00'],
    );
    expect(rows).toMatchObject([{ status: 'price_changed', oldPriceCents: 1000, priceCents: 1200, reactivates: false }, { status: 'unchanged', reactivates: true }]);
    expect(missing.map((m) => m.offerId)).toEqual(['A3']);
    expect(summarize(rows, missing)).toMatchObject({ total: 2, priceChanged: 1, unchanged: 1, reactivated: 1, missingOffers: 1 });
  });

  it('linha com erro diz o motivo, e a oferta citada nela não conta como ausente', () => {
    const { rows, missing } = classify(
      catalog([product('p1'), product('p2', { ean: '12345678' })], [offer('A1', 'p1'), offer('A2', 'p2')]),
      ['A1', 'x', 'consultar'],
      ['NOVO', 'x', '5', null, null, '12345678'],
      [null, 'x', '5'],
      ['B1', null, '5'],
      ['B2', 'Um', '5', null, null, '87654321'],
      ['B2', 'Dois', '5'],
      ['B3', 'Três', '5', null, null, '87654321'],
      ['x'.repeat(81), 'x', '5'],
    );
    expect(rows.map((r) => r.error)).toEqual([
      'Preço ilegível.',
      'O fornecedor já tem oferta deste produto com o código A2. Altere o código na oferta e importe de novo.',
      'Código do fornecedor vazio.',
      'Nome vazio.',
      null,
      'Código do fornecedor repetido: já aparece na linha 6.',
      'EAN repetido: já aparece na linha 6.',
      'Código do fornecedor com mais de 80 caracteres.',
    ]);
    expect(missing).toEqual([]);
  });

  it('EAN inválido e categoria desconhecida viram aviso; caractere de controle some', () => {
    const { rows } = classify(catalog([product('p1')]), ['B1', 'Nome\u0000 com   nulo', '5', null, null, '123', 'Outra']);
    expect(rows[0]).toMatchObject({ status: 'new_product', name: 'Nome com nulo', ean: null, categoryId: null, warnings: ['EAN inválido: foi ignorado.', 'Categoria não encontrada no catálogo.'] });
  });

  it('emoji na fronteira do corte não deixa meio caractere', () => {
    const { rows } = classify(catalog([]), ['B1', `${'n'.repeat(249)}😀 fim`, '5', null, null, null, `${'c'.repeat(79)}😀 fim`]);
    expect(rows[0]).toMatchObject({ status: 'error', name: 'n'.repeat(249), category: 'c'.repeat(79), error: 'Nome com mais de 250 caracteres.' });
    expect(columnTitles({ line: 1, cells: [`${'t'.repeat(99)}😀`] })).toEqual(['t'.repeat(99)]);
  });

  it('sugere até 5 produtos ativos, do mais parecido para o menos', () => {
    const suggest = createSuggester([
      product('cabo', { name: 'Cabo UTP Cat6' }),
      product('exata', { name: 'Câmera Dome VIP-1230' }),
      product('inativa', { name: 'Câmera Dome VIP-1230 antiga', active: false }),
      ...Array.from({ length: 8 }, (_, i) => product(`c${i}`, { name: `Câmera Dome modelo ${i}` })),
    ]);
    const found = suggest('CAMERA DOME VIP 1230', null);
    expect(found).toHaveLength(5);
    expect(found[0]?.productId).toBe('exata');
    expect(found.map((f) => f.productId)).not.toContain('inativa');
    expect(suggest('Parafuso', null)).toEqual([]);
  });

  it('acha o parecido mesmo com milhares de produtos de nome quase igual', () => {
    const many = Array.from({ length: 3000 }, (_, i) => product(`p${i}`, { name: `Câmera dome infravermelho modelo ${i}` }));
    expect(createSuggester(many)('Câmera dome infravermelho mod. 2750', null)[0]?.productId).toBe('p2750');
  });
});

describe('decisões (RN-114 a RN-116)', () => {
  const snapshot = catalog([product('p1'), product('p2', { ean: '12345678' }), product('p3')], [offer('A1', 'p1')]);
  const { rows } = classify(snapshot, ['A1', 'x', '12'], ['B2', 'x', '5', null, null, '12345678'], ['B3', 'Novo', '7'], ['B4', 'x', 'erro']);
  const plan = (decisions: ApplyInput['decisions'], patch: Partial<ApplyInput> = {}) => planApply(rows, { decisions, missingOffers: 'keep', ...patch }, snapshot);
  const fieldOf = (run: () => unknown) => {
    try {
      run();
    } catch (error) {
      return (error as { details: { fields: { field: string }[] } }).details.fields[0]?.field;
    }
    return 'ok';
  };

  it('cria, vincula e ignora; linha com erro nunca é gravada', () => {
    const created = plan([{ row: 4, action: 'create' }], { defaultCategoryId: 'cftv' });
    expect(created).toMatchObject({ products: [{ name: 'Novo', categoryId: 'cftv' }], priceChanges: [{ offerId: 'A1', oldPriceCents: 1000, newPriceCents: 1200 }], errors: 1, skipped: 0 });
    expect(created.offers.map((o) => [o.productId, o.supplierCode, o.priceCents])).toEqual([['p2', 'B2', 500], [created.products[0]?.id, 'B3', 700]]);
    expect(plan([{ row: 4, action: 'link', productId: 'p3' }]).offers[1]).toMatchObject({ productId: 'p3' });
    expect(plan([{ row: 2, action: 'skip' }, { row: 3, action: 'skip' }, { row: 4, action: 'skip' }])).toMatchObject({ offers: [], priceChanges: [], skipped: 3 });
  });

  it('recusa o que não cabe, com o campo', () => {
    const create = { row: 4, action: 'create' } as const;
    expect(fieldOf(() => plan([]))).toBe('body.decisions');
    expect(fieldOf(() => plan([create]))).toBe('body.decisions.0.categoryId');
    expect(fieldOf(() => plan([{ ...create, categoryId: 'x' }]))).toBe('body.decisions.0.categoryId');
    expect(fieldOf(() => plan([create], { defaultCategoryId: 'x' }))).toBe('body.defaultCategoryId');
    expect(fieldOf(() => plan([{ row: 4, action: 'link' }]))).toBe('body.decisions.0.productId');
    expect(fieldOf(() => plan([{ row: 4, action: 'link', productId: 'x' }]))).toBe('body.decisions.0.productId');
    // Já tem oferta do fornecedor, no catálogo (p1) ou na própria planilha (p2).
    for (const productId of ['p1', 'p2']) expect(fieldOf(() => plan([{ row: 4, action: 'link', productId }]))).toBe('body.decisions.0.productId');
    expect(fieldOf(() => plan([{ row: 99, action: 'skip' }]))).toBe('body.decisions.0.row');
    expect(fieldOf(() => plan([{ row: 4, action: 'skip' }, { row: 4, action: 'skip' }]))).toBe('body.decisions.1.row');
    expect(fieldOf(() => plan([{ row: 5, action: 'create' }]))).toBe('body.decisions.0.action');
    expect(fieldOf(() => plan([{ row: 2, action: 'link', productId: 'p3' }]))).toBe('body.decisions.0.action');
  });
});
