import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { priceTable } from '../../api/test/fixtures/price-table.ts';
import { expect, test } from './fixtures.ts';
import { png } from './photo-files.ts';
import { apiWrite, login, newPage, seed } from './session.ts';

/**
 * F07, acessibilidade: axe nas telas principais e nas janelas de formulário, sem violação "serious" ou "critical" (as
 * "moderate" e "minor" não reprovam). Só leitura, com os dados do seed; o Catálogo cadastra os próprios.
 */

async function expectAccessible(page: Page, where: string) {
  // Espera as transições: no meio de um esmaecimento, o contraste medido não é o da tela.
  await page.evaluate('Promise.all(document.getAnimations().map((animation) => animation.finished.catch(() => null)))');
  const { violations } = await new AxeBuilder({ page }).analyze();
  const blocking = violations
    .filter((violation) => violation.impact === 'serious' || violation.impact === 'critical')
    .map(({ id, impact, nodes }) => ({ id, impact, nodes: nodes.map((node) => `${node.target.join(' ')} — ${node.failureSummary?.split('\n')[1]?.trim() ?? ''}`) }));
  expect.soft(blocking, `violações em ${where}`).toEqual([]);
}

/** Cada tela, com algo que só aparece quando os dados chegaram. */
const SCREENS: { path: string; name: string; ready: (page: Page) => ReturnType<Page['locator']> }[] = [
  { path: '/', name: 'Visão geral', ready: (page) => page.locator('.overview-stats') },
  { path: '/customers', name: 'Clientes', ready: (page) => page.locator('tbody tr').first() },
  { path: '/records', name: 'Atendimentos', ready: (page) => page.getByRole('list', { name: 'Atendimentos' }).getByRole('listitem').first() },
  { path: '/reports', name: 'Relatórios sem cliente', ready: (page) => page.getByText('Escolha um cliente para gerar o relatório.') },
  { path: '/processes', name: 'Processos', ready: (page) => page.getByRole('button', { name: /^Iniciar processo de / }).first() },
  { path: '/recruitment', name: 'Recrutamento', ready: (page) => page.getByText('Alice Perto E2E').first() },
  { path: '/articles', name: 'Artigos 360', ready: (page) => page.locator('.article-card').first() },
  { path: '/catalog', name: 'Catálogo', ready: (page) => page.getByText('Produto acessível').or(page.getByText('O catálogo está vazio.')) },
  { path: '/catalog/markup', name: 'Markup', ready: (page) => page.getByText('Nenhum markup ainda.').or(page.getByRole('row').nth(1)) },
  { path: '/catalog/categorias', name: 'Categorias', ready: (page) => page.getByRole('row').filter({ hasText: 'CFTV' }) },
  { path: '/projects', name: 'Projetos', ready: (page) => page.getByText('Projeto acessível').or(page.getByText('Ainda não há projetos.')) },
  { path: '/integrations', name: 'Integrações', ready: (page) => page.getByText('Aguardando configuração') },
  { path: '/admin', name: 'Administração', ready: (page) => page.getByRole('article').first() },
  { path: '/admin/auditoria', name: 'Histórico', ready: (page) => page.getByRole('region', { name: 'Histórico de alterações' }).locator('summary').first() },
];

test('login e convite, também com erro na tela', async ({ context }, testInfo) => {
  const page = await newPage(context, testInfo);
  await page.goto('/login');
  await expect(page.getByLabel('Senha')).toBeVisible();
  await expectAccessible(page, 'login');
  await page.getByLabel('E-mail').fill('ninguem@e2e.invalid');
  await page.getByLabel('Senha').fill('frase qualquer sem conta');
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expectAccessible(page, 'login com erro');
  await page.goto('/convite#token=token-ficticio-so-para-abrir-a-tela');
  await expect(page.getByLabel('Nova senha', { exact: true })).toBeVisible();
  await expectAccessible(page, 'convite');
});

