import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { readFileSync } from 'node:fs';
import { SEED_FILE, WEB_URL, type Seed } from './env.ts';

/**
 * F04, Clientes em React (`/customers`): cadastro com erro de campo, importação de CSV (criação e atualização pelo ID),
 * modelo para baixar, busca e situação filtradas na API, "Carregar mais" com cursor e a consulta ao Auvo sem credencial
 * (422, antes de qualquer chamada ao Auvo). A consulta sem `customers:edit` (ações escondidas e 403 forçado) e quem não
 * tem `customers:view`. Dados fictícios; o Auvo de verdade nunca é chamado.
 */

let cached: Seed | undefined;
const seed = (): Seed => (cached ??= JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Seed);

const FORBIDDEN = 'Você não tem permissão para esta operação.';

/** IP próprio por página (o limite das rotas de credencial é por IP), numa faixa que os outros arquivos não usam. */
let nextIp = 1;
async function newPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': `198.20.${Math.floor(nextIp / 250)}.${(nextIp % 250) + 1}` });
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

/** Escrita direta na API com a sessão da página: o mesmo cookie, o header CSRF e a Origin que o app manda. */
async function apiPost(page: Page, path: string, data: unknown) {
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === 'zartic_csrf')?.value;
  expect(csrf, 'cookie CSRF').toBeTruthy();
  return page.request.fetch(path, { method: 'POST', data, headers: { 'X-CSRF-Token': csrf!, Origin: WEB_URL } });
}

const csv = (name: string, text: string) => ({ name, mimeType: 'text/csv', buffer: Buffer.from(text, 'utf8') });
const row = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });

