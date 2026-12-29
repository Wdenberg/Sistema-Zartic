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
/** Atendimentos, Integrações e Clientes só para consulta (F04): vê, filtra por cliente, mas não configura nem sincroniza. */
const RECORDS_VIEWER = { email: 'consulta.atendimentos@e2e.invalid', name: 'Consulta de Atendimentos', password: 'tucano calmo lava janelas' };
const RECORDS_VIEWER_PERMISSIONS = { ...MEMBER_PERMISSIONS, records: 'view', integrations: 'view' };
/** Relatórios e Clientes só para consulta (F04): abre o relatório pela lista de Clientes, exporta, mas não revisa. */
const REPORTS_VIEWER = { email: 'consulta.relatorios@e2e.invalid', name: 'Consulta de Relatórios', password: 'coruja atenta borda toalhas' };
const REPORTS_VIEWER_PERMISSIONS = { ...MEMBER_PERMISSIONS, reports: 'view' };
/** Processos e prazos só para consulta (F04): vê modelos, processos e anexos, mas não inicia, altera nem anexa. */
const PROCESSES_VIEWER = { email: 'consulta.processos@e2e.invalid', name: 'Consulta de Processos', password: 'garça paciente dobra mapas' };
const PROCESSES_VIEWER_PERMISSIONS = { ...MEMBER_PERMISSIONS, customers: 'none', processes: 'view' };
/** Recrutamento só para consulta (F04): vê a triagem, as análises e os resultados, exporta, mas não revisa nem importa. */
const RECRUITMENT_VIEWER = { email: 'consulta.recrutamento@e2e.invalid', name: 'Consulta de Recrutamento', password: 'castor tranquilo empilha livros' };
const RECRUITMENT_VIEWER_PERMISSIONS = { ...MEMBER_PERMISSIONS, customers: 'none', recruitment: 'view' };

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

/** O seed só roda num banco vazio: com os serviços do Compose reaproveitados de outra execução, ele para aqui. */
const REQUIRE_EMPTY_DATABASE = `
import pg from 'pg';
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const { rows } = await client.query('select count(*)::int as total from organizations');
await client.end();
if (rows[0].total !== 0) throw new Error('O banco do E2E já tem organização: use um PostgreSQL descartável e vazio.');
`;

/**
 * Atendimentos já sincronizados (F04): o E2E não chama o Auvo, então grava direto no banco o que a sincronização
 * gravaria. 52 visitas de novembro de 2026 de um cliente importado (mais de uma página), um chamado de cliente não
 * importado e uma visita de outubro com a ficha técnica já consultada. O cliente fica fora da busca "Condomínio E2E"
 * do teste de Clientes.
 */
const SEED_OPERATIONS = `
import pg from 'pg';
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const { rows: [org] } = await client.query('select id from organizations');
const { rows: [customer] } = await client.query(
  "insert into customers (organization_id, source, source_id, name, city) values ($1, 'auvo', 'AT-E2E-1', 'Residencial Atendimento E2E', 'Recife') returning id",
  [org.id],
);
const insert = (kind, customerId, sourceId, period, status, scheduledAt, payload, detail = null) =>
  client.query(
    'insert into operations (organization_id, customer_id, kind, source_id, source_period, status, scheduled_at, owner, payload, technical_detail) values ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb)',
    [org.id, customerId, kind, sourceId, period, status, scheduledAt, payload.owner ?? null, JSON.stringify(payload), detail && JSON.stringify(detail)],
  );
const visit = { owner: 'Técnico E2E', system: 'CFTV', finished: true, customerSourceId: 'AT-E2E-1', needsMapping: false };
for (let i = 1; i <= 52; i++) {
  const n = String(i).padStart(3, '0');
  const day = String(1 + Math.floor((i - 1) / 2)).padStart(2, '0');
  await insert('task', customer.id, String(9000 + i), '2026-11', 'Finalizada', '2026-11-' + day + 'T1' + (i % 2) + ':00:00Z', { ...visit, title: 'Visita E2E ' + n });
}
await insert('ticket', null, '7001', '2026-11', 'Aberto', '2026-11-10T12:00:00Z', {
  title: 'Chamado E2E sem imagem', openedAt: '2026-11-10T12:00:00Z', owner: 'Central E2E', customerSourceId: '999', needsMapping: true,
});
await insert('task', customer.id, '8001', '2026-10', 'Finalizada', '2026-10-15T13:00:00Z', { ...visit, title: 'Visita E2E de outubro' }, {
  collectedAt: '2026-10-16T12:00:00Z', report: 'Relato fictício de outubro.', answers: [{ question: 'Equipamento testado?', answer: 'Sim' }], times: [],
});
await client.end();
`;

