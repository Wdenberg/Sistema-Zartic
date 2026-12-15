import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { runTicketFields } from '../../src/cli/auvo/ticket-fields.js';
import { createSecretVault } from '../../src/infra/crypto/vault.js';
import { auditLog, connectionSecrets, customers } from '../../src/infra/db/schema/index.js';
import { createAuvoGateway } from '../../src/modules/integrations/auvo/auvo.gateway.js';
import { createAuvoUnitOfWork } from '../../src/modules/integrations/auvo/auvo.repository.js';
import { AuvoService } from '../../src/modules/integrations/auvo/auvo.service.js';
import { FAKE_CREDENTIALS, fakeAuvo, jsonResponse, rawAuvoCustomer, rawAuvoTicket, type FakeAuvo } from '../fakes/auvo.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string; message: string; details: { resource?: string; upstreamStatus?: number | null; fields?: { field: string; message: string }[] } | null; requestId: string } };
type StatusBody = { configured: boolean; testedAt: string | null };
type PreviewBody = { customers: Record<string, unknown>[]; count: number };

const PASSWORD = 'frase longa e memorável';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
const STATUS = '/api/integrations/auvo';
const CREDENTIALS = '/api/integrations/auvo/credentials';
const PREVIEW = '/api/integrations/auvo/customers-preview';

interface Browser {
  jar: CookieJar;
  csrf: string;
  organizationId: string;
}

