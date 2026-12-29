import type { Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { expect, test } from './fixtures.ts';
import { apiWrite, login, nav, newPage, seed } from './session.ts';

/** F11: do projeto novo aos dois PDFs, com finalizar e reabrir; 409 de outra sessão, saída com pendências e 500 itens. Dados fictícios. */

type Saved = { id: string; revision: number };
const write = (page: Page, path: string, data: unknown) => apiWrite(page, 'POST', path, data) as Promise<Saved>;

/** Um produto por nome, com um preço por fornecedor (em centavos). */
async function catalog(page: Page, suppliers: string[], products: { name: string; category: string; prices: number[] }[]) {
  const { items } = (await (await page.request.get('/api/catalog/categories')).json()) as { items: { id: string; name: string }[] };
  const ids: string[] = [];
  for (const name of suppliers) ids.push((await write(page, '/api/catalog/suppliers', { name })).id);
  for (const { name, category, prices } of products) {
    const primaryCategoryId = items.find((c) => c.name === category)!.id;
    const { id } = await write(page, '/api/catalog/products', { name, primaryCategoryId, categoryIds: [primaryCategoryId] });
    for (const [i, priceCents] of prices.entries()) await write(page, `/api/catalog/products/${id}/offers`, { supplierId: ids[i], supplierCode: `${name}-${i}`, priceCents });
  }
}
const foot = (page: Page) => page.getByRole('region', { name: 'Subtotais e ações' });
const subtotal = (page: Page, tier: string) => foot(page).locator('dl > div').filter({ hasText: `Subtotal ${tier}` }).locator('dd');
const save = async (page: Page) => {
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await expect(page.getByText('Projeto salvo.')).toBeVisible();
};

test('criar, montar os dois pacotes, salvar, exportar, finalizar e reabrir', async ({ browser }, testInfo) => {
  test.setTimeout(90_000);
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  await login(page, seed().owner);
  await catalog(page, ['Proj Alfa', 'Proj Beta'], [
    { name: 'Proj câmera', category: 'CFTV', prices: [120_000, 100_000] },
    { name: 'Proj cabo', category: 'INFRA', prices: [250] },
  ]);
  await write(page, '/api/customers', { name: 'Residencial Proj E2E', address: 'Rua Fictícia, 10' });

  await nav(page).getByRole('link', { name: 'Projetos' }).click();
  await page.getByRole('button', { name: 'Iniciar projeto' }).click();
  const form = page.getByRole('dialog', { name: 'Iniciar projeto' });
  await form.getByLabel('Nome do projeto').fill('Torre Proj E2E');
  await form.getByLabel('Buscar cliente cadastrado').fill('residencial proj');
  await form.getByRole('button', { name: /Residencial Proj E2E/ }).click();
  await expect(form.getByLabel('Nome do cliente')).toHaveValue('Residencial Proj E2E');
  await form.getByRole('button', { name: 'Criar projeto' }).click();
  await expect(page.getByRole('heading', { name: 'Torre Proj E2E', level: 1 })).toBeVisible();
  await expect(page.getByText(/^PROJETO \d{4}-\d{3}$/)).toBeVisible();
  await expect(page.getByLabel('Endereço (opcional)')).toHaveValue('Rua Fictícia, 10');

  await page.getByRole('searchbox', { name: 'Buscar produtos' }).fill('proj c');
  await page.getByLabel('Gold: Proj câmera').check();
  await expect(page.getByLabel('Fornecedor de Proj câmera').locator('option:checked')).toHaveText(/Proj Beta: R\$\s1\.000,00 \(mais barata\)/);
  await page.getByLabel('Quantidade de Proj câmera').fill('4');
  await page.getByLabel('Incluir Proj cabo').check();
  await expect(page.getByText('Escolha Gold, Premium ou os dois.')).toBeVisible();
  await page.getByLabel('Gold: Proj cabo').check();
  await page.getByLabel('Premium: Proj cabo').check();
  await page.getByLabel('Quantidade de Proj cabo').fill('100');
  // O markup digitado recalcula o valor unitário.
  await page.getByLabel('Markup de Proj cabo').fill('1,5');
  await expect(page.getByLabel('Valor unitário de Proj cabo')).toHaveValue('3,75');
  await page.getByLabel('Markup de Proj cabo').fill('1');
  await page.getByLabel('Valor unitário de Proj cabo').fill('3,00');
  await expect(page.getByText(/Calculado: R\$\s2,50/)).toBeVisible();
  await expect(subtotal(page, 'Gold')).toHaveText(/4\.300,00/);
  await expect(subtotal(page, 'Premium')).toHaveText(/R\$\s300,00/);
  for (const name of ['Próxima', 'Exportar', 'Finalizar']) await expect(page.getByRole('button', { name })).toBeDisabled();
  await save(page);
  await expect(subtotal(page, 'Gold')).toHaveText(/4\.300,00/);

  for (const [label, suffix] of [['PDF Gold', /\.pdf$/], ['PDF Premium', /\.pdf$/]] as const) {
    await page.getByRole('button', { name: 'Exportar' }).click();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: label }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(suffix);
    expect(readFileSync(await file.path()).subarray(0, 5).toString()).toBe('%PDF-');
    await expect(page.getByRole('region', { name: 'Tabela: Exportações feitas' }).getByText(label)).toBeVisible();
  }

  await page.getByRole('button', { name: 'Finalizar' }).click();
  await expect(page.getByText(/Projeto finalizado\./)).toBeVisible();
  await expect(page.getByLabel('Quantidade de Proj câmera')).not.toBeEditable();
  await page.getByRole('button', { name: 'Reabrir' }).click();
  await page.getByLabel('Justificativa').fill('Troca pedida pelo cliente fictício.');
  await page.getByRole('button', { name: 'Reabrir projeto' }).click();
  await expect(page.getByText(/Projeto reaberto/)).toBeVisible();
  await expect(page.getByLabel('Quantidade de Proj câmera')).toBeEditable();
  await page.getByRole('link', { name: 'Próxima' }).click();
  await expect(page.getByRole('heading', { name: 'Fotos', level: 1 })).toBeVisible();
  // De volta, o projeto é o que foi salvo, e dá para salvar de novo sem 409. Duas vezes: na segunda, a tela de fotos já está carregada.
  for (const quantity of ['5', '6']) {
    await page.getByRole('link', { name: '← Projeto', exact: true }).click();
    await page.getByLabel('Quantidade de Proj câmera').fill(quantity);
    await save(page);
    await page.getByRole('link', { name: 'Próxima' }).click();
    await expect(page.getByRole('heading', { name: 'Fotos', level: 1 })).toBeVisible();
  }
  await page.getByRole('link', { name: '← Projeto', exact: true }).click();
  await expect(page.getByLabel('Quantidade de Proj câmera')).toHaveValue('6');
  await context.close();
});

