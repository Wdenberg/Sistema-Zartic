import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, customers, operations, recordReviews } from '../../src/infra/db/schema/index.js';
import { FAKE_CREDENTIALS, fakeAuvo, rawAuvoTask, rawAuvoTicket } from '../fakes/auvo.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string; message: string; details: { fields?: { field: string; message: string }[] } | null } };
type ReviewBody = { operationId: string; revision: number; review: Record<string, unknown>; updatedAt: string };
type NotesBody = { customerId: string; startDate: string; endDate: string; revision: number; notes: Record<string, string> };
type ReportBody = {
  customer: { id: string; name: string; address: string | null; city: string | null };
  months: string[];
  coverage: { tasks: { available: boolean; status: string }; tickets: { available: boolean; status: string; missingMonths: string[] }; months: unknown[] };
  notes: NotesBody | null;
  operations: { id: string; sourceId: string; review: ReviewBody | null }[];
  analysis: { visits: { all: string[] }; totals: { count: number; reviewed: number; overdue: number }; timing: { averageFirstHours: number | null; slaPercent: number | null } };
};

const PASSWORD = 'frase longa e memorável';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
const OCTOBER = 'from=2026-10-01&to=2026-10-31';
const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[0-9a-f]{4}-[0-9a-f]{12}/;

interface Browser {
  jar: CookieJar;
  csrf: string;
  organizationId: string;
  userId: string;
}

const review = (extra: Record<string, unknown> = {}) => ({
  reviewedBy: 'Analista fictícia',
  type: 'corrective',
  priority: 'emergency',
  demandAt: '2026-10-03T09:00:00-03:00',
  firstServiceAt: '2026-10-03T10:00:00-03:00',
  startedAt: '2026-10-03T10:00:00-03:00',
  endedAt: '2026-10-03T11:30:00-03:00',
  timingVerified: true,
  occurrences: [{ system: 'Cancela', location: 'Entrada', equipment: 'Cancela 01', problem: 'Falha fictícia', diagnosis: 'Conector avariado', result: 'normalized' }],
  ...extra,
});