describe('integração Auvo (integração)', () => {
  let ctx: TestContext;
  const auvo: FakeAuvo = fakeAuvo();
  let owner: Browser;
  let otherOwner: Browser;
  let ipSeq = 0;
  const nextIp = () => `10.4.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

  async function accept(token: string): Promise<Browser> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const body = json<{ user: { organizationId: string }; csrfToken: string }>(res);
    return { jar: storeCookies({}, res), csrf: body.csrfToken, organizationId: body.user.organizationId };
  }

  /** Cada chamada sai de um IP novo, para os testes não esbarrarem no limite por rota (testado à parte). */
  const send = (b: Browser | null, method: 'GET' | 'POST' | 'PUT', url: string, payload?: unknown, remoteAddress = nextIp()) =>
    ctx.app.inject({
      method,
      url,
      remoteAddress,
      cookies: b?.jar ?? {},
      headers: method === 'GET' ? {} : { origin: ORIGIN, ...(b ? { 'x-csrf-token': b.csrf } : {}) },
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });

  async function member(email: string, permissions: Record<string, string>): Promise<Browser> {
    const res = await send(owner, 'POST', '/api/admin/users/invitations', { name: `Pessoa ${email.split('@')[0]}`, email, permissions: { ...none, ...permissions } });
    expect(res.statusCode, res.body).toBe(201);
    return accept(json<{ invitation: { url: string } }>(res).invitation.url.split('#token=')[1] ?? '');
  }

  /** Configura a credencial fictícia (idempotente): cada bloco prepara o próprio estado. */
  async function configure(b: Browser) {
    const res = await send(b, 'PUT', CREDENTIALS, FAKE_CREDENTIALS);
    expect(res.statusCode, res.body).toBe(200);
    auvo.calls.length = 0;
  }

  const configuredAudits = (organizationId: string) =>
    ctx.db.db
      .select()
      .from(auditLog)
      .where(and(eq(auditLog.action, 'auvo.credentials_configured'), eq(auditLog.organizationId, organizationId)));

  const secretsOf = (organizationId: string) => ctx.db.db.select().from(connectionSecrets).where(eq(connectionSecrets.organizationId, organizationId));

  beforeAll(async () => {
    ctx = await createTestContext({ auvoFetch: auvo.fetch });
    owner = await accept((await seedOwner(ctx)).token);
    otherOwner = await accept((await seedOwner(ctx, 'dona-b@empresa.invalid')).token);
  });
  afterAll(async () => ctx.close());
  beforeEach(() => {
    auvo.calls.length = 0;
    auvo.intercept = undefined;
    auvo.credentials = { ...FAKE_CREDENTIALS };
    auvo.customers = [];
    auvo.tickets = [];
  });

  describe('autenticação e autorização', () => {
    it('401 sem sessão', async () => {
      for (const [method, url, body] of [
        ['GET', STATUS, undefined],
        ['PUT', CREDENTIALS, FAKE_CREDENTIALS],
        ['POST', PREVIEW, undefined],
      ] as const) {
        const res = await send(null, method, url, body);
        expect(res.statusCode, `${method} ${url}`).toBe(401);
        expect(json<ErrorBody>(res).error.code).toBe('UNAUTHENTICATED');
      }
      expect(auvo.calls).toHaveLength(0);
    });

    it('integrations:view só consulta o estado', async () => {
      const viewer = await member('integracoes-leitura@empresa.invalid', { integrations: 'view', customers: 'edit' });
      expect((await send(viewer, 'GET', STATUS)).statusCode).toBe(200);
      expect((await send(viewer, 'PUT', CREDENTIALS, FAKE_CREDENTIALS)).statusCode).toBe(403);
      expect((await send(viewer, 'POST', PREVIEW)).statusCode).toBe(403);
      expect(auvo.calls).toHaveLength(0);
    });

    it('pré-visualização exige integrations:edit E customers:edit', async () => {
      const integrator = await member('integracoes@empresa.invalid', { integrations: 'edit', customers: 'view' });
      const res = await send(integrator, 'POST', PREVIEW);
      expect(res.statusCode).toBe(403);
      expect(json<ErrorBody>(res).error.code).toBe('FORBIDDEN');

      const customersOnly = await member('clientes-edicao@empresa.invalid', { customers: 'edit' });
      for (const [method, url, body] of [
        ['GET', STATUS, undefined],
        ['PUT', CREDENTIALS, FAKE_CREDENTIALS],
        ['POST', PREVIEW, undefined],
      ] as const) {
        expect((await send(customersOnly, method, url, body)).statusCode, `${method} ${url}`).toBe(403);
      }
      expect(auvo.calls).toHaveLength(0);
    });
  });

  describe('PUT /api/integrations/auvo/credentials (RF-30)', () => {
    it('400: campo ausente, vazio, desconhecido ou longo demais — sem chamar o Auvo', async () => {
      for (const body of [{}, { apiKey: 'x' }, { apiKey: '  ', apiToken: 'y' }, { ...FAKE_CREDENTIALS, extra: 1 }, { apiKey: 'x'.repeat(2001), apiToken: 'y' }]) {
        const res = await send(owner, 'PUT', CREDENTIALS, body);
        expect(res.statusCode, JSON.stringify(body).slice(0, 60)).toBe(400);
        expect(json<ErrorBody>(res).error.code).toBe('VALIDATION_ERROR');
      }
      const res = await send(owner, 'PUT', CREDENTIALS, { apiKey: 'x' });
      expect(json<ErrorBody>(res).error.details?.fields).toEqual([{ field: 'body.apiToken', message: 'Preencha a API Key e o API Token.' }]);
      expect(auvo.calls).toHaveLength(0);
    });

    it('credencial recusada: 502 UPSTREAM_ERROR com recurso e status; nada gravado; resposta sem a credencial', async () => {
      const auditsBefore = (await configuredAudits(otherOwner.organizationId)).length;
      const wrong = { apiKey: 'chave-errada-ficticia', apiToken: 'token-errado-ficticio' };
      const res = await send(otherOwner, 'PUT', CREDENTIALS, wrong);
      expect(res.statusCode).toBe(502);
      const body = json<ErrorBody>(res);
      expect(body.error).toMatchObject({
        code: 'UPSTREAM_ERROR',
        message: 'O Auvo não reconheceu as credenciais. Confira a API Key e o API Token em Menu > Integração.',
        details: { resource: 'login', upstreamStatus: 404 },
      });
      expect(res.body).not.toContain(wrong.apiKey);
      expect(res.body).not.toContain(wrong.apiToken);
      expect(await secretsOf(otherOwner.organizationId)).toHaveLength(0);
      expect(await configuredAudits(otherOwner.organizationId)).toHaveLength(auditsBefore);
      expect(json<StatusBody>(await send(otherOwner, 'GET', STATUS))).toEqual({ configured: false, testedAt: null });
    });

    it('200: testa login e clientes, grava cifrado, audita sem valores e nunca devolve a credencial', async () => {
      const auditsBefore = (await configuredAudits(owner.organizationId)).length;
      const res = await send(owner, 'PUT', CREDENTIALS, { apiKey: `  ${FAKE_CREDENTIALS.apiKey} `, apiToken: FAKE_CREDENTIALS.apiToken });
      expect(res.statusCode, res.body).toBe(200);
      expect(json<StatusBody>(res)).toEqual({ configured: true, testedAt: ctx.clock().toISOString() });
      expect(res.body).not.toContain(FAKE_CREDENTIALS.apiKey);
      expect(res.body).not.toContain(FAKE_CREDENTIALS.apiToken);

      // Credencial aparada antes do teste; o teste é login + 1 página de clientes.
      expect(auvo.calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual(['POST /v2/login', 'GET /v2/customers']);
      expect(auvo.calls[0]?.body).toEqual(FAKE_CREDENTIALS);
      // Correlation id da requisição propagado ao Auvo (ADR-008).
      expect(auvo.calls.every((c) => c.headers['x-request-id'] === res.headers['x-request-id'])).toBe(true);

      const [row] = await secretsOf(owner.organizationId);
      expect(row).toMatchObject({ provider: 'auvo', keyVersion: 1, testedAt: ctx.clock() });
      expect(row?.sealed).not.toContain(FAKE_CREDENTIALS.apiKey);
      expect(row?.sealed).not.toContain(FAKE_CREDENTIALS.apiToken);

      const audits = await configuredAudits(owner.organizationId);
      expect(audits).toHaveLength(auditsBefore + 1);
      expect(audits.at(-1)).toMatchObject({ entityType: 'integration', entityId: 'auvo', after: { testedAt: ctx.clock().toISOString(), replaced: auditsBefore > 0 } });
      const auditText = JSON.stringify(audits);
      expect(auditText).not.toContain(FAKE_CREDENTIALS.apiKey);
      expect(auditText).not.toContain(FAKE_CREDENTIALS.apiToken);
      expect(auditText).not.toContain(row?.sealed ?? '-');

      const status = await send(owner, 'GET', STATUS);
      expect(json<StatusBody>(status)).toEqual({ configured: true, testedAt: ctx.clock().toISOString() });
    });

    it('isolamento: a organização B não vê nem usa a credencial da A', async () => {
      await configure(owner);
      expect(json<StatusBody>(await send(otherOwner, 'GET', STATUS))).toEqual({ configured: false, testedAt: null });
      const res = await send(otherOwner, 'POST', PREVIEW);
      expect(res.statusCode).toBe(422);
      expect(json<ErrorBody>(res).error).toMatchObject({ code: 'UNPROCESSABLE', message: 'Configure a API Key e o API Token para conectar o Auvo.' });
      expect(auvo.calls).toHaveLength(0);
    });

    it('limite de 10 testes de credencial por minuto e por IP', async () => {
      const ip = '10.9.9.9';
      for (let i = 0; i < 10; i++) expect((await send(owner, 'PUT', CREDENTIALS, {}, ip)).statusCode).toBe(400);
      const res = await send(owner, 'PUT', CREDENTIALS, {}, ip);
      expect(res.statusCode).toBe(429);
      expect(json<ErrorBody>(res).error.code).toBe('RATE_LIMITED');
    });
  });

  describe('POST /api/integrations/auvo/customers-preview (RF-23)', () => {
    beforeEach(async () => configure(owner));

    it('200: clientes no formato de importação, sem gravar nada', async () => {
      auvo.customers = Array.from({ length: 120 }, (_, i) => rawAuvoCustomer(i + 1));
      const res = await send(owner, 'POST', PREVIEW);
      expect(res.statusCode, res.body).toBe(200);
      const body = json<PreviewBody>(res);
      expect(body.count).toBe(120);
      expect(body.customers[0]).toEqual({
        sourceId: '1',
        name: 'Cliente Fictício 1',
        active: true,
        document: '00.000.000/0001-00',
        address: 'Rua Exemplo, 100',
        city: 'Cidade Teste',
        contact: 'Pessoa Contato',
        email: 'contato1@cliente.invalid',
        phone: '(00) 0000-0000',
        attributes: { externalId: 'EXT-1' },
      });
      expect(auvo.calls.every((c) => c.method === 'GET' || c.url.pathname === '/v2/login')).toBe(true);
      expect(await ctx.db.db.select({ id: customers.id }).from(customers).where(eq(customers.organizationId, owner.organizationId))).toHaveLength(0);

      // O resultado alimenta a importação do B03 sem ajuste.
      const imported = await send(owner, 'POST', '/api/customers/import', { source: 'auvo', customers: body.customers });
      expect(imported.statusCode, imported.body).toBe(200);
      expect(json(imported)).toEqual({ created: 120, updated: 0, total: 120 });
    });

    it('Auvo limitando (429) → 502 com recurso e status', async () => {
      auvo.intercept = (call) => (call.method === 'GET' ? jsonResponse({}, 429) : undefined);
      const res = await send(owner, 'POST', PREVIEW);
      expect(res.statusCode).toBe(502);
      expect(json<ErrorBody>(res).error).toMatchObject({ code: 'UPSTREAM_ERROR', details: { resource: 'customers', upstreamStatus: 429 } });
    });

    it('métricas do Auvo por recurso e status', async () => {
      auvo.intercept = (call) => (call.method === 'GET' ? jsonResponse({}, 429) : undefined);
      expect((await send(owner, 'POST', PREVIEW)).statusCode).toBe(502);
      const res = await ctx.app.inject({ method: 'GET', url: '/metrics' });
      expect(res.statusCode).toBe(200);
      expect(res.body).toMatch(/auvo_requests_total\{resource="login",status="200"\} \d+/);
      expect(res.body).toMatch(/auvo_requests_total\{resource="customers",status="429"\} \d+/);
      expect(res.body).toMatch(/auvo_request_duration_seconds_count\{resource="customers"\} \d+/);
      expect(res.body).not.toContain(FAKE_CREDENTIALS.apiToken);
    });
  });

  describe('comando auvo:ticket-fields (D3)', () => {
    /** O comando como o `src/cli/auvo-ticket-fields.ts` o monta, com o Auvo fictício no lugar da rede. */
    async function runCommand(...argv: string[]) {
      const lines: string[] = [];
      const logs: object[] = [];
      const service = new AuvoService(
        createAuvoUnitOfWork(ctx.db.db),
        createAuvoGateway({ fetch: auvo.fetch, clock: ctx.clock, requestId: () => undefined }),
        createSecretVault(ctx.env.INTEGRATION_VAULT_KEY),
        { error: () => undefined },
        ctx.clock,
        ctx.env.AUVO_TIMEZONE,
      );
      await runTicketFields(argv, { auvo: service, log: { info: (obj) => logs.push(obj) }, out: (l) => lines.push(l) });
      return { lines, logs };
    }

    it('lê a credencial gravada no banco, exige --org com duas organizações e não grava nada', async () => {
      await configure(owner);
      await configure(otherOwner);
      // Segredo de outro provedor não conta como Auvo configurado.
      const now = ctx.clock();
      await ctx.db.db
        .insert(connectionSecrets)
        .values({ organizationId: owner.organizationId, provider: 'outro-provedor', sealed: 'envelope-ficticio', testedAt: null, createdAt: now, updatedAt: now })
        .onConflictDoNothing();
      expect(await createAuvoUnitOfWork(ctx.db.db).repo.organizationsWith('outro-provedor')).toEqual([owner.organizationId]);
      expect(await createAuvoUnitOfWork(ctx.db.db).repo.organizationsWith('auvo')).toEqual([owner.organizationId, otherOwner.organizationId].sort());
      auvo.tickets = Array.from({ length: 12 }, (_, i) => rawAuvoTicket(i + 1, { priority: i % 3 ? 'Normal' : 'Alta' }));
      const secretsBefore = await ctx.db.db.select().from(connectionSecrets);
      const auditBefore = await ctx.db.db.select({ id: auditLog.id }).from(auditLog);

      await expect(runCommand('--period', '2026-11')).rejects.toThrow('Há 2 organizações com o Auvo configurado: informe --org.');
      expect(auvo.calls).toHaveLength(0);

      const { lines, logs } = await runCommand('--', '--period', '2026-11', '--pages', '1', '--org', otherOwner.organizationId);
      expect(auvo.calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual(['POST /v2/login', 'GET /v2/tickets']);
      expect(lines[0]).toBe('Chamados do Auvo · competência 2026-11 · 10 lido(s), até 1 página(s)');
      expect(lines).toContain('| priority | string | 10/10 | - | "Normal" ×6 · "Alta" ×4 |');
      expect(lines.join('\n')).not.toMatch(/Chamado fictício|Atendente Fictícia|chave-ficticia|token-ficticio/);
      expect(logs).toEqual([{ organizationId: otherOwner.organizationId, period: '2026-11', pages: 1, count: 10 }]);

      expect(await ctx.db.db.select().from(connectionSecrets)).toEqual(secretsBefore);
      expect(await ctx.db.db.select({ id: auditLog.id }).from(auditLog)).toEqual(auditBefore);
    });
  });

  it('/docs lista as rotas com escopos e o erro 502', async () => {
    const doc = json<{ paths: Record<string, Record<string, { description?: string; responses?: Record<string, unknown> }>> }>(
      await ctx.app.inject({ method: 'GET', url: '/docs/json' }),
    );
    expect(Object.keys(doc.paths[STATUS] ?? {})).toEqual(['get']);
    expect(Object.keys(doc.paths[CREDENTIALS] ?? {})).toEqual(['put']);
    expect(doc.paths[PREVIEW]?.post?.description).toContain('`integrations:edit`, `customers:edit`');
    expect(doc.paths[PREVIEW]?.post?.responses).toHaveProperty('502');
    expect(doc.paths[CREDENTIALS]?.put?.responses).toHaveProperty('502');
  });
});
