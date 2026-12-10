import { eq } from 'drizzle-orm';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog } from '../../src/infra/db/schema/index.js';
import { createTestContext, json, ORIGIN, seedOwner, seedServiceAccount, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string; details: { fields?: { field: string }[] } | null } };

const PASSWORD = 'frase longa e memorável';
const NEW_PASSWORD = 'outra frase bem comprida';

interface Browser {
  jar: CookieJar;
  csrf: string;
}

/** RF-08: `POST /api/auth/password`. */
describe('trocar a própria senha (integração)', () => {
  let ctx: TestContext;
  let seeded: Awaited<ReturnType<typeof seedOwner>>;

  // Cada chamada vem de um IP próprio: o rate limit das rotas de credencial (10/min por IP) não interfere.
  let ipSeq = 0;
  const nextIp = () => `10.3.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

  const asBrowser = (res: LightMyRequestResponse): Browser => {
    expect(res.statusCode).toBe(200);
    return { jar: storeCookies({}, res), csrf: json<{ csrfToken: string }>(res).csrfToken };
  };
  const login = (password: string) =>
    ctx.app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { email: seeded.email, password } });
  const change = (b: Browser | null, payload: Record<string, unknown>, opts: { csrf?: boolean; ip?: string } = {}) =>
    ctx.app.inject({
      method: 'POST',
      url: '/api/auth/password',
      remoteAddress: opts.ip ?? nextIp(),
      cookies: b?.jar ?? {},
      headers: { origin: ORIGIN, ...(b && opts.csrf !== false ? { 'x-csrf-token': b.csrf } : {}) },
      payload,
    });
  const me = (b: Browser) => ctx.app.inject({ method: 'GET', url: '/api/auth/me', cookies: b.jar });

  beforeAll(async () => {
    ctx = await createTestContext();
    seeded = await seedOwner(ctx, 'dona-senha@empresa.invalid');
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { token: seeded.token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
  });
  afterAll(async () => ctx.close());

  it('sem sessão → 401', async () => {
    const res = await change(null, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(res.statusCode).toBe(401);
    expect(json<ErrorBody>(res).error.code).toBe('UNAUTHENTICATED');
  });

  it('sem X-CSRF-Token → 403 CSRF_INVALID', async () => {
    const b = asBrowser(await login(PASSWORD));
    const res = await change(b, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD }, { csrf: false });
    expect(res.statusCode).toBe(403);
    expect(json<ErrorBody>(res).error.code).toBe('CSRF_INVALID');
  });

  it('conta de serviço → 403 (rota só de usuários)', async () => {
    const { key } = await seedServiceAccount(ctx, seeded.organizationId, ['recruitment:import']);
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/auth/password',
      remoteAddress: nextIp(),
      headers: { authorization: `Bearer ${key}` },
      payload: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(res.statusCode).toBe(403);
    expect(json<ErrorBody>(res).error.code).toBe('FORBIDDEN');
  });

  it('payload inválido → 400 (campo faltando, campo desconhecido, senha longa demais)', async () => {
    const b = asBrowser(await login(PASSWORD));
    for (const payload of [
      { currentPassword: PASSWORD },
      { currentPassword: PASSWORD, newPassword: NEW_PASSWORD, email: 'outra@empresa.invalid' },
      { currentPassword: PASSWORD, newPassword: 'x'.repeat(129) },
    ]) {
      const res = await change(b, payload);
      expect(res.statusCode, JSON.stringify(Object.keys(payload))).toBe(400);
      expect(json<ErrorBody>(res).error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('senha atual errada → 400 em body.currentPassword, auditado', async () => {
    const b = asBrowser(await login(PASSWORD));
    const res = await change(b, { currentPassword: 'nao-e-a-senha-atual', newPassword: NEW_PASSWORD });
    expect(res.statusCode).toBe(400);
    expect(json<ErrorBody>(res).error.details?.fields?.[0]?.field).toBe('body.currentPassword');
    const rows = await ctx.db.db.select({ action: auditLog.action }).from(auditLog).where(eq(auditLog.action, 'auth.password_change_failed'));
    expect(rows).toHaveLength(1);
  });

  it('sucesso → 204: a sessão atual continua, as outras caem e só a senha nova entra', async () => {
    const current = asBrowser(await login(PASSWORD));
    const other = asBrowser(await login(PASSWORD));

    const res = await change(current, { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
    expect(res.statusCode).toBe(204);

    expect((await me(current)).statusCode).toBe(200);
    const otherMe = await me(other);
    expect(otherMe.statusCode).toBe(401);
    expect(json<ErrorBody>(otherMe).error.code).toBe('SESSION_REVOKED');
    expect((await login(PASSWORD)).statusCode).toBe(401);
    asBrowser(await login(NEW_PASSWORD));

    const [entry] = await ctx.db.db
      .select({ organizationId: auditLog.organizationId, actorType: auditLog.actorType, after: auditLog.after })
      .from(auditLog)
      .where(eq(auditLog.action, 'auth.password_changed'));
    // Todas as sessões abertas no arquivo até aqui, menos a atual: aceite, CSRF, payload, senha errada e `other`.
    expect(entry).toMatchObject({ organizationId: seeded.organizationId, actorType: 'user', after: { revokedSessions: 5 } });
  });

  it('rota de credencial: 10 por minuto por IP; a 11ª → 429', async () => {
    const b = asBrowser(await login(NEW_PASSWORD));
    const ip = '10.9.9.9';
    for (let i = 0; i < 10; i++) {
      // Senha nova fraca: 400 sem conferir a atual, então não bloqueia a conta.
      expect((await change(b, { currentPassword: NEW_PASSWORD, newPassword: 'curta' }, { ip })).statusCode).toBe(400);
    }
    const blocked = await change(b, { currentPassword: NEW_PASSWORD, newPassword: 'curta' }, { ip });
    expect(blocked.statusCode).toBe(429);
    expect(json<ErrorBody>(blocked).error.code).toBe('RATE_LIMITED');
  });
});
