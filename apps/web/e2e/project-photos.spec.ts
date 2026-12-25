import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { noise, png } from './photo-files.ts';
import { apiWrite, expireAccess, login, newPage, seed } from './session.ts';

/** F12: dez fotos em fila, reordenadas e três marcadas; queda de rede, cancelamento, saída com envio e sessão vencida. Dados fictícios. */

const ten = Array.from({ length: 10 }, (_, i) => png(`foto-${i + 1}.png`, [i * 25, 120, 255 - i * 25]));
const names = (page: Page) => page.getByRole('list', { name: 'Fotos do projeto' }).getByRole('img').evaluateAll((images) => images.map((image) => (image as unknown as { alt: string }).alt));

async function start(page: Page, name: string) {
  await login(page, seed().owner);
  const { id } = (await apiWrite(page, 'POST', '/api/projects/', { name, customer: { name: 'Cliente Fotos' } })) as { id: string };
  await page.goto(`/projects/${id}`);
  await page.getByRole('link', { name: 'Próxima' }).click();
  await expect(page.getByRole('heading', { name: '0 de 200 fotos' })).toBeVisible();
  return id;
}
const saved = async (page: Page, id: string) => ((await (await page.request.get(`/api/projects/${id}`)).json()) as { photos: { fileName: string; includeInProposal: boolean }[] }).photos;

test('envia 10 fotos, no máximo 3 por vez, reordena por teclado e arrastando, marca 3 e remove', async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  const id = await start(page, 'Fotos E2E');
  let flying = 0;
  let most = 0;
  const isUpload = (request: { method: () => string; url: () => string }) => request.method() === 'POST' && request.url().endsWith('/photos');
  page.on('request', (request) => {
    if (isUpload(request)) most = Math.max(most, ++flying);
  });
  page.on('requestfinished', (request) => {
    if (isUpload(request)) flying -= 1;
  });
  await page.getByLabel('Enviar fotos').setInputFiles([...ten, { name: 'IMG_1.HEIC', mimeType: 'image/heic', buffer: Buffer.from('x') }]);
  await expect(page.getByText(/IMG_1\.HEIC: Formato HEIC/)).toBeVisible();
  await expect(page.getByRole('heading', { name: '10 de 200 fotos' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('10 fotos enviadas.')).toBeVisible();
  expect(most).toBeGreaterThan(1);
  expect(most).toBeLessThanOrEqual(3);
  const first = page.getByRole('list', { name: 'Fotos do projeto' }).getByRole('img').first();
  await expect.poll(() => first.evaluate((image) => (image as unknown as { naturalWidth: number }).naturalWidth)).toBeGreaterThan(0);

  // Na ordem escolhida, mesmo terminando fora dela.
  const before = await names(page);
  expect(before).toEqual(ten.map((photo) => photo.name));
  const forward = page.getByRole('button', { name: `Mover ${before[0]} para depois` });
  await forward.focus();
  await page.keyboard.press('Enter');
  await expect(forward).toBeFocused();
  await page.keyboard.press('Enter');
  const cards = page.getByRole('list', { name: 'Fotos do projeto' }).getByRole('listitem');
  await cards.nth(3).dragTo(cards.nth(0));
  const expected = [before[3], before[1], before[2], before[0], ...before.slice(4)];
  expect(await names(page)).toEqual(expected);
  for (const name of expected.slice(0, 3)) await page.getByLabel(`Incluir na proposta: ${name}`).check();
  await expect(page.getByText(/3 de 24 marcadas/)).toBeVisible();
  await expect.poll(async () => (await saved(page, id)).map((p) => [p.fileName, p.includeInProposal])).toEqual(expected.map((name, i) => [name, i < 3]));

  await page.getByRole('button', { name: `Remover ${expected[9]}` }).click();
  await page.getByRole('button', { name: 'Remover foto', exact: true }).click();
  await expect(page.getByRole('heading', { name: '9 de 200 fotos' })).toBeFocused();
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: `Baixar ${expected[0]}` }).click();
  expect((await download).suggestedFilename()).toBe(expected[0]);
  await context.close();
});

