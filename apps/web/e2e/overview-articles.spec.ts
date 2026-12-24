import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { readFileSync } from 'node:fs';
import { SEED_FILE, WEB_URL, type Seed } from './env.ts';

/**
 * F04, Visão geral (`/`) e Artigos 360 (`/articles`) em React, sem nenhum script legado na página. A proprietária vê
 * os indicadores de `GET /api/overview` e vai de um deles à área; abre os artigos pelo menu e pelo endereço antigo,
 * busca, lê um artigo em `/articles/<id>` e volta. O membro sem `articles:view` vê "Área sem permissão" e recebe 403
 * ao forçar a leitura. A proprietária também cria, edita, desativa, reativa e exclui um artigo pela tela (RF-72 a RF-74), com
 * uma imagem e um PDF (RF-75).
 */

let cached: Seed | undefined;
const seed = (): Seed => (cached ??= JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Seed);

const FORBIDDEN = 'Você não tem permissão para esta operação.';

/** IP próprio por página (o login tem limite por IP), numa faixa que os outros arquivos não usam. */
let nextIp = 1;
async function newPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': `198.25.${Math.floor(nextIp / 250)}.${(nextIp % 250) + 1}` });
  nextIp += 1;
  return page;
}

async function login(page: Page, user: { email: string; password: string }) {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(user.email);
  await page.getByLabel('Senha').fill(user.password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('navigation', { name: 'Principal' })).toBeVisible();
}

const stat = (page: Page, label: string) => page.locator('.overview-stats .stat').filter({ hasText: label });
const two = (n: number) => String(n).padStart(2, '0');

test('proprietária: indicadores da API, ida à área, artigos pelo menu e pelo endereço antigo', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  const legacyScripts: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/legacy/')) legacyScripts.push(request.url());
  });
  await login(page, seed().owner);

  // Visão geral: os números são os da API, e nenhum script legado é carregado.
  await expect(page).toHaveURL(`${WEB_URL}/`);
  await expect(page.getByRole('heading', { name: 'Uma visão de toda a operação.' })).toBeVisible();
  const overview = (await (await page.request.get('/api/overview')).json()) as {
    customers: { active: number };
    operations: { tasks: number; tickets: number };
    sync: { failed: number };
    processes: { late: number } | null;
  };
  await expect(stat(page, 'Clientes ativos').locator('strong')).toHaveText(two(overview.customers.active));
  await expect(stat(page, 'Tarefas (OS)').locator('strong')).toHaveText(two(overview.operations.tasks));
  await expect(stat(page, 'Chamados').locator('strong')).toHaveText(two(overview.operations.tickets));
  await expect(stat(page, 'Sincronizações com falha').locator('strong')).toHaveText(two(overview.sync.failed));
  expect(overview.processes).not.toBeNull();
  await expect(stat(page, 'Processos atrasados').locator('strong')).toHaveText(two(overview.processes!.late));
  await expect(page.locator('#modal, #toast')).toHaveCount(0);
  expect(legacyScripts).toEqual([]);

  // Cada indicador leva à área dele.
  await stat(page, 'Clientes ativos').click();
  await expect(page).toHaveURL(`${WEB_URL}/customers`);
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Visão geral' }).click();
  await expect(page).toHaveURL(`${WEB_URL}/`);

  // Artigos: pelo menu, pelo endereço antigo, busca e leitura.
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Artigos 360' }).click();
  await expect(page).toHaveURL(`${WEB_URL}/articles`);
  await page.goto('/#/articles');
  await expect(page).toHaveURL(`${WEB_URL}/articles`);
  await expect(page.locator('.article-card')).toHaveCount(8);
  await page.getByLabel('Pesquisar artigos').fill('camera');
  await expect(page.getByRole('link', { name: /O acesso facial não reconheceu/ })).toHaveCount(0);
  await expect(page).toHaveURL(`${WEB_URL}/articles`);
  await page.getByRole('link', { name: /Uma câmera ficou sem imagem\?/ }).click();
  await expect(page).toHaveURL(`${WEB_URL}/articles/cameras`);
  const dialog = page.getByRole('dialog', { name: 'Uma câmera ficou sem imagem?' });
  await expect(dialog.getByText('CFTV · 4 min de leitura')).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'Observe o alcance da falha' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).toHaveURL(`${WEB_URL}/articles`);
  await expect(dialog).toHaveCount(0);

  // O link de um artigo abre direto; um id que não existe avisa e mostra a lista.
  await page.goto('/articles/rede');
  await expect(page.getByRole('dialog', { name: 'Equipamentos de rede sem conexão' })).toBeVisible();
  await page.goto('/articles/nao-existe');
  await expect(page.getByRole('alert').filter({ hasText: 'Artigo não encontrado.' })).toBeVisible();
  await expect(page.locator('.article-card')).toHaveCount(8);

  await context.close();
});

/** PNG de verdade (1×1): o navegador precisa conseguir abrir a imagem. */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const PDF = Buffer.from('%PDF-1.4\n%%EOF\n');

