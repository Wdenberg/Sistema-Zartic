import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { CacheKeys } from '../../src/infra/cache/cache.js';
import { auditLog, customers, operations, recordReviews, syncState } from '../../src/infra/db/schema/index.js';
import { FAKE_CREDENTIALS, fakeAuvo, jsonResponse, rawAuvoTask, rawAuvoTicket } from '../fakes/auvo.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string; message: string; details: { resource?: string; upstreamStatus?: number | null; fields?: { field: string; message: string }[] } | null } };
type SyncStateBody = { resource: string; period: string; status: string; count: number | null; upstreamStatus: number | null; errorMessage: string | null };
type OperationBody = {
  id: string;
  kind: string;
  sourceId: string;
  customerId: string | null;
  customerSourceId: string | null;
  customerName: string | null;
  scheduledAt: string | null;
  openedAt: string | null;
  title: string;
  owner: string;
  ticketId: string | null;
  technicalDetail: { report: string; answers: { question: string; answer: string }[]; times: { label: string; value: string }[] } | null;
};
type OperationList = { items: OperationBody[]; nextCursor: string | null };

const PASSWORD = 'frase longa e memorável';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
const SYNC = '/api/integrations/auvo/sync';
const STATE = '/api/integrations/auvo/sync-state';
const OPS = '/api/operations';
const detailUrl = (id: string) => `/api/operations/${id}/technical-detail`;

interface Browser {
  jar: CookieJar;
  csrf: string;
  organizationId: string;
}

