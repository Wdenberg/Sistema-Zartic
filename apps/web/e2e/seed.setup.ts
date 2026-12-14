import { expect, request, test as setup, type APIRequestContext } from '@playwright/test';
import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { API_DIR, apiEnv, SEED_FILE, TSX_CLI, WEB_URL, type Seed } from './env.ts';

/** Senhas fictícias que passam na política do RNF-02 (frases sem relação com o contexto). */
const OWNER = { email: 'proprietaria@e2e.invalid', name: 'Proprietária E2E', password: 'girafa nublada colhe maçãs' };
const MEMBER = { email: 'membro@e2e.invalid', name: 'Pessoa Membro', password: 'lontra azul pinta varandas' };
/** Membro com Visão geral e Clientes só para ver: o menu mostra só esses dois. */
const MEMBER_PERMISSIONS = { home: 'view', customers: 'view', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
/** Administração só para consulta (F04): vê os usuários, mas não convida nem altera. */
const ADMIN_VIEWER = { email: 'consulta.admin@e2e.invalid', name: 'Consulta da Administração', password: 'pinguim sereno conta nuvens' };
const ADMIN_VIEWER_PERMISSIONS = { ...MEMBER_PERMISSIONS, customers: 'none', admin: 'view' };

function run(args: string[], extraEnv: Record<string, string> = {}): string {
  const result = spawnSync(process.execPath, args, { cwd: API_DIR, env: { ...process.env, ...apiEnv(), ...extraEnv }, encoding: 'utf8' });
  if (result.status !== 0) throw new Error(`Falhou: ${args.slice(0, 2).join(' ')}\n${result.stdout}\n${result.stderr}`);
  return result.stdout;
}

const tokenOf = (url: string) => {
  const token = new URLSearchParams(new URL(url).hash.slice(1)).get('token');
  if (!token) throw new Error('Link de convite sem token.');
  return token;
};

/** Requisições do seed pelo proxy do Vite, com a Origin do app (a API confere) e um IP só do seed (limite por IP). */
const newApi = () => request.newContext({ baseURL: WEB_URL, extraHTTPHeaders: { Origin: WEB_URL, 'X-Forwarded-For': '198.18.255.1' } });

async function accept(api: APIRequestContext, token: string, password: string): Promise<string> {
  const response = await api.post('/api/auth/invitations/accept', { data: { token, password } });
  expect(response.status(), await response.text()).toBe(200);
  return ((await response.json()) as { csrfToken: string }).csrfToken;
}

async function invite(api: APIRequestContext, csrfToken: string, name: string, email: string, permissions = MEMBER_PERMISSIONS): Promise<string> {
  const response = await api.post('/api/admin/users/invitations', {
    headers: { 'X-CSRF-Token': csrfToken },
    data: { name, email, permissions },
  });
  expect(response.status(), await response.text()).toBe(201);
  return tokenOf(((await response.json()) as { invitation: { url: string } }).invitation.url);
}

/** O seed só roda num banco vazio: com E2E_DATABASE_URL apontando por engano para outro banco, ele para aqui. */
const REQUIRE_EMPTY_DATABASE = `
import pg from 'pg';
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const { rows } = await client.query('select count(*)::int as total from organizations');
await client.end();
if (rows[0].total !== 0) throw new Error('O banco do E2E já tem organização: use um PostgreSQL descartável e vazio.');
`;

/** Vence o convite no banco: o menor prazo aceito pela API é de 10 minutos (INVITE_TTL_SECONDS). */
const EXPIRE_INVITE = `
import pg from 'pg';
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const result = await client.query(
  "update user_invitations set expires_at = now() - interval '1 hour' where user_id = (select id from users where email = $1)",
  [process.env.E2E_EXPIRE_EMAIL],
);
await client.end();
if (result.rowCount !== 1) throw new Error('convite não encontrado');
`;

setup('semeia o banco descartável', async () => {
  run(['--input-type=module', '-e', REQUIRE_EMPTY_DATABASE]);
  const output = run([TSX_CLI, 'src/cli/create-owner.ts', '--org', 'Organização E2E', '--name', OWNER.name, '--email', OWNER.email]);
  const ownerUrl = output.split(/\r?\n/).find((line) => line.includes('/convite#token='));
  if (!ownerUrl) throw new Error(`O owner:create não imprimiu o link. O banco está vazio?\n${output}`);

  const ownerApi = await newApi();
  const csrfToken = await accept(ownerApi, tokenOf(ownerUrl.trim()), OWNER.password);

  const memberToken = await invite(ownerApi, csrfToken, MEMBER.name, MEMBER.email);
  const expiredInviteToken = await invite(ownerApi, csrfToken, 'Convite Vencido', 'convite.vencido@e2e.invalid');
  const freshInviteToken = await invite(ownerApi, csrfToken, 'Convite Novo', 'convite.novo@e2e.invalid');
  const adminViewerToken = await invite(ownerApi, csrfToken, ADMIN_VIEWER.name, ADMIN_VIEWER.email, ADMIN_VIEWER_PERMISSIONS);
  await ownerApi.dispose();

  for (const [token, password] of [
    [memberToken, MEMBER.password],
    [adminViewerToken, ADMIN_VIEWER.password],
  ] as const) {
    const userApi = await newApi();
    await accept(userApi, token, password);
    await userApi.dispose();
  }

  run(['--input-type=module', '-e', EXPIRE_INVITE], { E2E_EXPIRE_EMAIL: 'convite.vencido@e2e.invalid' });

  const seed: Seed = { owner: OWNER, member: MEMBER, adminViewer: ADMIN_VIEWER, expiredInviteToken, freshInviteToken };
  writeFileSync(SEED_FILE, JSON.stringify(seed, null, 2));
});
