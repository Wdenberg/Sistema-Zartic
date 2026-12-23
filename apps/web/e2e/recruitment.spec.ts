import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { API_DIR, SEED_FILE, WEB_URL, type Seed } from './env.ts';

/**
 * F04, Recrutamento (`/recruitment`) em React. A triagem vem da API (RN-54): a ordem por grupo de distância e
 * pontuação, os critérios e a base. A proprietária revisa um candidato (distância sem evidência é recusada antes do
 * envio), resolve um 409 de outra sessão sem perder o texto, cadastra um candidato (com o 400 no campo), salva as
 * bases, importa um resultado de questionário, revisa a avaliação e exporta o CSV. Quem só consulta não vê as ações e
 * recebe 403 ao forçar a alteração.
 */

let cached: Seed | undefined;
const seed = (): Seed => (cached ??= JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Seed);

const FORBIDDEN = 'Você não tem permissão para esta operação.';
const ORDER_OLINDA = ['Alice Perto E2E', 'Bruno Pendente E2E', 'Davi Pendente E2E', 'Carla Longe E2E'];

/** Um resultado de questionário fictício e válido, montado com o gabarito do catálogo da API (como na integração). */
function roleResponse(role: string, nome: string) {
  const catalog = JSON.parse(readFileSync(resolve(API_DIR, 'src/modules/recruitment/questionnaire-catalog.json'), 'utf8')) as Record<
    string,
    { schema: string; key: { scores: number[] }[] }
  >;
  const c = catalog[role]!;
  return {
    schema: c.schema,
    vaga: role,
    nome,
    data: '2026-11-17',
    respostas: c.key.map((k) => ({ best: 'ABCD'[k.scores.indexOf(4)], worst: 'ABCD'[k.scores.indexOf(1)] })),
    caso: 'Exemplo fictício de revisão da decisão.',
    relato: 'Exemplo fictício de comunicação.',
  };
}

/** IP próprio por página (importações e login têm limite por IP), numa faixa que os outros arquivos não usam. */
let nextIp = 1;
async function newPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': `198.24.${Math.floor(nextIp / 250)}.${(nextIp % 250) + 1}` });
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

async function apiWrite(page: Page, method: 'POST' | 'PATCH', path: string, data: unknown) {
  const csrf = (await page.context().cookies()).find((cookie) => cookie.name === 'zartic_csrf')?.value;
  expect(csrf, 'cookie CSRF').toBeTruthy();
  return page.request.fetch(path, { method, data, headers: { 'X-CSRF-Token': csrf!, Origin: WEB_URL } });
}

/** O candidato atual pela API, com a sessão da página (o id e a revision não aparecem na tela). */
async function candidateByName(page: Page, name: string) {
  const response = await page.request.get('/api/recruitment/candidates?base=Olinda&limit=100');
  expect(response.status()).toBe(200);
  const body = (await response.json()) as { items: { id: string; name: string; revision: number }[] };
  const found = body.items.find((item) => item.name === name);
  expect(found, name).toBeTruthy();
  return found!;
}

const names = (page: Page) => page.locator('.rc-card h3');
const stat = (page: Page, label: string) => page.locator('.rc-stats > div').filter({ hasText: label }).locator('strong');

