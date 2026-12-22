import type { BrowserContext, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import { readFileSync } from 'node:fs';
import { SEED_FILE, WEB_URL, type Seed } from './env.ts';

/**
 * F04, Administração em React (`/admin`): convite com link copiado, aceite, edição, 409 de verdade, suspensão e
 * histórico; a consulta sem `admin:edit`; quem não tem `admin:view`. Mexe só no usuário que o próprio teste convida:
 * os do seed servem aos outros arquivos.
 */

let cached: Seed | undefined;
const seed = (): Seed => (cached ??= JSON.parse(readFileSync(SEED_FILE, 'utf8')) as Seed);

const FORBIDDEN = 'Você não tem permissão para esta operação.';

/** IP próprio por página (o limite das rotas de credencial é por IP), numa faixa que o `auth.spec.ts` não usa. */
let nextIp = 1;
async function newPage(context: BrowserContext): Promise<Page> {
  const page = await context.newPage();
  await page.setExtraHTTPHeaders({ 'X-Forwarded-For': `198.19.${Math.floor(nextIp / 250)}.${(nextIp % 250) + 1}` });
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

const card = (page: Page, name: string) => page.getByRole('article', { name, exact: true });

test('proprietária: convida, a pessoa entra pelo link copiado; edita com 409 de outra sessão, suspende e vê o histórico', async ({ browser }) => {
  const NAME = 'Pessoa Convidada F04';
  const EDITED = 'Pessoa Convidada F04 Editada';
  const ownerContext = await browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
  const owner = await newPage(ownerContext);
  await login(owner, seed().owner);

  // O menu leva à tela nova, carregada sob demanda.
  await owner.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Administração' }).click();
  await expect(owner).toHaveURL(`${WEB_URL}/admin`);
  await expect(owner.getByRole('heading', { name: 'Usuários e permissões' })).toBeVisible();

  // Convite: perfil de consulta, link na janela, copiado.
  await owner.getByRole('button', { name: 'Convidar usuário' }).click();
  const form = owner.getByRole('dialog', { name: 'Convidar usuário' });
  await form.getByLabel('Nome completo').fill(NAME);
  await form.getByLabel('E-mail').fill('convidada.f04@e2e.invalid');
  await form.getByLabel('Perfil de permissões').selectOption('viewer');
  await form.getByRole('button', { name: 'Convidar e gerar link' }).click();

  const created = owner.getByRole('dialog', { name: 'Convite criado' });
  const link = await created.getByLabel('Link de convite').inputValue();
  expect(link).toMatch(new RegExp(`^${WEB_URL}/convite#token=`));
  await created.getByRole('button', { name: 'Copiar link' }).click();
  await expect(created.getByText('Copiado.')).toBeVisible();
  // Texto, não função: o tsconfig do E2E não tem os tipos do DOM.
  expect(await owner.evaluate<string>('navigator.clipboard.readText()')).toBe(link);
  await created.getByRole('button', { name: 'Concluir' }).click();
  await expect(owner.getByText(`Convite criado para ${NAME}.`)).toBeVisible();
  await expect(card(owner, NAME).getByText('Convite pendente')).toBeVisible();

  // A pessoa abre o link em outro navegador e entra só com as áreas do perfil.
  const guestContext = await browser.newContext();
  const guest = await newPage(guestContext);
  await guest.goto(link);
  await guest.getByLabel('Nova senha', { exact: true }).fill('cegonha leve cruza pontes');
  await guest.getByLabel('Confirme a nova senha').fill('cegonha leve cruza pontes');
  await guest.getByRole('button', { name: 'Definir senha e entrar' }).click();
  await expect(guest).toHaveURL(`${WEB_URL}/`);
  await expect(guest.getByRole('navigation', { name: 'Principal' }).getByRole('link')).toHaveText([
    'Visão geral',
    'Clientes',
    'Atendimentos',
    'Relatórios mensais',
    'Artigos 360',
  ]);
  await guestContext.close();

  await owner.getByRole('button', { name: 'Atualizar' }).click();
  await expect(card(owner, NAME).getByText('Ativo')).toBeVisible();

  // Edição com conflito real: outra sessão salva antes; o texto digitado fica, "Recarregar" traz a revision nova.
  await card(owner, NAME).getByRole('button', { name: 'Editar' }).click();
  const edit = owner.getByRole('dialog', { name: 'Editar usuário e permissões' });
  await edit.getByLabel('Nome completo').fill(EDITED);
  await edit.getByLabel('Editar Clientes').check();

  const list = await owner.request.get('/api/admin/users?status=active&limit=100');
  const target = ((await list.json()) as { items: { id: string; name: string; revision: number }[] }).items.find((user) => user.name === NAME);
  expect(target, 'usuário convidado').toBeDefined();
  const other = await apiWrite(owner, 'PATCH', `/api/admin/users/${target!.id}`, { revision: target!.revision, name: 'Nome da Outra Sessão' });
  expect(other.status(), await other.text()).toBe(200);

  await edit.getByRole('button', { name: 'Salvar alterações' }).click();
  const conflict = edit.getByRole('alert');
  await expect(conflict).toContainText('Este registro mudou em outra sessão.');
  await expect(edit.getByLabel('Nome completo')).toHaveValue(EDITED);
  await conflict.getByRole('button', { name: 'Recarregar' }).click();
  await expect(edit.getByText(/Versão atual carregada/)).toBeVisible();
  await expect(edit.getByLabel('Nome completo')).toHaveValue(EDITED);
  await edit.getByRole('button', { name: 'Salvar alterações' }).click();
  await expect(owner.getByText(`Alterações de ${EDITED} salvas.`)).toBeVisible();
  await expect(card(owner, EDITED).getByText('Personalizado')).toBeVisible();

  // Suspensão.
  await card(owner, EDITED).getByRole('button', { name: 'Suspender' }).click();
  await owner.getByRole('dialog', { name: 'Suspender usuário' }).getByRole('button', { name: 'Confirmar suspensão' }).click();
  await expect(owner.getByText(`${EDITED} foi suspenso.`)).toBeVisible();
  await expect(card(owner, EDITED).getByText('Suspenso')).toBeVisible();

  // Histórico do registro, filtrado na API.
  await card(owner, EDITED).getByRole('link', { name: 'Histórico' }).click();
  await expect(owner).toHaveURL(new RegExp(`/admin/auditoria\\?entityType=user&entityId=${target!.id}$`));
  const history = owner.getByRole('region', { name: 'Histórico de alterações' });
  await expect(history.locator('summary').first()).toContainText('Usuário suspenso');
  await expect(history.locator('summary').last()).toContainText('Usuário convidado');
  // Fechado, o detalhe da alteração não aparece; ao abrir, mostra o antes e o depois.
  await expect(history.getByText('Nome da Outra Sessão → Pessoa Convidada F04 Editada')).toBeHidden();
  await history.locator('details', { hasText: 'Nome da Outra Sessão' }).first().locator('summary').click();
  await expect(history.getByText('Nome da Outra Sessão → Pessoa Convidada F04 Editada')).toBeVisible();
  await ownerContext.close();
});

test('Administração só para consulta: vê a lista e as permissões, sem convidar nem alterar; a chamada forçada recebe 403', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().adminViewer);
  // Endereço antigo aberto na mesma aba: o fragmento muda sem recarregar a página, e o app leva para a tela do módulo.
  await expect(page).toHaveURL(`${WEB_URL}/`);
  await page.evaluate("location.hash = '#/admin'");
  await expect(page).toHaveURL(`${WEB_URL}/admin`);

  await expect(card(page, seed().member.name)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Convidar usuário' })).toHaveCount(0);
  for (const name of ['Editar', 'Suspender', 'Reativar', 'Novo link', 'Cancelar convite']) await expect(page.getByRole('button', { name })).toHaveCount(0);
  await card(page, seed().member.name).getByRole('button', { name: 'Ver permissões' }).click();
  const view = page.getByRole('dialog', { name: 'Permissões do usuário' });
  await expect(view.getByText('Seu acesso à Administração é só de consulta.')).toBeVisible();
  await expect(view.getByLabel('Visualizar Clientes')).toBeDisabled();
  await view.getByRole('button', { name: 'Fechar', exact: true }).click();

  const forced = await apiWrite(page, 'POST', '/api/admin/users/invitations', {
    name: 'Tentativa Forçada',
    email: 'tentativa@e2e.invalid',
    permissions: { home: 'view' },
  });
  expect(forced.status()).toBe(403);
  expect(((await forced.json()) as { error: { code: string; message: string } }).error).toMatchObject({ code: 'FORBIDDEN', message: FORBIDDEN });
  await context.close();
});

test('sem admin:view: /admin e o favorito /#/admin mostram "Área sem permissão" sem consultar usuários', async ({ browser }) => {
  const context = await browser.newContext();
  const page = await newPage(context);
  await login(page, seed().member);
  const adminCalls: string[] = [];
  page.on('request', (request) => {
    if (new URL(request.url()).pathname.startsWith('/api/admin/')) adminCalls.push(request.url());
  });

  for (const path of ['/admin', '/#/admin']) {
    await page.goto(path);
    await expect(page).toHaveURL(`${WEB_URL}/admin`);
    await expect(page.getByRole('heading', { name: 'Área sem permissão' })).toBeVisible();
  }
  await page.getByRole('link', { name: 'Ir para uma área autorizada' }).click();
  await expect(page).toHaveURL(`${WEB_URL}/`);
  await expect(page.getByRole('navigation', { name: 'Principal' }).getByRole('link', { name: 'Visão geral' })).toHaveAttribute('aria-current', 'page');
  expect(adminCalls).toEqual([]);
  await context.close();
});
