import type { BrowserContext, Page, TestInfo } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { SEED_FILE, WEB_URL, type Seed } from './env.ts';
import { expect } from './fixtures.ts';

/** Apoio dos cenários da F07 (sessão, Auvo e acessibilidade). */

let cached: Seed | undefined;
/** Lido sob demanda: o arquivo nasce no projeto `setup`, depois de os testes serem listados. */
export const seed = (): Seed => (cached ??= JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Seed);

let nextIp = 0;
/**
 * IP próprio (X-Forwarded-For, aceito do proxy local): o limite de 10/min das rotas de credencial é por IP e fica no
 * Redis. O 2º octeto muda a cada worker, que o Playwright recria por projeto e depois de uma falha.
 */
export async function useFreshIp(testInfo: TestInfo, ...pages: Page[]): Promise<void> {
  nextIp += 1;
  const ip = `10.${testInfo.workerIndex % 250}.${Math.floor(nextIp / 250)}.${(nextIp % 250) + 1}`;
  for (const page of pages) await page.setExtraHTTPHeaders({ 'X-Forwarded-For': ip });
}

export async function newPage(context: BrowserContext, testInfo: TestInfo): Promise<Page> {
  const page = await context.newPage();
  await useFreshIp(testInfo, page);
  return page;
}

export const nav = (page: Page) => page.getByRole('navigation', { name: 'Principal' });

export async function login(page: Page, user: { email: string; password: string }): Promise<void> {
  await page.goto('/login');
  await page.getByLabel('E-mail').fill(user.email);
  await page.getByLabel('Senha').fill(user.password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(nav(page)).toBeVisible();
}

/** Escrita direta na API com a sessão da página: o mesmo cookie, o header CSRF e a Origin que o app manda. */
export async function apiWrite(page: Page, method: 'POST' | 'PATCH' | 'PUT', path: string, data: unknown): Promise<unknown> {
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === 'zartic_csrf')?.value;
  expect(csrf, 'cookie CSRF').toBeTruthy();
  const response = await page.request.fetch(path, { method, data, headers: { 'X-CSRF-Token': csrf!, Origin: WEB_URL } });
  expect(response.ok(), await response.text()).toBe(true);
  return response.json();
}

/** O access venceu: o navegador apaga só o cookie dele (dura o mesmo que o token), e os do refresh e do CSRF ficam. */
export const expireAccess = (context: BrowserContext) => context.clearCookies({ name: 'zartic_at' });
