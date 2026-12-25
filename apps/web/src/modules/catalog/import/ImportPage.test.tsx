// @vitest-environment jsdom
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../../app/App.tsx';
import { apiError, callsOf, json, stubModuleApi, validationError } from '../../../test/api-stub.ts';
import { installDialogPolyfill } from '../../../test/dialog.ts';
import { renderAt, setBrowserPath } from '../../../test/render.tsx';
import type { ImportPreview, ImportRow } from '../api.ts';
import { fakeCategory, fakeOffer, fakeProduct, fakeRow, fakeSupplier } from '../test-catalog.ts';

/** Importação de planilha (F10): os quatro passos, as decisões, o 409 com nova conferência e a lista longa. */

beforeAll(installDialogPolyfill);
beforeEach(() => setBrowserPath('/login'));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
afterAll(() => setBrowserPath('/'));

const EDIT = ['catalog:edit', 'catalog:view'];
const cftv = fakeCategory({ name: 'CFTV' });
const alfa = fakeSupplier({ name: 'Alfa Fictícia' });
const parecido = fakeProduct({ name: 'Câmera Parecida' });
const buscado = fakeProduct({ name: 'Câmera Buscada' });
const ocupado = fakeProduct({ name: 'Câmera Ocupada', offers: [fakeOffer({ supplierId: alfa.id })] });

const ROWS = [
  fakeRow({ line: 2, status: 'new_product', name: 'Item A', suggestions: [{ productId: parecido.id, name: parecido.name, brand: null }] }),
  fakeRow({ line: 3, status: 'new_product', name: 'Item B' }),
  fakeRow({ line: 4, status: 'price_changed', name: 'Item C', oldPriceCents: 800, priceCents: 1000 }),
  fakeRow({ line: 5, status: 'error', name: 'Item D', priceCents: null, error: 'Preço inválido.' }),
];
const preview = (rows: ImportRow[] = ROWS, patch: Partial<ImportPreview> = {}): ImportPreview => ({
  importId: '00000000-0000-4000-8000-00000000aaaa',
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
  fileName: 'precos.csv',
  headerLine: 1,
  detectedColumns: ['Cod', 'Desc', 'Valor'],
  mapping: { supplierCode: 'Cod', name: 'Desc', price: 'Valor' },
  missingFields: [],
  summary: { total: rows.length, newOffers: 0, newProducts: 0, priceChanged: 0, unchanged: 0, errors: 0, reactivated: 0, missingOffers: 0 },
  rows,
  missingOffers: [],
  ...patch,
});
const RESULT = { productsCreated: 1, offersCreated: 2, pricesChanged: 1, offersReactivated: 0, offersDeactivated: 0, unchanged: 0, skipped: 0, errors: 1 };

function stub(previews: (() => Response)[], applies: (() => Response)[] = []) {
  return stubModuleApi(EDIT, (request, url) => {
    if (url.pathname === '/api/catalog/suppliers') return json(200, { items: [alfa], nextCursor: null });
    if (url.pathname === '/api/catalog/categories') return json(200, { items: [cftv] });
    if (url.pathname === '/api/catalog/products') return json(200, { items: [buscado, ocupado], nextCursor: null });
    if (url.pathname.endsWith('/imports')) return previews.shift()?.();
    if (url.pathname.endsWith('/apply')) return applies.shift()?.();
    return undefined;
  });
}
const click = (name: string | RegExp) => fireEvent.click(screen.getByRole('button', { name }));
const pick = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const choose = (file: File) => fireEvent.change(screen.getByLabelText('Planilha de preços'), { target: { files: [file] } });
const step = (name: string) => screen.findByRole('heading', { name, level: 2 });

const focused = async (name: string) => {
  const heading = await step(name);
  await waitFor(() => expect(document.activeElement).toBe(heading));
};