test('proprietária: cria, edita, desativa, reativa e exclui um artigo', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().owner);
  await page.goto('/articles');
  await page.getByRole('button', { name: 'Novo artigo' }).click();
  const form = page.getByRole('dialog', { name: 'Novo artigo' });
  await form.getByLabel('Título', { exact: true }).fill('Artigo do E2E');
  await form.getByLabel('Categoria').fill('Teste');
  await form.getByLabel('Resumo').fill('Resumo fictício.');
  await form.getByLabel('Introdução').fill('Introdução fictícia.');
  await form.getByLabel('Título da seção').fill('Passos');
  await form.getByLabel('Formato').selectOption('Lista de passos');
  await form.getByLabel('Passos (um por linha)').fill('Primeiro.\nSegundo.');
  await form.getByLabel('Adicionar imagem ou PDF').setInputFiles([
    { name: 'planta-e2e.png', mimeType: 'image/png', buffer: PNG },
    { name: 'manual-e2e.pdf', mimeType: 'application/pdf', buffer: PDF },
  ]);
  await form.getByRole('button', { name: 'Salvar artigo' }).click();
  await expect(page.getByText('Artigo "Artigo do E2E" criado.')).toBeVisible();

  const card = page.getByRole('link', { name: /Artigo do E2E/ });
  await card.click();
  await expect(page).toHaveURL(`${WEB_URL}/articles/artigo-do-e2e`);
  await expect(page.getByRole('dialog').locator('ol li')).toHaveText(['Primeiro.', 'Segundo.']);
  // A imagem abre de fato (CSP e sessão), e o PDF baixa com o nome dele.
  const image = page.getByRole('img', { name: 'planta-e2e' });
  await expect.poll(() => image.evaluate((el) => (el as unknown as { naturalWidth: number }).naturalWidth)).toBe(1);
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'manual-e2e.pdf (PDF)' }).click();
  expect((await download).suggestedFilename()).toBe('manual-e2e.pdf');
  await page.getByRole('button', { name: 'Editar' }).click();
  await page.getByLabel('Título', { exact: true }).fill('Artigo do E2E, revisto');
  await page.getByRole('button', { name: 'Remover planta-e2e.png' }).click();
  await page.getByRole('button', { name: 'Salvar artigo' }).click();
  await expect(page.getByText('Artigo "Artigo do E2E, revisto" salvo.')).toBeVisible();

  await card.click();
  await expect(page.getByRole('button', { name: 'manual-e2e.pdf (PDF)' })).toBeVisible();
  await expect(image).toHaveCount(0);
  await page.keyboard.press('Escape');

  // Desativado: sai da lista e do que a API entrega a quem só lê; volta ao reativar.
  await card.click();
  await page.getByRole('button', { name: 'Desativar' }).click();
  await expect(card).toHaveCount(0);
  const active = (await (await page.request.get('/api/articles')).json()) as { items: { id: string }[] };
  expect(active.items.map((a) => a.id)).not.toContain('artigo-do-e2e');
  await page.getByLabel('Situação').selectOption('Desativados');
  await card.click();
  await page.getByRole('button', { name: 'Reativar' }).click();
  await expect(card).toHaveCount(0);
  await page.getByLabel('Situação').selectOption('Ativos');

  // Excluir deixa a lista como estava: os outros cenários contam os 8 artigos do seed.
  await card.click();
  await page.getByRole('button', { name: 'Excluir', exact: true }).click();
  await page.getByRole('button', { name: 'Excluir de vez' }).click();
  await expect(page.getByText('Artigo "Artigo do E2E, revisto" excluído.')).toBeVisible();
  await expect(page.locator('.article-card')).toHaveCount(8);
  await context.close();
});

test('membro sem Artigos: "Área sem permissão" sem chamar /api/articles; leitura forçada recebe 403', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  const articleCalls: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/articles') articleCalls.push(request.url());
  });
  await login(page, seed().member);

  // A visão geral mostra os números, mas só leva às áreas liberadas (o membro vê Clientes, não Atendimentos).
  await expect(page.getByRole('heading', { name: 'Uma visão de toda a operação.' })).toBeVisible();
  await expect(page.locator('.overview-stats a.stat').filter({ hasText: 'Clientes ativos' })).toHaveAttribute('href', '/customers');
  await expect(page.locator('.overview-stats a.stat').filter({ hasText: 'Chamados' })).toHaveCount(0);
  await expect(stat(page, 'Processos atrasados')).toHaveCount(0);

  for (const path of ['/articles', '/#/articles']) {
    await page.goto(path);
    await expect(page).toHaveURL(`${WEB_URL}/articles`);
    await expect(page.getByRole('heading', { name: 'Área sem permissão' })).toBeVisible();
  }
  expect(articleCalls).toEqual([]);

  const forced = await page.request.get('/api/articles');
  expect(forced.status()).toBe(403);
  expect(((await forced.json()) as { error: { code: string; message: string } }).error).toMatchObject({ code: 'FORBIDDEN', message: FORBIDDEN });
  await context.close();
});