describe('sincronização e atendimentos (integração)', () => {
  let ctx: TestContext;
  const auvo = fakeAuvo({ clock: () => ctx.clock() });
  let owner: Browser;
  let otherOwner: Browser;
  let ipSeq = 0;
  const nextIp = () => `10.5.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

  async function accept(token: string): Promise<Browser> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const body = json<{ user: { organizationId: string }; csrfToken: string }>(res);
    return { jar: storeCookies({}, res), csrf: body.csrfToken, organizationId: body.user.organizationId };
  }

  const send = (b: Browser | null, method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown) =>
    ctx.app.inject({
      method,
      url,
      remoteAddress: nextIp(),
      cookies: b?.jar ?? {},
      headers: method === 'GET' ? {} : { origin: ORIGIN, ...(b ? { 'x-csrf-token': b.csrf } : {}) },
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });

  async function member(email: string, permissions: Record<string, string>): Promise<Browser> {
    const res = await send(owner, 'POST', '/api/admin/users/invitations', { name: `Pessoa ${email.split('@')[0]}`, email, permissions: { ...none, ...permissions } });
    expect(res.statusCode, res.body).toBe(201);
    return accept(json<{ invitation: { url: string } }>(res).invitation.url.split('#token=')[1] ?? '');
  }

  async function configure(b: Browser) {
    const res = await send(b, 'PUT', '/api/integrations/auvo/credentials', FAKE_CREDENTIALS);
    expect(res.statusCode, res.body).toBe(200);
  }

  async function importCustomers(b: Browser, source: 'csv' | 'auvo', list: { sourceId: string; name: string }[]) {
    const res = await send(b, 'POST', '/api/customers/import', { source, customers: list });
    expect(res.statusCode, res.body).toBe(200);
  }

  const customerId = async (org: string, source: 'csv' | 'auvo', sourceId: string) => {
    const [row] = await ctx.db.db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.organizationId, org), eq(customers.source, source), eq(customers.sourceId, sourceId)));
    if (!row) throw new Error(`cliente ${source}:${sourceId} não encontrado`);
    return row.id;
  };

  const opsOf = (org: string, period: string) =>
    ctx.db.db
      .select()
      .from(operations)
      .where(and(eq(operations.organizationId, org), eq(operations.sourcePeriod, period)))
      .orderBy(operations.kind, operations.sourceId);

  const sync = async (b: Browser, resource: 'tasks' | 'tickets', period: string, status = 200) => {
    const res = await send(b, 'POST', SYNC, { resource, period });
    expect(res.statusCode, res.body).toBe(status);
    return res;
  };

  const states = async (b: Browser, query = '') => {
    const res = await send(b, 'GET', `${STATE}${query}`);
    expect(res.statusCode, res.body).toBe(200);
    return json<{ items: SyncStateBody[] }>(res).items;
  };

  beforeAll(async () => {
    ctx = await createTestContext({ auvoFetch: auvo.fetch });
    owner = await accept((await seedOwner(ctx)).token);
    otherOwner = await accept((await seedOwner(ctx, 'dona-b@empresa.invalid')).token);
    await configure(owner);
  });
  afterAll(async () => ctx.close());
  beforeEach(() => {
    auvo.calls.length = 0;
    auvo.intercept = undefined;
    auvo.tasks = [];
    auvo.tickets = [];
    auvo.taskDetails.clear();
  });

  describe('autenticação e autorização', () => {
    const anyId = '00000000-0000-4000-a000-000000000001';

    it('401 sem sessão', async () => {
      for (const [method, url, body] of [
        ['POST', SYNC, { resource: 'tasks', period: '2026-10' }],
        ['GET', STATE, undefined],
        ['GET', OPS, undefined],
        ['POST', detailUrl(anyId), undefined],
      ] as const) {
        const res = await send(null, method, url, body);
        expect(res.statusCode, `${method} ${url}`).toBe(401);
      }
      expect(auvo.calls).toHaveLength(0);
    });

    it('records:view lista atendimentos e estado, mas não sincroniza nem busca ficha', async () => {
      const b = await member('atendimentos-leitura@empresa.invalid', { records: 'view' });
      expect((await send(b, 'GET', OPS)).statusCode).toBe(200);
      expect((await send(b, 'GET', STATE)).statusCode).toBe(200);
      expect((await send(b, 'POST', SYNC, { resource: 'tasks', period: '2026-10' })).statusCode).toBe(403);
      expect((await send(b, 'POST', detailUrl(anyId))).statusCode).toBe(403);
    });

    it('reports:view lista atendimentos mas não vê o estado; integrations:view vê o estado mas não lista', async () => {
      const reports = await member('relatorios-leitura@empresa.invalid', { reports: 'view' });
      expect((await send(reports, 'GET', OPS)).statusCode).toBe(200);
      expect((await send(reports, 'GET', STATE)).statusCode).toBe(403);
      const integrations = await member('integracoes-leitura@empresa.invalid', { integrations: 'view' });
      expect((await send(integrations, 'GET', STATE)).statusCode).toBe(200);
      expect((await send(integrations, 'GET', OPS)).statusCode).toBe(403);
      expect((await send(integrations, 'POST', SYNC, { resource: 'tasks', period: '2026-10' })).statusCode).toBe(403);
    });

    it('integrations:edit passa pela autorização da sync; reports:edit pela da ficha', async () => {
      const integrator = await member('integracoes-edicao@empresa.invalid', { integrations: 'edit' });
      expect((await send(integrator, 'POST', SYNC, {})).statusCode).toBe(400);
      const reports = await member('relatorios-edicao@empresa.invalid', { reports: 'edit' });
      expect((await send(reports, 'POST', detailUrl(anyId))).statusCode).toBe(404);
      expect(auvo.calls).toHaveLength(0);
    });
  });

  describe('validação (400)', () => {
    it('corpo da sincronização', async () => {
      for (const body of [
        {},
        { resource: 'tasks' },
        { resource: 'visitas', period: '2026-10' },
        { resource: 'tasks', period: '2026-13' },
        { resource: 'tasks', period: '1999-01' },
        { resource: 'tasks', period: '2026-10', organizationId: owner.organizationId },
      ]) {
        const res = await send(owner, 'POST', SYNC, body);
        expect(res.statusCode, JSON.stringify(body)).toBe(400);
        expect(json<ErrorBody>(res).error.code).toBe('VALIDATION_ERROR');
      }
      const period = json<ErrorBody>(await send(owner, 'POST', SYNC, { resource: 'tasks', period: '2026-1' }));
      expect(period.error.details?.fields).toEqual([{ field: 'body.period', message: 'Selecione uma competência válida.' }]);
      const resource = json<ErrorBody>(await send(owner, 'POST', SYNC, { resource: 'x', period: '2026-10' }));
      expect(resource.error.details?.fields).toEqual([{ field: 'body.resource', message: 'Atualize a página e escolha a competência para sincronizar os atendimentos.' }]);
      expect(auvo.calls).toHaveLength(0);
    });

    it('filtros de estado e de atendimentos', async () => {
      for (const url of [
        `${STATE}?from=2026-13`,
        `${STATE}?from=2026-10&to=2026-09`,
        `${OPS}?from=ontem`,
        `${OPS}?to=2026-13-01`,
        `${OPS}?from=2026-10-10&to=2026-10-01`,
        `${OPS}?customerId=123`,
        `${OPS}?kind=visita`,
        `${OPS}?cursor=adulterado`,
        `${OPS}?limit=101`,
        `${OPS}?q=${'x'.repeat(121)}`,
      ]) {
        const res = await send(owner, 'GET', url);
        expect(res.statusCode, url).toBe(400);
      }
    });
  });

  describe('POST /api/integrations/auvo/sync (RF-31/32)', () => {
    beforeAll(async () => {
      await importCustomers(owner, 'auvo', [
        { sourceId: '10', name: 'Cliente Auvo 10' },
        { sourceId: '20', name: 'Cliente Auvo 20' },
      ]);
      // Mesmo ID de origem, outra origem: não pode ser vinculado.
      await importCustomers(owner, 'csv', [{ sourceId: '10', name: 'Cliente CSV 10' }]);
      // Cliente Auvo 30 só existe na organização B.
      await importCustomers(otherOwner, 'auvo', [{ sourceId: '30', name: 'Cliente Auvo 30 da B' }]);
    });

    it('vincula o cliente certo com IDs mistos (origem, tipo e organização)', async () => {
      auvo.tasks = [
        rawAuvoTask(501, { customerId: 10 }),
        rawAuvoTask(502, { customerId: '20' }),
        rawAuvoTask(503, { customerId: 30 }),
        rawAuvoTask(504, { customerId: null }),
      ];
      auvo.tickets = [rawAuvoTicket(501, { customerId: 20 })];
      const res = await sync(owner, 'tasks', '2026-10');
      expect(json<SyncStateBody>(res)).toMatchObject({ resource: 'tasks', period: '2026-10', status: 'succeeded', count: 4, upstreamStatus: 200, errorMessage: null });
      await sync(owner, 'tickets', '2026-10');

      const auvo10 = await customerId(owner.organizationId, 'auvo', '10');
      const auvo20 = await customerId(owner.organizationId, 'auvo', '20');
      const rows = await opsOf(owner.organizationId, '2026-10');
      expect(rows.map((r) => [r.kind, r.sourceId, r.customerId, (r.payload as { customerSourceId: string | null }).customerSourceId])).toEqual([
        ['task', '501', auvo10, '10'],
        ['task', '502', auvo20, '20'],
        ['task', '503', null, '30'],
        ['task', '504', null, null],
        ['ticket', '501', auvo20, '20'],
      ]);
      expect(rows[0]?.scheduledAt).toEqual(new Date('2026-10-03T11:00:00.000Z'));
      expect(rows[0]?.status).toBe('5');
      expect(rows[0]?.closedAt).toBeNull();

      // Consulta ao Auvo: competência no filtro e correlation id propagado.
      const taskCalls = auvo.gets().filter((c) => c.url.pathname === '/v2/tasks');
      expect(JSON.parse(taskCalls[0]?.url.searchParams.get('paramFilter') ?? '{}')).toEqual({ startDate: '2026-10-01', endDate: '2026-10-31', status: 4 });
      expect(taskCalls[0]?.headers['x-request-id']).toBe(res.headers['x-request-id']);
    });

    it('sincronizar duas vezes não duplica e preserva revisão e ficha técnica (RN-26)', async () => {
      auvo.tasks = [rawAuvoTask(601), rawAuvoTask(602)];
      await sync(owner, 'tasks', '2026-09');
      const [first, second] = await opsOf(owner.organizationId, '2026-09');
      if (!first || !second) throw new Error('atendimentos não gravados');
      const review = { occurrences: [{ text: 'Revisão fictícia' }] };
      await ctx.db.db.insert(recordReviews).values({ operationId: first.id, organizationId: owner.organizationId, payload: review });
      const saved = { collectedAt: '2026-11-01T00:00:00.000Z', report: 'Ficha já gravada', answers: [], times: [] };
      await ctx.db.db.update(operations).set({ technicalDetail: saved }).where(eq(operations.id, first.id));

      auvo.tasks = [rawAuvoTask(601, { orientation: 'Título atualizado', report: 'Ficha vinda da listagem' }), rawAuvoTask(602, { report: 'Primeira ficha da 602' })];
      await sync(owner, 'tasks', '2026-09');

      const after = await opsOf(owner.organizationId, '2026-09');
      expect(after.map((r) => r.id)).toEqual([first.id, second.id]);
      expect(after[0]?.technicalDetail).toEqual(saved);
      expect(after[0]?.payload).toMatchObject({ title: 'Título atualizado' });
      // Sem ficha gravada, a da listagem entra.
      expect(after[1]?.technicalDetail).toMatchObject({ report: 'Primeira ficha da 602' });
      const reviews = await ctx.db.db.select().from(recordReviews).where(eq(recordReviews.operationId, first.id));
      expect(reviews).toHaveLength(1);
      expect(reviews[0]).toMatchObject({ payload: review, revision: 1 });

      const finished = await ctx.db.db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, 'auvo.sync_finished'), eq(auditLog.entityId, 'tasks:2026-09')));
      expect(finished).toHaveLength(2);
      expect(finished.map((a) => a.after)).toEqual(
        expect.arrayContaining([
          { resource: 'tasks', period: '2026-09', count: 2, created: 2, updated: 0 },
          { resource: 'tasks', period: '2026-09', count: 2, created: 0, updated: 2 },
        ]),
      );
    });

    it('D3: primeiro atendimento pelo check-in da OS ligada, em qualquer ordem, e o filtro de situação', async () => {
      const list = async (query: string) =>
        json<{ items: { sourceId: string; firstAt: string | null; slaDue: string | null; closedAt: string | null; stage: string | null; needsMapping: boolean }[] }>(
          await send(owner, 'GET', `/api/operations?from=2026-05-01&to=2026-05-31&${query}`),
        ).items;
      const numbers = async (query: string) => (await list(query)).map((o) => o.sourceId).sort();
      const desk = (id: number, extra: Record<string, unknown>) =>
        rawAuvoTicket(id, { creationDate: '2026-05-04T09:00:00', statusType: 'Abertura', priority: 'Média', endDate: '2026-05-06T09:00:00', tasks: undefined, taskIds: [], ...extra });
      auvo.tickets = [
        desk(9101, { taskIds: [9201, 9202, 9203] }), // atendido
        desk(9102, {}), // ligado pela OS (`ticketId`)
        desk(9103, {}), // sem OS: atrasado
        desk(9104, { statusType: 'Encerramento' }), // encerrado sem visita: fora da conta
        desk(9105, { statusType: 'Cancelamento' }),
        desk(9106, { priority: 'Urgente' }), // a conferir
      ];
      await sync(owner, 'tickets', '2026-05');
      expect(await numbers('situation=late')).toEqual(['9101', '9102', '9103']);

      auvo.tasks = [
        rawAuvoTask(9201, { taskDate: '2026-05-05T08:00:00', checkInDate: '2026-05-05T08:30:00' }),
        rawAuvoTask(9202, { taskDate: '2026-05-04T14:00:00', checkInDate: '2026-05-04T14:10:00' }),
        rawAuvoTask(9203, { taskDate: '2026-05-04T08:00:00', checkInDate: '2026-05-04T08:00:00' }), // antes da abertura
        rawAuvoTask(9204, { taskDate: '2026-05-04T15:00:00', checkInDate: '2026-05-04T15:00:00', ticketId: 9102 }),
      ];
      await sync(owner, 'tasks', '2026-05');
      const found = Object.fromEntries((await list('kind=ticket')).map((o) => [o.sourceId, o]));
      expect(found['9101']).toMatchObject({ firstAt: '2026-05-04T17:10:00.000Z', slaDue: '2026-05-06T12:00:00.000Z', stage: 'open', needsMapping: false });
      expect(found['9102']).toMatchObject({ firstAt: '2026-05-04T18:00:00.000Z' });
      expect(found['9104']).toMatchObject({ stage: 'closed', closedAt: '2026-05-06T12:00:00.000Z', firstAt: null });
      expect(found['9105']).toMatchObject({ stage: 'cancelled', slaDue: null });
      expect(found['9106']).toMatchObject({ slaDue: null, needsMapping: true });

      expect(await numbers('situation=late')).toEqual(['9103']);
      expect(await numbers('situation=open')).toEqual(['9101', '9102', '9103', '9106']);
      expect(await numbers('situation=closed')).toEqual(['9104']);
      expect(await numbers('situation=open&kind=task')).toEqual([]);
      expect((await send(owner, 'GET', '/api/operations?situation=outra')).statusCode).toBe(400);

      // Total do filtro, em todas as páginas, só na primeira.
      const total = async (query: string) => json<{ total: number | null; nextCursor: string | null }>(await send(owner, 'GET', `/api/operations?from=2026-05-01&to=2026-05-31&${query}`));
      const first = await total('limit=1');
      expect(first.total).toBe(10);
      expect((await total(`limit=1&cursor=${encodeURIComponent(first.nextCursor ?? '')}`)).total).toBeNull();
      expect((await total('situation=open&limit=1')).total).toBe(4);
      expect((await total('q=9101')).total).toBe(1);
      expect((await total('q=Cliente%20Auvo%2010&kind=ticket')).total).toBe(6);
      expect((await total('q=inexistente')).total).toBe(0);

      // Repetir os chamados mantém o que veio das OS; o check-in corrigido no Auvo muda o chamado, mesmo com a ficha gravada.
      await sync(owner, 'tickets', '2026-05');
      expect(await numbers('situation=late')).toEqual(['9103']);
      auvo.tasks = [rawAuvoTask(9202, { checkInDate: '2026-05-04T13:00:00' })];
      await sync(owner, 'tasks', '2026-05');
      expect((await list('kind=ticket')).find((o) => o.sourceId === '9101')?.firstAt).toBe('2026-05-04T16:00:00.000Z');

      // Outra organização, com os mesmos números, não interfere.
      await ctx.db.db.insert(operations).values({
        organizationId: otherOwner.organizationId,
        kind: 'task',
        sourceId: '9201',
        sourcePeriod: '2026-05',
        payload: { ticketId: '9103', checkInAt: '2026-05-04T12:05:00.000Z' },
      });
      await sync(owner, 'tickets', '2026-05');
      expect(await numbers('situation=late')).toEqual(['9103']);
    });

    it('RN-24: falha de chamados não altera o estado nem os atendimentos de tarefas', async () => {
      auvo.tasks = [rawAuvoTask(801), rawAuvoTask(802)];
      await sync(owner, 'tasks', '2026-08');
      const tasksBefore = (await states(owner, '?from=2026-08&to=2026-08')).find((s) => s.resource === 'tasks');
      const opsBefore = await opsOf(owner.organizationId, '2026-08');

      auvo.intercept = (call) => (call.url.pathname === '/v2/tickets' ? jsonResponse({}, 429) : undefined);
      const res = await sync(owner, 'tickets', '2026-08', 502);
      const body = json<ErrorBody>(res);
      expect(body.error).toMatchObject({ code: 'UPSTREAM_ERROR', details: { resource: 'tickets', upstreamStatus: 429 } });

      const after = await states(owner, '?from=2026-08&to=2026-08');
      expect(after.find((s) => s.resource === 'tickets')).toMatchObject({ status: 'failed', count: null, upstreamStatus: 429, errorMessage: body.error.message });
      expect(after.find((s) => s.resource === 'tasks')).toEqual(tasksBefore);
      expect(await opsOf(owner.organizationId, '2026-08')).toEqual(opsBefore);

      const failed = await ctx.db.db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, 'auvo.sync_failed'), eq(auditLog.entityId, 'tickets:2026-08')));
      expect(failed.map((a) => a.after)).toEqual([{ resource: 'tickets', period: '2026-08', upstreamStatus: 429, code: 'UPSTREAM_ERROR' }]);
    });

    it('invalida a visão geral e troca a versão dos dados dos relatórios', async () => {
      await ctx.cache.set(CacheKeys.overview(owner.organizationId), { customers: 1 }, 60);
      await sync(owner, 'tasks', '2026-06');
      expect(await ctx.cache.get(CacheKeys.overview(owner.organizationId))).toBeUndefined();
      const version = await ctx.cache.get<string>(CacheKeys.reportDataVersion(owner.organizationId));
      expect(version).toEqual(expect.any(String));
      await sync(owner, 'tasks', '2026-06');
      expect(await ctx.cache.get(CacheKeys.reportDataVersion(owner.organizationId))).not.toBe(version);
    });

    it('outra execução em andamento → 409; execução abandonada há mais de 15 min é retomada', async () => {
      const key = and(eq(syncState.organizationId, owner.organizationId), eq(syncState.resource, 'tasks'), eq(syncState.period, '2026-07'));
      await ctx.db.db.insert(syncState).values({ organizationId: owner.organizationId, resource: 'tasks', period: '2026-07', status: 'running', startedAt: ctx.clock(), updatedAt: ctx.clock() });
      const res = await sync(owner, 'tasks', '2026-07', 409);
      expect(json<ErrorBody>(res).error.code).toBe('CONFLICT');
      expect(auvo.calls).toHaveLength(0);

      await ctx.db.db.update(syncState).set({ startedAt: new Date(ctx.clock().getTime() - 16 * 60_000) }).where(key);
      await sync(owner, 'tasks', '2026-07');
      const [row] = await ctx.db.db.select().from(syncState).where(key);
      expect(row?.status).toBe('succeeded');
    });
  });

  describe('isolamento entre organizações', () => {
    it('sem credencial: 422 e falha registrada só na organização que pediu', async () => {
      const third = await accept((await seedOwner(ctx, 'dona-c@empresa.invalid')).token);
      const res = await sync(third, 'tasks', '2026-03', 422);
      expect(json<ErrorBody>(res).error.message).toBe('Configure a API Key e o API Token para conectar o Auvo.');
      expect(await states(third)).toEqual([
        expect.objectContaining({ resource: 'tasks', period: '2026-03', status: 'failed', errorMessage: 'Configure a API Key e o API Token para conectar o Auvo.' }),
      ]);
      expect((await states(owner, '?from=2026-03&to=2026-03')).find((s) => s.resource === 'tasks')).toBeUndefined();
      expect(auvo.calls).toHaveLength(0);
    });

    it('B não lista nem altera atendimentos de A; a sync de B só vincula clientes de B', async () => {
      auvo.tasks = [rawAuvoTask(901, { customerId: 10 })];
      await sync(owner, 'tasks', '2026-02');
      const [opA] = await opsOf(owner.organizationId, '2026-02');
      if (!opA) throw new Error('atendimento de A não gravado');

      const list = json<OperationList>(await send(otherOwner, 'GET', OPS));
      expect(list.items.every((o) => o.id !== opA.id)).toBe(true);
      expect((await send(otherOwner, 'POST', detailUrl(opA.id))).statusCode).toBe(404);

      await configure(otherOwner);
      auvo.tasks = [rawAuvoTask(901, { customerId: 30 }), rawAuvoTask(902, { customerId: 10 })];
      await sync(otherOwner, 'tasks', '2026-02');
      const opsB = await opsOf(otherOwner.organizationId, '2026-02');
      expect(opsB.map((r) => [r.sourceId, r.customerId])).toEqual([
        ['901', await customerId(otherOwner.organizationId, 'auvo', '30')],
        ['902', null],
      ]);
      // O 901 de A continua o mesmo registro, com o cliente de A.
      expect(await opsOf(owner.organizationId, '2026-02')).toEqual([opA]);
    });
  });

  describe('GET /api/operations (RF-35)', () => {
    let customer40: string;

    beforeAll(async () => {
      await importCustomers(owner, 'auvo', [{ sourceId: '40', name: 'Cliente Auvo 40' }]);
      customer40 = await customerId(owner.organizationId, 'auvo', '40');
      auvo.tasks = [
        rawAuvoTask(1001, { customerId: 40, taskDate: '2025-05-02T09:00:00' }),
        rawAuvoTask(1002, { customerId: 40, taskDate: '2025-05-31T22:00:00' }),
        rawAuvoTask(1003, { customerId: 41, taskDate: '2025-05-15T10:00:00' }),
        rawAuvoTask(1005, { customerId: 40, taskDate: '' }),
      ];
      auvo.tickets = [rawAuvoTicket(1004, { customerId: 40, creationDate: '2025-05-20T08:00:00' })];
      await sync(owner, 'tasks', '2025-05');
      await sync(owner, 'tickets', '2025-05');
    });

    const list = async (query: string) => {
      const res = await send(owner, 'GET', `${OPS}?${query}`);
      expect(res.statusCode, res.body).toBe(200);
      return json<OperationList>(res);
    };

    it('por cliente e período, da data mais recente; chamado com scheduledAt nulo e openedAt', async () => {
      const page = await list(`customerId=${customer40}&from=2025-05-01&to=2025-05-31`);
      expect(page.items.map((o) => `${o.kind}:${o.sourceId}`)).toEqual(['task:1002', 'ticket:1004', 'task:1001']);
      expect(page.items[0]).toMatchObject({
        customerId: customer40,
        customerSourceId: '40',
        customerName: 'Cliente Auvo 40',
        scheduledAt: '2025-06-01T01:00:00.000Z',
        technicalDetail: null,
      });
      expect(page.items[1]).toMatchObject({ kind: 'ticket', scheduledAt: null, openedAt: '2025-05-20T11:00:00.000Z', title: 'Chamado fictício 1004' });
    });

    it('o nome do cliente vem do cadastro vinculado; cliente ainda não importado → `null`', async () => {
      const page = await list('from=2025-05-01&to=2025-05-31&kind=task');
      expect(page.items.map((o) => [o.sourceId, o.customerName])).toEqual([
        ['1002', 'Cliente Auvo 40'],
        ['1003', null],
        ['1001', 'Cliente Auvo 40'],
      ]);
    });

    it('o dia é contado no fuso configurado: 22h de 31/05 em São Paulo ainda é 31/05', async () => {
      expect((await list('from=2025-05-31&to=2025-05-31')).items.map((o) => o.sourceId)).toEqual(['1002']);
      expect((await list('from=2025-06-01&to=2025-06-01')).items).toEqual([]);
    });

    it('sem filtro de data, atendimento sem data vem por último, também entre páginas', async () => {
      const seen: string[] = [];
      let cursor = '';
      do {
        const page = await list(`customerId=${customer40}&limit=2${cursor ? `&cursor=${cursor}` : ''}`);
        seen.push(...page.items.map((o) => o.sourceId));
        cursor = page.nextCursor ?? '';
      } while (cursor);
      expect(seen).toEqual(['1002', '1004', '1001', '1005']);
    });

    it('filtro por tipo e paginação por cursor sem repetir', async () => {
      expect((await list('kind=ticket&from=2025-05-01&to=2025-05-31')).items.map((o) => o.sourceId)).toEqual(['1004']);
      const seen: string[] = [];
      let cursor = '';
      do {
        const page = await list(`from=2025-05-01&to=2025-05-31&limit=1${cursor ? `&cursor=${cursor}` : ''}`);
        seen.push(...page.items.map((o) => o.sourceId));
        cursor = page.nextCursor ?? '';
      } while (cursor);
      expect(seen).toEqual(['1002', '1004', '1003', '1001']);
    });
  });

  describe('GET /api/operations?q (D10)', () => {
    beforeAll(async () => {
      await importCustomers(owner, 'auvo', [
        { sourceId: '70', name: 'Condomínio Ipê Amarelo' },
        { sourceId: '71', name: 'Edifício Sol Nascente' },
      ]);
      auvo.tasks = [
        rawAuvoTask(7001, { customerId: 70, userToName: 'José Antônio', taskDate: '2025-07-10T09:00:00', orientation: 'Troca de câmera' }),
        rawAuvoTask(7002, { customerId: 71, userToName: 'Maria_50%', taskDate: '2025-07-08T09:00:00' }),
        rawAuvoTask(7003, { customerId: 72, userToName: '', taskDate: '2025-07-06T09:00:00' }),
      ];
      auvo.tickets = [
        // O AuvoDesk manda `userResponsableName`; `responsableUserName` era o nome da versão Sites e continua aceito.
        rawAuvoTicket(7004, { customerId: 71, responsableUserName: undefined, userResponsableName: 'Lúcia Ferraz', creationDate: '2025-07-09T08:00:00' }),
        rawAuvoTicket(7005, { customerId: 70, responsableUserName: 'Paulo Antigo', creationDate: '2025-07-07T08:00:00' }),
      ];
      await sync(owner, 'tasks', '2025-07');
      await sync(owner, 'tickets', '2025-07');
    });

    const search = async (q: string, extra = '') => {
      const res = await send(owner, 'GET', `${OPS}?from=2025-07-01&to=2025-07-31&q=${encodeURIComponent(q)}${extra}`);
      expect(res.statusCode, res.body).toBe(200);
      return json<OperationList>(res);
    };
    const ids = async (q: string, extra = '') => (await search(q, extra)).items.map((o) => `${o.kind}:${o.sourceId}`);

    it('número da OS ou do chamado: só o número exato', async () => {
      expect(await ids('7001')).toEqual(['task:7001']);
      expect(await ids(' 7004 ')).toEqual(['ticket:7004']);
      expect(await ids('700')).toEqual([]);
    });

    it('responsável, sem maiúsculas nem acentos; o do chamado vem de userResponsableName', async () => {
      expect(await ids('jose antonio')).toEqual(['task:7001']);
      expect(await ids('JOSÉ')).toEqual(['task:7001']);
      const lucia = await search('lucia');
      expect(lucia.items.map((o) => [o.sourceId, o.owner])).toEqual([['7004', 'Lúcia Ferraz']]);
      expect(await ids('paulo')).toEqual(['ticket:7005']);
    });

    it('nome do cliente, sem maiúsculas nem acentos, nas tarefas e nos chamados', async () => {
      expect(await ids('ipe amarelo')).toEqual(['task:7001', 'ticket:7005']);
      expect(await ids('EDIFICIO')).toEqual(['ticket:7004', 'task:7002']);
    });

    it('% e _ são literais; o título não entra na busca; sem responsável não casa com "Não informado"', async () => {
      expect(await ids('50%')).toEqual(['task:7002']);
      expect(await ids('a_5')).toEqual(['task:7002']);
      expect(await ids('troca de camera')).toEqual([]);
      expect(await ids('nao informado')).toEqual([]);
      expect((await search('7003')).items[0]?.owner).toBe('Não informado');
    });

    it('combina com tipo e cliente, pagina por cursor e busca vazia é sem filtro', async () => {
      expect(await ids('edificio', '&kind=task')).toEqual(['task:7002']);
      const seen: string[] = [];
      let cursor = '';
      do {
        const page = await search('edificio', `&limit=1${cursor ? `&cursor=${cursor}` : ''}`);
        seen.push(...page.items.map((o) => o.sourceId));
        cursor = page.nextCursor ?? '';
      } while (cursor);
      expect(seen).toEqual(['7004', '7002']);
      expect(await ids('   ')).toEqual(['task:7001', 'ticket:7004', 'task:7002', 'ticket:7005', 'task:7003']);
    });

    it('a coluna owner é gravada pela sync e atualizada na seguinte', async () => {
      const rows = await opsOf(owner.organizationId, '2025-07');
      expect(rows.map((r) => [r.sourceId, r.owner])).toEqual([
        ['7001', 'José Antônio'],
        ['7002', 'Maria_50%'],
        ['7003', null],
        ['7004', 'Lúcia Ferraz'],
        ['7005', 'Paulo Antigo'],
      ]);
      auvo.tasks = [rawAuvoTask(7003, { customerId: 72, userToName: 'Nova Técnica', taskDate: '2025-07-06T09:00:00' })];
      await sync(owner, 'tasks', '2025-07');
      expect(await ids('nova tecnica')).toEqual(['task:7003']);
    });

    it('outra organização não acha os atendimentos de A, nem pelo número', async () => {
      const res = await send(otherOwner, 'GET', `${OPS}?q=7001`);
      expect(res.statusCode).toBe(200);
      expect(json<OperationList>(res).items).toEqual([]);
      expect(json<OperationList>(await send(otherOwner, 'GET', `${OPS}?q=jose`)).items).toEqual([]);
    });
  });

  describe('POST /api/operations/{id}/technical-detail (RF-33)', () => {
    let ops: Map<string, string>;

    beforeAll(async () => {
      await importCustomers(owner, 'auvo', [{ sourceId: '50', name: 'Cliente Auvo 50' }]);
      auvo.tasks = [rawAuvoTask(701, { customerId: 50 }), rawAuvoTask(703, { customerId: 50 }), rawAuvoTask(704, { customerId: 50 })];
      auvo.tickets = [rawAuvoTicket(702, { customerId: 50 })];
      await sync(owner, 'tasks', '2026-04');
      await sync(owner, 'tickets', '2026-04');
      ops = new Map((await opsOf(owner.organizationId, '2026-04')).map((r) => [`${r.kind}:${r.sourceId}`, r.id]));
    });
    const opId = (key: string) => ops.get(key) ?? '';

    it('200: lê a ficha no Auvo, grava e devolve o atendimento', async () => {
      auvo.taskDetails.set('701', {
        taskID: 701,
        customerId: 50,
        ticketId: 702,
        report: 'Relatório fictício',
        questionnaires: [{ question: 'Equipamento ligado?', answer: 'Sim' }],
        checkInDate: '2026-04-10T08:00:00',
      });
      const res = await send(owner, 'POST', detailUrl(opId('task:701')));
      expect(res.statusCode, res.body).toBe(200);
      const body = json<OperationBody>(res);
      expect(body).toMatchObject({ id: opId('task:701'), ticketId: '702', customerName: 'Cliente Auvo 50' });
      expect(body.technicalDetail).toEqual({
        collectedAt: ctx.clock().toISOString(),
        report: 'Relatório fictício',
        answers: [{ question: 'Equipamento ligado?', answer: 'Sim' }],
        times: [{ label: 'Check-in da visita', value: '2026-04-10T11:00:00.000Z' }],
      });
      expect(auvo.gets().map((c) => c.url.pathname)).toEqual(['/v2/tasks/701']);
      const [row] = await ctx.db.db.select().from(operations).where(eq(operations.id, opId('task:701')));
      expect(row?.technicalDetail).toEqual(body.technicalDetail);
    });

    it('422 para chamado, sem chamar o Auvo', async () => {
      const res = await send(owner, 'POST', detailUrl(opId('ticket:702')));
      expect(res.statusCode).toBe(422);
      expect(json<ErrorBody>(res).error.message).toBe('A ficha técnica só existe para OS (tarefas) do Auvo.');
      expect(auvo.calls).toHaveLength(0);
    });

    it('Auvo sem a ficha (404) ou com ficha de outra OS → 502, nada gravado', async () => {
      const missing = await send(owner, 'POST', detailUrl(opId('task:703')));
      expect(missing.statusCode).toBe(502);
      expect(json<ErrorBody>(missing).error).toMatchObject({ code: 'UPSTREAM_ERROR', details: { resource: 'task', upstreamStatus: 404 } });

      auvo.taskDetails.set('704', { taskID: 999, customerId: 50 });
      const mismatch = await send(owner, 'POST', detailUrl(opId('task:704')));
      expect(mismatch.statusCode).toBe(502);
      expect(json<ErrorBody>(mismatch).error.message).toBe('A ficha retornada não corresponde à OS / cliente solicitado.');
      const rows = await opsOf(owner.organizationId, '2026-04');
      expect(rows.filter((r) => r.sourceId === '703' || r.sourceId === '704').map((r) => r.technicalDetail)).toEqual([null, null]);
    });

    it('404 para atendimento inexistente', async () => {
      expect((await send(owner, 'POST', detailUrl('00000000-0000-4000-a000-0000000000ff'))).statusCode).toBe(404);
    });
  });

  it('/docs lista as rotas com escopos', async () => {
    const doc = json<{ paths: Record<string, Record<string, { description?: string; responses?: Record<string, unknown> }>> }>(
      await ctx.app.inject({ method: 'GET', url: '/docs/json' }),
    );
    expect(doc.paths[SYNC]?.post?.description).toContain('`integrations:edit`');
    expect(doc.paths[STATE]?.get?.description).toContain('`integrations:view`, `records:view`');
    expect(doc.paths[OPS]?.get?.description).toContain('`records:view`, `reports:view`');
    expect(doc.paths['/api/operations/{id}/technical-detail']?.post?.responses).toHaveProperty('502');
  });
});