test('proprietária: triagem da API, revisão com 409, cadastro, bases, questionário e CSV', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().owner);

  // O menu leva à tela nova; o endereço legado redireciona.
  await page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Recrutamento' }).click();
  await expect(page).toHaveURL(`${WEB_URL}/recruitment`);
  await expect(page.getByRole('heading', { name: 'Encontre quem combina com a operação.' })).toBeVisible();
  await page.goto('/#/recruitment');
  await expect(page).toHaveURL(`${WEB_URL}/recruitment`);

  // Ordem da RN-54 calculada pela API, e os contadores do resumo.
  await expect(names(page)).toHaveText(ORDER_OLINDA);
  await expect(stat(page, 'Candidatos únicos')).toHaveText('4');
  await expect(stat(page, 'Distâncias a confirmar')).toHaveText('2');

  // Critério e base vão para a API e para a URL.
  await page.getByLabel('Critério').selectOption({ label: 'Acima de 10 km' });
  await expect(names(page)).toHaveText(['Carla Longe E2E']);
  await expect(page).toHaveURL(/criterion=far/);
  await page.getByLabel('Critério').selectOption({ label: 'Todos' });
  await page.getByRole('button', { name: 'Paiva', exact: true }).click();
  await expect(names(page).first()).toHaveText('Carla Longe E2E');
  await expect(page).toHaveURL(/base=Paiva/);
  await page.getByRole('button', { name: 'Olinda', exact: true }).click();
  await page.getByLabel('Seleção').selectOption({ label: 'Seleção E2E de técnicos' });
  await expect(page.getByText(/Recorte: Novembro de 2026 · 12 mensagens examinadas/)).toBeVisible();
  await expect(names(page)).toHaveText(ORDER_OLINDA);

  // Busca sem acento nem maiúsculas (RF-65): o texto vai no corpo da chamada, nunca no endereço.
  const searched = page.waitForRequest((request) => request.url().endsWith('/api/recruitment/candidates/search'));
  await page.getByLabel('Buscar candidato').fill('bruno pendente');
  expect((await searched).method()).toBe('POST');
  await expect(names(page)).toHaveText(['Bruno Pendente E2E']);
  expect(page.url()).not.toContain('bruno');
  await page.getByLabel('Buscar candidato').fill('');
  await expect(names(page)).toHaveText(ORDER_OLINDA);

  // Revisão: distância sem evidência é recusada antes do envio; com evidência, salva e o cartão mostra a distância.
  await page.getByRole('button', { name: 'Ver análise de Bruno Pendente E2E' }).click();
  let dialog = page.getByRole('dialog', { name: 'Bruno Pendente E2E' });
  await expect(dialog.getByRole('link', { name: /Abrir e-mail · Currículo fictício/ })).toHaveAttribute('href', 'https://mail.google.com/mail/u/0/#inbox/e2e-bruno');
  await dialog.getByLabel('Distância até Olinda (km)').fill('8,5');
  await dialog.getByRole('button', { name: 'Salvar revisão' }).click();
  await expect(dialog.getByText('Informe a fonte/rota e a data da distância.')).toBeVisible();
  await dialog.getByLabel('Fonte, trajeto e data · Olinda').fill('Rota fictícia, 21/12/2026');
  await dialog.getByRole('button', { name: 'Salvar revisão' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Revisão de Bruno Pendente E2E salva.' })).toBeVisible();
  await expect(page.locator('.rc-card').filter({ hasText: 'Bruno Pendente E2E' }).getByText('8,5 km · Olinda')).toBeVisible();
  await expect(stat(page, 'Distâncias a confirmar')).toHaveText('1');

  // 409: com a janela de Davi aberta, outra sessão muda a etapa; "Recarregar" guarda a observação digitada.
  await page.getByRole('button', { name: 'Ver análise de Davi Pendente E2E' }).click();
  dialog = page.getByRole('dialog', { name: 'Davi Pendente E2E' });
  await expect(dialog.getByLabel('Etapa da seleção')).toBeVisible();
  const davi = await candidateByName(page, 'Davi Pendente E2E');
  const other = await apiWrite(page, 'PATCH', `/api/recruitment/candidates/${davi.id}`, { revision: davi.revision, reviewStatus: 'Solicitar informações' });
  expect(other.status(), await other.text()).toBe(200);
  await dialog.getByLabel(/Observações \/ justificativa da decisão/).fill('Pedir os períodos de cada empresa.');
  await dialog.getByRole('button', { name: 'Salvar revisão' }).click();
  await expect(dialog.getByText('Este registro mudou em outra sessão.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Recarregar' }).click();
  await expect(dialog.getByText(/Mudou na outra sessão: Etapa da seleção/)).toBeVisible();
  await expect(dialog.getByLabel(/Observações \/ justificativa da decisão/)).toHaveValue('Pedir os períodos de cada empresa.');
  await expect(dialog.getByLabel('Etapa da seleção')).toHaveValue('Solicitar informações');
  await dialog.getByRole('button', { name: 'Salvar revisão' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Revisão de Davi Pendente E2E salva.' })).toBeVisible();

  // Cadastro manual: sem nome, 400 no campo; com nome, entra na etapa "A revisar".
  await page.getByRole('button', { name: 'Cadastrar candidato' }).click();
  dialog = page.getByRole('dialog', { name: 'Cadastrar candidato' });
  await dialog.getByRole('button', { name: 'Cadastrar candidato' }).click();
  await expect(dialog.getByText('Informe o nome do candidato.')).toBeVisible();
  await expect(dialog.getByLabel('Nome')).toBeFocused();
  await dialog.getByLabel('Nome').fill('Eva Manual E2E');
  await dialog.getByLabel('Seleção').selectOption({ label: 'Seleção E2E de técnicos' });
  await dialog.getByLabel('Vínculo de 24 meses').selectOption({ label: 'Ao menos um vínculo de 24 meses' });
  await dialog.getByRole('button', { name: 'Cadastrar candidato' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Eva Manual E2E cadastrado na etapa A revisar.' })).toBeVisible();
  await expect(stat(page, 'Candidatos únicos')).toHaveText('5');
  await expect(names(page)).toContainText(['Eva Manual E2E']);

  // Bases: salvar o endereço de Paiva.
  await page.getByRole('button', { name: 'Bases', exact: true }).click();
  dialog = page.getByRole('dialog', { name: 'Bases da vaga' });
  await dialog.getByLabel('Paiva').fill('Rua Fictícia da Unidade, 10, Paiva');
  await dialog.getByRole('button', { name: 'Salvar bases' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Bases da vaga salvas.' })).toBeVisible();
  await page.getByRole('button', { name: 'Paiva', exact: true }).click();
  await expect(page.getByText(/Rua Fictícia da Unidade, 10, Paiva/)).toBeVisible();
  await page.getByRole('button', { name: 'Olinda', exact: true }).click();

  // Questionário: importa um resultado e revisa a avaliação ("Revisado" exige evidências).
  await page.getByRole('button', { name: 'Importar resultados' }).click();
  dialog = page.getByRole('dialog', { name: 'Importar resultados' });
  await dialog.getByLabel('Arquivos de resultados').setInputFiles({
    name: 'resultado-manutencao.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(roleResponse('manutencao', 'Pessoa Avaliada E2E'))),
  });
  await dialog.getByRole('button', { name: 'Importar e analisar' }).click();
  await expect(page.getByRole('status').filter({ hasText: '1 novos resultados; 0 já existentes preservados.' })).toBeVisible();
  await page.getByLabel('Resultados por vaga').selectOption({ label: 'Técnico de Manutenção' });
  await expect(page).toHaveURL(/role=manutencao/);
  await page.getByRole('button', { name: 'Ver análise do resultado de Pessoa Avaliada E2E' }).click();
  dialog = page.getByRole('dialog', { name: 'Pessoa Avaliada E2E' });
  await dialog.getByLabel('Revisão', { exact: true }).selectOption('Revisado');
  await dialog.getByRole('button', { name: 'Salvar revisão' }).click();
  await expect(dialog.getByText('Registre as evidências e a avaliação das respostas abertas.')).toBeVisible();
  await dialog.getByLabel('Evidências, respostas abertas e próximos passos').fill('Respostas abertas coerentes com a vaga.');
  await dialog.getByRole('button', { name: 'Salvar revisão' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'Revisão do resultado de Pessoa Avaliada E2E salva.' })).toBeVisible();
  await expect(page.locator('.rq-result').filter({ hasText: 'Pessoa Avaliada E2E' })).toContainText('Revisado');

  // CSV gerado pela API, com os filtros da tela.
  const download = page.waitForEvent('download');
  await page.getByRole('button', { name: 'Exportar CSV' }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe('zartic-recrutamento-olinda.csv');
  const csv = readFileSync((await file.path())!, 'utf8');
  expect(csv.startsWith('\uFEFF"Nome";"Local";"Base"')).toBe(true);
  expect(csv).toContain('Alice Perto E2E');
  expect(csv).toContain('Eva Manual E2E');

  await context.close();
});

test('quem só consulta: vê a triagem e a análise, sem ações; alteração forçada recebe 403', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().recruitmentViewer);

  await page.goto('/recruitment');
  await expect(page.getByRole('heading', { name: 'Encontre quem combina com a operação.' })).toBeVisible();
  await expect(names(page).first()).toHaveText('Alice Perto E2E');
  await expect(page.getByRole('button', { name: 'Exportar CSV' })).toBeVisible();
  for (const name of ['Bases', 'Importar resultados', 'Cadastrar candidato']) await expect(page.getByRole('button', { name, exact: true })).toHaveCount(0);

  await page.getByRole('button', { name: 'Ver análise de Alice Perto E2E' }).click();
  const dialog = page.getByRole('dialog', { name: 'Alice Perto E2E' });
  await expect(dialog.getByText(/Acesso de consulta/)).toBeVisible();
  await expect(dialog.getByLabel('Etapa da seleção')).toBeDisabled();
  await expect(dialog.getByRole('button', { name: 'Salvar revisão' })).toHaveCount(0);

  const alice = await candidateByName(page, 'Alice Perto E2E');
  const forced = await apiWrite(page, 'PATCH', `/api/recruitment/candidates/${alice.id}`, { revision: alice.revision, reviewStatus: 'Entrevistar' });
  expect(forced.status()).toBe(403);
  expect(((await forced.json()) as { error: { message: string } }).error.message).toBe(FORBIDDEN);

  await context.close();
});