/**
 * Candidatos já importados pelo robô (F04): o E2E não roda o robô, então grava direto no banco o que a importação
 * gravaria. Uma seleção e quatro candidatos fictícios com critérios e distâncias que dão a ordem da RN-54 até Olinda:
 * Alice (≤ 10 km, 100), Bruno (pendente, 70), Davi (pendente, 25) e Carla (> 10 km, 100). Até Paiva, só Carla tem
 * distância (6 km) e vem primeiro.
 */
const SEED_RECRUITMENT = `
import pg from 'pg';
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
const { rows: [org] } = await client.query('select id from organizations');
const insert = (kind, id, payload) =>
  client.query('insert into recruitment_items (organization_id, kind, id, payload) values ($1, $2, coalesce($3, gen_random_uuid()::text), $4::jsonb)', [
    org.id, kind, id, JSON.stringify(payload),
  ]);
await insert('selection', 'e2e-selecao', { title: 'Seleção E2E de técnicos', since: '2026-11-01', periodLabel: 'Novembro de 2026', messageCount: 12, notes: '' });
const candidate = (externalId, name, stability, operations, education, distance, distanceEvidence) => ({
  origin: 'import', externalId, selection: 'e2e-selecao', name, email: externalId + '@exemplo.invalid', location: 'Bairro Fictício, Olinda',
  summary: 'Resumo fictício de ' + name + '.', stability, operations, education,
  sources: [{ url: 'https://mail.google.com/mail/u/0/#inbox/' + externalId, subject: 'Currículo fictício', received: '2026-11-03', files: ['cv.pdf'] }],
  text: 'Texto extraído fictício.', preference: '', reviewStatus: 'A revisar', notes: '', distance, distanceEvidence,
  history: [{ at: '2026-11-03T12:00:00.000Z', actor: 'Robô E2E', action: 'Importado' }],
});
const none = { Olinda: '', Paiva: '' };
await insert('candidate', null, candidate('e2e-alice', 'Alice Perto E2E', 1, 3, 2, { Olinda: 4, Paiva: null }, { Olinda: 'Rota fictícia, 03/11/2026', Paiva: '' }));
await insert('candidate', null, candidate('e2e-bruno', 'Bruno Pendente E2E', 1, 2, 0, { Olinda: null, Paiva: null }, none));
await insert('candidate', null, candidate('e2e-carla', 'Carla Longe E2E', 1, 3, 2, { Olinda: 25, Paiva: 6 }, { Olinda: 'Rota fictícia A', Paiva: 'Rota fictícia B' }));
await insert('candidate', null, candidate('e2e-davi', 'Davi Pendente E2E', null, 1, 1, { Olinda: null, Paiva: null }, none));
await client.end();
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
  const recordsViewerToken = await invite(ownerApi, csrfToken, RECORDS_VIEWER.name, RECORDS_VIEWER.email, RECORDS_VIEWER_PERMISSIONS);
  const reportsViewerToken = await invite(ownerApi, csrfToken, REPORTS_VIEWER.name, REPORTS_VIEWER.email, REPORTS_VIEWER_PERMISSIONS);
  const processesViewerToken = await invite(ownerApi, csrfToken, PROCESSES_VIEWER.name, PROCESSES_VIEWER.email, PROCESSES_VIEWER_PERMISSIONS);
  const recruitmentViewerToken = await invite(ownerApi, csrfToken, RECRUITMENT_VIEWER.name, RECRUITMENT_VIEWER.email, RECRUITMENT_VIEWER_PERMISSIONS);
  await ownerApi.dispose();

  for (const [token, password] of [
    [memberToken, MEMBER.password],
    [adminViewerToken, ADMIN_VIEWER.password],
    [recordsViewerToken, RECORDS_VIEWER.password],
    [reportsViewerToken, REPORTS_VIEWER.password],
    [processesViewerToken, PROCESSES_VIEWER.password],
    [recruitmentViewerToken, RECRUITMENT_VIEWER.password],
  ] as const) {
    const userApi = await newApi();
    await accept(userApi, token, password);
    await userApi.dispose();
  }

  run(['--input-type=module', '-e', EXPIRE_INVITE], { E2E_EXPIRE_EMAIL: 'convite.vencido@e2e.invalid' });
  run(['--input-type=module', '-e', SEED_OPERATIONS]);
  run(['--input-type=module', '-e', SEED_RECRUITMENT]);

  const seed: Seed = {
    owner: OWNER,
    member: MEMBER,
    adminViewer: ADMIN_VIEWER,
    recordsViewer: RECORDS_VIEWER,
    reportsViewer: REPORTS_VIEWER,
    processesViewer: PROCESSES_VIEWER,
    recruitmentViewer: RECRUITMENT_VIEWER,
    expiredInviteToken,
    freshInviteToken,
  };
  writeFileSync(SEED_FILE, JSON.stringify(seed, null, 2));
});
