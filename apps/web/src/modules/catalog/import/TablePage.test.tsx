// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, json, pathOf, stubModuleApi } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { TablePreview, TableRow } from '../api.ts';
import { fakeCategory, fakeMarkup, fakeSupplier } from '../test-catalog.ts';
import { columnLabel, initialDecisions, keepTableDecisions, sectionCounts, splitSection, tableProblems, tableTotals, toTableBody } from './table.ts';

/** Importação da tabela geral (RF-110, RF-111): colunas sem título, fornecedores, categorias, markup, 409. */

const cftv = fakeCategory({ name: 'CFTV' });
const alfa = fakeSupplier({ name: 'Alfa Fictícia', code: '007/26' });
const grupo = fakeMarkup({ name: 'Geral', markupMillis: 1600 });
const row = (line: number, patch: Partial<TableRow> = {}): TableRow => ({
  line, status: 'new_product', reason: null, name: `Item ${line}`, supplier: 'ALFA', costCents: 1000, date: '2026-11-03', note: null, type: null, markupKey: 'J7', ownMarkupMillis: null,
  productId: null, productName: null, oldPriceCents: null, suggestions: [], warnings: [], ...patch,
});
const preview = (patch: Partial<TablePreview> = {}): TablePreview => ({
  importId: '00000000-0000-4000-8000-00000000bbbb', expiresAt: '2026-12-29T20:00:00.000Z', fileName: 'tabela.xlsx', sheets: ['Resumo', 'Tabela'], sheet: 'Tabela', headerLine: 14,
  detectedColumns: ['Descrição', 'CUSTO', 'EMPRESAS', 'Coluna 4', 'Coluna 5'],
  columnSamples: [['Câmera'], ['10'], ['ALFA'], ['03/11/2026', '04/11/2026'], []],
  mapping: { name: 'Descrição', cost: 'CUSTO', supplier: 'EMPRESAS', date: 'Coluna 4' }, missingFields: [],
  summary: { total: 5, newProducts: 3, newOffers: 0, priceChanged: 1, unchanged: 0, olderQuotes: 0, duplicates: 0, excluded: 1, errors: 0 },
  suppliers: [
    { key: 'alfa', name: 'ALFA', rows: 3, supplierId: null, ignored: false, similar: [{ supplierId: alfa.id, key: null, name: alfa.name }] },
    { key: 'beta', name: 'BETA', rows: 1, supplierId: null, ignored: false, similar: [{ supplierId: null, key: 'beta ltda', name: 'BETA LTDA' }] },
    { key: 'beta ltda', name: 'BETA LTDA', rows: 1, supplierId: null, ignored: false, similar: [{ supplierId: null, key: 'beta', name: 'BETA' }] },
  ],
  sections: [{ line: 15, title: 'CFTV', rows: 2 }, { line: 20, title: 'FIBRA ÓPTICA', rows: 2 }], types: [{ type: 'INFRA', rows: 1 }],
  markups: [{ key: 'J7', rows: 3, markupMillis: null, examples: ['Item 16'] }, { key: 'J3', rows: 1, markupMillis: null, examples: ['Item 22'] }],
  rows: [row(16), row(17, { supplier: 'BETA' }), row(21, { supplier: 'BETA LTDA' }), row(22, { status: 'price_changed', markupKey: 'J3', oldPriceCents: 800 }), row(23, { status: 'excluded', reason: 'Sem custo.', costCents: null })],
  ...patch,
});

describe('regras da tela', () => {
  const p = preview();
  const first = initialDecisions(p, [cftv]);

  it('coluna sem título aparece pela letra e pelo conteúdo', () => {
    expect([0, 3, 4].map((i) => columnLabel(p, i))).toEqual(['A: Descrição (ex.: Câmera)', 'D: sem título (ex.: 03/11/2026 · 04/11/2026)', 'E: vazia']);
    const wide = preview({ detectedColumns: Array.from({ length: 28 }, (_, i) => `Coluna ${i + 1}`), columnSamples: Array.from({ length: 28 }, () => ['x']) });
    expect([25, 26, 27].map((i) => columnLabel(wide, i).split(':')[0])).toEqual(['Z', 'AA', 'AB']);
  });

  it('sugere a categoria que já existe e o nome das novas; só o markup com produto novo é pedido', () => {
    expect(first.sections.map((s) => [s.value, s.name])).toEqual([[cftv.id, 'Cftv'], ['new', 'Fibra óptica']]);
    expect(first.types.INFRA?.value).toBe('');
    expect(tableProblems(p, first)).toEqual(['Escolha o markup de: célula J7.']);
    expect(tableProblems(p, { ...first, markups: { J7: { value: 'own', own: '0,5' } } })).toHaveLength(1);
  });

  it('dividir e juntar trechos', () => {
    const sections = splitSection(first.sections, 17);
    expect(sectionCounts(p, sections)).toEqual([1, 1, 1]);
    const problems = (value: string) => tableProblems(p, { ...first, sections: sections.map((s) => (s.line === 17 ? { ...s, value } : s)), markups: { J7: { value: 'none', own: '' } } });
    expect(problems('new')).toEqual(['Escreva o nome da categoria do trecho da linha 17.']);
    expect(problems('previous')).toEqual([]);
  });

  it('corpo do envio: nomes iguais, círculo de "é o mesmo que", grupo, número e exceções', () => {
    const same = { ...first, suppliers: { alfa: `link:${alfa.id}`, beta: 'same:beta ltda', 'beta ltda': 'create' }, markups: { J7: { value: 'own', own: '1,65' } }, rows: { 21: 'skip' } };
    expect(toTableBody(p, same)).toEqual({
      suppliers: [{ key: 'alfa', action: 'link', supplierId: alfa.id }, { key: 'beta', action: 'create', name: 'BETA LTDA' }, { key: 'beta ltda', action: 'create' }],
      sections: [{ line: 15, category: { categoryId: cftv.id } }, { line: 20, category: { name: 'Fibra óptica' } }],
      types: [],
      markups: [{ key: 'J7', markupMillis: 1650 }],
      rows: [{ line: 21, action: 'skip' }],
    });
    expect(tableTotals(p, same)).toEqual({ suppliers: 1, products: 2, costs: 2, changed: 1 });
    const circle = toTableBody(p, { ...same, suppliers: { alfa: 'skip', beta: 'same:beta ltda', 'beta ltda': 'same:beta' } }).suppliers;
    expect(circle).toEqual([{ key: 'alfa', action: 'skip' }, { key: 'beta', action: 'create' }, { key: 'beta ltda', action: 'create', name: 'BETA' }]);
  });

  it('conferência refeita: escolhas ficam, menos o vínculo de linha que deixou de ser produto novo', () => {
    const old = { ...first, suppliers: { ...first.suppliers, alfa: 'skip' }, rows: { 16: 'produto', 17: 'produto', 21: 'skip' } };
    const kept = keepTableDecisions(old, preview({ rows: [row(16), row(17, { status: 'new_offer' }), row(21)] }), [cftv]);
    expect([kept.suppliers.alfa, kept.rows]).toEqual(['skip', { 16: 'produto', 21: 'skip' }]);
  });
});