for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
  test(`telas principais em ${viewport.width} px`, async ({ browser }, testInfo) => {
    test.setTimeout(60_000);
    const context = await browser.newContext();
    const page = await newPage(context, testInfo);
    await login(page, seed().owner);
    // Depois do login: no celular o menu fica recolhido.
    await page.setViewportSize(viewport);
    for (const screen of SCREENS) {
      await page.goto(screen.path);
      await expect(screen.ready(page)).toBeVisible();
      await expectAccessible(page, screen.name);
    }

    // O relatório de um cliente e um artigo aberto.
    const customers = (await (await page.request.get('/api/customers?q=Residencial%20Atendimento')).json()) as { items: { id: string }[] };
    await page.goto(`/reports?customerId=${customers.items[0]!.id}&month=2026-11`);
    await expect(page.getByRole('article', { name: /^Relatório técnico de/ })).toBeVisible();
    await expectAccessible(page, 'relatório');
    await page.goto('/articles');
    await page.locator('.article-card').first().click();
    await expect(page).toHaveURL(/\/articles\/.+/);
    await expectAccessible(page, 'artigo');
    await context.close();
  });
}

test('janelas de formulário e área sem permissão', async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  await login(page, seed().owner);
  for (const [path, button, dialog] of [
    ['/customers', 'Novo cliente', 'Cadastrar cliente'],
    ['/customers', 'Importar clientes', 'Importar clientes'],
    ['/admin', 'Convidar usuário', 'Convidar usuário'],
    ['/integrations', 'Configurar Auvo', 'Conectar sua conta Auvo'],
    ['/integrations', 'Sincronizar atendimentos', 'Sincronizar atendimentos'],
    ['/articles', 'Novo artigo', 'Novo artigo'],
    ['/catalog', 'Novo produto', 'Novo produto'],
    ['/catalog/fornecedores', 'Novo fornecedor', 'Novo fornecedor'],
    ['/catalog/categorias', 'Nova categoria', 'Nova categoria'],
    ['/catalog/markup', 'Novo markup', 'Novo markup'],
    ['/processes', 'Iniciar processo de Requisição até recebimento', 'Iniciar processo'],
  ] as const) {
    await page.goto(path);
    await page.getByRole('button', { name: button, exact: true }).click();
    await expect(page.getByRole('dialog', { name: dialog })).toBeVisible();
    await expectAccessible(page, `janela "${dialog}"`);
  }
  await context.close();

  const memberContext = await browser.newContext();
  const member = await newPage(memberContext, testInfo);
  await login(member, seed().member);
  await member.goto('/admin');
  await expect(member.getByRole('heading', { name: 'Área sem permissão' })).toBeVisible();
  await expectAccessible(member, 'área sem permissão');
  await memberContext.close();
});

