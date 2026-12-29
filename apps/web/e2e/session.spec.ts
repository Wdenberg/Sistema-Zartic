import type { BrowserContext, Page, Route } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { WEB_URL } from './env.ts';
import { expect, test } from './fixtures.ts';
import { apiWrite, expireAccess, login, nav, newPage, seed, useFreshIp } from './session.ts';

/**
 * F07, sessão em Chromium, Firefox e WebKit (`SPEC.md` §8.2): renovação transparente (também com corpo JSON e upload),
 * logout com duas abas, corrida de renovação entre abas e suspensão com a sessão aberta. "Duas abas" são duas páginas do
 * mesmo contexto, que dividem os cookies.
 */

const REFRESH = '/api/auth/refresh';
const LOGOUT = '/api/auth/logout';
const RACES = 20;
const FIRST_STEP = 'Conferir especificação, saldo e necessidade';

const pathOf = (url: string) => new URL(url).pathname;
const search = (page: Page) => page.getByRole('searchbox', { name: 'Buscar clientes' });
/** Texto que não acha nenhum cliente: a tela responde "Nenhum cliente encontrado.". */
const isSearch = (url: string, q: string) => pathOf(url) === '/api/customers' && new URL(url).searchParams.get('q') === q;

/** Os status de cada resposta a esta busca, na ordem: `[401, 200]` é "venceu, renovou e repetiu uma vez". */
function searchStatuses(page: Page, q: string): number[] {
  const statuses: number[] = [];
  page.on('response', (response) => {
    if (isSearch(response.url(), q)) statuses.push(response.status());
  });
  return statuses;
}

async function openCustomers(page: Page) {
  await page.goto('/customers');
  await expect(page.locator('tbody tr').first()).toBeVisible();
}

async function signOut(page: Page) {
  await page.getByRole('button', { name: /^Menu de / }).click();
  await page.getByRole('button', { name: 'Sair' }).click();
}

/** Os status das respostas a cada POST num caminho: `[401, 201]` é "venceu, renovou e repetiu uma vez". */
function postStatuses(page: Page, path: RegExp): number[] {
  const statuses: number[] = [];
  page.on('response', (response) => {
    if (response.request().method() === 'POST' && path.test(pathOf(response.url()))) statuses.push(response.status());
  });
  return statuses;
}

test('access vencido: recarregar a página renova sem passar pelo login', async ({ context }, testInfo) => {
  const page = await newPage(context, testInfo);
  await login(page, seed().member);
  const access = (await context.cookies()).find((cookie) => cookie.name === 'zartic_at');
  // TTL curto do ambiente de teste (60 s): o navegador apaga o cookie quando o access vence.
  expect(access!.expires - Date.now() / 1000).toBeLessThanOrEqual(61);
  await expireAccess(context);

  const refresh = page.waitForResponse((response) => pathOf(response.url()) === REFRESH);
  await page.reload();
  expect((await refresh).status()).toBe(200);
  await expect(nav(page)).toBeVisible();
  await expect(page).toHaveURL(`${WEB_URL}/`);
  expect((await context.cookies()).some((cookie) => cookie.name === 'zartic_at')).toBe(true);
});

test('access vencido no meio de uma escrita: o POST JSON e o upload são repetidos com o mesmo corpo', async ({ context, browserName }, testInfo) => {
  const page = await newPage(context, testInfo);
  await login(page, seed().owner);

  // JSON: o cadastro de um cliente.
  await openCustomers(page);
  const name = `Renovação ${browserName}`;
  const creations = postStatuses(page, /^\/api\/customers$/);
  await page.getByRole('button', { name: 'Novo cliente' }).click();
  const form = page.getByRole('dialog', { name: 'Cadastrar cliente' });
  await form.getByLabel('Nome do cliente').fill(name);
  await form.getByLabel('CNPJ / documento (opcional)').fill('99.888.777/0001-66');
  await form.getByLabel('Cidade (opcional)').fill('São Lourenço da Mata');
  await expireAccess(context);
  await form.getByRole('button', { name: 'Cadastrar cliente' }).click();
  await expect(page.getByText(`Cliente ${name} cadastrado.`)).toBeVisible();
  expect(creations).toEqual([401, 201]);
  // A API gravou o que foi digitado: a repetição levou o corpo inteiro. (O corpo não é lido na requisição porque o
  // Chromium não o entrega ao Playwright quando ela sai de um `Request`.)
  const saved = (await (await page.request.get(`/api/customers?q=${encodeURIComponent(name)}`)).json()) as { items: Record<string, unknown>[] };
  expect(saved.items).toHaveLength(1);
  expect(saved.items[0]).toMatchObject({ name, document: '99.888.777/0001-66', city: 'São Lourenço da Mata' });

  // Upload (FormData): o arquivo que a API guardou é igual ao enviado, byte a byte.
  const run = (await apiWrite(page, 'POST', '/api/processes', { templateId: 'P14', title: `Renovação ${browserName}` })) as { id: string };
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.from(Array.from({ length: 4096 }, (_, i) => i % 256)), Buffer.from('\n%%EOF\n')]);
  await page.goto(`/processes/${run.id}`);
  await page.getByRole('button', { name: `Editar etapa ${FIRST_STEP}` }).click();
  const step = page.getByRole('dialog', { name: FIRST_STEP });
  const uploads = postStatuses(page, /\/files$/);
  await expireAccess(context);
  await step.getByLabel('Anexar PDF ou imagem (até 10 MB)').setInputFiles({ name: 'renovacao.pdf', mimeType: 'application/pdf', buffer: pdf });
  await expect(step.getByText('Documento "renovacao.pdf" salvo.')).toBeVisible();
  expect(uploads).toEqual([401, 201]);
  const [download] = await Promise.all([page.waitForEvent('download'), step.getByRole('button', { name: 'renovacao.pdf', exact: true }).click()]);
  expect(readFileSync(await download.path()).equals(pdf)).toBe(true);
});

