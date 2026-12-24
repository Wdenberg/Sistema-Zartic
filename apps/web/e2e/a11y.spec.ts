import AxeBuilder from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { login, newPage, seed } from './session.ts';

/**
 * F07, acessibilidade: axe nas telas principais e nas janelas de formulário, sem violação "serious" ou "critical" (as
 * "moderate" e "minor" não reprovam). Só leitura, com os dados do seed.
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
