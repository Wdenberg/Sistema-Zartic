import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { readFileSync } from 'node:fs';
import { SEED_FILE, WEB_URL, type Seed } from './env.ts';

/**
 * F03 de ponta a ponta: login, convite, bootstrap e menu por escopo, com a API local e o banco semeado por
 * `seed.setup.ts`. A renovação da sessão e o logout ficam em `session.spec.ts`, nos três motores.
 */

let cached: Seed | undefined;
/** Lido sob demanda: o arquivo nasce no projeto `setup`, depois de os testes serem listados. */
const seed = (): Seed => (cached ??= JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Seed);

const INVALID_INVITE = 'Convite inválido ou expirado. Peça um novo convite ao administrador.';
const REQUEST_ID = /^[A-Za-z0-9._:-]{8,64}$/;

// Cada teste num IP próprio (X-Forwarded-For, aceito do proxy local): o limite de 10/min das rotas de credencial é por IP.
test.beforeEach(async ({ page }, testInfo) => {
  let hash = 0;
  for (const char of testInfo.testId) hash = (hash * 31 + char.charCodeAt(0)) % 250;
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': `198.18.${testInfo.retry}.${hash + 1}` });
});

const nav = (page: Page) => page.getByRole('navigation', { name: 'Principal' });

async function login(page: Page, user: { email: string; password: string }) {
  await page.getByLabel('E-mail').fill(user.email);
  await page.getByLabel('Senha').fill(user.password);
  await page.getByRole('button', { name: 'Entrar' }).click();
}

async function expectRequestIdInDetails(page: Page) {
  const alert = page.getByRole('alert');
  await alert.getByText('Detalhes').click();
  await expect(alert.locator('code')).toHaveText(REQUEST_ID);
}

test('login com erro: a mensagem da API e o código em "Detalhes", sem sair de /login', async ({ page }) => {
  await page.goto('/login');
  await login(page, { email: 'ninguem@e2e.invalid', password: 'frase qualquer sem conta' });

  await expect(page.getByRole('alert')).toContainText('E-mail ou senha inválidos.');
  await expectRequestIdInDetails(page);
  await expect(page).toHaveURL(`${WEB_URL}/login`);
});

test('login ok: segue para o next; o endereço antigo /#/home vira /', async ({ page }) => {
  await page.goto('/login?next=%2F%23%2Fhome');
  await login(page, seed().member);

  await expect(page).toHaveURL(`${WEB_URL}/`);
  await expect(nav(page).getByRole('link', { name: 'Visão geral' })).toHaveAttribute('aria-current', 'page');
});

test('/login com sessão válida vai direto para o next (endereço antigo: /#/customers → /customers); next de outra origem vira /', async ({ page }) => {
  await page.goto('/login');
  await login(page, seed().member);
  await expect(nav(page)).toBeVisible();

  await page.goto('/login?next=%2F%23%2Fcustomers');
  await expect(page).toHaveURL(`${WEB_URL}/customers`);
  await expect(nav(page).getByRole('link', { name: 'Clientes' })).toHaveAttribute('aria-current', 'page');

  await page.goto('/login?next=https%3A%2F%2Foutro.invalid%2F');
  await expect(page).toHaveURL(`${WEB_URL}/`);
  await expect(nav(page)).toBeVisible();
});

test('convite vencido: o token sai da barra, a política aparece antes e a API orienta a pedir outro convite', async ({ page }) => {
  await page.goto(`/convite#token=${seed().expiredInviteToken}`);

  await expect(page).toHaveURL(`${WEB_URL}/convite`);
  await expect(page.getByText(/A senha precisa ter de 10 a 128 caracteres/)).toBeVisible();
  await page.getByLabel('Nova senha', { exact: true }).fill('tucano verde lê mapas');
  await page.getByLabel('Confirme a nova senha').fill('tucano verde lê mapas');
  await page.getByRole('button', { name: 'Definir senha e entrar' }).click();

  await expect(page.getByRole('alert')).toContainText(INVALID_INVITE);
  await expectRequestIdInDetails(page);
  await expect(page).toHaveURL(`${WEB_URL}/convite`);
});

test('convite válido: define a senha e entra no sistema', async ({ page }) => {
  await page.goto(`/convite#token=${seed().freshInviteToken}`);
  await expect(page).toHaveURL(`${WEB_URL}/convite`);

  await page.getByLabel('Nova senha', { exact: true }).fill('coruja calma sobe escadas');
  await page.getByLabel('Confirme a nova senha').fill('coruja calma sobe escadas');
  await page.getByRole('button', { name: 'Definir senha e entrar' }).click();

  await expect(page).toHaveURL(`${WEB_URL}/`);
  await expect(nav(page)).toBeVisible();
});

test('menu por escopo: o membro vê só Visão geral e Clientes; a proprietária vê Administração', async ({ browser }) => {
  const member = await browser.newPage();
  await member.setExtraHTTPHeaders({ 'X-Forwarded-For': '198.18.254.1' });
  await member.goto('/login');
  await login(member, seed().member);
  await expect(nav(member).getByRole('link')).toHaveText(['Visão geral', 'Clientes']);

  await member.goto('/#/admin');
  await expect(member.getByRole('heading', { name: 'Área sem permissão' })).toBeVisible();
  await member.close();

  const owner = await browser.newPage();
  await owner.setExtraHTTPHeaders({ 'X-Forwarded-For': '198.18.254.2' });
  await owner.goto('/login');
  await login(owner, seed().owner);
  await expect(nav(owner).getByRole('link', { name: 'Administração' })).toBeVisible();
  await owner.close();
});
