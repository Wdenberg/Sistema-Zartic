import { expect, test } from './fixtures.ts';
import { apiWrite, login, nav, newPage, seed } from './session.ts';

/**
 * F09, Catálogo: fornecedor → produto com duas ofertas → mudança de preço → histórico, reordenação pelo teclado, `409`
 * de outra sessão e quem não tem `catalog:view`. Dados fictícios.
 */

test('proprietária: fornecedor, produto com duas ofertas, preço novo, histórico e 409', async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  await login(page, seed().owner);
  await nav(page).getByRole('link', { name: 'Catálogo' }).click();
  await page.getByRole('navigation', { name: 'Catálogo' }).getByRole('link', { name: 'Fornecedores' }).click();

  for (const name of ['Alfa E2E', 'Beta E2E']) {
    await page.getByRole('button', { name: 'Novo fornecedor' }).click();
    const form = page.getByRole('dialog', { name: 'Novo fornecedor' });
    await form.getByLabel('Nome do fornecedor').fill(name);
    if (name === 'Alfa E2E') {
      await form.getByLabel('CNPJ (opcional)').fill('11.111.111/0001-00');
      await form.getByRole('button', { name: 'Salvar fornecedor' }).click();
      await expect(form.getByText('CNPJ inválido. Confira os 14 caracteres.')).toBeVisible();
      await form.getByLabel('CNPJ (opcional)').fill('');
    }
    await form.getByRole('button', { name: 'Salvar fornecedor' }).click();
    await expect(page.getByText(`Fornecedor ${name} salvo com o código`)).toBeVisible();
  }

  await page.getByRole('navigation', { name: 'Catálogo' }).getByRole('link', { name: 'Produtos' }).click();
  await page.getByRole('button', { name: 'Novo produto' }).click();
  const product = page.getByRole('dialog', { name: 'Novo produto' });
  await product.getByLabel('Nome do produto').fill('Câmera E2E Catálogo');
  await product.getByLabel('Categoria principal').selectOption({ label: 'CFTV' });
  await product.getByRole('checkbox', { name: 'INFRA' }).check();
  await product.getByRole('button', { name: 'Salvar produto' }).click();
  await expect(page.getByRole('heading', { name: 'Câmera E2E Catálogo', level: 1 })).toBeVisible();

  for (const [supplier, price] of [['Alfa E2E', '1.234,56'], ['Beta E2E', '999']] as const) {
    await page.getByRole('button', { name: 'Nova oferta' }).click();
    const form = page.getByRole('dialog', { name: 'Nova oferta' });
    await form.getByLabel('Fornecedor', { exact: true }).selectOption({ label: (await form.getByRole('option', { name: supplier }).textContent())! });
    await form.getByLabel('Custo (R$)').fill(price);
    await form.getByRole('button', { name: 'Salvar oferta' }).click();
    await expect(page.getByText(`Oferta de ${supplier} salva.`)).toBeVisible();
  }
  const row = page.getByRole('row').filter({ hasText: 'Alfa E2E' });
  await expect(row).toContainText('R$ 1.234,56');

  // Outra sessão muda o código enquanto o formulário está aberto.
  await page.getByRole('button', { name: 'Editar oferta de Alfa E2E' }).click();
  const edit = page.getByRole('dialog', { name: 'Editar oferta' });
  await edit.getByLabel('Custo (R$)').fill('1.100,00');
  const id = page.url().split('/').at(-1)!;
  const { offers } = (await (await page.request.get(`/api/catalog/products/${id}`)).json()) as { offers: { id: string; revision: number; supplierName: string }[] };
  const offer = offers.find((o) => o.supplierName === 'Alfa E2E')!;
  await apiWrite(page, 'PATCH', `/api/catalog/offers/${offer.id}`, { revision: offer.revision, supplierCode: 'ALFA-2' });
  await edit.getByRole('button', { name: 'Salvar oferta' }).click();
  await expect(edit.getByText('Este registro mudou em outra sessão.')).toBeVisible();
  await edit.getByRole('button', { name: 'Recarregar' }).click();
  await expect(edit.getByLabel('Código do produto na planilha do fornecedor')).toHaveValue('ALFA-2');
  await expect(edit.getByLabel('Custo (R$)')).toHaveValue('1.100,00');
  await edit.getByRole('button', { name: 'Salvar oferta' }).click();
  await expect(row).toContainText('R$ 1.100,00');

  await page.getByRole('button', { name: 'Histórico de preços de Alfa E2E' }).click();
  const history = page.getByRole('dialog', { name: 'Histórico de preços' }).getByRole('row');
  await expect(history).toHaveCount(3);
  await expect(history.nth(1)).toContainText(/R\$\s1\.234,56.*R\$\s1\.100,00/);
  await expect(history.nth(2)).toContainText('Cadastro');
  await page.keyboard.press('Escape');

  // A lista mostra o menor preço, e a busca acha pelo código de um fornecedor.
  await page.getByRole('link', { name: 'Todos os produtos' }).click();
  await page.getByRole('searchbox').fill('alfa-2');
  await expect(page.getByRole('row').filter({ hasText: 'Câmera E2E Catálogo' })).toContainText('R$ 999,00');
  await expect(page).toHaveURL(/\/catalog$/);
  await context.close();
});

