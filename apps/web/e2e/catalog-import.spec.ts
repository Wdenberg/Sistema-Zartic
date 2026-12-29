import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { apiWrite, login, newPage, seed } from './session.ts';

/** F10: a planilha de um fornecedor, do arquivo ao preço novo, com todos os grupos, o 409 e a lista longa. Dados fictícios. */

const csv = (name: string, lines: string[]) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(lines.join('\r\n'), 'utf8') });
const step = (page: Page, name: string) => page.getByRole('heading', { name, level: 2 });
const table = (page: Page, name: string) => page.getByRole('region', { name: `Tabela: ${name}`, exact: true });

async function choose(page: Page, supplier: string, file: ReturnType<typeof csv>) {
  await page.goto('/catalog/importar');
  await page.getByLabel('Fornecedor', { exact: true }).selectOption({ label: supplier });
  await page.getByLabel('Planilha de preços').setInputFiles(file);
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(step(page, 'Colunas')).toBeFocused();
}

test('planilha com todos os grupos: associa, decide, 409, refaz e aplica', async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  await login(page, seed().owner);
  const { items: categories } = (await (await page.request.get('/api/catalog/categories')).json()) as { items: { id: string; name: string }[] };
  const primaryCategoryId = categories.find((c) => c.name === 'CFTV')!.id;
  const create = async (path: string, data: unknown) => (await apiWrite(page, 'POST', `/api/catalog${path}`, data)) as { id: string };
  const supplier = await create('/suppliers', { name: 'Importado E2E' });
  const product = (name: string, extra = {}) => create('/products', { name, primaryCategoryId, categoryIds: [primaryCategoryId], ...extra });
  const offer = async (name: string, supplierCode: string, priceCents: number) => create(`/products/${(await product(name)).id}/offers`, { supplierId: supplier.id, supplierCode, priceCents });
  await offer('Imp muda de preço', 'IMP-1', 80_000);
  await offer('Imp igual', 'IMP-2', 5_000);
  const missing = await offer('Imp ausente', 'IMP-9', 900);
  await product('Imp pelo EAN', { ean: '7891234567895' });
  await product('Imp para vincular');

  await choose(page, 'Importado E2E', csv('tabela.csv', [
    'Ref;Produto;Valor;EAN',
    'IMP-1;Imp muda de preço;"1.000,00";',
    'IMP-2;Imp igual;50,00;',
    'IMP-3;Imp pelo EAN;10,00;7891234567895',
    'IMP-4;Item totalmente novo;20,00;',
    'IMP-5;Outro nome qualquer;30,00;',
    'IMP-6;Com erro;a consultar;',
  ]));
  // "Ref" pode não ser reconhecido: a tela pede a coluna.
  await page.getByLabel('Código do fornecedor (obrigatório)').selectOption('Ref');
  await page.getByLabel('Nome do produto (obrigatório)').selectOption('Produto');
  await page.getByLabel('Preço (obrigatório)').selectOption('Valor');
  await page.getByLabel('EAN').selectOption('EAN');
  await page.getByRole('button', { name: 'Conferir preços' }).click();
  await expect(step(page, 'Conferência')).toBeFocused();

  await expect(table(page, 'Preços alterados')).toContainText(/R\$\s800,00.*R\$\s1\.000,00.*\+25%/);
  await expect(table(page, 'Ofertas novas')).toContainText('Reconhecido pelo EAN');
  await expect(table(page, 'Ofertas que não vieram na planilha')).toContainText('Imp ausente');
  await expect(table(page, 'Sem mudança')).toBeHidden();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Baixar a lista de erros' }).click();
  expect((await download).suggestedFilename()).toBe('erros-da-importacao.csv');

  await page.getByLabel(/O que fazer com a linha 5/).selectOption('create');
  await page.getByLabel('Categoria do produto da linha 5').selectOption({ label: 'INFRA' });
  await page.getByRole('button', { name: 'Buscar produto para a linha 6' }).click();
  await page.getByRole('searchbox', { name: 'Buscar no catálogo' }).fill('imp para vincular');
  await page.getByRole('button', { name: 'Vincular a Imp para vincular' }).click();
  await page.getByLabel('Desativar todas').check();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await expect(step(page, 'Confirmação')).toBeFocused();

  // O catálogo do fornecedor muda antes de confirmar: 409, e a conferência é refeita com as mesmas escolhas.
  await apiWrite(page, 'PATCH', `/api/catalog/offers/${missing.id}`, { revision: 1, priceCents: 950 });
  await page.getByRole('button', { name: 'Confirmar importação' }).click();
  await expect(page.getByText('O catálogo deste fornecedor mudou depois da pré-visualização.')).toBeVisible();
  await page.getByRole('button', { name: 'Refazer a conferência' }).click();
  await expect(page.getByText('Conferência refeita com o catálogo atual.')).toBeVisible();
  await expect(page.getByLabel(/O que fazer com a linha 5/)).toHaveValue('create');
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: 'Confirmar importação' }).click();
  await expect(step(page, 'Importação concluída')).toBeFocused();
  const total = (label: string) => page.locator('dl > div').filter({ has: page.getByText(label, { exact: true }) }).locator('dd');
  await expect(total('Produtos criados')).toHaveText('1');
  await expect(total('Ofertas novas')).toHaveText('3');
  await expect(total('Preços alterados')).toHaveText('1');
  await expect(total('Ofertas desativadas')).toHaveText('1');

  await page.getByRole('link', { name: 'Ver os produtos do fornecedor' }).click();
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  await expect(row('Imp muda de preço')).toContainText('R$ 1.000,00');
  await expect(row('Item totalmente novo')).toContainText('INFRA');
  await expect(row('Imp para vincular')).toContainText('R$ 30,00');
  await expect(row('Imp ausente')).toContainText('Sem preço');
  await context.close();
});

test('5.000 linhas: rola até o fim com poucas linhas na página, cria todas e aplica', async ({ browser }, testInfo) => {
  test.setTimeout(90_000);
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  await login(page, seed().owner);
  await apiWrite(page, 'POST', '/api/catalog/suppliers', { name: 'Lista longa E2E' });
  const lines = Array.from({ length: 5000 }, (_, i) => `LL-${i + 1};Item longo ${i + 1};${i + 1},50;CFTV`);
  await choose(page, 'Lista longa E2E', csv('longa.csv', ['Código do fornecedor;Nome;Preço;Categoria', ...lines]));
  await page.getByRole('button', { name: 'Conferir preços' }).click();
  await expect(step(page, 'Conferência')).toBeFocused({ timeout: 30_000 });
  const list = table(page, 'Sem correspondência');
  await expect(list.getByText('Item longo 1', { exact: true })).toBeVisible();
  expect((await list.getByRole('row').nth(1).boundingBox())?.height, 'a altura fixa do VirtualTable').toBe(84);
  expect((await list.getByRole('row').nth(3).boundingBox())?.height).toBe(84);
  await list.scrollIntoViewIfNeeded();
  await list.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  // A última linha encosta no fim: as alturas fixas batem com as desenhadas.
  const last = list.getByRole('row').filter({ hasText: 'Item longo 5000' });
  await expect(last).toBeInViewport({ ratio: 0.9 });
  expect(await list.locator('tbody tr').count()).toBeLessThan(25);
  await page.getByRole('button', { name: 'Criar as que faltam' }).click();
  await page.getByRole('button', { name: 'Continuar' }).click();
  await page.getByRole('button', { name: 'Confirmar importação' }).click();
  await expect(step(page, 'Importação concluída')).toBeFocused({ timeout: 40_000 });
  await context.close();
});
