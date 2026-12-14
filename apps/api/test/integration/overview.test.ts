import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CacheKeys } from '../../src/infra/cache/cache.js';
import { customers, operations, processRuns, syncState } from '../../src/infra/db/schema/index.js';
import { overviewCountsQuery } from '../../src/modules/overview/overview.repository.js';
import { createTestContext, json, ORIGIN, seedOwner, seedServiceAccount, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string } };
type Overview = {
  generatedAt: string;
  customers: { active: number };
  operations: { period: string; tasks: number; tickets: number };
  sync: { failed: number };
  processes: { late: number } | null;
};
type PlanNode = { 'Node Type': string; 'Relation Name'?: string; 'Index Name'?: string; 'Index Cond'?: string; Plans?: PlanNode[] };

const PASSWORD = 'frase longa e memorável';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
/** Relógio dos testes: 2026-12-02T12:00Z = 02/12 09:00 em America/Sao_Paulo → competência 2026-12. */
const PERIOD = '2026-12';
const PAST = '2026-11-20T15:00:00.000Z';
const FUTURE = '2027-01-15T15:00:00.000Z';

interface Browser {
  jar: CookieJar;
  csrf: string;
  organizationId: string;
}

describe('visão geral (integração)', () => {
  let ctx: TestContext;
  let owner: Browser;
  let ownerB: Browser;
  let homeOnly: Browser;
  let withProcesses: Browser;
  let withoutHome: Browser;
  let ipSeq = 0;
  const nextIp = () => `10.9.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

  async function accept(token: string): Promise<Browser> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const body = json<{ user: { organizationId: string }; csrfToken: string }>(res);
    return { jar: storeCookies({}, res), csrf: body.csrfToken, organizationId: body.user.organizationId };
  }

  const getOverview = (b: Browser | null) => ctx.app.inject({ method: 'GET', url: '/api/overview', cookies: b?.jar ?? {} });

  async function overview(b: Browser): Promise<Overview> {
    const res = await getOverview(b);
    expect(res.statusCode, res.body).toBe(200);
    return json<Overview>(res);
  }

  async function member(email: string, permissions: Record<string, string>): Promise<Browser> {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/admin/users/invitations',
      cookies: owner.jar,
      headers: { origin: ORIGIN, 'x-csrf-token': owner.csrf },
      payload: { name: `Pessoa ${email.split('@')[0]}`, email, permissions: { ...none, ...permissions } },
    });
    expect(res.statusCode, res.body).toBe(201);
    return accept(json<{ invitation: { url: string } }>(res).invitation.url.split('#token=')[1] ?? '');
  }

  const steps = (...list: unknown[]) => ({ templateName: 'Modelo fictício', reference: '', steps: list, history: [] });

  async function seed(organizationId: string, data: { active: number; inactive?: number; tasks: number; tickets: number; oldTasks?: number }) {
    const db = ctx.db.db;
    const rows = [
      ...Array.from({ length: data.active }, (_, i) => ({ organizationId, source: 'manual' as const, name: `Cliente ativo ${i}`, active: true })),
      ...Array.from({ length: data.inactive ?? 0 }, (_, i) => ({ organizationId, source: 'manual' as const, name: `Cliente inativo ${i}`, active: false })),
    ];
    if (rows.length) await db.insert(customers).values(rows);
    const op = (kind: 'task' | 'ticket', sourceId: string, sourcePeriod: string) => ({ organizationId, kind, sourceId, sourcePeriod, payload: {} });
    const ops = [
      ...Array.from({ length: data.tasks }, (_, i) => op('task', `t${i}`, PERIOD)),
      ...Array.from({ length: data.tickets }, (_, i) => op('ticket', `k${i}`, PERIOD)),
      ...Array.from({ length: data.oldTasks ?? 0 }, (_, i) => op('task', `old${i}`, '2026-11')),
    ];
    if (ops.length) await db.insert(operations).values(ops);
  }

  beforeAll(async () => {
    ctx = await createTestContext();
    owner = await accept((await seedOwner(ctx)).token);
    ownerB = await accept((await seedOwner(ctx, 'dona-b@empresa.invalid')).token);
    homeOnly = await member('inicio@empresa.invalid', { home: 'view' });
    withProcesses = await member('processos@empresa.invalid', { home: 'view', processes: 'view' });
    withoutHome = await member('clientes@empresa.invalid', { customers: 'view', articles: 'view' });

    // Organização A.
    const a = owner.organizationId;
    await seed(a, { active: 3, inactive: 1, tasks: 2, tickets: 1, oldTasks: 4 });
    await ctx.db.db.insert(syncState).values([
      { organizationId: a, resource: 'tasks', period: '2026-11', status: 'failed', errorMessage: 'Falha fictícia.' },
      { organizationId: a, resource: 'tickets', period: PERIOD, status: 'failed', errorMessage: 'Falha fictícia.' },
      { organizationId: a, resource: 'tasks', period: PERIOD, status: 'succeeded', count: 2 },
      { organizationId: a, resource: 'customers', period: PERIOD, status: 'running' },
    ]);
    const run = (title: string, sector: string, payload: unknown) => ({ organizationId: a, title, sector, payload });
    await ctx.db.db.insert(processRuns).values([
      // Atrasados: etapa aberta com prazo vencido (a concluída não conta).
      run('Atrasado', 'Operação', steps({ status: 'Concluída', due: PAST }, { status: 'Em andamento', due: PAST })),
      run('Atrasado sem status', 'Operação', steps({ due: PAST })),
      run('Atrasado por segundos, sem milissegundos', 'Operação', steps({ status: 'Em andamento', due: '2026-12-02T11:59:59Z' })),
      run('Atrasado de DP', 'DP e RH', steps({ status: 'Bloqueada', due: PAST })),
      // Em dia ou concluídos.
      run('Em dia', 'Operação', steps({ status: 'Em andamento', due: FUTURE }, { status: 'Não iniciada', due: null })),
      run('Concluído', 'Financeiro', steps({ status: 'Concluída', due: PAST })),
      run('Em dia de DP', 'DP e RH', steps({ status: 'Em andamento', due: FUTURE })),
      // Payload fora do formato: não conta e não derruba a consulta.
      run('Etapas quebradas', 'Operação', { steps: 'quebrado' }),
      run('Prazo fora do formato', 'Operação', steps({ status: 'Em andamento', due: '2026-11-20' }, { status: 'Em andamento', due: 'amanhã' }, 'texto')),
    ]);

    // Organização B: números diferentes, para o teste de isolamento.
    const b = ownerB.organizationId;
    await seed(b, { active: 2, tasks: 5, tickets: 0 });
    await ctx.db.db.insert(syncState).values([{ organizationId: b, resource: 'tickets', period: PERIOD, status: 'failed', errorMessage: 'Falha fictícia.' }]);
    await ctx.db.db.insert(processRuns).values([{ organizationId: b, title: 'Atrasado B', sector: 'Operação', payload: steps({ status: 'Em andamento', due: PAST }) }]);
  });
  afterAll(async () => ctx.close());

  describe('autenticação e autorização', () => {
    it('401 sem sessão', async () => {
      const res = await getOverview(null);
      expect(res.statusCode).toBe(401);
      expect(json<ErrorBody>(res).error.code).toBe('UNAUTHENTICATED');
    });

    it('403 sem home:view', async () => {
      const res = await getOverview(withoutHome);
      expect(res.statusCode).toBe(403);
      expect(json<ErrorBody>(res).error.code).toBe('FORBIDDEN');
    });

    it('conta de serviço não acessa, mesmo com home:view (rota só de usuários)', async () => {
      const robot = await seedServiceAccount(ctx, owner.organizationId, ['home:view'], 'Robô fictício');
      const res = await ctx.app.inject({ method: 'GET', url: '/api/overview', headers: { authorization: `Bearer ${robot.key}` } });
      expect(res.statusCode).toBe(403);
      // Barrada pelo tipo de credencial, não pela falta de escopo.
      expect(json<{ error: { message: string } }>(res).error.message).toBe('Este tipo de credencial não pode usar esta operação.');
    });
  });

  describe('agregados', () => {
    it('proprietário: todos os indicadores, com processos de DP', async () => {
      const body = await overview(owner);
      expect(body).toEqual({
        generatedAt: expect.any(String),
        customers: { active: 3 },
        operations: { period: PERIOD, tasks: 2, tickets: 1 },
        sync: { failed: 2 },
        processes: { late: 4 },
      });
    });

    it('home:view sem processes:view: processos vêm null', async () => {
      const body = await overview(homeOnly);
      expect(body.processes).toBeNull();
      expect(body.customers.active).toBe(3);
    });

    it('processes:view sem peopleProcesses:view: processos de DP não entram (RN-47)', async () => {
      expect((await overview(withProcesses)).processes).toEqual({ late: 3 });
    });

    it('isolamento: a organização B vê só os próprios números', async () => {
      expect(await overview(ownerB)).toMatchObject({
        customers: { active: 2 },
        operations: { period: PERIOD, tasks: 5, tickets: 0 },
        sync: { failed: 1 },
        processes: { late: 1 },
      });
    });

    it('a resposta tem só agregados, sem registros nem ids', async () => {
      const res = await getOverview(owner);
      expect(Object.keys(json(res)).sort()).toEqual(['customers', 'generatedAt', 'operations', 'processes', 'sync']);
      expect(res.body).not.toMatch(/Cliente ativo|Atrasado|[0-9a-f]{8}-[0-9a-f]{4}-/);
    });
  });

  describe('cache overview:v1:{orgId}', () => {
    it('60 s de cache; cadastro de cliente pela API invalida na hora', async () => {
      const c = await accept((await seedOwner(ctx, 'dona-c@empresa.invalid')).token);
      expect((await overview(c)).customers.active).toBe(0);
      expect(await ctx.cache.get(CacheKeys.overview(c.organizationId))).toMatchObject({ period: PERIOD });

      // Escrita fora da API (sem invalidação): o número antigo vale até o TTL.
      await ctx.db.db.insert(customers).values({ organizationId: c.organizationId, source: 'manual', name: 'Cliente direto' });
      expect((await overview(c)).customers.active).toBe(0);
      ctx.clock.advanceSeconds(61);
      expect((await overview(c)).customers.active).toBe(1);

      const created = await ctx.app.inject({
        method: 'POST',
        url: '/api/customers',
        cookies: c.jar,
        headers: { origin: ORIGIN, 'x-csrf-token': c.csrf },
        payload: { name: 'Cliente pela API' },
      });
      expect(created.statusCode, created.body).toBe(201);
      expect((await overview(c)).customers.active).toBe(2);
    });
  });

  describe('EXPLAIN', () => {
    /** Coluna da organização em cada tabela da consulta (em `organizations`, o próprio `id`). */
    const orgColumn: Record<string, string> = {
      organizations: 'id',
      customers: 'organization_id',
      operations: 'organization_id',
      sync_state: 'organization_id',
      process_runs: 'organization_id',
    };

    function scans(node: PlanNode, out: { relation: string; type: string; index?: string; cond?: string }[] = []) {
      if (node['Relation Name']) {
        // Bitmap Heap Scan: o índice e a condição estão no Bitmap Index Scan filho.
        const source = node['Index Name'] ? node : node.Plans?.find((p) => p['Node Type'] === 'Bitmap Index Scan');
        out.push({ relation: node['Relation Name'], type: node['Node Type'], index: source?.['Index Name'], cond: source?.['Index Cond'] });
      }
      for (const child of node.Plans ?? []) scans(child, out);
      return out;
    }

    async function leadingColumn(index: string) {
      const res = await ctx.db.client.query<{ column: string }>(
        `select a.attname as column from pg_class i
           join pg_index x on x.indexrelid = i.oid
           join pg_attribute a on a.attrelid = x.indrelid and a.attnum = x.indkey[0]
         where i.relname = $1`,
        [index],
      );
      return res.rows[0]?.column;
    }

    it('cada tabela é lida por um índice que começa pela organização, sem varredura completa', async () => {
      const query = overviewCountsQuery(ctx.db.db, owner.organizationId, PERIOD, ctx.clock()).toSQL();
      const client = ctx.db.client;
      // Tabelas pequenas: sem isto o planejador prefere Seq Scan. Desligado, ele só faz Seq Scan se nenhum índice servir.
      await client.exec('set enable_seqscan = off');
      let found: ReturnType<typeof scans>;
      try {
        const res = await client.query<{ 'QUERY PLAN': { Plan: PlanNode }[] }>(`explain (format json) ${query.sql}`, query.params);
        const plan = res.rows[0]?.['QUERY PLAN'][0]?.Plan;
        if (!plan) throw new Error('EXPLAIN sem plano');
        found = scans(plan);
      } finally {
        await client.exec('reset enable_seqscan');
      }
      expect(found.filter((s) => !s.index)).toEqual([]);
      expect(new Set(found.map((s) => s.relation))).toEqual(new Set(Object.keys(orgColumn)));
      for (const s of found) {
        const column = orgColumn[s.relation] as string;
        // A organização filtra pelo índice (Index Cond), não depois da leitura.
        expect(await leadingColumn(s.index as string), `${s.relation}: ${s.type} ${s.index}`).toBe(column);
        expect(s.cond, `${s.relation}: ${s.index}`).toContain(`${column} = '${owner.organizationId}'::uuid`);
      }
    });
  });
});
