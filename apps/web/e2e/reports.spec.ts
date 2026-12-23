import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { readFileSync } from 'node:fs';
import { SEED_FILE, WEB_URL, type Seed } from './env.ts';

/**
 * F04, Relatórios técnicos (`/reports`) em React, com o relatório pronto da API. A proprietária escolhe o cliente e a
 * competência (só UUID e datas na URL), filtra o registro consolidado, confere a ficha de uma OS (e recarrega depois
 * de um 409 sem perder o que digitou), grava a revisão do período, exporta o CSV, imprime e tenta consultar as fichas
 * no Auvo (sem credencial, 422 na primeira). Quem só consulta abre o relatório pela lista de Clientes, sem ações, e
 * recebe 403 ao forçar; quem não tem acesso vê "Área sem permissão" sem chamar a API.
 *
 * Os atendimentos vêm do seed (52 visitas de novembro de 2026 do "Residencial Atendimento E2E"); o Auvo nunca é chamado.
 */

let cached: Seed | undefined;
const seed = (): Seed => (cached ??= JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Seed);

const CUSTOMER = 'Residencial Atendimento E2E';
const FORBIDDEN = 'Você não tem permissão para esta operação.';
const NOT_CONFIGURED = 'Configure a API Key e o API Token para conectar o Auvo.';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** IP próprio por página (o limite das rotas é por IP), numa faixa que os outros arquivos não usam. */
let nextIp = 1;
async function newPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': `198.22.${Math.floor(nextIp / 250)}.${(nextIp % 250) + 1}` });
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
async function apiPut(page: Page, path: string, data: unknown) {
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === 'zartic_csrf')?.value;
  expect(csrf, 'cookie CSRF').toBeTruthy();
  return page.request.fetch(path, { method: 'PUT', data, headers: { 'X-CSRF-Token': csrf!, Origin: WEB_URL } });
}

type ReportBody = {
  operations: { id: string; sourceId: string; review: { revision: number; review: Record<string, unknown> & { occurrences: Record<string, unknown>[] } } | null }[];
};

/** O relatório de novembro pela API, com a sessão da página (para achar a OS e a revisão atual). */
async function novemberReport(page: Page, customerId: string): Promise<ReportBody> {
  const response = await page.request.get(`/api/reports/${customerId}?from=2026-11-01&to=2026-11-30`);
  expect(response.status(), await response.text()).toBe(200);
  return (await response.json()) as ReportBody;
}

const customerIdOf = (page: Page) => new URL(page.url()).searchParams.get('customerId') ?? '';
const paper = (page: Page) => page.getByRole('article', { name: `Relatório técnico de ${CUSTOMER}` });
const register = (page: Page) => paper(page).getByRole('region', { name: '4. Registro consolidado de atendimentos' });