describe('relatórios (integração)', () => {
  let ctx: TestContext;
  const auvo = fakeAuvo({ clock: () => ctx.clock() });
  let owner: Browser;
  let otherOwner: Browser;
  let customerA: string;
  let customerB: string;
  let op501: string;
  let op502: string;
  let op503: string;
  let ipSeq = 0;
  const nextIp = () => `10.6.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

  async function accept(token: string): Promise<Browser> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const body = json<{ user: { id: string; organizationId: string }; csrfToken: string }>(res);
    return { jar: storeCookies({}, res), csrf: body.csrfToken, organizationId: body.user.organizationId, userId: body.user.id };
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

  const ok = async <T>(b: Browser, method: 'GET' | 'PUT' | 'POST', url: string, payload?: unknown, status = 200) => {
    const res = await send(b, method, url, payload);
    expect(res.statusCode, res.body).toBe(status);
    return json<T>(res);
  };

  const customerId = async (org: string, sourceId: string) => {
    const [row] = await ctx.db.db
      .select({ id: customers.id })
      .from(customers)
      .where(and(eq(customers.organizationId, org), eq(customers.source, 'auvo'), eq(customers.sourceId, sourceId)));
    return row?.id ?? '';
  };
  const operationId = async (org: string, sourceId: string) => {
    const [row] = await ctx.db.db
      .select({ id: operations.id })
      .from(operations)
      .where(and(eq(operations.organizationId, org), eq(operations.kind, 'task'), eq(operations.sourceId, sourceId)));
    return row?.id ?? '';
  };
  const reportUrl = (id: string, query = OCTOBER) => `/api/reports/${id}?${query}`;
  const getReport = (b: Browser, id: string, query = OCTOBER) => ok<ReportBody>(b, 'GET', reportUrl(id, query));

  beforeAll(async () => {
    ctx = await createTestContext({ auvoFetch: auvo.fetch });
    owner = await accept((await seedOwner(ctx)).token);
    otherOwner = await accept((await seedOwner(ctx, 'dona-b@empresa.invalid')).token);
    await ok(owner, 'PUT', '/api/integrations/auvo/credentials', FAKE_CREDENTIALS);
    await ok(owner, 'POST', '/api/customers/import', { source: 'auvo', customers: [{ sourceId: '10', name: 'Condomínio Fictício', address: 'Rua Fictícia, 100', city: 'Recife' }] });
    await ok(otherOwner, 'POST', '/api/customers/import', { source: 'auvo', customers: [{ sourceId: '20', name: 'Cliente da B' }] });
    customerA = await customerId(owner.organizationId, '10');
    customerB = await customerId(otherOwner.organizationId, '20');
    auvo.tasks = [
      rawAuvoTask(501, { customerId: 10, taskDate: '2026-10-03T08:00:00', taskTypeDescription: 'Manutenção Corretiva', orientation: 'Falha na cancela de entrada' }),
      rawAuvoTask(502, { customerId: 10, taskDate: '2026-10-22T09:00:00', finished: false, orientation: 'Ajustar leitor de acesso' }),
    ];
    await ok(owner, 'POST', '/api/integrations/auvo/sync', { resource: 'tasks', period: '2026-10' });
    op501 = await operationId(owner.organizationId, '501');
    op502 = await operationId(owner.organizationId, '502');
    // OS de outra competência, só para o teste de concorrência.
    auvo.tasks = [rawAuvoTask(503, { customerId: 10, taskDate: '2026-11-05T08:00:00' })];
    await ok(owner, 'POST', '/api/integrations/auvo/sync', { resource: 'tasks', period: '2026-11' });
    op503 = await operationId(owner.organizationId, '503');
  });
  afterAll(async () => ctx.close());

  describe('autenticação e autorização', () => {
    const anyId = '00000000-0000-4000-a000-000000000001';
    const routes = () =>
      [
        ['GET', reportUrl(customerA), undefined],
        ['GET', `/api/reports/${customerA}/export.csv?${OCTOBER}`, undefined],
        ['PUT', `/api/reports/reviews/${anyId}`, { review: review() }],
        ['PUT', `/api/reports/${customerA}/notes`, { startDate: '2026-10-01', endDate: '2026-10-31', notes: {} }],
      ] as const;

    it('401 sem sessão', async () => {
      for (const [method, url, body] of routes()) expect((await send(null, method, url, body)).statusCode, `${method} ${url}`).toBe(401);
    });

    it('reports:view lê relatório e CSV, mas não grava; sem reports → 403 em tudo', async () => {
      const viewer = await member('relatorios-leitura@empresa.invalid', { reports: 'view' });
      const [read, csv, putReview, putNotes] = routes();
      expect((await send(viewer, read[0], read[1])).statusCode).toBe(200);
      expect((await send(viewer, csv[0], csv[1])).statusCode).toBe(200);
      expect((await send(viewer, putReview[0], putReview[1], putReview[2])).statusCode).toBe(403);
      expect((await send(viewer, putNotes[0], putNotes[1], putNotes[2])).statusCode).toBe(403);
      const records = await member('atendimentos-edicao@empresa.invalid', { records: 'edit' });
      for (const [method, url, body] of routes()) expect((await send(records, method, url, body)).statusCode, `${method} ${url}`).toBe(403);
    });

    it('reports:edit grava revisão e notas', async () => {
      const editor = await member('relatorios-edicao@empresa.invalid', { reports: 'edit' });
      const saved = await ok<ReviewBody>(editor, 'PUT', `/api/reports/reviews/${op502}`, { review: review({ timingVerified: false }) });
      expect(saved.revision).toBe(1);
      const [row] = await ctx.db.db.select().from(recordReviews).where(eq(recordReviews.operationId, op502));
      expect(row?.reviewedBy).toBe(editor.userId);
      await ok(editor, 'PUT', `/api/reports/${customerA}/notes`, { startDate: '2026-09-01', endDate: '2026-09-30', notes: { scope: 'Escopo fictício' } });
    });
  });

  describe('validação (400)', () => {
    it('filtros do relatório e do CSV', async () => {
      for (const query of ['from=2026-10-31&to=2026-10-01', 'from=2026-01-01&to=2027-01-01', 'from=2026-02-30&to=2026-03-01', 'from=2026-10-01', 'from=ontem&to=hoje']) {
        for (const url of [reportUrl(customerA, query), `/api/reports/${customerA}/export.csv?${query}`]) {
          const res = await send(owner, 'GET', url);
          expect(res.statusCode, url).toBe(400);
          expect(json<ErrorBody>(res).error.code).toBe('VALIDATION_ERROR');
        }
      }
      const order = json<ErrorBody>(await send(owner, 'GET', reportUrl(customerA, 'from=2026-10-31&to=2026-10-01')));
      expect(order.error.details?.fields).toEqual([{ field: 'querystring.to', message: 'O fim do período deve ser posterior ao início.' }]);
      expect((await send(owner, 'GET', reportUrl('123'))).statusCode).toBe(400);
    });

    it('revisão: mensagens da versão Sites nos campos', async () => {
      const cases: [unknown, string, string][] = [
        [{ review: review({ reviewedBy: '' }) }, 'body.review.reviewedBy', 'Informe quem conferiu a ficha.'],
        [{ review: review({ evidence: [{ url: 'http://exemplo.invalid/a.jpg' }] }) }, 'body.review.evidence.0.url', 'A referência fotográfica deve usar um link HTTPS.'],
        [{ review: review({ checklist: Array.from({ length: 21 }, () => ({ item: 'x', result: 'ok' })) }) }, 'body.review.checklist', 'Quantidade de itens acima do limite de 20.'],
        [{ review: review({ action: { description: 'Trocar' } }) }, 'body.review.action', 'Toda ação precisa de responsável e prazo.'],
        [{ review: review({ endedAt: '2026-10-03T09:00:00-03:00' }) }, 'body.review.endedAt', 'O horário final não pode anteceder o inicial.'],
        [{ review: review({ demandAt: '03/10/2026 09:00' }) }, 'body.review.demandAt', 'Informe uma data e horário válidos.'],
      ];
      for (const [body, field, message] of cases) {
        const res = await send(owner, 'PUT', `/api/reports/reviews/${op501}`, body);
        expect(res.statusCode, field).toBe(400);
        expect(json<ErrorBody>(res).error.details?.fields).toContainEqual({ field, message });
      }
      // Horário conferido no futuro (relógio da API em 2026-12-02).
      const future = json<ErrorBody>(await send(owner, 'PUT', `/api/reports/reviews/${op501}`, { review: review({ endedAt: '2026-12-03T10:00:00-03:00' }) }));
      expect(future.error.details?.fields).toEqual([{ field: 'body.review.endedAt', message: 'Horários confirmados de atendimento não podem estar no futuro.' }]);
      expect((await send(owner, 'PUT', `/api/reports/reviews/${op501}`, { review: review(), organizationId: owner.organizationId })).statusCode).toBe(400);
      expect((await send(owner, 'PUT', `/api/reports/reviews/${op501}`, { review: review(), revision: 0 })).statusCode).toBe(400);
      expect(await ctx.db.db.select().from(recordReviews).where(eq(recordReviews.operationId, op501))).toEqual([]);
    });

    it('notas: período e limites', async () => {
      for (const body of [
        { startDate: '2026-10-31', endDate: '2026-10-01', notes: {} },
        { startDate: '2026-01-01', endDate: '2027-01-01', notes: {} },
        { startDate: '2026-10-01', endDate: '2026-10-31', notes: { conclusion: 'x'.repeat(4001) } },
        { startDate: '2026-10-01', endDate: '2026-10-31' },
      ]) {
        expect((await send(owner, 'PUT', `/api/reports/${customerA}/notes`, body)).statusCode, JSON.stringify(body).slice(0, 80)).toBe(400);
      }
    });
  });

  describe('GET /api/reports/{customerId} (RF-40, RN-25)', () => {
    it('atendimentos do período, cobertura por competência e revisão salva entram sem esperar o cache', async () => {
      const first = await getReport(owner, customerA);
      expect(first.customer).toMatchObject({ id: customerA, name: 'Condomínio Fictício', address: 'Rua Fictícia, 100', city: 'Recife' });
      expect(first.analysis.visits.all).toEqual([op501, op502]);
      expect(first.analysis.totals).toMatchObject({ count: 2, overdue: 1 });
      expect(first.coverage.tasks).toMatchObject({ available: true, status: 'succeeded' });
      // RN-25: chamados não sincronizados não viram zero.
      expect(first.coverage.tickets).toMatchObject({ available: false, status: 'not_synced', missingMonths: ['2026-10'] });

      const saved = await ok<ReviewBody>(owner, 'PUT', `/api/reports/reviews/${op501}`, { review: review() });
      expect(saved).toMatchObject({ operationId: op501, revision: 1, review: { demandAt: '2026-10-03T12:00:00.000Z', timingVerified: true } });
      const second = await getReport(owner, customerA);
      expect(second.operations.find((o) => o.id === op501)?.review?.revision).toBe(1);
      expect(second.analysis.timing).toMatchObject({ averageFirstHours: 1, slaPercent: 100 });
    });

    it('sincronizar a competência invalida o relatório em cache', async () => {
      expect((await getReport(owner, customerA)).coverage.tickets.available).toBe(false);
      auvo.tickets = [rawAuvoTicket(900, { customerId: 10, creationDate: '2026-10-05T14:00:00' })];
      await ok(owner, 'POST', '/api/integrations/auvo/sync', { resource: 'tickets', period: '2026-10' });
      const after = await getReport(owner, customerA);
      expect(after.coverage.tickets).toMatchObject({ available: true, status: 'succeeded' });
      expect(after.operations.some((o) => o.sourceId === '900')).toBe(true);
    });
  });

  describe('concorrência otimista (revision)', () => {
    it('revisão: sem revision em registro existente e revision antiga → 409; auditoria sem conteúdo', async () => {
      const url = `/api/reports/reviews/${op503}`;
      const { revision } = await ok<ReviewBody>(owner, 'PUT', url, { review: review({ reviewedBy: 'Primeira versão' }) });
      expect(revision).toBe(1);
      const conflict = await send(owner, 'PUT', url, { review: review() });
      expect(conflict.statusCode).toBe(409);
      expect(json<ErrorBody>(conflict).error.code).toBe('REVISION_CONFLICT');
      const updated = await ok<ReviewBody>(owner, 'PUT', url, { review: review({ reviewedBy: 'Segunda versão' }), revision });
      expect(updated.revision).toBe(revision + 1);
      expect((await send(owner, 'PUT', url, { review: review(), revision })).statusCode).toBe(409);

      const audits = await ctx.db.db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, 'report.review_saved'), eq(auditLog.entityId, op503)));
      expect(audits.map((a) => [a.before, a.after])).toEqual([
        [null, { revision: 1 }],
        [{ revision: 1 }, { revision: 2 }],
      ]);
      expect(audits[0]).toMatchObject({ entityType: 'operation', actorId: owner.userId });
      expect(JSON.stringify(audits)).not.toContain('Segunda versão');
    });

    it('notas: cria, conflita, atualiza e aparecem no relatório do mesmo período', async () => {
      const url = `/api/reports/${customerA}/notes`;
      const body = { startDate: '2026-10-01', endDate: '2026-10-31', notes: { responsible: 'Responsável fictício', conclusion: 'Conclusão fictícia' } };
      const created = await ok<NotesBody>(owner, 'PUT', url, body);
      expect(created).toMatchObject({ customerId: customerA, revision: 1, notes: { responsible: 'Responsável fictício', summary: '' } });
      expect((await send(owner, 'PUT', url, body)).statusCode).toBe(409);
      expect((await ok<NotesBody>(owner, 'PUT', url, { ...body, revision: 1, notes: { conclusion: 'Revisada' } })).revision).toBe(2);
      expect((await getReport(owner, customerA)).notes).toMatchObject({ revision: 2, notes: { conclusion: 'Revisada', responsible: '' } });
      // Outro intervalo não traz estas notas.
      expect((await getReport(owner, customerA, 'from=2026-10-01&to=2026-10-15')).notes).toBeNull();
      const [audit] = await ctx.db.db
        .select()
        .from(auditLog)
        .where(and(eq(auditLog.action, 'report.notes_saved'), eq(auditLog.entityId, `${customerA}:2026-10-01:2026-10-31`)));
      expect(audit?.after).toEqual({ customerId: customerA, startDate: '2026-10-01', endDate: '2026-10-31', revision: 1 });
    });
  });

  describe('isolamento entre organizações', () => {
    it('B não lê nem grava relatório, revisão ou notas de A', async () => {
      await getReport(owner, customerA);
      expect((await send(otherOwner, 'GET', reportUrl(customerA))).statusCode).toBe(404);
      expect((await send(otherOwner, 'GET', `/api/reports/${customerA}/export.csv?${OCTOBER}`)).statusCode).toBe(404);
      expect((await send(otherOwner, 'PUT', `/api/reports/reviews/${op501}`, { review: review(), revision: 1 })).statusCode).toBe(404);
      expect((await send(otherOwner, 'PUT', `/api/reports/${customerA}/notes`, { startDate: '2026-10-01', endDate: '2026-10-31', notes: {} })).statusCode).toBe(404);
      const own = await getReport(otherOwner, customerB);
      expect(own.operations).toEqual([]);
      // A credencial e as syncs são de A: para B, nada foi sincronizado.
      expect(own.coverage.tasks).toMatchObject({ available: false, status: 'not_synced' });
      expect((await send(owner, 'GET', reportUrl(customerB))).statusCode).toBe(404);
    });
  });

  describe('GET /api/reports/{customerId}/export.csv (RF-43)', () => {
    it('text/csv UTF-8 com BOM, anexo, sem identificadores internos', async () => {
      const res = await send(owner, 'GET', `/api/reports/${customerA}/export.csv?${OCTOBER}`);
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('text/csv; charset=utf-8');
      expect(res.headers['content-disposition']).toBe('attachment; filename="relatorio-2026-10-01-2026-10-31.csv"');
      expect(res.headers['cache-control']).toBe('private, no-store');
      expect(res.rawPayload.subarray(0, 3)).toEqual(Buffer.from([0xef, 0xbb, 0xbf]));
      const lines = res.body.slice(1).split('\r\n');
      expect(lines[1]).toBe('"Cliente";"Condomínio Fictício"');
      expect(lines.some((l) => l.startsWith('"501";"2026-10-03 08:00"'))).toBe(true);
      expect(res.body).not.toMatch(UUID);
      expect(res.body).not.toContain(owner.organizationId);
    });
  });

  it('/docs lista as rotas com escopos', async () => {
    const doc = json<{ paths: Record<string, Record<string, { description?: string; responses?: Record<string, unknown> }>> }>(await ctx.app.inject({ method: 'GET', url: '/docs/json' }));
    expect(doc.paths['/api/reports/{customerId}']?.get?.description).toContain('`reports:view`');
    expect(doc.paths['/api/reports/{customerId}/export.csv']?.get?.description).toContain('`reports:view`');
    expect(doc.paths['/api/reports/reviews/{operationId}']?.put?.description).toContain('`reports:edit`');
    expect(doc.paths['/api/reports/{customerId}/notes']?.put?.responses).toHaveProperty('409');
  });
});