test('proprietária: cadastra, importa e reimporta CSV, filtra na API, pagina e consulta o Auvo sem credencial', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().owner);

  // O menu leva à tela nova, carregada sob demanda.
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Clientes' }).click();
  await expect(page).toHaveURL(`${WEB_URL}/customers`);
  await expect(page.getByRole('heading', { name: 'Clientes', level: 1 })).toBeVisible();

  // Cadastro: nome só com espaços volta 400 no campo; corrigido, salva.
  await page.getByRole('button', { name: 'Novo cliente' }).click();
  const form = page.getByRole('dialog', { name: 'Cadastrar cliente' });
  await form.getByLabel('Nome do cliente').fill('   ');
  await form.getByLabel('CNPJ / documento (opcional)').fill('11.222.333/0001-44');
  await form.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await expect(form.getByText('Todo cliente precisa ter nome.')).toBeVisible();
  await expect(form.getByLabel('Nome do cliente')).toBeFocused();
  await form.getByLabel('Nome do cliente').fill('Cliente E2E Manual');
  await form.getByLabel('Cidade (opcional)').fill('Recife');
  await form.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await expect(page.getByText('Cliente Cliente E2E Manual cadastrado.')).toBeVisible();
  await expect(row(page, 'Cliente E2E Manual')).toContainText('Cadastro manual');

  // Modelo CSV.
  await page.getByRole('button', { name: 'Importar clientes' }).click();
  let dialog = page.getByRole('dialog', { name: 'Importar clientes' });
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'Baixar modelo CSV' }).click();
  expect((await download).suggestedFilename()).toBe('Zartic_Modelo_Clientes.csv');

  // Importação: 55 clientes do Auvo por CSV (mais de uma página da lista), um deles inativo.
  const lines = Array.from({ length: 55 }, (_, i) => {
    const n = String(i + 1).padStart(3, '0');
    return i === 0 ? `E2E-${n};Condomínio E2E ${n};00.000.000/0001-91;Olinda;sim` : `E2E-${n};Condomínio E2E ${n};;Recife;${i === 1 ? 'nao' : 'sim'}`;
  });
  const file = ['auvo_id;nome;cnpj;cidade;ativo', ...lines].join('\r\n');
  await dialog.getByLabel('Arquivo CSV com os clientes').setInputFiles(csv('carteira.csv', file));
  await expect(dialog.getByText('clientes em carteira.csv')).toBeVisible();
  await expect(dialog.getByText(/O arquivo tem a coluna auvo_id/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Importar 55 clientes' }).click();
  await expect(page.getByText('Importação concluída: 55 novos, 0 atualizados e 0 sem mudança.')).toBeVisible();
  await expect(dialog).toBeHidden();

  // Reimportação: mesmo ID e origem atualiza, sem duplicar.
  await page.getByRole('button', { name: 'Importar clientes' }).click();
  dialog = page.getByRole('dialog', { name: 'Importar clientes' });
  await dialog
    .getByLabel('Arquivo CSV com os clientes')
    .setInputFiles(csv('ajuste.csv', 'auvo_id;nome;cidade\nE2E-003;Condomínio E2E 003;Paulista\nE2E-004;Condomínio E2E 004;Recife'));
  await dialog.getByRole('button', { name: 'Importar 2 clientes' }).click();
  await expect(page.getByText('Importação concluída: 0 novos, 1 atualizado e 1 sem mudança.')).toBeVisible();

  // Paginação por cursor: 50 por página, "Carregar mais" traz o resto.
  const search = page.getByRole('searchbox', { name: 'Buscar clientes' });
  await search.fill('Condomínio E2E');
  // A lista anterior fica na tela até a busca chegar: espera o cliente manual (fora da busca) sair.
  await expect(row(page, 'Cliente E2E Manual')).toHaveCount(0);
  await expect(page.getByText('Buscando…')).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Carregar mais' })).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(50);
  await page.getByRole('button', { name: 'Carregar mais' }).click();
  await expect(page.locator('tbody tr')).toHaveCount(55);
  await expect(page.getByRole('button', { name: 'Carregar mais' })).toBeHidden();
  await expect(row(page, 'Condomínio E2E 003')).toContainText('Paulista');

  // Busca pelos dígitos do documento (na API); a busca não vai para a URL.
  await search.fill('000191');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(row(page, 'Condomínio E2E 001')).toBeVisible();
  await expect(page).toHaveURL(`${WEB_URL}/customers`);

  // ID do Auvo inteiro e cidade (D8), também só na API.
  await search.fill('E2E-007');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(row(page, 'Condomínio E2E 007')).toBeVisible();
  await search.fill('paulista');
  await expect(row(page, 'Condomínio E2E 003')).toBeVisible();
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page).toHaveURL(`${WEB_URL}/customers`);

  // Situação: vai para a URL e para a API.
  await search.fill('Condomínio E2E');
  await page.getByLabel('Situação').selectOption('false');
  await expect(page).toHaveURL(`${WEB_URL}/customers?active=false`);
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(row(page, 'Condomínio E2E 002')).toContainText('Inativo');

  // Sem resultado.
  await search.fill('Nenhum cliente com este nome');
  await expect(page.getByText('Nenhum cliente encontrado.')).toBeVisible();

  // Auvo sem credencial: 422 da API, antes de qualquer chamada ao Auvo, com o caminho para Integrações.
  await page.getByRole('button', { name: 'Importar clientes' }).click();
  dialog = page.getByRole('dialog', { name: 'Importar clientes' });
  await dialog.getByRole('button', { name: 'Consultar clientes do Auvo' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Configure a API Key e o API Token para conectar o Auvo.');
  await expect(dialog.getByRole('link', { name: 'Abrir Integrações' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();

  // O favorito antigo vai para a tela nova.
  await page.goto('/#/customers');
  await expect(page).toHaveURL(`${WEB_URL}/customers`);
  await expect(page.getByRole('heading', { name: 'Clientes', level: 1 })).toBeVisible();
  await context.close();
});

test('consulta (customers:view): vê a carteira sem ações; cadastro e importação forçados voltam 403', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().member);

  await page.goto('/customers');
  await expect(page.getByRole('heading', { name: 'Clientes', level: 1 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Atualizar' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Novo cliente' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Importar clientes' })).toHaveCount(0);

  for (const [path, data] of [
    ['/api/customers', { name: 'Forçado E2E' }],
    ['/api/customers/import', { source: 'csv', customers: [{ sourceId: 'F-1', name: 'Forçado E2E' }] }],
    ['/api/integrations/auvo/customers-preview', {}],
  ] as const) {
    const forced = await apiPost(page, path, data);
    expect(forced.status(), path).toBe(403);
    expect(((await forced.json()) as { error: { code: string; message: string } }).error).toMatchObject({ code: 'FORBIDDEN', message: FORBIDDEN });
  }
  await context.close();
});

test('sem customers:view: /customers e o favorito /#/customers mostram "Área sem permissão" sem consultar clientes', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  const customerCalls: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/customers')) customerCalls.push(request.url());
  });
  await login(page, seed().adminViewer);

  for (const path of ['/customers', '/#/customers']) {
    await page.goto(path);
    await expect(page).toHaveURL(`${WEB_URL}/customers`);
    await expect(page.getByRole('heading', { name: 'Área sem permissão' })).toBeVisible();
  }
  expect(customerCalls).toEqual([]);
  await context.close();
});
