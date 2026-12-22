import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { readFileSync } from 'node:fs';
import { SEED_FILE, WEB_URL, type Seed } from './env.ts';

/**
 * F04, Visão geral (`/`) e Artigos 360 (`/articles`) em React, sem nenhum script legado na página. A proprietária vê
 * os indicadores de `GET /api/overview` e vai de um deles à área; abre os artigos pelo menu e pelo endereço antigo,
 * busca, lê um artigo em `/articles/<id>` e volta. O membro sem `articles:view` vê "Área sem permissão" e recebe 403
 * ao forçar a leitura.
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
