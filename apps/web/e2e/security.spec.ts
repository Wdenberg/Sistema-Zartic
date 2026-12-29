import type { BrowserContext, Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { CONTENT_SECURITY_POLICY } from '../csp.ts';
import { SEED_FILE, WEB_URL, type Seed } from './env.ts';
import { expect, test } from './fixtures.ts';

/**
 * F05, XSS e CSP no navegador, contra o build com a política de produção (a guarda de e2e/fixtures.ts reprova qualquer
 * violação). A proprietária grava `<img src=x onerror=alert(1)>` no nome de um cliente, numa observação de revisão
 * (diagnóstico e "conferido por") e no nome de um anexo, abre as telas que mostram esses textos e confere que eles
 * aparecem como texto: nenhum `<img src="x">` no DOM e nenhum `alert`. Depois abre os dois questionários estáticos,
 * cujos scripts e estilos agora vêm de arquivos, e confere o rascunho do financeiro só na aba (sessionStorage).
 */

let cached: Seed | undefined;
const seed = (): Seed => (cached ??= JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Seed);

const XSS = '<img src=x onerror=alert(1)>';
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');
const FIRST_STEP = 'Conferir especificação, saldo e necessidade';
const DRAFT_KEY = 'ZARTIC-FIN-2-DRAFT';

/** IP próprio por página (o limite das rotas é por IP), numa faixa que os outros arquivos não usam. */
let nextIp = 1;
async function newPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': `198.26.${Math.floor(nextIp / 250)}.${(nextIp % 250) + 1}` });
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
async function writeHeaders(page: Page) {
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === 'zartic_csrf')?.value;
  expect(csrf, 'cookie CSRF').toBeTruthy();
  return { 'X-CSRF-Token': csrf!, Origin: WEB_URL };
}

async function apiWrite(page: Page, method: 'POST' | 'PUT', path: string, data: unknown) {
  const response = await page.request.fetch(path, { method, data, headers: await writeHeaders(page) });
  expect(response.ok(), await response.text()).toBe(true);
  return (await response.json()) as Record<string, unknown>;
}

/** Nenhum HTML injetado virou elemento. */
const expectNoInjectedImage = async (page: Page) => expect(page.locator('img[src="x"]')).toHaveCount(0);