test('409 de outra sessão, e sair com alterações: menu, Voltar e recarregar', async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  await login(page, seed().owner);
  const project = await write(page, '/api/projects/', { name: 'Saída E2E', customer: { name: 'Cliente Saída' } });
  await page.goto('/projects');
  await page.getByRole('link', { name: 'Saída E2E' }).click();
  const notes = page.getByLabel('Observações internas (opcional)');
  await notes.fill('Minha anotação');
  await apiWrite(page, 'PUT', `/api/projects/${project.id}`, { revision: 1, name: 'Saída E2E', customer: { name: 'Cliente trocado' }, items: [] });
  await page.getByRole('button', { name: 'Salvar', exact: true }).click();
  await page.getByRole('button', { name: 'Recarregar' }).click();
  await expect(page.getByLabel('Nome do cliente')).toHaveValue('Cliente trocado');
  await expect(notes).toHaveValue('Minha anotação');

  const dialog = page.getByRole('dialog', { name: 'Sair sem salvar?' });
  const stay = dialog.getByRole('button', { name: 'Continuar editando' });
  await nav(page).getByRole('link', { name: 'Catálogo' }).click();
  await stay.click();
  await page.goBack();
  await stay.click();
  await expect(notes).toHaveValue('Minha anotação');
  // A segunda vez também: ficar na tela rearma a proteção.
  await page.goBack();
  await stay.click();
  const asked = page.waitForEvent('dialog');
  const reloading = page.reload();
  await (await asked).accept();
  await reloading;
  await expect(notes).toHaveValue('');

  // Salvo, um Voltar só já leva à lista.
  await notes.fill('Outra');
  await save(page);
  await page.goBack();
  await expect(page).toHaveURL(/\/projects$/);

  await page.getByRole('link', { name: 'Saída E2E' }).click();
  await notes.fill('Perdida');
  await page.goBack();
  await dialog.getByRole('button', { name: 'Sair sem salvar' }).click();
  await expect(page).toHaveURL(/\/projects$/);
  await page.getByRole('button', { name: /^Apagar/ }).first().click();
  await page.getByRole('button', { name: 'Apagar projeto' }).click();
  await expect(page.getByText(/apagado\./)).toBeVisible();
  await expect(page.getByRole('link', { name: 'Saída E2E' })).toHaveCount(0);
  await context.close();
});

