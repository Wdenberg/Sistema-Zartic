import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, refreshTokens, users } from '../../src/infra/db/schema/index.js';
import { can } from '../../src/modules/access/guard.plugin.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string; message: string; details: unknown; requestId: string } };
type Session = { user: { id: string; organizationId: string; email: string; role: string; permissions: Record<string, string> }; csrfToken: string; accessExpiresAt: string };

const PASSWORD = 'frase longa e memorável';

describe('fluxo de autenticação (integração)', () => {
  let ctx: TestContext;
  let owner: Awaited<ReturnType<typeof seedOwner>>;
  const jar: CookieJar = {};
  let csrf = '';

  beforeAll(async () => {
    ctx = await createTestContext({
      beforeReady: (app) => {
        // Rota de teste que só contas de serviço podem usar (o B00 não tem rota de negócio).
        app.register(async (scope) => {
          scope.post('/api/test/service-only', { config: { access: { ...can('recruitment:import'), principals: ['service'] } } }, async (request) => ({
            kind: request.principal?.kind,
          }));
          scope.post('/api/test/user-edit', { config: { access: can('admin:edit') } }, async () => ({ ok: true }));
        });
      },
    });
    owner = await seedOwner(ctx);
  });
  afterAll(async () => ctx.close());

  const cookieHeader = (extra: CookieJar = {}) => ({ ...jar, ...extra });

  it('aceitar o convite define a senha, ativa o proprietário e abre a sessão', async () => {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', headers: { origin: ORIGIN }, payload: { token: owner.token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const body = json<Session>(res);
    expect(body.user).toMatchObject({ id: owner.userId, organizationId: owner.organizationId, email: owner.email, role: 'owner' });
    expect(body.user.permissions.admin).toBe('edit');

    const cookies = res.cookies as { name: string; httpOnly?: boolean; sameSite?: string; path?: string }[];
    expect(cookies.find((c) => c.name === 'zartic_at')).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/' });
    expect(cookies.find((c) => c.name === 'zartic_rt')).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/api/auth' });
    expect(cookies.find((c) => c.name === 'zartic_csrf')).toMatchObject({ sameSite: 'Strict', path: '/' });
    expect(cookies.find((c) => c.name === 'zartic_csrf')?.httpOnly).toBeFalsy();
    expect(res.headers['cache-control']).toBe('private, no-store');
    storeCookies(jar, res);
    csrf = body.csrfToken;
    expect(jar.zartic_csrf).toBe(csrf);

    const [user] = await ctx.db.db.select({ status: users.status, hash: users.passwordHash }).from(users);
    expect(user?.status).toBe('active');
    expect(user?.hash).toMatch(/^\$argon2id\$/);
  });

  it('o mesmo convite não pode ser usado de novo', async () => {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', headers: { origin: ORIGIN }, payload: { token: owner.token, password: PASSWORD } });
    expect(res.statusCode).toBe(400);
    expect(json<ErrorBody>(res).error.code).toBe('VALIDATION_ERROR');
  });

  it('GET /api/auth/me devolve o usuário e os escopos efetivos', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', cookies: cookieHeader() });
    expect(res.statusCode).toBe(200);
    const body = json<{ user: { id: string }; scopes: string[] }>(res);
    expect(body.user.id).toBe(owner.userId);
    expect(body.scopes).toContain('admin:edit');
    expect(body.scopes).not.toContain('recruitment:import');
  });

  it('sem cookie → 401 UNAUTHENTICATED no envelope', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', headers: { 'x-request-id': 'req-teste-0001' } });
    expect(res.statusCode).toBe(401);
    expect(json<ErrorBody>(res).error).toMatchObject({ code: 'UNAUTHENTICATED', requestId: 'req-teste-0001' });
  });

  describe('CSRF e Origin em métodos não seguros', () => {
    it('sem Origin/Referer → 403 ORIGIN_NOT_ALLOWED', async () => {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/test/user-edit', cookies: cookieHeader(), headers: { 'x-csrf-token': csrf } });
      expect(res.statusCode).toBe(403);
      expect(json<ErrorBody>(res).error.code).toBe('ORIGIN_NOT_ALLOWED');
    });

    it('Origin de outro site → 403 ORIGIN_NOT_ALLOWED (inclusive no login: login CSRF)', async () => {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/test/user-edit', cookies: cookieHeader(), headers: { origin: 'https://evil.invalid', 'x-csrf-token': csrf } });
      expect(json<ErrorBody>(res).error.code).toBe('ORIGIN_NOT_ALLOWED');
      const login = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: 'https://evil.invalid' }, payload: { email: owner.email, password: PASSWORD } });
      expect(login.statusCode).toBe(403);
      expect(json<ErrorBody>(login).error.code).toBe('ORIGIN_NOT_ALLOWED');
    });

    it('Referer da própria origem substitui o Origin', async () => {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/test/user-edit', cookies: cookieHeader(), headers: { referer: `${ORIGIN}/admin`, 'x-csrf-token': csrf } });
      expect(res.statusCode).toBe(200);
    });

    it('sem header X-CSRF-Token → 403 CSRF_INVALID', async () => {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/test/user-edit', cookies: cookieHeader(), headers: { origin: ORIGIN } });
      expect(res.statusCode).toBe(403);
      expect(json<ErrorBody>(res).error.code).toBe('CSRF_INVALID');
    });

    it('header diferente do cookie → 403 CSRF_INVALID', async () => {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/test/user-edit', cookies: cookieHeader(), headers: { origin: ORIGIN, 'x-csrf-token': `${csrf}x` } });
      expect(json<ErrorBody>(res).error.code).toBe('CSRF_INVALID');
    });

    it('token CSRF de outra sessão (header = cookie) → 403 CSRF_INVALID', async () => {
      const other = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN }, payload: { email: owner.email, password: PASSWORD } });
      const otherCsrf = json<Session>(other).csrfToken;
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/test/user-edit',
        cookies: cookieHeader({ zartic_csrf: otherCsrf }),
        headers: { origin: ORIGIN, 'x-csrf-token': otherCsrf },
      });
      expect(json<ErrorBody>(res).error.code).toBe('CSRF_INVALID');
    });

    it('com Origin e CSRF corretos a operação passa', async () => {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/test/user-edit', cookies: cookieHeader(), headers: { origin: ORIGIN, 'x-csrf-token': csrf } });
      expect(res.statusCode).toBe(200);
    });
  });

  it('refresh rotaciona o token e devolve nova sessão', async () => {
    const before = jar.zartic_rt;
    ctx.clock.advanceSeconds(60);
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/refresh', cookies: cookieHeader(), headers: { origin: ORIGIN, 'x-csrf-token': csrf } });
    expect(res.statusCode).toBe(200);
    storeCookies(jar, res);
    csrf = json<Session>(res).csrfToken;
    expect(jar.zartic_rt).not.toBe(before);

    const me = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', cookies: cookieHeader() });
    expect(me.statusCode).toBe(200);

    // Reapresentar o refresh antigo depois da janela de 10 s revoga a sessão inteira.
    ctx.clock.advanceSeconds(11);
    const reuse = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/refresh',
      cookies: cookieHeader({ zartic_rt: before ?? '' }),
      headers: { origin: ORIGIN, 'x-csrf-token': csrf },
    });
    expect(reuse.statusCode).toBe(401);
    expect(json<ErrorBody>(reuse).error.code).toBe('SESSION_REVOKED');
    const afterReuse = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', cookies: cookieHeader() });
    expect(json<ErrorBody>(afterReuse).error.code).toBe('SESSION_REVOKED');

    const events = await ctx.db.db.select({ action: auditLog.action, org: auditLog.organizationId }).from(auditLog);
    expect(events.find((e) => e.action === 'auth.refresh_reuse_detected')?.org).toBe(owner.organizationId);
  });

  it('refresh sem CSRF → 403 CSRF_INVALID', async () => {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/refresh', cookies: cookieHeader(), headers: { origin: ORIGIN } });
    expect(json<ErrorBody>(res).error.code).toBe('CSRF_INVALID');
  });

  it('login → me → logout encerra a sessão e limpa os cookies', async () => {
    for (const k of Object.keys(jar)) delete jar[k];
    const login = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN }, payload: { email: owner.email.toUpperCase(), password: PASSWORD } });
    expect(login.statusCode).toBe(200);
    storeCookies(jar, login);
    csrf = json<Session>(login).csrfToken;

    expect((await ctx.app.inject({ method: 'GET', url: '/api/auth/me', cookies: cookieHeader() })).statusCode).toBe(200);

    const logout = await ctx.app.inject({ method: 'POST', url: '/api/auth/logout', cookies: cookieHeader(), headers: { origin: ORIGIN, 'x-csrf-token': csrf } });
    expect(logout.statusCode).toBe(204);
    const cleared = (logout.cookies as { name: string; value: string }[]).map((c) => c.name).sort();
    expect(cleared).toEqual(['zartic_at', 'zartic_csrf', 'zartic_rt']);

    const me = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', cookies: cookieHeader() });
    expect(me.statusCode).toBe(401);
    expect(json<ErrorBody>(me).error.code).toBe('SESSION_REVOKED');

    const tokens = await ctx.db.db.select({ reason: refreshTokens.revokedReason }).from(refreshTokens);
    expect(tokens.some((t) => t.reason === 'logout')).toBe(true);
  });

  it('senha errada → 401 com a mensagem genérica', async () => {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN }, payload: { email: owner.email, password: 'senha-errada-0000' } });
    expect(res.statusCode).toBe(401);
    expect(json<ErrorBody>(res).error.message).toBe('E-mail ou senha inválidos.');
  });

  it('auditoria gravada com organização, requestId e sem segredos', async () => {
    const rows = await ctx.db.db.select().from(auditLog);
    const actions = rows.map((r) => r.action);
    expect(actions).toEqual(expect.arrayContaining(['organization.created', 'user.invited', 'user.invitation_accepted', 'auth.login', 'auth.logout', 'auth.login_failed']));
    const accepted = rows.find((r) => r.action === 'user.invitation_accepted');
    expect(accepted?.organizationId).toBe(owner.organizationId);
    expect(accepted?.requestId).toBeTruthy();
    const dump = JSON.stringify(rows);
    expect(dump).not.toContain(PASSWORD);
    expect(dump).not.toContain(owner.token);
  });

  describe('contas de serviço', () => {
    let key = '';
    beforeAll(async () => {
      const created = await owner.service.createServiceAccount(
        { organizationId: owner.organizationId, name: 'Importador', scopes: ['recruitment:import'] },
        { kind: 'system', name: 'test' },
      );
      key = created.key;
    });

    it('chave válida acessa rota que declara principals: [service], sem CSRF nem Origin', async () => {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/test/service-only', headers: { authorization: `Bearer ${key}` } });
      expect(res.statusCode).toBe(200);
      expect(json(res)).toEqual({ kind: 'service' });
    });

    it('conta de serviço é barrada em rota só de usuários (403)', async () => {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/test/user-edit', headers: { authorization: `Bearer ${key}` } });
      expect(res.statusCode).toBe(403);
      expect(json<ErrorBody>(res).error.code).toBe('FORBIDDEN');
    });

    it('usuário não acessa rota exclusiva de serviço; chave inválida → 401', async () => {
      const login = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN }, payload: { email: owner.email, password: PASSWORD } });
      const session = storeCookies({}, login);
      const asUser = await ctx.app.inject({
        method: 'POST',
        url: '/api/test/service-only',
        cookies: session,
        headers: { origin: ORIGIN, 'x-csrf-token': json<Session>(login).csrfToken },
      });
      expect(asUser.statusCode).toBe(403);
      const bad = await ctx.app.inject({ method: 'POST', url: '/api/test/service-only', headers: { authorization: `Bearer ${key.slice(0, -2)}xx` } });
      expect(bad.statusCode).toBe(401);
    });
  });
});
