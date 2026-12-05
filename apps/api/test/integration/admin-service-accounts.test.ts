import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { sha256 } from '../../src/infra/crypto/tokens.js';
import { auditLog, serviceAccounts } from '../../src/infra/db/schema/index.js';
import { can } from '../../src/modules/access/guard.plugin.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string; message: string; details: { fields?: { field: string; message: string }[] } | null } };
type AccountBody = { id: string; name: string; keyPrefix: string; scopes: string[]; status: string; expiresAt: string | null; createdBy: string | null; revokedAt: string | null };
type CreatedBody = { serviceAccount: AccountBody; key: string };

const PASSWORD = 'frase longa e memorável';
const BASE = '/api/admin/service-accounts';
const viewer = { home: 'view', customers: 'view', records: 'view', reports: 'view', articles: 'view', integrations: 'none', admin: 'none' };

interface Browser {
  jar: CookieJar;
  csrf: string;
  userId: string;
}

describe('contas de serviço (integração)', () => {
  let ctx: TestContext;
  let owner: Browser;

  async function accept(token: string): Promise<Browser> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const body = json<{ user: { id: string }; csrfToken: string }>(res);
    return { jar: storeCookies({}, res), csrf: body.csrfToken, userId: body.user.id };
  }

  const send = (b: Browser | null, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: unknown) =>
    ctx.app.inject({
      method,
      url,
      cookies: b?.jar ?? {},
      headers: method === 'GET' ? {} : { origin: ORIGIN, ...(b ? { 'x-csrf-token': b.csrf } : {}) },
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });

  const withKey = (key: string, method: 'GET' | 'POST' | 'DELETE', url: string, payload?: unknown) =>
    ctx.app.inject({ method, url, headers: { authorization: `Bearer ${key}` }, ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }) });

  async function create(b: Browser, payload: Record<string, unknown>) {
    const res = await send(b, 'POST', BASE, payload);
    expect(res.statusCode, res.body).toBe(201);
    return json<CreatedBody>(res);
  }

  async function member(email: string, permissions: Record<string, string>) {
    const res = await send(owner, 'POST', '/api/admin/users/invitations', { name: `Pessoa ${email.split('@')[0]}`, email, permissions });
    expect(res.statusCode).toBe(201);
    return accept(json<{ invitation: { url: string } }>(res).invitation.url.split('#token=')[1] ?? '');
  }

  beforeAll(async () => {
    ctx = await createTestContext({
      beforeReady: (app) => {
        // A primeira rota de serviço real vem no B08; esta só exercita o modelo `principals: ['service']`.
        app.register(async (scope) => {
          scope.post('/api/test/service-only', { config: { access: { ...can('recruitment:import'), principals: ['service'] } } }, async (request) => ({
            kind: request.principal?.kind,
          }));
        });
      },
    });
    owner = await accept((await seedOwner(ctx)).token);
  });
  afterAll(async () => ctx.close());

  describe('autenticação e autorização', () => {
    it('401 sem sessão', async () => {
      for (const [method, url] of [
        ['GET', BASE],
        ['POST', BASE],
        ['DELETE', `${BASE}/00000000-0000-4000-8000-000000000001`],
      ] as const) {
        const res = await send(null, method, url, method === 'POST' ? {} : undefined);
        expect(res.statusCode, `${method} ${url}`).toBe(401);
        expect(json<ErrorBody>(res).error.code).toBe('UNAUTHENTICATED');
      }
    });

    it('403: admin:view lista, mas não cria nem revoga; sem admin nem lista', async () => {
      const reader = await member('leitor-sa@empresa.invalid', { ...viewer, admin: 'view' });
      expect((await send(reader, 'GET', BASE)).statusCode).toBe(200);
      const post = await send(reader, 'POST', BASE, { name: 'X', scopes: ['recruitment:import'] });
      expect(post.statusCode).toBe(403);
      expect(json<ErrorBody>(post).error.code).toBe('FORBIDDEN');
      expect((await send(reader, 'DELETE', `${BASE}/00000000-0000-4000-8000-000000000001`)).statusCode).toBe(403);

      const plain = await member('sem-admin-sa@empresa.invalid', viewer);
      expect((await send(plain, 'GET', BASE)).statusCode).toBe(403);
    });

    it('conta de serviço com o escopo certo é barrada (403) em rotas que não declaram principals: [service]', async () => {
      const { key } = await create(owner, { name: 'Robô admin', scopes: ['admin:view', 'admin:edit'] });
      for (const [method, url, payload] of [
        ['GET', BASE, undefined],
        ['GET', '/api/admin/audit', undefined],
        ['GET', '/api/admin/users', undefined],
        ['POST', BASE, { name: 'Outra', scopes: ['recruitment:import'] }],
      ] as const) {
        const res = await withKey(key, method, url, payload);
        expect(res.statusCode, `${method} ${url}`).toBe(403);
        expect(json<ErrorBody>(res).error.code).toBe('FORBIDDEN');
      }
    });
  });

  describe('POST /api/admin/service-accounts', () => {
    it('201: devolve a chave uma única vez, grava só o SHA-256 do segredo e audita sem a chave', async () => {
      const out = await create(owner, { name: 'Importador', scopes: ['recruitment:import'] });
      const match = /^zsk_([A-Za-z0-9]{12})_([A-Za-z0-9_-]{43})$/.exec(out.key);
      expect(match).not.toBeNull();
      const [, prefix, secret] = match as unknown as [string, string, string];
      expect(out.serviceAccount).toMatchObject({ name: 'Importador', keyPrefix: prefix, scopes: ['recruitment:import'], status: 'active', expiresAt: null, createdBy: owner.userId });
      expect(Object.keys(out.serviceAccount)).not.toContain('keyHash');

      const [row] = await ctx.db.db.select().from(serviceAccounts).where(eq(serviceAccounts.id, out.serviceAccount.id));
      expect(row?.keyHash).toBe(sha256(secret));
      expect(JSON.stringify(row)).not.toContain(secret);

      const audit = await ctx.db.db.select().from(auditLog).where(eq(auditLog.entityId, out.serviceAccount.id));
      expect(audit.map((a) => a.action)).toEqual(['service_account.created']);
      expect(audit[0]).toMatchObject({ actorType: 'user', actorId: owner.userId, entityType: 'service_account' });
      const dump = JSON.stringify(audit);
      expect(dump).not.toContain(secret);
      expect(dump).not.toContain(sha256(secret));

      // A chave funciona na rota de serviço, sem cookie, CSRF ou Origin.
      const used = await withKey(out.key, 'POST', '/api/test/service-only');
      expect(used.statusCode).toBe(200);
      expect(json(used)).toEqual({ kind: 'service' });
    });

    it('400 com payload inválido', async () => {
      const past = new Date(ctx.clock().getTime() - 60_000).toISOString();
      const tooFar = new Date(ctx.clock().getTime() + 3651 * 86_400_000).toISOString();
      const cases = [
        {},
        { name: 'X' },
        { name: '', scopes: ['recruitment:import'] },
        { name: 'X', scopes: [] },
        { name: 'X', scopes: ['tudo:liberado'] },
        { name: 'X', scopes: ['articles:edit'] },
        { name: 'X', scopes: ['recruitment:import', 'recruitment:import'] },
        { name: 'X', scopes: ['recruitment:import'], expiresAt: 'amanhã' },
        { name: 'X', scopes: ['recruitment:import'], expiresAt: past },
        { name: 'X', scopes: ['recruitment:import'], expiresAt: tooFar },
        { name: 'X', scopes: ['recruitment:import'], organizationId: '00000000-0000-4000-8000-00000000000b' },
        { name: 'X'.repeat(121), scopes: ['recruitment:import'] },
      ];
      for (const payload of cases) {
        const res = await send(owner, 'POST', BASE, payload);
        expect(res.statusCode, JSON.stringify(payload)).toBe(400);
        expect(json<ErrorBody>(res).error.code).toBe('VALIDATION_ERROR');
      }
    });
  });

  describe('GET /api/admin/service-accounts', () => {
    it('lista ativas e revogadas, das mais novas para as mais antigas, sem chave nem hash', async () => {
      const a = await create(owner, { name: 'Lista A', scopes: ['recruitment:import'] });
      ctx.clock.advanceSeconds(1);
      const b = await create(owner, { name: 'Lista B', scopes: ['recruitment:import'] });
      expect((await send(owner, 'DELETE', `${BASE}/${a.serviceAccount.id}`)).statusCode).toBe(204);

      const res = await send(owner, 'GET', BASE);
      expect(res.statusCode).toBe(200);
      const { items } = json<{ items: AccountBody[] }>(res);
      const ids = items.map((i) => i.id);
      expect(ids.indexOf(b.serviceAccount.id)).toBeLessThan(ids.indexOf(a.serviceAccount.id));
      expect(items.find((i) => i.id === a.serviceAccount.id)).toMatchObject({ status: 'revoked' });
      expect(items.find((i) => i.id === b.serviceAccount.id)).toMatchObject({ status: 'active', revokedAt: null });

      expect(res.body).not.toMatch(/keyHash|key_hash/i);
      for (const created of [a, b]) {
        expect(res.body).not.toContain(created.key);
        expect(res.body).not.toContain(created.key.slice('zsk_'.length + 12 + 1)); // o segredo (pode conter `_`)
      }
      const hashes = await ctx.db.db.select({ h: serviceAccounts.keyHash }).from(serviceAccounts);
      for (const { h } of hashes) expect(res.body).not.toContain(h);
    });
  });

  describe('DELETE /api/admin/service-accounts/{id}', () => {
    it('chave revogada → 401 na requisição seguinte; revogar de novo é 204 sem nova auditoria', async () => {
      const out = await create(owner, { name: 'Revogável', scopes: ['recruitment:import'] });
      expect((await withKey(out.key, 'POST', '/api/test/service-only')).statusCode).toBe(200);

      const del = await send(owner, 'DELETE', `${BASE}/${out.serviceAccount.id}`);
      expect(del.statusCode).toBe(204);
      expect(del.body).toBe('');

      const after = await withKey(out.key, 'POST', '/api/test/service-only');
      expect(after.statusCode).toBe(401);
      expect(json<ErrorBody>(after).error.code).toBe('UNAUTHENTICATED');

      expect((await send(owner, 'DELETE', `${BASE}/${out.serviceAccount.id}`)).statusCode).toBe(204);
      const audit = await ctx.db.db.select().from(auditLog).where(eq(auditLog.entityId, out.serviceAccount.id));
      expect(audit.map((a) => a.action).sort()).toEqual(['service_account.created', 'service_account.revoked']);
      expect(audit.find((a) => a.action === 'service_account.revoked')).toMatchObject({ before: { status: 'active' }, actorId: owner.userId });
      expect(JSON.stringify(audit)).not.toContain(out.key);
    });

    it('chave expirada → 401', async () => {
      const start = ctx.clock();
      const out = await create(owner, { name: 'Temporária', scopes: ['recruitment:import'], expiresAt: new Date(start.getTime() + 3_600_000).toISOString() });
      expect((await withKey(out.key, 'POST', '/api/test/service-only')).statusCode).toBe(200);
      ctx.clock.advance(3_600_000);
      try {
        const res = await withKey(out.key, 'POST', '/api/test/service-only');
        expect(res.statusCode).toBe(401);
        expect(json<ErrorBody>(res).error.code).toBe('UNAUTHENTICATED');
      } finally {
        ctx.clock.set(start); // a sessão do proprietário (access de 15 min) continua válida para os próximos testes
      }
    });

    it('404 para id inexistente e 400 para id inválido', async () => {
      expect((await send(owner, 'DELETE', `${BASE}/00000000-0000-4000-8000-0000000000ff`)).statusCode).toBe(404);
      expect((await send(owner, 'DELETE', `${BASE}/nao-uuid`)).statusCode).toBe(400);
    });
  });

  describe('isolamento entre organizações', () => {
    it('administrador da organização B não vê nem revoga contas da A', async () => {
      const fromA = await create(owner, { name: 'Só da A', scopes: ['recruitment:import'] });
      const ownerB = await accept((await seedOwner(ctx, 'dona-b-sa@empresa.invalid')).token);

      const list = json<{ items: AccountBody[] }>(await send(ownerB, 'GET', BASE));
      expect(list.items).toEqual([]);
      const del = await send(ownerB, 'DELETE', `${BASE}/${fromA.serviceAccount.id}`);
      expect(del.statusCode).toBe(404);
      const [row] = await ctx.db.db.select({ status: serviceAccounts.status }).from(serviceAccounts).where(eq(serviceAccounts.id, fromA.serviceAccount.id));
      expect(row?.status).toBe('active');

      const fromB = await create(ownerB, { name: 'Só da B', scopes: ['recruitment:import'] });
      expect(json<{ items: AccountBody[] }>(await send(ownerB, 'GET', BASE)).items.map((i) => i.id)).toEqual([fromB.serviceAccount.id]);
      expect(json<{ items: AccountBody[] }>(await send(owner, 'GET', BASE)).items.map((i) => i.id)).not.toContain(fromB.serviceAccount.id);
    });
  });

  it('OpenAPI documenta as rotas com escopos e sem chave na listagem', async () => {
    const doc = json<{ paths: Record<string, Record<string, { description?: string; security?: unknown[] }>>; components: { schemas: Record<string, { properties?: Record<string, unknown> }> } }>(
      await ctx.app.inject({ method: 'GET', url: '/docs/json' }),
    );
    expect(Object.keys(doc.paths)).toEqual(expect.arrayContaining([BASE, `${BASE}/{id}`]));
    expect(doc.paths[BASE]?.get?.description).toContain('`admin:view`');
    expect(doc.paths[BASE]?.post?.description).toContain('`admin:edit`');
    expect(doc.paths[`${BASE}/{id}`]?.delete?.description).toContain('`admin:edit`');
    expect(doc.paths[BASE]?.get?.security).toEqual([{ cookieAuth: [] }]);
    expect(Object.keys(doc.components.schemas.ServiceAccount?.properties ?? {})).not.toContain('keyHash');
  });
});