test('texto com HTML aparece como texto em cliente, revisão e anexo; questionários sob a CSP', async ({ browser }) => {
  const context = await browser.newContext();
  const dialogs: string[] = [];
  context.on('dialog', (dialog) => {
    dialogs.push(dialog.message());
    void dialog.dismiss();
  });
  const page = await newPage(context);
  await login(page, seed().owner);

  // A política de produção nas respostas do front (rota do app e questionário).
  for (const path of ['/', '/customers', '/questionarios/financeiro.html']) {
    expect((await page.request.get(path)).headers()['content-security-policy'], path).toBe(CONTENT_SECURITY_POLICY);
  }

  // Fontes do próprio app, carregadas sob `font-src 'self'`.
  // (Expressão em texto: o tsconfig do E2E não tem os tipos do DOM.)
  for (const font of ['800 20px Manrope', '14px "DM Sans"']) {
    expect(await page.evaluate(`document.fonts.load(${JSON.stringify(font)}).then((faces) => faces.length)`), font).toBeGreaterThan(0);
  }

  // 1. Nome de cliente.
  const customerName = `${XSS} Cliente XSS E2E`;
  await apiWrite(page, 'POST', '/api/customers', { name: customerName, city: 'Cidade Fictícia' });
  await page.goto('/customers');
  await page.getByRole('searchbox', { name: 'Buscar clientes' }).fill('Cliente XSS');
  await expect(page.getByText(customerName).first()).toBeVisible();
  await expectNoInjectedImage(page);

  // 2. Observação de revisão: diagnóstico da ocorrência corretiva e "conferido por", no relatório de novembro.
  const customers = (await (await page.request.get('/api/customers?q=Residencial%20Atendimento')).json()) as { items: { id: string; name: string }[] };
  const customerId = customers.items.find((c) => c.name === 'Residencial Atendimento E2E')?.id;
  expect(customerId, 'cliente do seed').toBeTruthy();
  const report = (await (await page.request.get(`/api/reports/${customerId}?from=2026-11-01&to=2026-11-30`)).json()) as { operations: { id: string; sourceId: string }[] };
  const operation = report.operations.find((o) => o.sourceId === '9040');
  expect(operation, 'OS 9040 do seed').toBeTruthy();
  await apiWrite(page, 'PUT', `/api/reports/reviews/${operation!.id}`, {
    review: {
      reviewedBy: XSS,
      type: 'corrective',
      priority: 'normal',
      demandAt: null,
      firstServiceAt: null,
      startedAt: null,
      endedAt: null,
      timingVerified: false,
      occurrences: [{ system: 'Câmeras / CFTV', location: 'Guarita', equipment: 'Câmera 1', problem: 'Sem imagem', diagnosis: XSS, service: 'Troca do conector', tests: 'Imagem conferida', result: 'normalized' }],
      checklist: [],
      materials: [],
      evidence: [],
      action: { description: '', reason: '', owner: '', dueAt: null, status: 'open', priority: 'normal' },
    },
  });
  await page.goto(`/reports?customerId=${customerId}&month=2026-11`);
  const corrective = page.getByRole('region', { name: '7. Manutenção corretiva — falha, intervenção e condição final' });
  await expect(corrective.getByText(XSS, { exact: true })).toBeVisible();
  await expectNoInjectedImage(page);

  // 3. Nome de anexo, na janela da etapa do processo.
  const process = await apiWrite(page, 'POST', '/api/processes', { templateId: 'P14', title: 'Processo XSS E2E' });
  const upload = await page.request.post(`/api/processes/${String(process.id)}/steps/P14-1/files`, {
    multipart: { file: { name: `${XSS}.pdf`, mimeType: 'application/pdf', buffer: PDF } },
    headers: await writeHeaders(page),
  });
  expect(upload.status(), await upload.text()).toBe(201);
  await page.goto(`/processes/${String(process.id)}`);
  await page.getByRole('button', { name: `Editar etapa ${FIRST_STEP}` }).click();
  await expect(page.getByRole('dialog', { name: FIRST_STEP }).getByText(`${XSS}.pdf`)).toBeVisible();
  await expectNoInjectedImage(page);

  // Questionário presencial: o script de arquivo monta as questões (com esc()).
  await page.goto('/questionarios/index.html?vaga=manutencao');
  await expect(page.locator('#title')).not.toHaveText('Carregando questionário…');
  await expect(page.locator('#questions section').first()).toBeVisible();
  await expect(page.locator('#error')).toHaveText('');

  // Questionário financeiro: o rascunho fica na aba; o que a versão anterior deixou no localStorage é apagado.
  await page.goto('/questionarios/financeiro.html');
  await page.evaluate((key) => localStorage.setItem(key, '{"name":"Rascunho antigo"}'), DRAFT_KEY);
  await page.reload();
  expect(await page.evaluate((key) => localStorage.getItem(key), DRAFT_KEY)).toBeNull();
  await page.getByLabel('Nome completo').fill(`${XSS} Candidata Fictícia`);
  await page.getByLabel('Li as orientações e entendi como entregar as respostas.').check();
  await page.getByRole('button', { name: 'Iniciar avaliação' }).click();
  await expect(page.getByRole('navigation', { name: 'Etapas da avaliação' }).getByRole('button')).toHaveCount(4);
  await expect(page.locator('#candidate-label')).toHaveText(`${XSS} Candidata Fictícia`);
  expect(JSON.parse((await page.evaluate((key) => sessionStorage.getItem(key), DRAFT_KEY)) ?? '{}')).toMatchObject({ name: `${XSS} Candidata Fictícia` });
  expect(await page.evaluate((key) => localStorage.getItem(key), DRAFT_KEY)).toBeNull();
  await expectNoInjectedImage(page);

  expect(dialogs, 'nenhum alert executado').toEqual([]);
  await context.close();
});