describe('tela', () => {
  beforeAll(installDialogPolyfill);
  beforeEach(() => setBrowserPath('/login'));
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });
  afterAll(() => setBrowserPath('/'));
  const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const pick = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  const heading = async (name: string) => {
    const found = await screen.findByRole('heading', { name, level: 2 });
    await waitFor(() => expect(document.activeElement).toBe(found));
  };

  it('do arquivo ao resultado, com 409 e as escolhas mantidas', async () => {
    const applies = [() => apiError(409, 'CONFLICT', 'O catálogo mudou depois da conferência. Envie a planilha de novo.'), () => json(200, { suppliersCreated: 2, categoriesCreated: 1, productsCreated: 3, offersCreated: 3, pricesChanged: 1, unchanged: 0, skipped: 1, errors: 0 })];
    const sent = stubModuleApi(['catalog:edit', 'catalog:view'], (_request, url) => {
      if (url.pathname === '/api/catalog/suppliers') return json(200, { items: [alfa], nextCursor: null });
      if (url.pathname === '/api/catalog/categories') return json(200, { items: [cftv] });
      if (url.pathname === '/api/catalog/markup-groups') return json(200, { items: [grupo] });
      if (url.pathname.endsWith('/price-table-imports')) return json(200, preview());
      if (url.pathname.endsWith('/apply')) return applies.shift()?.();
      return undefined;
    });
    renderAt('/catalog/importar-tabela', <AppRoutes />);
    fireEvent.change(await screen.findByLabelText('Tabela de preços', {}, { timeout: 5000 }), { target: { files: [new File(['x'], 'tabela.xlsx')] } });
    click('Continuar');
    await heading('Colunas');
    const date = screen.getByLabelText<HTMLSelectElement>('Data da cotação');
    expect(date.selectedOptions[0]?.textContent).toBe('D: sem título (ex.: 03/11/2026 · 04/11/2026)');
    expect(screen.queryByText(/Coluna \d/)).toBeNull();
    click('Continuar');
    await heading('Fornecedores');
    pick('O que fazer com o fornecedor ALFA', `link:${alfa.id}`);
    expect(screen.getByRole('option', { name: 'É o mesmo que 007/26 · Alfa Fictícia' })).toBeTruthy();
    click('Continuar');
    await heading('Categorias e markup');
    expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continuar' }).disabled).toBe(true);
    pick('Markup: célula J7', grupo.id);
    click('Continuar');
    await heading('Conferência');
    pick('O que fazer com a linha 17, Item 17', 'skip');
    click('Continuar');
    await heading('Confirmação');
    click('Confirmar importação');
    fireEvent.click(await screen.findByRole('button', { name: 'Refazer a conferência' }));
    expect(await screen.findByText(/Suas escolhas foram mantidas/)).toBeTruthy();
    click('Continuar');
    await heading('Conferência');
    click('Continuar');
    await heading('Confirmação');
    click('Confirmar importação');
    await heading('Importação concluída');
    const bodies = await Promise.all(sent.filter((r) => pathOf(r).endsWith('/apply')).map((r) => r.json()));
    expect(bodies).toHaveLength(2);
    expect(bodies[1]).toEqual(bodies[0]);
    expect(bodies[1]).toMatchObject({ suppliers: [{ key: 'alfa', action: 'link', supplierId: alfa.id }, { action: 'create' }, { action: 'create' }], markups: [{ key: 'J7', markupGroupId: grupo.id }], rows: [{ line: 17, action: 'skip' }] });
  });

  it('quem só consulta não abre a importação', async () => {
    stubModuleApi(['catalog:view'], () => json(200, { items: [], nextCursor: null }));
    renderAt('/catalog/importar-tabela', <AppRoutes />);
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByLabelText('Tabela de preços')).toBeNull();
  });
});