test('catálogo com dados: lista, fornecedores, produto, oferta, histórico e importação, em 1280 e 390 px', async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const context = await browser.newContext();
  /** Acessível, e sem rolar a página para o lado: só as tabelas rolam. */
  const check = async (where: string) => {
    await expectAccessible(page, where);
    expect.soft(await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'), `largura em ${where}`).toBe(0);
  };
  const page = await newPage(context, testInfo);
  await login(page, seed().owner);
  const { items } = (await (await page.request.get('/api/catalog/categories')).json()) as { items: { id: string }[] };
  const supplier = (await apiWrite(page, 'POST', '/api/catalog/suppliers', { name: 'Fornecedor acessível' })) as { id: string };
  const product = (await apiWrite(page, 'POST', '/api/catalog/products', { name: 'Produto acessível', primaryCategoryId: items[0]!.id, categoryIds: [items[0]!.id] })) as { id: string };
  await apiWrite(page, 'POST', `/api/catalog/products/${product.id}/offers`, { supplierId: supplier.id, supplierCode: 'A11Y', priceCents: 123456 });
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    for (const path of ['/catalog', '/catalog/fornecedores']) {
      await page.goto(path);
      await expect(page.getByRole('row').filter({ hasText: 'acessível' })).toBeVisible();
      await check(`${path} em ${viewport.width} px`);
    }
    await page.goto(`/catalog/produtos/${product.id}`);
    await expect(page.getByRole('row').filter({ hasText: 'Fornecedor acessível' })).toBeVisible();
    await check(`produto em ${viewport.width} px`);
    for (const [button, dialog] of [['Editar oferta de Fornecedor acessível', 'Editar oferta'], ['Histórico de preços de Fornecedor acessível', 'Histórico de preços']] as const) {
      await page.getByRole('button', { name: button }).click();
      await expect(page.getByRole('dialog', { name: dialog })).toBeVisible();
      if (dialog === 'Histórico de preços') await expect(page.getByRole('dialog').getByText('Digitado na tela')).toBeVisible();
      await check(`janela "${dialog}" em ${viewport.width} px`);
      await page.keyboard.press('Escape');
    }

    await page.goto('/catalog/fornecedores');
    await page.getByRole('button', { name: 'Editar Fornecedor acessível' }).click();
    await check(`janela "Editar fornecedor" em ${viewport.width} px`);
    await page.getByRole('button', { name: 'Excluir fornecedor' }).click();
    await expect(page.getByRole('dialog', { name: 'Excluir o fornecedor Fornecedor acessível?' })).toBeVisible();
    await check(`janela "Excluir fornecedor" em ${viewport.width} px`);
    await page.keyboard.press('Escape');

    // Os passos da importação; nada é aplicado.
    await page.goto('/catalog/importar');
    await page.getByLabel('Fornecedor', { exact: true }).selectOption({ label: 'Fornecedor acessível' });
    await check(`importação, arquivo, em ${viewport.width} px`);
    const text = 'Código do fornecedor;Nome;Preço\r\nA11Y;Produto acessível;1500,00\r\nNOVO-1;Item novo;10,00\r\nRUIM;Item ruim;x';
    await page.getByLabel('Planilha de preços').setInputFiles({ name: 'precos.csv', mimeType: 'text/csv', buffer: Buffer.from(text, 'utf8') });
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.getByRole('heading', { name: 'Colunas' })).toBeFocused();
    await check(`importação, colunas, em ${viewport.width} px`);
    await page.getByRole('button', { name: 'Conferir preços' }).click();
    await page.getByRole('button', { name: 'Criar as que faltam' }).click();
    await expect(page.getByLabel('Categoria padrão')).toBeVisible();
    await check(`importação, conferência, em ${viewport.width} px`);
    await page.getByLabel('Categoria padrão').selectOption({ index: 1 });
    await page.getByRole('button', { name: 'Continuar' }).click();
    await expect(page.getByRole('heading', { name: 'Confirmação' })).toBeFocused();
    await check(`importação, confirmação, em ${viewport.width} px`);

    // A tabela geral, com coluna sem título; nada é aplicado.
    page.once('dialog', (dialog) => void dialog.accept());
    await page.goto('/catalog/importar-tabela');
    const table = priceTable([{ name: 'CABOS' }, { name: 'Cabo acessível', cost: 10, supplier: 'Fornecedor acessivel ltda', date: '03/11/2026', type: 'INFRA' }, { name: 'Cabo ruim', supplier: 'Fornecedor acessivel ltda' }]);
    await page.getByLabel('Tabela de preços').setInputFiles({ name: 'tabela.xlsx', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', buffer: table });
    for (const name of ['Colunas', 'Fornecedores', 'Categorias e markup', 'Conferência', 'Confirmação']) {
      await page.getByRole('button', { name: 'Continuar' }).click();
      await expect(page.getByRole('heading', { name, level: 2 })).toBeFocused();
      await check(`tabela geral, ${name}, em ${viewport.width} px`);
      if (name === 'Categorias e markup') await page.getByLabel(/^Markup: /).selectOption('none');
    }
  }
  await context.close();
});

