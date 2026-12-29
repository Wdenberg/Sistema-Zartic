import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { readFileSync } from 'node:fs';
import { SEED_FILE, WEB_URL, type Seed } from './env.ts';

/**
 * F04, Processos e prazos (`/processes`) em React. A proprietária inicia um processo a partir do modelo (com o 400 no
 * campo), define responsável, prazo e status da primeira etapa, tenta concluir sem anexo (422, RN-41), anexa um PDF,
 * conclui, baixa o anexo e não consegue remover o último anexo da etapa concluída (422). Com a janela de outra etapa
 * aberta, outra sessão altera o processo: o 409 recarrega sem perder o texto. Os contadores vêm do resumo da API.
 * Quem só consulta não vê as ações e recebe 403 ao forçar a alteração.
 */

let cached: Seed | undefined;
const seed = (): Seed => (cached ??= JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Seed);

const FORBIDDEN = 'Você não tem permissão para esta operação.';
const TEMPLATE = 'Requisição até recebimento';
const FIRST_STEP = 'Conferir especificação, saldo e necessidade';
/** Um PDF mínimo: a API confere o tipo pelos primeiros bytes (RN-46). */
const PDF = Buffer.from('%PDF-1.4\n1 0 obj << >> endobj\ntrailer << >>\n%%EOF\n');

/** IP próprio por página (envios de anexo têm limite por IP), numa faixa que os outros arquivos não usam. */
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
async function apiWrite(page: Page, method: 'POST' | 'PATCH', path: string, data: unknown) {
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === 'zartic_csrf')?.value;
  expect(csrf, 'cookie CSRF').toBeTruthy();
  return page.request.fetch(path, { method, data, headers: { 'X-CSRF-Token': csrf!, Origin: WEB_URL } });
}

const stat = (page: Page, label: string) => page.locator('.p-stats > div').filter({ hasText: label }).locator('strong');