/** Duas abas em Clientes; com `renewed`, a B já renovou a sessão uma vez (achado 1 da revisão do PR #14). */
async function twoTabs(context: BrowserContext, testInfo: Parameters<typeof newPage>[1], renewed: boolean) {
  const a = await newPage(context, testInfo);
  await login(a, seed().member);
  const b = await newPage(context, testInfo);
  await openCustomers(b);
  if (renewed) {
    await expireAccess(context);
    const statuses = searchStatuses(b, 'renova antes');
    await search(b).fill('renova antes');
    await expect(b.getByText('Nenhum cliente encontrado.')).toBeVisible();
    expect(statuses).toEqual([401, 200]);
  }
  return { a, b };
}

for (const renewed of [false, true]) {
  const state = renewed ? 'que já renovou a sessão' : 'que ainda não renovou a sessão';

  test(`logout com duas abas: a aba B ${state} vai ao login na próxima chamada, uma vez só`, async ({ context }, testInfo) => {
    const { a, b } = await twoTabs(context, testInfo, renewed);
    await signOut(a);
    await expect(a).toHaveURL(`${WEB_URL}/login`);

    // Navegação de verdade é documento pedido: a troca de estado do router em /login não conta.
    const documents: string[] = [];
    const visited = new Set<string>();
    const calls: string[] = [];
    b.on('framenavigated', (frame) => {
      if (frame === b.mainFrame()) visited.add(frame.url());
    });
    b.on('request', (request) => {
      if (request.isNavigationRequest() && request.frame() === b.mainFrame()) documents.push(request.url());
      else calls.push(pathOf(request.url()));
    });
    await search(b).fill('depois do logout');

    const target = `${WEB_URL}/login?next=%2Fcustomers`;
    await expect(b).toHaveURL(target);
    await expect(b.getByLabel('Senha')).toBeVisible();
    // Sem rede pendente: nenhuma navegação, chamada ou aviso ainda por vir.
    await b.waitForLoadState('networkidle');
    expect(documents).toEqual([target]);
    expect([...visited]).toEqual([target]);
    expect(calls).not.toContain(REFRESH);
    await expect(b.getByRole('alert')).toHaveCount(0);
  });

  // A resposta de verdade (403 sem o cookie CSRF) e as que a API pode vir a dar (ADR-018) ou dar numa falha.
  for (const status of [null, 204, 401, 500]) {
    test(`logout com duas abas: "Sair" na aba B ${state} termina no login (resposta ${status ?? 'da API'})`, async ({ context }, testInfo) => {
      const { a, b } = await twoTabs(context, testInfo, renewed);
      await signOut(a);
      await expect(a).toHaveURL(`${WEB_URL}/login`);

      if (status !== null) {
        const error = { error: { code: status === 401 ? 'UNAUTHENTICATED' : 'INTERNAL_ERROR', message: 'Resposta simulada.', requestId: 'req-simulado' } };
        await b.route(`**${LOGOUT}`, (route) => route.fulfill(status === 204 ? { status } : { status, json: error }));
      }
      const answer = b.waitForResponse((response) => pathOf(response.url()) === LOGOUT);
      await signOut(b);
      expect((await answer).status()).toBe(status ?? 403);
      await b.waitForURL((url) => url.pathname === '/login');
      await expect(b.getByLabel('Senha')).toBeVisible();
    });
  }
}

/**
 * Segura cada par de `POST /api/auth/refresh` até os dois chegarem: as duas abas renovam com o mesmo cookie, e a API
 * responde 200 a uma e 409 `refresh_race` à outra em toda repetição, não só quando o tempo ajuda.
 */
async function pairRefreshes(context: BrowserContext) {
  let waiting: Route[] = [];
  await context.route(`**${REFRESH}`, async (route) => {
    waiting.push(route);
    if (waiting.length < 2) return;
    const pair = waiting;
    waiting = [];
    await Promise.all(pair.map((held) => held.continue()));
  });
}