test('projetos com dados: lista, criação, grade com erro, menu e finalizado, em 1280 e 390 px', async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  const check = async (where: string) => {
    await expectAccessible(page, where);
    expect.soft(await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'), `largura em ${where}`).toBe(0);
  };
  await login(page, seed().owner);
  const { items } = (await (await page.request.get('/api/catalog/categories')).json()) as { items: { id: string }[] };
  const create = async (path: string, data: unknown) => (await apiWrite(page, 'POST', path, data)) as { id: string };
  const supplier = await create('/api/catalog/suppliers', { name: 'Fornecedor de projeto acessível' });
  const product = await create('/api/catalog/products', { name: 'Câmera de projeto acessível', brand: 'Marca Fictícia', manufacturerCode: 'MOD-1', primaryCategoryId: items[0]!.id, categoryIds: [items[0]!.id] });
  await create(`/api/catalog/products/${product.id}/offers`, { supplierId: supplier.id, supplierCode: 'PA', priceCents: 123456 });
  const customer = { name: 'Cliente acessível' };
  const project = await create('/api/projects/', { name: 'Projeto acessível', customer });
  await apiWrite(page, 'PUT', `/api/projects/${project.id}`, { revision: 1, name: 'Projeto acessível', customer, items: [{ productId: product.id, quantity: 2, unitPriceCents: 120000, includedGold: true, includedPremium: false }] });
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    const at = `em ${viewport.width} px`;
    await page.goto('/projects');
    await expect(page.getByRole('row').filter({ hasText: 'Projeto acessível' })).toBeVisible();
    await check(`projetos ${at}`);
    await page.getByRole('button', { name: 'Iniciar projeto' }).click();
    await check(`janela "Iniciar projeto" ${at}`);
    await page.keyboard.press('Escape');

    await page.goto(`/projects/${project.id}`);
    await expect(page.getByLabel('Quantidade de Câmera de projeto acessível')).toHaveValue('2');
    await page.getByRole('button', { name: 'Exportar' }).click();
    await check(`projeto com o menu aberto ${at}`);
    await page.keyboard.press('Escape');
    await page.getByLabel('Só incluídos').uncheck();
    await page.getByLabel('Gold: Câmera de projeto acessível').uncheck();
    await expect(page.getByText('Escolha Gold, Premium ou os dois.')).toBeVisible();
    await check(`projeto com erro ${at}`);
    await page.getByRole('button', { name: 'Descartar' }).click();
    await page.getByRole('button', { name: 'Descartar alterações' }).click();
  }
  await apiWrite(page, 'POST', `/api/projects/${project.id}/finalize`, { revision: 2 });
  await page.goto(`/projects/${project.id}`);
  await expect(page.getByText('Finalizado: dados e itens só para leitura.')).toBeVisible();
  await check('projeto finalizado em 390 px');
  await context.close();
});

test('fotos do projeto: vazia, fila, recusa e grade, em 1280 e 390 px', async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  const check = async (where: string) => {
    await expectAccessible(page, where);
    expect.soft(await page.evaluate('document.documentElement.scrollWidth - document.documentElement.clientWidth'), `largura em ${where}`).toBe(0);
  };
  await login(page, seed().owner);
  for (const viewport of [{ width: 1280, height: 800 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport);
    const at = `em ${viewport.width} px`;
    const { id } = (await apiWrite(page, 'POST', '/api/projects/', { name: 'Fotos acessíveis', customer: { name: 'Cliente acessível' } })) as { id: string };
    await page.goto(`/projects/${id}/fotos`);
    await expect(page.getByText('Nenhuma foto ainda.')).toBeVisible();
    await check(`fotos, vazia, ${at}`);
    await page.getByLabel('Enviar fotos').setInputFiles([1, 2, 3].map((n) => png(`acessivel-${n}.png`, [n * 60, 90, 160])));
    await expect(page.getByRole('heading', { name: '3 de 200 fotos' })).toBeVisible();
    await page.getByLabel('Incluir na proposta: acessivel-1.png').check();
    await page.route('**/photos', () => new Promise<void>(() => {}));
    await page.getByLabel('Enviar fotos').setInputFiles([png('presa.png', [0, 0, 0]), { name: 'IMG_1.HEIC', mimeType: 'image/heic', buffer: Buffer.from('x') }]);
    await expect(page.getByRole('progressbar', { name: 'Envio de presa.png' })).toBeVisible();
    await check(`fotos, com fila e recusa, ${at}`);
    await page.getByRole('button', { name: 'Cancelar envios' }).click();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
  await context.close();
});
