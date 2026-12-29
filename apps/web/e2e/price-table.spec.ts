import { expect, test } from './fixtures.ts';
import { priceTable } from '../../api/test/fixtures/price-table.ts';
import { login, newPage, seed } from './session.ts';

/** RF-111: a tabela geral, do arquivo aos produtos, com coluna sem título, fornecedores novos e markup. Dados fictícios. */
test('tabela de preços geral: colunas pelo conteúdo, fornecedores com código, categoria, markup e aplicação', async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  await login(page, seed().owner);
  const next = async (step: string) => {
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.getByRole('heading', { name: step, level: 2 })).toBeFocused();
  };
  await page.goto('/catalog');
  await page.getByRole('link', { name: 'Importar planilha' }).click();
  const buffer = priceTable([
    { name: 'CABOS E2E' },
    { name: 'Cabo tabela E2E', cost: 10, supplier: 'Tabela Um E2E', date: '03/11/2026', formula: 'J#*$J$7' },
    { name: 'Cabo tabela E2E', cost: 12, supplier: 'Tabela Dois E2E', date: '04/11/2026', formula: 'J#*$J$7' },
    { name: 'Sem custo E2E', supplier: 'Tabela Um E2E' },
  ]);
  await page.getByLabel('Tabela de preços').setInputFiles({ name: 'tabela.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer });
  await next('Colunas');
  await expect(page.getByLabel('Data da cotação').locator('option:checked')).toHaveText('M: sem título (ex.: 03/11/2026 · 04/11/2026)');
  await next('Fornecedores');
  await next('Categorias e markup');
  await expect(page.getByLabel(/^Nome da categoria da parte CABOS E2E/)).toHaveValue('Cabos e2e');
  await page.getByLabel(/^Markup: /).selectOption('own');
  await page.getByLabel(/^Número do markup: /).fill('1,6');
  await next('Conferência');
  await expect(page.getByRole('region', { name: 'Tabela: Produtos novos' })).toContainText('Cabo tabela E2E');
  await next('Confirmação');
  await page.getByRole('button', { name: 'Confirmar importação' }).click();
  await expect(page.getByRole('heading', { name: 'Importação concluída' })).toBeFocused();

  await page.getByRole('link', { name: 'Ver os fornecedores' }).click();
  await page.getByRole('searchbox').fill('tabela dois');
  await expect(page.getByRole('row').filter({ hasText: 'Tabela Dois E2E' })).toContainText(/\d{3}\/\d{2}/);
  await page.goto('/catalog');
  await page.getByRole('searchbox').fill('cabo tabela');
  await page.getByRole('link', { name: 'Cabo tabela E2E' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Tabela Um E2E' })).toContainText(/R\$\s10,00.*03\/11\/2026/);

  // RN-104: fora de projetos, o produto e o fornecedor podem ser excluídos.
  await page.goto('/catalog');
  await page.getByRole('searchbox').fill('cabo tabela');
  await page.getByRole('button', { name: 'Editar Cabo tabela E2E' }).click();
  await page.getByRole('button', { name: 'Excluir produto' }).click();
  await page.getByRole('dialog', { name: 'Excluir o produto Cabo tabela E2E?' }).getByRole('button', { name: 'Excluir produto' }).click();
  await expect(page.getByText('Produto Cabo tabela E2E excluído.')).toBeVisible();
  await page.goto('/catalog/fornecedores');
  await page.getByRole('button', { name: 'Editar Tabela Um E2E' }).click();
  await page.getByRole('button', { name: 'Excluir fornecedor' }).click();
  await page.getByRole('dialog', { name: 'Excluir o fornecedor Tabela Um E2E?' }).getByRole('button', { name: 'Excluir fornecedor' }).click();
  await expect(page.getByText('Fornecedor Tabela Um E2E excluído.')).toBeVisible();
  await context.close();
});
