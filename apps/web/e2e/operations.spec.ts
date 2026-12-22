import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { readFileSync } from 'node:fs';
import { SEED_FILE, WEB_URL, type Seed } from './env.ts';

/**
 * F04, Atendimentos (`/records`) e Integrações (`/integrations`) em React. Integrações: conexão aguardando
 * configuração, credenciais em branco (400 no campo), sincronização sem credencial (422 em cada etapa, gravada como
 * falha na conferência) e o atalho para a importação de Clientes. Atendimentos: lista com "Carregar mais", filtros de
 * tipo, período e cliente na API, o chamado e a OS, e a ficha técnica sem credencial (422). Quem só consulta não vê
 * ações e recebe 403 ao forçar; quem não tem acesso vê "Área sem permissão" sem chamar a API.
 *
 * O Auvo de verdade nunca é chamado: o E2E não envia credencial válida (a API responderia 400 antes) e, sem credencial
 * gravada, sincronizar e consultar a ficha param no 422. Os atendimentos vêm do seed, gravados direto no banco.
 */

let cached: Seed | undefined;
const seed = (): Seed => (cached ??= JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Seed);

const FORBIDDEN = 'Você não tem permissão para esta operação.';
const NOT_CONFIGURED = 'Configure a API Key e o API Token para conectar o Auvo.';

/** IP próprio por página (o limite das rotas de credencial é por IP), numa faixa que os outros arquivos não usam. */
let nextIp = 1;
async function newPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': `198.21.${Math.floor(nextIp / 250)}.${(nextIp % 250) + 1}` });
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
async function apiWrite(page: Page, method: 'POST' | 'PUT', path: string, data: unknown) {
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === 'zartic_csrf')?.value;
  expect(csrf, 'cookie CSRF').toBeTruthy();
  return page.request.fetch(path, { method, data, headers: { 'X-CSRF-Token': csrf!, Origin: WEB_URL } });
}

const rows = (page: Page) => page.getByRole('list', { name: 'Atendimentos' }).getByRole('listitem');
const row = (page: Page, title: string) => rows(page).filter({ hasText: title });