test(`corrida de renovação entre abas: ${RACES} vezes, as duas chamadas terminam bem e ninguém vai ao login`, async ({ context }, testInfo) => {
  test.setTimeout(120_000);
  const a = await newPage(context, testInfo);
  await login(a, seed().member);
  const b = await newPage(context, testInfo);
  await openCustomers(a);
  await openCustomers(b);
  await pairRefreshes(context);

  const refreshes: { status: number; reason: unknown }[] = [];
  const reading: Promise<void>[] = [];
  context.on('response', (response) => {
    if (pathOf(response.url()) !== REFRESH) return;
    const status = response.status();
    reading.push(
      status === 409
        ? response.json().then((body: { error: { details?: { reason?: unknown } } }) => void refreshes.push({ status, reason: body.error.details?.reason }))
        : Promise.resolve(void refreshes.push({ status, reason: null })),
    );
  });

  const outcomes: number[][] = [];
  for (let round = 1; round <= RACES; round++) {
    await useFreshIp(testInfo, a, b);
    await expireAccess(context);
    const q = `corrida ${round}`;
    const statuses = [a, b].map((page) => searchStatuses(page, q));
    await Promise.all([a, b].map((page) => search(page).fill(q)));
    await expect.poll(() => statuses.map((list) => list.length), { message: `rodada ${round}` }).toEqual([2, 2]);
    outcomes.push(...statuses);
    for (const page of [a, b]) {
      await expect(page.getByText('Nenhum cliente encontrado.')).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
      expect(page.url()).toBe(`${WEB_URL}/customers`);
    }
  }
  await Promise.all(reading);
  expect(outcomes).toEqual(Array.from({ length: RACES * 2 }, () => [401, 200]));
  // A corrida aconteceu mesmo em todas as rodadas.
  expect(refreshes.filter((r) => r.status === 200)).toHaveLength(RACES);
  expect(refreshes.filter((r) => r.status === 409 && r.reason === 'refresh_race')).toHaveLength(RACES);
});

test('corrida de renovação com os cookies novos atrasados: a repetição espera por eles', async ({ context, playwright }, testInfo) => {
  const page = await newPage(context, testInfo);
  await login(page, seed().member);
  await openCustomers(page);
  await expireAccess(context);

  // A "outra aba" renova por fora do navegador, com os mesmos cookies: a API já trocou o refresh, mas o navegador ainda
  // não recebeu os cookies novos, como numa rede lenta.
  const csrf = (await context.cookies()).find((cookie) => cookie.name === 'zartic_csrf')!.value;
  const other = await playwright.request.newContext({ baseURL: WEB_URL, storageState: await context.storageState() });
  const renewed = await other.post(REFRESH, { headers: { 'X-CSRF-Token': csrf, Origin: WEB_URL } });
  expect(renewed.status(), await renewed.text()).toBe(200);
  const { cookies } = await other.storageState();
  await other.dispose();

  const statuses = searchStatuses(page, 'cookies atrasados');
  const race = page.waitForResponse((response) => pathOf(response.url()) === REFRESH);
  await search(page).fill('cookies atrasados');
  expect((await race).status()).toBe(409);
  // O 409 já chegou à página: só agora os cookies da outra aba chegam ao navegador.
  await context.addCookies(cookies);

  await expect(page.getByText('Nenhum cliente encontrado.')).toBeVisible();
  expect(statuses).toEqual([401, 200]);
  await expect(page.getByRole('alert')).toHaveCount(0);
  await expect(page).toHaveURL(`${WEB_URL}/customers`);
});

test('suspensão: a sessão aberta noutro navegador cai na próxima chamada e o login recusa a pessoa', async ({ browser, browserName }, testInfo) => {
  const user = { email: `suspensa.${browserName}@e2e.invalid`, password: 'andorinha mansa risca telhados' };
  const ownerContext = await browser.newContext();
  const owner = await newPage(ownerContext, testInfo);
  await login(owner, seed().owner);
  const permissions = { home: 'view', customers: 'view', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
  const invited = (await apiWrite(owner, 'POST', '/api/admin/users/invitations', { name: `Suspensa ${browserName}`, email: user.email, permissions })) as {
    invitation: { url: string };
  };

  const userContext = await browser.newContext();
  const page = await newPage(userContext, testInfo);
  await page.goto(invited.invitation.url);
  await page.getByLabel('Nova senha', { exact: true }).fill(user.password);
  await page.getByLabel('Confirme a nova senha').fill(user.password);
  await page.getByRole('button', { name: 'Definir senha e entrar' }).click();
  await expect(nav(page)).toBeVisible();
  await openCustomers(page);

  const list = (await (await owner.request.get('/api/admin/users?status=active&limit=100')).json()) as { items: { id: string; email: string; revision: number }[] };
  const target = list.items.find((item) => item.email === user.email)!;
  await apiWrite(owner, 'PATCH', `/api/admin/users/${target.id}`, { revision: target.revision, status: 'suspended' });

  await search(page).fill('depois da suspensão');
  await expect(page).toHaveURL(`${WEB_URL}/login?next=%2Fcustomers`);
  await page.getByLabel('E-mail').fill(user.email);
  await page.getByLabel('Senha').fill(user.password);
  await page.getByRole('button', { name: 'Entrar' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page).toHaveURL(/\/login/);
  await userContext.close();
  await ownerContext.close();
});