async function upload() {
  renderAt('/catalog/importar', <AppRoutes />);
  await screen.findByLabelText('Fornecedor');
  pick('Fornecedor', alfa.id);
  choose(new File(['x'], 'precos.csv'));
  click('Continuar');
}
async function toReview() {
  await upload();
  await step('Colunas');
  click('Conferir preços');
  await step('Conferência');
  await screen.findByText('Item A');
}
const decideAll = () => {
  pick(/linha 2, Item A/, parecido.id);
  pick(/linha 3, Item B/, 'create');
  pick('Categoria padrão', cftv.id);
};

it('arquivo recusado antes de enviar', async () => {
  const sent = stub([]);
  renderAt('/catalog/importar', <AppRoutes />);
  await screen.findByLabelText('Fornecedor');
  choose(new File(['x'], 'precos.xls'));
  expect(screen.getByText(/formato antigo do Excel/)).toBeTruthy();
  click('Continuar');
  expect(screen.getByText('Escolha o fornecedor.')).toBeTruthy();
  expect(callsOf(sent).filter((call) => call.startsWith('POST'))).toEqual([]);
});

it('do arquivo ao resultado: decisões, resumo e o corpo enviado; o foco vai ao título de cada passo', async () => {
  const sent = stub([() => json(200, preview())], [() => json(200, RESULT)]);
  await upload();
  await focused('Colunas');
  click('Conferir preços');
  await focused('Conferência');
  await screen.findByText('Item A');
  // Mesmas colunas: não envia o arquivo de novo.
  expect(callsOf(sent).filter((call) => call.endsWith('/imports'))).toHaveLength(1);
  expect(screen.getByText('+25%')).toBeTruthy();
  expect(screen.getByText('Preço inválido.')).toBeTruthy();
  const next = screen.getByRole<HTMLButtonElement>('button', { name: 'Continuar' });
  expect([next.disabled, screen.getByText('Faltam 2 escolhas.') !== null]).toEqual([true, true]);
  pick(/linha 2, Item A/, parecido.id);
  pick(/linha 3, Item B/, 'create');
  expect(next.disabled).toBe(true);
  pick('Categoria padrão', cftv.id);
  expect(next.disabled).toBe(false);
  fireEvent.click(next);
  await step('Confirmação');
  click('Confirmar importação');
  await focused('Importação concluída');
  const body: unknown = await sent.find((r) => r.url.endsWith('/apply'))!.json();
  expect(body).toEqual({ decisions: [{ row: 2, action: 'link', productId: parecido.id }, { row: 3, action: 'create' }], missingOffers: 'keep', defaultCategoryId: cftv.id });
});

it('coluna obrigatória não detectada: associa e envia de novo', async () => {
  const sent = stub([() => json(200, preview([], { importId: null, expiresAt: null, mapping: { supplierCode: 'Cod', name: 'Desc' }, missingFields: ['price'] })), () => json(200, preview())]);
  await upload();
  await step('Colunas');
  expect(screen.getByLabelText('Preço (obrigatório)').getAttribute('aria-invalid')).toBe('true');
  click('Conferir preços');
  expect(callsOf(sent).filter((call) => call.endsWith('/imports'))).toHaveLength(1);
  pick('Preço (obrigatório)', 'Valor');
  click('Conferir preços');
  await step('Conferência');
  const text = await sent.filter((r) => r.url.endsWith('/imports'))[1]!.text();
  const mapping = /name="mapping"\r\n\r\n(.*)\r\n/.exec(text)?.[1] ?? '';
  expect(JSON.parse(mapping)).toEqual({ columns: { supplierCode: 'Cod', name: 'Desc', price: 'Valor' }, headerLine: 1 });
});