test('proprietária: integrações sem credencial, sincronização recusada e atendimentos com filtros e ficha', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().owner);

  // Integrações: o menu leva à tela nova; a conexão ainda não foi configurada.
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Integrações' }).click();
  await expect(page).toHaveURL(`${WEB_URL}/integrations`);
  await expect(page.getByRole('heading', { name: 'Integrações', level: 1 })).toBeVisible();
  await expect(page.getByText('Aguardando configuração')).toBeVisible();

  // Credenciais em branco: 400 no campo, com foco; os campos voltam vazios. Nada chega ao Auvo.
  await page.getByRole('button', { name: 'Configurar Auvo' }).click();
  const credentials = page.getByRole('dialog', { name: 'Conectar sua conta Auvo' });
  await credentials.getByLabel('API Key / APP KEY').fill('   ');
  await credentials.getByLabel('API Token').fill('   ');
  await credentials.getByRole('button', { name: 'Testar e salvar conexão' }).click();
  await expect(credentials.getByText('Preencha a API Key e o API Token.').first()).toBeVisible();
  await expect(credentials.getByLabel('API Key / APP KEY')).toBeFocused();
  await expect(credentials.getByLabel('API Key / APP KEY')).toHaveValue('');
  await expect(credentials.getByLabel('API Token')).toHaveValue('');
  await credentials.getByRole('button', { name: 'Fechar janela' }).click();
  await expect(page.getByText('Aguardando configuração')).toBeVisible();

  // Sincronizar sem credencial: cada etapa volta 422 antes de chamar o Auvo, e a falha fica na conferência.
  await page.getByRole('button', { name: 'Sincronizar atendimentos' }).click();
  const sync = page.getByRole('dialog', { name: 'Sincronizar atendimentos' });
  await sync.getByLabel('Competência').fill('2026-11');
  await sync.getByRole('button', { name: 'Iniciar sincronização' }).click();
  await expect(sync.getByText('A sincronização precisa de conferência · novembro de 2026')).toBeVisible();
  await expect(sync.getByText(NOT_CONFIGURED)).toHaveCount(2);
  await sync.getByRole('button', { name: 'Fechar', exact: true }).click();
  const november = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'novembro de 2026' }) });
  await expect(november.getByText('Falha na consulta')).toHaveCount(2);
  await expect(november.getByText(NOT_CONFIGURED)).toHaveCount(2);

  // O atalho abre a importação na tela de Clientes, sem nada na URL.
  await page.getByRole('link', { name: 'Importar clientes' }).click();
  await expect(page).toHaveURL(`${WEB_URL}/customers`);
  await expect(page.getByRole('dialog', { name: 'Importar clientes' })).toBeVisible();
  await page.getByRole('dialog', { name: 'Importar clientes' }).getByRole('button', { name: 'Fechar janela' }).click();

  // Atendimentos: 50 por página, "Carregar mais" traz o resto.
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Atendimentos' }).click();
  await expect(page).toHaveURL(`${WEB_URL}/records`);
  await expect(page.getByRole('heading', { name: 'Atendimentos', level: 1 })).toBeVisible();
  await expect(rows(page)).toHaveCount(50);
  await expect(row(page, 'Visita E2E 052')).toContainText('Residencial Atendimento E2E');
  await expect(row(page, 'Visita E2E 052')).toContainText('Tarefa finalizada');
  await expect(row(page, 'Visita E2E 052')).toContainText('OS 9052');
  // A conferência da sincronização aparece também aqui.
  await expect(page.getByRole('region', { name: 'Conferência da sincronização' })).toContainText(NOT_CONFIGURED);
  await page.getByRole('button', { name: 'Carregar mais' }).click();
  await expect(rows(page)).toHaveCount(54);
  await expect(page.getByRole('button', { name: 'Carregar mais' })).toBeHidden();

  // Tipo: vai para a URL e para a API.
  await page.getByLabel('Tipo').selectOption('ticket');
  await expect(page).toHaveURL(`${WEB_URL}/records?kind=ticket`);
  await expect(rows(page)).toHaveCount(1);
  await expect(row(page, 'Chamado E2E sem imagem')).toContainText('Cliente 999 do Auvo, não importado');
  await row(page, 'Chamado E2E sem imagem').getByRole('button').click();
  let detail = page.getByRole('dialog', { name: 'Chamado E2E sem imagem' });
  await expect(detail.getByText(/ainda precisam ser mapeados e validados/)).toBeVisible();
  await expect(detail.getByRole('button', { name: /ficha do Auvo/ })).toHaveCount(0);
  await detail.getByRole('button', { name: 'Fechar', exact: true }).click();

  // Período: dias inclusivos, na API.
  await page.getByLabel('Tipo').selectOption('');
  await page.getByLabel('De', { exact: true }).fill('2026-11-25');
  await page.getByLabel('Até', { exact: true }).fill('2026-11-26');
  await expect(page).toHaveURL(`${WEB_URL}/records?from=2026-11-25&to=2026-11-26`);
  await expect(rows(page)).toHaveCount(4);

  // Busca (D10): número exato, responsável ou cliente, na API e fora da URL; combina com o período.
  const search = page.getByRole('searchbox', { name: 'Buscar atendimentos' });
  await search.fill('9051');
  await expect(rows(page)).toHaveCount(1);
  await expect(row(page, 'Visita E2E 051')).toBeVisible();
  await page.getByLabel('De', { exact: true }).fill('');
  await page.getByLabel('Até', { exact: true }).fill('');
  await search.fill('central e2e');
  await expect(rows(page)).toHaveCount(1);
  await expect(row(page, 'Chamado E2E sem imagem')).toBeVisible();
  await search.fill('RESIDENCIAL ATENDIMENTO');
  await expect(rows(page)).toHaveCount(50);
  await search.fill('Visita E2E 051');
  await expect(page.getByText('Nenhum atendimento nesta seleção.')).toBeVisible();
  await expect(page).toHaveURL(`${WEB_URL}/records`);
  await search.fill('');
  await page.getByLabel('De', { exact: true }).fill('2026-11-25');
  await page.getByLabel('Até', { exact: true }).fill('2026-11-26');
  await expect(rows(page)).toHaveCount(4);

  // A ficha da OS: sem credencial, 422 na janela.
  await row(page, 'Visita E2E 052').getByRole('button').click();
  detail = page.getByRole('dialog', { name: 'Visita E2E 052' });
  await expect(detail.getByText('A ficha técnica desta OS ainda não foi consultada no Auvo.')).toBeVisible();
  await detail.getByRole('button', { name: 'Consultar ficha do Auvo' }).click();
  await expect(detail.getByRole('alert')).toContainText(NOT_CONFIGURED);
  await detail.getByRole('button', { name: 'Fechar', exact: true }).click();

  // O endereço antigo leva à tela nova.
  await page.goto('/#/records');
  await expect(page).toHaveURL(`${WEB_URL}/records`);
  await page.goto('/#/integrations');
  await expect(page).toHaveURL(`${WEB_URL}/integrations`);
  await context.close();
});

