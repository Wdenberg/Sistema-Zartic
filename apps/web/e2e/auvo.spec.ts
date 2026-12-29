import type { Page } from '@playwright/test';
import { AUVO_CREDENTIALS, AUVO_URL } from './env.ts';
import { expect, test } from './fixtures.ts';
import { login, newPage, seed } from './session.ts';

/**
 * F07, sincronização com o Auvo simulado (`auvo/server.mjs`), que faz a API percorrer o cliente HTTP de verdade: login,
 * páginas, falha de um recurso só (RN-24), nova sincronização sem duplicar e a ficha de uma OS. No fim, confere que o
 * Auvo só recebeu leituras (RN-22). Roda por último (`playwright.config.ts`): grava a credencial e atendimentos.
 */

const syncDialog = (page: Page) => page.getByRole('dialog', { name: 'Sincronizar atendimentos' });

async function sync(page: Page, month: string) {
  await page.getByRole('button', { name: 'Sincronizar atendimentos' }).click();
  await syncDialog(page).getByLabel('Competência').fill(month);
  await syncDialog(page).getByRole('button', { name: 'Iniciar sincronização' }).click();
}

const closeSync = (page: Page) => syncDialog(page).getByRole('button', { name: 'Fechar', exact: true }).click();

test('credencial recusada e aceita, sincronização completa, repetida e parcial, ficha da OS; o Auvo só recebe leituras', async ({ context, request }, testInfo) => {
  const page = await newPage(context, testInfo);
  await login(page, seed().owner);
  await page.goto('/integrations');

  // Credencial errada: a recusa do Auvo aparece, e nada é gravado.
  await page.getByRole('button', { name: 'Configurar Auvo' }).click();
  const credentials = page.getByRole('dialog', { name: 'Conectar sua conta Auvo' });
  await credentials.getByLabel('API Key / APP KEY').fill('chave-errada');
  await credentials.getByLabel('API Token').fill('token-errado');
  await credentials.getByRole('button', { name: 'Testar e salvar conexão' }).click();
  await expect(credentials.getByRole('alert')).toContainText('O Auvo não reconheceu as credenciais.');

  await credentials.getByLabel('API Key / APP KEY').fill(AUVO_CREDENTIALS.apiKey);
  await credentials.getByLabel('API Token').fill(AUVO_CREDENTIALS.apiToken);
  await credentials.getByRole('button', { name: 'Testar e salvar conexão' }).click();
  await expect(credentials).toBeHidden();
  await expect(page.getByRole('button', { name: 'Atualizar conexão' })).toBeVisible();

  // Setembro, duas vezes: 3 visitas (em 2 páginas) e 1 chamado. Repetir atualiza pelo ID, sem duplicar.
  for (let round = 1; round <= 2; round++) {
    await sync(page, '2026-09');
    await expect(syncDialog(page).getByText('Consultas concluídas para conferência · setembro de 2026')).toBeVisible();
    await expect(syncDialog(page).getByText('3 registros recebidos')).toBeVisible();
    await expect(syncDialog(page).getByText('1 registro recebido')).toBeVisible();
    await closeSync(page);
  }

  // Agosto: os chamados falham no Auvo, e as visitas continuam concluídas.
  await sync(page, '2026-08');
  await expect(syncDialog(page).getByText('Sincronização parcial · agosto de 2026')).toBeVisible();
  await expect(syncDialog(page).getByText('O Auvo recusou a consulta de chamados (HTTP 500).')).toBeVisible();
  await closeSync(page);
  const august = page.getByRole('row').filter({ has: page.getByRole('rowheader', { name: 'agosto de 2026' }) });
  await expect(august.getByRole('cell').first()).toContainText('HTTP 500');
  await expect(august.getByRole('cell').last()).toContainText('0 recebidos');

  // Em Atendimentos: os quatro de setembro, com o cliente ligado pelo ID do Auvo, e a ficha lida na hora.
  await page.goto('/records?from=2026-09-01&to=2026-09-30');
  const rows = page.getByRole('list', { name: 'Atendimentos' }).getByRole('listitem');
  await expect(rows).toHaveCount(4);
  await expect(page.getByText('4 registros encontrados')).toBeVisible();
  await expect(rows.filter({ hasText: 'Chamado simulado' })).toContainText('Residencial Atendimento E2E');
  // Aberto em setembro, sem visita ligada: passou das 48 horas (D3).
  await expect(rows.filter({ hasText: 'Chamado simulado' })).toContainText('Atendimento atrasado');
  await page.getByLabel('Situação do chamado').selectOption('late');
  await expect(rows).toHaveCount(1);
  await page.getByLabel('Situação do chamado').selectOption('closed');
  await expect(page.getByText('Nenhum atendimento nesta seleção.')).toBeVisible();
  await page.getByLabel('Situação do chamado').selectOption('');
  await expect(rows).toHaveCount(4);
  await rows.filter({ hasText: 'Visita simulada 1' }).getByRole('button').click();
  const detail = page.getByRole('dialog', { name: 'Visita simulada 1' });
  await detail.getByRole('button', { name: 'Consultar ficha do Auvo' }).click();
  await expect(detail.getByText('Relato simulado da visita.')).toBeVisible();

  const received = (await (await request.get(`${AUVO_URL}/requests`)).json()) as { method: string; path: string }[];
  expect(received.some((call) => call.path === '/v2/tasks/6001')).toBe(true);
  expect(received.filter((call) => call.method !== 'GET' && call.path !== '/v2/login')).toEqual([]);
});