test('proprietária: cliente e competência, ficha conferida com 409, revisão do período, CSV, impressão e consulta no Auvo', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().owner);

  // O menu leva à tela nova; sem cliente, o convite para escolher.
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Relatórios mensais' }).click();
  await expect(page).toHaveURL(`${WEB_URL}/reports`);
  await expect(page.getByRole('heading', { name: 'Relatórios técnicos', level: 1 })).toBeVisible();
  await expect(page.getByText('Escolha um cliente para gerar o relatório.')).toBeVisible();

  // Cliente pela busca e competência: só o UUID e o mês na URL.
  await page.getByLabel('Buscar cliente').fill('AT-E2E-1'); // o ID do Auvo (D8)
  await page.getByRole('list', { name: 'Clientes encontrados' }).getByRole('button', { name: new RegExp(CUSTOMER) }).click();
  await page.getByLabel('Competência').fill('2026-11');
  await expect(page).toHaveURL(new RegExp(`^${WEB_URL}/reports\\?customerId=${UUID}&month=2026-11$`));
  expect(page.url()).not.toContain('Residencial');
  const customerId = customerIdOf(page);

  // O documento da API: 52 visitas; a sincronização de novembro não foi concluída (RN-25), e o relatório avisa.
  await expect(paper(page)).toBeVisible();
  await expect(page.getByText(/A sincronização com o Auvo não está completa neste período/)).toBeVisible();
  await expect(register(page).getByText(/^52 de 52 OS nesta lista\./)).toBeVisible();

  // Filtros do registro: dentro do relatório carregado, sem mudar a URL.
  await register(page).getByLabel('Pesquisar').fill('Visita E2E 007');
  await expect(register(page).getByText(/^1 de 52 OS nesta lista\./)).toBeVisible();
  await register(page).getByLabel('Pesquisar').fill('');
  await expect(page).toHaveURL(new RegExp(`month=2026-11$`));

  // Ficha conferida da OS 9001: abre com a sugestão da análise e grava.
  await page.getByRole('button', { name: 'Analisar / completar ficha da OS 9001' }).first().click();
  let sheet = page.getByRole('dialog', { name: 'Ficha técnica · OS 9001' });
  await expect(sheet.getByText(/Esta OS ainda não tem ficha conferida/)).toBeVisible();
  await sheet.getByLabel('Conferido por').fill('Proprietária E2E');
  await sheet.getByRole('button', { name: 'Salvar ficha conferida' }).click();
  await expect(page.getByText('Ficha da OS 9001 conferida e salva. O relatório foi atualizado.')).toBeVisible();
  await expect(sheet).toBeHidden();
  // O relatório relido já traz a ficha conferida.
  await expect(register(page).getByRole('row').filter({ hasText: '9001' })).toContainText('Conferida');

  // 409: outra sessão grava a ficha enquanto a janela está aberta; "Recarregar" mantém o que foi digitado.
  await page.getByRole('button', { name: 'Analisar / completar ficha da OS 9001' }).first().click();
  sheet = page.getByRole('dialog', { name: 'Ficha técnica · OS 9001' });
  await expect(sheet.getByLabel('Conferido por')).toHaveValue('Proprietária E2E');
  const saved = (await novemberReport(page, customerId)).operations.find((operation) => operation.sourceId === '9001');
  expect(saved?.review?.revision).toBe(1);
  const theirs = { ...saved!.review!.review, occurrences: saved!.review!.review.occurrences.map((o) => ({ ...o, diagnosis: 'Diagnóstico da outra sessão' })) };
  expect((await apiPut(page, `/api/reports/reviews/${saved!.id}`, { revision: 1, review: theirs })).status()).toBe(200);

  await sheet.getByLabel('Conferido por').fill('Conferência E2E');
  await sheet.getByRole('button', { name: 'Salvar ficha conferida' }).click();
  await expect(sheet.getByText('Este registro mudou em outra sessão.')).toBeVisible();
  await sheet.getByRole('button', { name: 'Recarregar' }).click();
  await expect(sheet.getByText(/^Versão atual carregada\. Mudou na outra sessão: Equipamentos \/ locais\./)).toBeVisible();
  await expect(sheet.getByLabel('Conferido por')).toHaveValue('Conferência E2E');
  await expect(sheet.getByLabel('Diagnóstico / causa identificada').first()).toHaveValue('Diagnóstico da outra sessão');
  await sheet.getByRole('button', { name: 'Salvar ficha conferida' }).click();
  await expect(page.getByText('Ficha da OS 9001 conferida e salva. O relatório foi atualizado.')).toBeVisible();
  expect((await novemberReport(page, customerId)).operations.find((operation) => operation.sourceId === '9001')?.review?.revision).toBe(3);

  // Revisão do período: responsável e resumo entram no documento.
  await page.getByRole('button', { name: /Revisar resumo \/ conclusão/ }).click();
  const notes = page.getByRole('dialog', { name: 'Revisão do relatório' });
  await notes.getByLabel('Responsável técnico').fill('Responsável Técnico E2E');
  await notes.getByLabel('Resumo gerencial revisado (opcional)').fill('Resumo revisado pela equipe E2E.');
  await notes.getByRole('button', { name: 'Salvar revisão do relatório' }).click();
  await expect(page.getByText('Revisão do relatório salva para este cliente e período.')).toBeVisible();
  await expect(paper(page).getByText('Resumo revisado pela equipe E2E.')).toBeVisible();
  await expect(paper(page).getByText('Responsável Técnico E2E').first()).toBeVisible();

  // CSV gerado pela API.
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Exportar dados' }).click()]);
  expect(download.suggestedFilename()).toBe('relatorio-2026-11-01-2026-11-30.csv');
  const csv = readFileSync((await download.path())!, 'utf8');
  expect(csv.charCodeAt(0)).toBe(0xfeff);
  expect(csv).toContain('Visita E2E 001');

  // Impressão: o relatório inteiro, com o título do documento (o diálogo do navegador fica de fora do teste).
  await register(page).getByLabel('Situação').selectOption('open');
  // No navegador (o tsconfig do e2e não tem a lib DOM): guarda o título e a contagem do registro no momento do print().
  type PrintProbe = {
    printed: string[];
    print: () => void;
    document: { title: string; querySelector: (selector: string) => { textContent: string | null } | null };
  };
  await page.evaluate(() => {
    const target = globalThis as unknown as PrintProbe;
    target.printed = [];
    target.print = () =>
      void target.printed.push(`${target.document.title} | ${target.document.querySelector('#report-register [role="status"]')?.textContent ?? ''}`);
  });
  await page.getByRole('button', { name: 'Relatório completo / PDF' }).click();
  const printed = await page.evaluate(() => (globalThis as unknown as PrintProbe).printed);
  expect(printed).toHaveLength(1);
  expect(printed[0]).toMatch(/^Zartic 360° · Relatório técnico \| 52 de 52 OS/);

  // Consultar as fichas no Auvo: sem credencial, a primeira volta 422 e a consulta para.
  await page.getByRole('button', { name: /Consultar fichas completas e reanalisar/ }).click();
  await expect(page.getByText(NOT_CONFIGURED)).toBeVisible();
  await expect(page.getByText(/^Consulta interrompida depois de 0 de \d+ fichas/)).toBeVisible();

  // O endereço antigo leva à tela nova.
  await page.goto('/#/reports');
  await expect(page).toHaveURL(`${WEB_URL}/reports`);
  await context.close();
});