test('só consulta: vê e filtra por cliente, sem ações; escritas forçadas voltam 403', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().recordsViewer);

  await page.goto('/integrations');
  await expect(page.getByRole('heading', { name: 'Integrações', level: 1 })).toBeVisible();
  await expect(page.getByText('Aguardando configuração')).toBeVisible();
  for (const name of ['Configurar Auvo', 'Atualizar conexão', 'Sincronizar atendimentos']) await expect(page.getByRole('button', { name })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Importar clientes' })).toHaveCount(0);

  const put = await apiWrite(page, 'PUT', '/api/integrations/auvo/credentials', { apiKey: 'chave-ficticia', apiToken: 'token-ficticio' });
  expect(put.status()).toBe(403);
  expect(((await put.json()) as { error: { message: string } }).error.message).toBe(FORBIDDEN);
  const sync = await apiWrite(page, 'POST', '/api/integrations/auvo/sync', { resource: 'tasks', period: '2026-11' });
  expect(sync.status()).toBe(403);
  expect(((await sync.json()) as { error: { message: string } }).error.message).toBe(FORBIDDEN);

  // Filtro por cliente: a busca fica na tela; na URL vai só o UUID.
  await page.goto('/records');
  await expect(rows(page)).toHaveCount(50);
  await page.getByLabel('Filtrar por cliente').fill('Residencial Atendimento');
  await page.getByRole('list', { name: 'Clientes encontrados' }).getByRole('button', { name: /Residencial Atendimento E2E/ }).click();
  await expect(page).toHaveURL(/\/records\?customerId=[0-9a-f-]{36}$/);
  expect(page.url()).not.toContain('Residencial');
  await expect(page.getByRole('button', { name: 'Limpar cliente' })).toBeVisible();
  await page.getByLabel('De', { exact: true }).fill('2026-10-01');
  await page.getByLabel('Até', { exact: true }).fill('2026-10-31');
  await expect(rows(page)).toHaveCount(1);

  // A ficha gravada aparece; consultar de novo é de quem edita.
  await row(page, 'Visita E2E de outubro').getByRole('button').click();
  const detail = page.getByRole('dialog', { name: 'Visita E2E de outubro' });
  await expect(detail.getByText('Relato fictício de outubro.')).toBeVisible();
  await expect(detail.getByText('Equipamento testado?')).toBeVisible();
  await expect(detail.getByRole('button', { name: /ficha do Auvo/ })).toHaveCount(0);

  const list = await page.request.get('/api/operations?kind=task&from=2026-10-01&to=2026-10-31');
  const id = ((await list.json()) as { items: { id: string }[] }).items[0]?.id;
  expect(id).toBeTruthy();
  const fetchDetail = await apiWrite(page, 'POST', `/api/operations/${id}/technical-detail`, {});
  expect(fetchDetail.status()).toBe(403);
  expect(((await fetchDetail.json()) as { error: { message: string } }).error.message).toBe(FORBIDDEN);
  await context.close();
});

test('sem acesso a Atendimentos e Integrações: "Área sem permissão", sem chamar a API dessas áreas', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().member);
  const calls: string[] = [];
  page.on('request', (request) => {
    const path = new URL(request.url()).pathname;
    if (path.startsWith('/api/operations') || path.startsWith('/api/integrations')) calls.push(path);
  });

  await page.goto('/records');
  await expect(page.getByRole('heading', { name: 'Área sem permissão' })).toBeVisible();
  await page.goto('/integrations');
  await expect(page.getByRole('heading', { name: 'Área sem permissão' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Atendimentos' })).toHaveCount(0);
  expect(calls).toEqual([]);
  await context.close();
});