it('409 ao confirmar: refaz a conferência com o mesmo arquivo e mantém as escolhas', async () => {
  const sent = stub(
    [() => json(200, preview()), () => json(200, preview(ROWS, { importId: '00000000-0000-4000-8000-00000000bbbb' }))],
    [() => apiError(409, 'CONFLICT', 'O catálogo deste fornecedor mudou.'), () => json(200, RESULT)],
  );
  await toReview();
  decideAll();
  click('Continuar');
  await step('Confirmação');
  click('Confirmar importação');
  expect(await screen.findByText('O catálogo deste fornecedor mudou.')).toBeTruthy();
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Confirmar importação' }).disabled).toBe(true);
  click('Refazer a conferência');
  expect(await screen.findByText(/Conferência refeita/)).toBeTruthy();
  expect(screen.getByLabelText<HTMLSelectElement>(/linha 2, Item A/).value).toBe(parecido.id);
  click('Continuar');
  await step('Confirmação');
  click('Confirmar importação');
  await step('Importação concluída');
  expect(callsOf(sent).filter((call) => call.endsWith('/apply'))[1]).toContain('bbbb');
});

it('busca um produto para vincular; o que já tem oferta do fornecedor não pode ser escolhido', async () => {
  stub([() => json(200, preview())]);
  await toReview();
  click('Buscar produto para a linha 3');
  const dialog = screen.getByRole('dialog', { name: 'Buscar produto' });
  await within(dialog).findByText('Câmera Buscada');
  expect(within(dialog).getByRole<HTMLButtonElement>('button', { name: 'Vincular a Câmera Ocupada' }).disabled).toBe(true);
  fireEvent.click(within(dialog).getByRole('button', { name: 'Vincular a Câmera Buscada' }));
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(screen.getByLabelText<HTMLSelectElement>(/linha 3, Item B/).value).toBe(buscado.id);
  expect(screen.getByText('Falta 1 escolha.')).toBeTruthy();
});

it('erro da API no envio fica no passo, com a mensagem', async () => {
  stub([() => validationError([{ field: 'body.file', message: 'x' }], 'O arquivo está vazio.')]);
  await upload();
  expect(await screen.findByText('O arquivo está vazio.')).toBeTruthy();
  expect(await step('Fornecedor e arquivo')).toBeTruthy();
});

it('5.000 linhas: só as visíveis são desenhadas, e rolar troca as linhas sem perder a escolha', async () => {
  const many = Array.from({ length: 5000 }, (_, i) => fakeRow({ line: i + 2, status: 'new_product', name: `Item ${i + 1}`, categoryId: cftv.id }));
  stub([() => json(200, preview(many))]);
  await upload();
  await step('Colunas');
  click('Conferir preços');
  await screen.findByText('Item 1');
  const region = screen.getByRole('region', { name: 'Tabela: Sem correspondência' });
  const table = within(region).getByRole('table');
  expect(table.getAttribute('aria-rowcount')).toBe('5001');
  expect(table.querySelectorAll('tbody tr').length).toBeLessThan(20);
  pick(/linha 2, Item 1$/, 'skip');
  fireEvent.scroll(region, { target: { scrollTop: 84 * 4000 } });
  expect(await screen.findByText('Item 4001')).toBeTruthy();
  expect(screen.queryByText('Item 1')).toBeNull();
  fireEvent.scroll(region, { target: { scrollTop: 0 } });
  await waitFor(() => expect(screen.getByLabelText<HTMLSelectElement>(/linha 2, Item 1$/).value).toBe('skip'));
  click('Criar as que faltam');
  expect(screen.getByText('Todas escolhidas.')).toBeTruthy();
  expect(screen.getByLabelText<HTMLSelectElement>(/linha 2, Item 1$/).value).toBe('skip');
});

it('sem catalog:edit, o endereço da importação volta ao catálogo', async () => {
  stubModuleApi(['catalog:view'], () => json(200, { items: [], nextCursor: null }));
  renderAt('/catalog/importar', <AppRoutes />);
  await screen.findByText('O catálogo está vazio.');
  expect(screen.getByTestId('location').textContent).toBe('/catalog');
  expect(screen.queryByRole('link', { name: 'Importar planilha' })).toBeNull();
});