test('categorias: reordena só com o teclado', async ({ browser }, testInfo) => {
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  await login(page, seed().owner);
  await page.goto('/catalog/categorias');
  const names = page.locator('tbody strong');
  await expect(names).toHaveText(['CFTV', 'INFRA']);
  await page.getByRole('button', { name: 'Mover INFRA para cima' }).focus();
  await page.keyboard.press('Enter');
  await expect(names).toHaveText(['INFRA', 'CFTV']);
  await expect(page.getByText('INFRA agora é a 1ª de 2.')).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('button', { name: 'Mover INFRA para baixo' })).toBeFocused();
  await page.keyboard.press('Space');
  await expect(names).toHaveText(['CFTV', 'INFRA']);
  await context.close();
});

test('membro sem catalog:view: fora do menu, área sem permissão e 403 na API', async ({ browser }, testInfo) => {
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  await login(page, seed().member);
  await expect(nav(page).getByRole('link', { name: 'Catálogo' })).toHaveCount(0);
  await page.goto('/catalog');
  await expect(page.getByRole('heading', { name: 'Área sem permissão' })).toBeVisible();
  expect((await page.request.get('/api/catalog/products')).status()).toBe(403);
  await context.close();
});

test('exclusão em lote: marca todos os da busca, exclui e diz qual ficou', async ({ browser }, testInfo) => {
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  await login(page, seed().owner);
  const { items } = (await (await page.request.get('/api/catalog/categories')).json()) as { items: { id: string }[] };
  const [category] = items;
  const lote: { id: string }[] = [];
  for (const n of [1, 2]) lote.push((await apiWrite(page, 'POST', '/api/catalog/categories', { name: `Lote E2E ${n}` })) as { id: string });
  for (const n of [1, 2, 3]) await apiWrite(page, 'POST', '/api/catalog/products', { name: `Item lote E2E ${n}`, primaryCategoryId: n === 1 ? lote[0]!.id : category!.id, categoryIds: [n === 1 ? lote[0]!.id : category!.id] });

  // A categoria com produto fica; a vazia sai.
  await page.goto('/catalog/categorias');
  for (const n of [1, 2]) await page.getByRole('checkbox', { name: `Marcar Lote E2E ${n}` }).check();
  await page.getByRole('button', { name: 'Excluir marcadas' }).click();
  await page.getByRole('button', { name: 'Excluir 2 categorias' }).click();
  await expect(page.getByText('1 categoria excluída. Ficou 1, por estar em uso por produtos ou projetos: Lote E2E 1.')).toBeVisible();

  await page.goto('/catalog');
  await page.getByRole('searchbox').fill('item lote e2e');
  await expect(page.locator('tbody tr')).toHaveCount(3);
  await page.getByRole('checkbox', { name: /Marcar todos/ }).check();
  await expect(page.getByText('3 marcados')).toBeVisible();
  await testInfo.attach('lote', { body: await page.screenshot({ path: process.env.E2E_SHOT || undefined }), contentType: 'image/png' });
  await page.getByRole('button', { name: 'Excluir marcados' }).click();
  await page.getByRole('button', { name: 'Excluir 3 produtos' }).click();
  await expect(page.getByText('3 produtos excluídos.')).toBeVisible();
  await expect(page.getByText('Nenhum produto encontrado.')).toBeVisible();

  // Sem o produto, a categoria já pode sair: a ordem das outras telas de teste não muda.
  await page.goto('/catalog/categorias');
  await page.getByRole('checkbox', { name: 'Marcar Lote E2E 1' }).check();
  await page.getByRole('button', { name: 'Excluir marcadas' }).click();
  await page.getByRole('button', { name: 'Excluir 1 categoria' }).click();
  await expect(page.getByText('1 categoria excluída.')).toBeVisible();
  await context.close();
});