test('rede cai e volta, cancelar, sair com envio pendente e sessão vencida', async ({ browser }, testInfo) => {
  test.setTimeout(60_000);
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  const id = await start(page, 'Fotos rede E2E');
  let failures = 1;
  await page.route('**/photos', (route) => (failures-- > 0 ? route.abort('connectionreset') : route.fallback()));
  await page.getByLabel('Enviar fotos').setInputFiles(ten.slice(0, 1));
  await expect(page.getByText('Sem resposta. Tentando de novo…')).toBeVisible();
  await expect(page.getByRole('heading', { name: '1 de 200 fotos' })).toBeVisible();

  // O access venceu: o envio renova a sessão e repete, sem perder a foto.
  await expireAccess(context);
  await page.getByLabel('Enviar fotos').setInputFiles(ten.slice(1, 2));
  await expect(page.getByRole('heading', { name: '2 de 200 fotos' })).toBeVisible();

  // Presas no caminho: cancela uma, tenta sair, fica, e depois sai.
  await page.route('**/photos', () => new Promise<void>(() => {}));
  await page.getByLabel('Enviar fotos').setInputFiles(ten.slice(2, 7));
  await page.getByRole('button', { name: 'Cancelar foto-3.png' }).click();
  await expect(page.getByText('0 de 4 enviadas')).toBeVisible();
  await page.getByRole('link', { name: '← Projeto', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Parar o envio?' });
  await expect(dialog.getByText(/Faltam enviar 4 fotos/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Continuar enviando' }).click();
  await page.goBack();
  await dialog.getByRole('button', { name: 'Sair e parar o envio' }).click();
  await expect(page.getByRole('heading', { name: 'Itens' })).toBeVisible();
  expect(await saved(page, id)).toHaveLength(2);

  // Miniaturas com o access vencido: aparecem mesmo assim.
  await page.unrouteAll({ behavior: 'ignoreErrors' });
  let expired = false;
  await page.route('**/thumb', async (route) => {
    if (expired) return route.fallback();
    expired = true;
    await expireAccess(context);
    await route.fulfill({ status: 401, contentType: 'application/json', body: '{}' });
  });
  await page.goto(`/projects/${id}/fotos`);
  const images = page.getByRole('list', { name: 'Fotos do projeto' }).getByRole('img');
  await expect.poll(() => images.evaluateAll((list) => list.map((image) => (image as unknown as { naturalWidth: number }).naturalWidth > 0))).toEqual([true, true]);
  await context.close();
});

test('resposta perdida não duplica, cancelar no preparo apaga, falha não some na saída e sessão encerrada para a fila', async ({ browser, browserName }, testInfo) => {
  test.setTimeout(60_000);
  const context = await browser.newContext();
  const page = await newPage(context, testInfo);
  const id = await start(page, 'Fotos falhas E2E');

  // A API grava, e a resposta se perde. (No WebKit, o `route.fetch` do Playwright não leva o arquivo.)
  if (browserName !== 'webkit') {
    let lost = 1;
    let posts = 0;
    await page.route('**/photos', async (route) => {
      posts += 1;
      if (lost-- <= 0) return route.fallback();
      expect((await route.fetch()).status()).toBe(201);
      await route.abort('connectionreset');
    });
    await page.getByLabel('Enviar fotos').setInputFiles(ten.slice(0, 1));
    await expect(page.getByText('1 foto enviada.')).toBeVisible({ timeout: 15_000 });
    await expect(page.getByRole('heading', { name: '1 de 200 fotos' })).toBeVisible();
    expect(posts).toBe(1);
    expect(await saved(page, id)).toHaveLength(1);
    await page.unrouteAll({ behavior: 'ignoreErrors' });
  }
  const kept = (await saved(page, id)).length;

  // Foto grande: com o arquivo entregue e a API preparando, cancelar também apaga.
  await page.getByLabel('Enviar fotos').setInputFiles(noise('grande.png'));
  await page.getByText('Preparando a foto…').waitFor();
  const deleted = page.waitForResponse((response) => response.request().method() === 'DELETE');
  await page.getByRole('button', { name: 'Cancelar grande.png' }).click();
  expect((await deleted).status()).toBe(204);
  await expect(page.getByRole('heading', { name: `${kept} de 200 fotos` })).toBeVisible();
  expect(await saved(page, id)).toHaveLength(kept);

  // A última falha com a janela de saída aberta: a tela fica e mostra.
  let refuse = () => {};
  const answer = new Promise<void>((resolve) => (refuse = resolve));
  await page.route('**/photos', async (route) => {
    await answer;
    await route.fulfill({ status: 422, contentType: 'application/json', body: JSON.stringify({ error: { code: 'VALIDATION_ERROR', message: 'Foto inválida.', requestId: 'e2e' } }) });
  });
  await page.getByLabel('Enviar fotos').setInputFiles(ten.slice(1, 2));
  await page.getByRole('link', { name: '← Projeto', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Parar o envio?' })).toBeVisible();
  refuse();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByText('Foto inválida.')).toBeVisible();
  await page.unrouteAll({ behavior: 'ignoreErrors' });

  // Sessão encerrada em outro lugar: vai ao login sem perguntar, e o resto da fila não sai.
  let sent = 0;
  let asked = false;
  page.on('dialog', (dialog) => {
    asked = true;
    void dialog.accept();
  });
  page.on('request', (request) => {
    if (request.method() === 'POST' && request.url().endsWith('/photos')) sent += 1;
  });
  await context.clearCookies();
  await page.getByLabel('Enviar fotos').setInputFiles(ten);
  await expect(page).toHaveURL(/\/login/);
  expect(asked).toBe(false);
  expect(sent).toBeLessThanOrEqual(3);
  await context.close();
});