it('sair pelo link no meio da conferência pede confirmação', async () => {
  stub([() => json(200, preview()), () => json(200, preview())]);
  await upload();
  fireEvent.click(await screen.findByRole('button', { name: 'Conferir preços' }));
  await focused('Conferência');
  fireEvent.click(screen.getByRole('link', { name: '← Catálogo' }));
  await screen.findByRole('dialog', { name: 'Sair sem salvar?' });
  click('Continuar editando');
  expect(screen.getByRole('heading', { name: 'Conferência', level: 2 })).toBeTruthy();
});

it('dois vínculos com o mesmo produto: marca a linha e não deixa continuar', async () => {
  const rows = ROWS.map((row) => (row.line === 3 ? { ...row, suggestions: ROWS[0]!.suggestions } : row));
  stub([() => json(200, preview(rows))]);
  await toReview();
  pick(/linha 2, Item A/, parecido.id);
  pick(/linha 3, Item B/, parecido.id);
  expect(screen.getByText('Este produto já está na linha 2.')).toBeTruthy();
  expect(screen.getByLabelText(/linha 3, Item B/).getAttribute('aria-invalid')).toBe('true');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continuar' }).disabled).toBe(true);
  pick(/linha 3, Item B/, 'skip');
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Continuar' }).disabled).toBe(false);
});

const absent = (n: number) => Array.from({ length: n }, (_, i) => ({ offerId: `o${i}`, productId: `p${i}`, productName: `Ausente ${i}`, supplierCode: `A${i}`, priceCents: 100 }));

it('outras colunas: "Desativar todas" volta a "Manter"', async () => {
  stub([() => json(200, preview(ROWS, { missingOffers: absent(1) })), () => json(200, preview(ROWS, { missingOffers: absent(3) }))]);
  await toReview();
  fireEvent.click(screen.getByLabelText('Desativar todas'));
  click('Voltar');
  await step('Colunas');
  pick('Código do fornecedor (obrigatório)', 'Desc');
  pick('Nome do produto (obrigatório)', 'Cod');
  click('Conferir preços');
  await step('Conferência');
  expect(screen.getByLabelText<HTMLInputElement>('Manter como estão').checked).toBe(true);
});

it('409 com outra lista de ausentes: volta a "Manter" e avisa', async () => {
  stub([() => json(200, preview(ROWS, { missingOffers: absent(1) })), () => json(200, preview(ROWS, { missingOffers: absent(3) }))], [() => apiError(409, 'CONFLICT', 'Mudou.')]);
  await toReview();
  decideAll();
  fireEvent.click(screen.getByLabelText('Desativar todas'));
  click('Continuar');
  await step('Confirmação');
  click('Confirmar importação');
  fireEvent.click(await screen.findByRole('button', { name: 'Refazer a conferência' }));
  expect(await screen.findByText(/escolha de novo se quer desativá-las/)).toBeTruthy();
  expect(screen.getByLabelText<HTMLInputElement>('Manter como estão').checked).toBe(true);
});

it('de volta às colunas com escolhas feitas, sair também pede confirmação', async () => {
  stub([() => json(200, preview())]);
  await toReview();
  decideAll();
  click('Voltar');
  await step('Colunas');
  fireEvent.click(screen.getByRole('link', { name: '← Catálogo' }));
  await screen.findByRole('dialog', { name: 'Sair sem salvar?' });
});

it('"Importar outra planilha" começa do zero, sem pedir confirmação para sair', async () => {
  stub([() => json(200, preview())], [() => json(200, RESULT)]);
  await toReview();
  decideAll();
  click('Continuar');
  await step('Confirmação');
  click('Confirmar importação');
  await step('Importação concluída');
  click('Importar outra planilha');
  await step('Fornecedor e arquivo');
  fireEvent.click(screen.getByRole('link', { name: '← Catálogo' }));
  await screen.findByRole('heading', { name: 'Catálogo', level: 1 });
});