test('RN-70: texto da ficha sem conferência aparece na tela e some na impressão', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().reportsViewer);
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Clientes' }).click();
  await page.getByRole('searchbox', { name: 'Buscar clientes' }).fill('Residencial Atendimento');
  await page.getByRole('link', { name: `Ver relatório de ${CUSTOMER}` }).click();

  // O seed não tem ficha do Auvo: a resposta real ganha um diagnóstico extraído, ainda não conferido.
  const secret = 'Moradora Fictícia do apto 101';
  await page.route(/\/api\/reports\/[^/]+\?from=2026-11-01/, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as { analysis: { occurrences: Record<string, unknown>[] } };
    Object.assign(body.analysis.occurrences.at(-1)!, { method: 'extracted', diagnosis: secret });
    await route.fulfill({ response, json: body });
  });
  await page.getByLabel('Competência').fill('2026-11');
  await expect(paper(page).getByText(secret).first()).toBeVisible();
  await expect(paper(page).getByText('A conferir na ficha', { exact: true }).first()).toBeHidden();

  await page.emulateMedia({ media: 'print' });
  await expect(paper(page).getByText(secret).first()).toBeHidden();
  await expect(paper(page).getByText('A conferir na ficha', { exact: true }).first()).toBeVisible();
  await context.close();
});

test('só consulta: abre pela lista de Clientes, sem ações; escritas forçadas voltam 403', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().reportsViewer);

  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Clientes' }).click();
  await page.getByRole('searchbox', { name: 'Buscar clientes' }).fill('Residencial Atendimento');
  await page.getByRole('link', { name: `Ver relatório de ${CUSTOMER}` }).click();
  await expect(page).toHaveURL(new RegExp(`^${WEB_URL}/reports\\?customerId=${UUID}$`));
  const customerId = customerIdOf(page);
  await page.getByLabel('Competência').fill('2026-11');
  await expect(paper(page)).toBeVisible();

  await expect(page.getByRole('button', { name: /Analisar \/ completar ficha/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Revisar resumo/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Consultar fichas completas/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Exportar dados' })).toBeVisible();

  // Corpos válidos: a recusa é do escopo, não da validação.
  const operation = (await novemberReport(page, customerId)).operations.find((o) => o.sourceId === '9002');
  const review = await apiPut(page, `/api/reports/reviews/${operation!.id}`, {
    review: {
      reviewedBy: 'Consulta de Relatórios',
      type: 'unknown',
      priority: 'unknown',
      demandAt: null,
      firstServiceAt: null,
      startedAt: null,
      endedAt: null,
      timingVerified: false,
      occurrences: [],
      checklist: [],
      materials: [],
      evidence: [],
      action: { description: '', reason: '', owner: '', dueAt: null, status: 'open', priority: 'normal' },
    },
  });
  expect(review.status()).toBe(403);
  expect(((await review.json()) as { error: { message: string } }).error.message).toBe(FORBIDDEN);
  const notes = await apiPut(page, `/api/reports/${customerId}/notes`, {
    startDate: '2026-11-01',
    endDate: '2026-11-30',
    notes: { responsible: '', reviewedBy: '', scope: '', summary: '', conclusion: '' },
  });
  expect(notes.status()).toBe(403);
  await context.close();
});

test('sem acesso a Relatórios: "Área sem permissão", sem chamar a API', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  const calls: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/reports')) calls.push(request.url());
  });
  await login(page, seed().member);

  await page.goto('/reports?month=2026-11');
  await expect(page.getByRole('heading', { name: 'Área sem permissão' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Relatórios mensais' })).toHaveCount(0);
  expect(calls).toEqual([]);
  await context.close();
});