test('proprietária: inicia o processo, edita a etapa, anexa, conclui e baixa', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().owner);

  // O menu leva à tela nova; o endereço legado redireciona.
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Processos e prazos' }).click();
  await expect(page).toHaveURL(`${WEB_URL}/processes`);
  await expect(page.getByRole('heading', { name: 'Processos e prazos', level: 1 })).toBeVisible();
  await page.goto('/#/processes');
  await expect(page).toHaveURL(`${WEB_URL}/processes`);
  await expect(stat(page, 'Modelos disponíveis')).toHaveText('25');
  const startedBefore = Number(await stat(page, 'Processos iniciados').textContent());

  // Iniciar: sem nome, 400 no campo; com nome, abre o processo.
  await page.getByRole('button', { name: `Iniciar processo de ${TEMPLATE}` }).click();
  const create = page.getByRole('dialog', { name: 'Iniciar processo' });
  await create.getByRole('button', { name: 'Criar processo' }).click();
  await expect(create.getByText('Dê um nome ao processo.')).toBeVisible();
  await expect(create.getByLabel('Nome do processo')).toBeFocused();
  await create.getByLabel('Nome do processo').fill('Compra E2E de câmeras');
  await create.getByLabel(/Cliente, colaborador ou referência/).fill('Condomínio Processo E2E');
  await create.getByRole('button', { name: 'Criar processo' }).click();
  await expect(page).toHaveURL(/\/processes\/[0-9a-f-]{36}$/);
  await expect(page.getByRole('status').filter({ hasText: 'Processo criado com responsáveis em aberto.' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Compra E2E de câmeras' })).toBeVisible();

  // Primeira etapa: responsável, prazo e status.
  await page.getByRole('button', { name: `Editar etapa ${FIRST_STEP}` }).click();
  let dialog = page.getByRole('dialog', { name: FIRST_STEP });
  await dialog.getByLabel('Responsável').selectOption({ label: 'Proprietária E2E' });
  await dialog.getByLabel('Prazo (horário de Recife)').fill('2030-01-10T10:00');
  await dialog.getByLabel('Status').selectOption('Em andamento');
  await dialog.getByLabel('Registro da execução / observações').fill('Especificação conferida com o cliente.');
  await dialog.getByRole('button', { name: 'Salvar etapa' }).click();
  await expect(page.getByRole('status').filter({ hasText: `Etapa "${FIRST_STEP}" salva.` })).toBeVisible();
  const step = page.locator('.p-step').filter({ hasText: FIRST_STEP });
  await expect(step).toContainText('Prazo: 10/01/2030, 10:00');
  await expect(step.getByText('Em dia')).toBeVisible();

  // Concluir sem anexo: 422 (RN-41). Com o PDF anexado, conclui.
  await page.getByRole('button', { name: `Editar etapa ${FIRST_STEP}` }).click();
  dialog = page.getByRole('dialog', { name: FIRST_STEP });
  await dialog.getByLabel('Status').selectOption('Concluída');
  await dialog.getByRole('button', { name: 'Salvar etapa' }).click();
  await expect(dialog.getByText('Anexe ao menos um PDF ou imagem antes de concluir esta etapa.')).toBeVisible();
  await dialog.getByLabel('Anexar PDF ou imagem (até 10 MB)').setInputFiles({ name: 'pedido-e2e.pdf', mimeType: 'application/pdf', buffer: PDF });
  await expect(dialog.getByText('Documento "pedido-e2e.pdf" salvo.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Salvar etapa' }).click();
  await expect(page.getByRole('status').filter({ hasText: `Etapa "${FIRST_STEP}" salva.` })).toBeVisible();
  await expect(step.getByText('Concluída', { exact: true }).first()).toBeVisible();
  await expect(step).toContainText('1 anexo');

  // Baixar o anexo pela sessão, com o nome gravado; o último anexo da etapa concluída não sai (422).
  await page.getByRole('button', { name: `Editar etapa ${FIRST_STEP}` }).click();
  dialog = page.getByRole('dialog', { name: FIRST_STEP });
  const download = page.waitForEvent('download');
  await dialog.getByRole('button', { name: 'pedido-e2e.pdf', exact: true }).click();
  expect((await download).suggestedFilename()).toBe('pedido-e2e.pdf');
  await dialog.getByRole('button', { name: 'Remover pedido-e2e.pdf' }).click();
  await dialog.getByRole('button', { name: 'Remover', exact: true }).click();
  await expect(dialog.getByText(/Reabra a etapa antes de remover o último documento/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancelar' }).click();

  // 409: outra sessão muda o processo com a janela aberta; "Recarregar" traz a versão atual sem perder o texto.
  const SECOND_STEP = 'Cotar prazo, preço e equivalência técnica';
  await page.getByRole('button', { name: `Editar etapa ${SECOND_STEP}` }).click();
  dialog = page.getByRole('dialog', { name: SECOND_STEP });
  await dialog.getByLabel('Registro da execução / observações').fill('Três cotações pedidas.');
  const runId = new URL(page.url()).pathname.split('/').pop()!;
  const current = (await (await page.request.get(`/api/processes/${runId}`)).json()) as { revision: number };
  const other = await apiWrite(page, 'PATCH', `/api/processes/${runId}/steps/P14-2`, { revision: current.revision, hours: 1.5 });
  expect(other.status(), await other.text()).toBe(200);
  await dialog.getByRole('button', { name: 'Salvar etapa' }).click();
  await expect(dialog.getByText('Este registro mudou em outra sessão.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Recarregar' }).click();
  await expect(dialog.getByText(/Mudou na outra sessão: Horas realizadas/)).toBeVisible();
  await expect(dialog.getByLabel('Registro da execução / observações')).toHaveValue('Três cotações pedidas.');
  await expect(dialog.getByLabel('Horas realizadas acumuladas')).toHaveValue('1.5');
  await dialog.getByRole('button', { name: 'Salvar etapa' }).click();
  await expect(page.getByRole('status').filter({ hasText: `Etapa "${SECOND_STEP}" salva.` })).toBeVisible();

  // Na lista: a linha do processo; os contadores vêm do resumo da API.
  await page.getByRole('link', { name: '← Todos os processos' }).click();
  await expect(page).toHaveURL(`${WEB_URL}/processes?tab=runs`);
  const row = page.getByRole('row').filter({ hasText: 'Compra E2E de câmeras' });
  await expect(row).toContainText('1/6');
  await expect(stat(page, 'Processos iniciados')).toHaveText(String(startedBefore + 1));

  // Busca sem acento e situação, filtradas na API (RF-54); só a situação vai para a URL.
  await page.getByRole('searchbox', { name: 'Buscar processos' }).fill('compra e2e de cameras');
  await expect(row).toBeVisible();
  await page.getByLabel('Filtrar situação').selectOption('completed');
  await expect(page.getByText('Nenhum processo encontrado.')).toBeVisible();
  await expect(page).toHaveURL(`${WEB_URL}/processes?tab=runs&situation=completed`);
  await page.getByLabel('Filtrar situação').selectOption('attention');
  await expect(row).toBeVisible();
  await context.close();
});

test('quem só consulta Processos: sem ações e 403 ao forçar', async ({ browser }) => {
  // Um processo da proprietária, criado pela API.
  const ownerContext = await browser.newContext();
  const ownerPage = await newPage(ownerContext);
  await login(ownerPage, seed().owner);
  const created = await apiWrite(ownerPage, 'POST', '/api/processes', { templateId: 'P14', title: 'Compra E2E só para consulta' });
  expect(created.status(), await created.text()).toBe(201);
  const run = (await created.json()) as { id: string; revision: number };
  await ownerContext.close();

  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().processesViewer);
  await page.goto('/processes');
  await expect(page.getByRole('heading', { name: 'Processos e prazos', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: TEMPLATE })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Iniciar processo/ })).toHaveCount(0);

  await page.goto(`/processes/${run.id}`);
  await page.getByRole('button', { name: `Consultar etapa ${FIRST_STEP}` }).click();
  const dialog = page.getByRole('dialog', { name: FIRST_STEP });
  await expect(dialog.getByLabel('Status')).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Salvar etapa' })).toHaveCount(0);
  await expect(dialog.getByLabel('Anexar PDF ou imagem (até 10 MB)')).toHaveCount(0);

  const forced = await apiWrite(page, 'PATCH', `/api/processes/${run.id}/steps/P14-1`, { revision: run.revision, notes: 'Forçado' });
  expect(forced.status()).toBe(403);
  expect(((await forced.json()) as { error: { message: string } }).error.message).toBe(FORBIDDEN);
  await context.close();
});