test('500 itens: digitar continua rápido, e salva', async ({ browser }, testInfo) => {
  test.setTimeout(90_000);
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  await login(page, seed().owner);
  const supplier = await write(page, '/api/catalog/suppliers', { name: 'Proj Volume' });
  const csv = ['Código do fornecedor;Nome;Preço;Categoria', ...Array.from({ length: 500 }, (_, i) => `PV-${i};Volume ${String(i).padStart(3, '0')};10,00;CFTV`)].join('\r\n');
  const csrf = (await context.cookies()).find((cookie) => cookie.name === 'zartic_csrf')!.value;
  const headers = { 'X-CSRF-Token': csrf, Origin: new URL(page.url()).origin };
  const preview = (await (await page.request.post(`/api/catalog/suppliers/${supplier.id}/imports`, { headers, multipart: { file: { name: 'v.csv', mimeType: 'text/csv', buffer: Buffer.from(csv, 'utf8') } } })).json()) as { importId: string; rows: { line: number }[] };
  await write(page, `/api/catalog/imports/${preview.importId}/apply`, { decisions: preview.rows.map(({ line }) => ({ row: line, action: 'create' })), missingOffers: 'keep' });
  const items: unknown[] = [];
  let cursor = '';
  do {
    const found = (await (await page.request.get(`/api/projects/product-search?q=Volume&limit=100${cursor && `&cursor=${encodeURIComponent(cursor)}`}`)).json()) as { items: { productId: string }[]; nextCursor: string | null };
    items.push(...found.items.map(({ productId }) => ({ productId, quantity: 1, includedGold: true, includedPremium: false })));
    cursor = found.nextCursor ?? '';
  } while (cursor);
  expect(items).toHaveLength(500);
  const customer = { name: 'Cliente Volume' };
  const project = await write(page, '/api/projects/', { name: 'Volume E2E', customer });
  await apiWrite(page, 'PUT', `/api/projects/${project.id}`, { revision: 1, name: 'Volume E2E', customer, items });
  await page.goto(`/projects/${project.id}`);
  const quantity = page.getByLabel('Quantidade de Volume 250');
  await quantity.fill('');
  const started = Date.now();
  await quantity.pressSequentially('12345');
  const perKey = (Date.now() - started) / 5;
  testInfo.annotations.push({ type: 'ms por tecla', description: String(perKey) });
  expect(perKey).toBeLessThan(400);
  await expect(subtotal(page, 'Gold')).toHaveText(/128\.440,00/);
  await save(page);
  await context.close();
});

test('membro sem projects:view: fora do menu e 403 na API', async ({ browser }, testInfo) => {
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  await login(page, seed().member);
  await expect(nav(page).getByRole('link', { name: 'Projetos' })).toHaveCount(0);
  await page.goto('/projects');
  await expect(page.getByRole('heading', { name: 'Área sem permissão' })).toBeVisible();
  expect((await page.request.get('/api/projects/')).status()).toBe(403);
  await context.close();
});
