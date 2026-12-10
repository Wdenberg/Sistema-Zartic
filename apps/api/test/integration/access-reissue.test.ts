import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, refreshTokens, users } from '../../src/infra/db/schema/index.js';
import type { AppError } from '../../src/shared/errors.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string } };

const FIRST_PASSWORD = 'frase longa e memorável';
const NEW_PASSWORD = 'outra frase bem comprida';
const CLI = { kind: 'system', name: 'cli:user:reinvite' } as const;
const viewer = { home: 'view', customers: 'view', records: 'view', reports: 'view', articles: 'view', integrations: 'none', admin: 'none' };

interface Browser {
  jar: CookieJar;
  csrf: string;
}

/** RF-15 / ADR-016: reemissão do link de acesso pelo CLI `user:reinvite` (mesmo caso de uso, banco real). */
describe('reemissão do link de acesso pelo operador (integração)', () => {
  let ctx: TestContext;
  let seeded: Awaited<ReturnType<typeof seedOwner>>;

  // Cada chamada a /api/auth vem de um IP próprio: o rate limit de 10/min por IP não interfere.
  let ipSeq = 0;
  const nextIp = () => `10.2.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;
  const tokenOf = (url: string) => url.split('#token=')[1] ?? '';

  const acceptRaw = (token: string, password: string) =>
    ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { token, password } });
  const loginRaw = (email: string, password: string) =>
    ctx.app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { email, password } });
  const asBrowser = (res: Awaited<ReturnType<typeof loginRaw>>): Browser => {
    expect(res.statusCode).toBe(200);
    return { jar: storeCookies({}, res), csrf: json<{ csrfToken: string }>(res).csrfToken };
  };
  const me = (b: Browser) => ctx.app.inject({ method: 'GET', url: '/api/auth/me', cookies: b.jar });
  const refresh = (b: Browser) =>
    ctx.app.inject({ method: 'POST', url: '/api/auth/refresh', remoteAddress: nextIp(), cookies: b.jar, headers: { origin: ORIGIN, 'x-csrf-token': b.csrf } });
  const reissue = (email: string) => seeded.service.reissueAccess({ email }, CLI);

  beforeAll(async () => {
    ctx = await createTestContext();
    seeded = await seedOwner(ctx, 'dona-reemissao@empresa.invalid');
  });
  afterAll(async () => ctx.close());

  it('proprietário com o convite inicial vencido recebe um link novo; o antigo deixa de valer', async () => {
    ctx.clock.advanceSeconds(72 * 3600 + 1);
    expect((await acceptRaw(seeded.token, FIRST_PASSWORD)).statusCode).toBe(400);

    const reissued = await reissue(seeded.email);
    expect(reissued).toMatchObject({ userId: seeded.userId, role: 'owner', status: 'invited', revokedInvitations: 1 });

    expect((await acceptRaw(seeded.token, FIRST_PASSWORD)).statusCode).toBe(400);
    asBrowser(await acceptRaw(tokenOf(reissued.invitationUrl), FIRST_PASSWORD));

    const [entry] = await ctx.db.db
      .select({ actorType: auditLog.actorType, actorName: auditLog.actorName, organizationId: auditLog.organizationId, after: auditLog.after })
      .from(auditLog)
      .where(and(eq(auditLog.action, 'user.invitation_resent'), eq(auditLog.entityId, seeded.userId)));
    expect(entry).toMatchObject({ actorType: 'system', actorName: 'cli:user:reinvite', organizationId: seeded.organizationId, after: { status: 'invited', revokedInvitations: 1 } });
    expect(JSON.stringify(entry)).not.toContain(tokenOf(reissued.invitationUrl));
  });

  it('proprietário ativo que esqueceu a senha: o link troca a senha e encerra todas as sessões', async () => {
    const tab1 = asBrowser(await loginRaw(seeded.email, FIRST_PASSWORD));
    const tab2 = asBrowser(await loginRaw(seeded.email, FIRST_PASSWORD));
    const reissued = await reissue(seeded.email);
    expect(reissued.status).toBe('active');

    // Até o link ser usado, nada muda: senha e sessões continuam valendo.
    expect((await me(tab1)).statusCode).toBe(200);
    asBrowser(await loginRaw(seeded.email, FIRST_PASSWORD));

    const fresh = asBrowser(await acceptRaw(tokenOf(reissued.invitationUrl), NEW_PASSWORD));
    expect((await me(fresh)).statusCode).toBe(200);

    for (const old of [tab1, tab2]) {
      const meRes = await me(old);
      expect(meRes.statusCode).toBe(401);
      expect(json<ErrorBody>(meRes).error.code).toBe('SESSION_REVOKED');
      expect((await refresh(old)).statusCode).toBe(401);
    }
    expect((await loginRaw(seeded.email, FIRST_PASSWORD)).statusCode).toBe(401);
    asBrowser(await loginRaw(seeded.email, NEW_PASSWORD));

    const revoked = await ctx.db.db
      .select({ reason: refreshTokens.revokedReason })
      .from(refreshTokens)
      .where(and(eq(refreshTokens.userId, seeded.userId), eq(refreshTokens.revokedReason, 'password_changed')));
    // A sessão do aceite do cenário anterior, tab1, tab2 e o login de conferência antes do aceite.
    expect(revoked).toHaveLength(4);
    const [reset] = await ctx.db.db.select({ after: auditLog.after }).from(auditLog).where(eq(auditLog.action, 'user.password_reset'));
    expect(reset?.after).toEqual({ revokedSessions: 4 });
    expect((await acceptRaw(tokenOf(reissued.invitationUrl), NEW_PASSWORD)).statusCode).toBe(400);
  });

  describe('membro', () => {
    let owner: Browser;
    let memberId: string;
    const MEMBER = 'membro-reemissao@empresa.invalid';
    const patch = (body: Record<string, unknown>) =>
      ctx.app.inject({ method: 'PATCH', url: `/api/admin/users/${memberId}`, cookies: owner.jar, headers: { origin: ORIGIN, 'x-csrf-token': owner.csrf }, payload: body });
    const revisionOf = async () => (await ctx.db.db.select({ revision: users.revision }).from(users).where(eq(users.id, memberId)))[0]?.revision;

    beforeAll(async () => {
      owner = asBrowser(await loginRaw(seeded.email, NEW_PASSWORD));
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/admin/users/invitations',
        cookies: owner.jar,
        headers: { origin: ORIGIN, 'x-csrf-token': owner.csrf },
        payload: { name: 'Membro', email: MEMBER, permissions: viewer },
      });
      expect(res.statusCode).toBe(201);
      const body = json<{ user: { id: string }; invitation: { url: string } }>(res);
      memberId = body.user.id;
      asBrowser(await acceptRaw(tokenOf(body.invitation.url), FIRST_PASSWORD));
    });

    it('link de redefinição pendente morre na suspensão e não volta na reativação', async () => {
      const reissued = await reissue(MEMBER);
      expect((await patch({ revision: await revisionOf(), status: 'suspended' })).statusCode).toBe(200);
      expect((await patch({ revision: await revisionOf(), status: 'active' })).statusCode).toBe(200);

      const res = await acceptRaw(tokenOf(reissued.invitationUrl), NEW_PASSWORD);
      expect(res.statusCode).toBe(400);
      expect(json<ErrorBody>(res).error.code).toBe('VALIDATION_ERROR');
      asBrowser(await loginRaw(MEMBER, FIRST_PASSWORD));
    });

    it('usuário suspenso → 422 no CLI, sem link novo', async () => {
      expect((await patch({ revision: await revisionOf(), status: 'suspended' })).statusCode).toBe(200);
      const err = (await reissue(MEMBER).catch((e: unknown) => e)) as AppError;
      expect(err.code).toBe('UNPROCESSABLE');
    });

    it('e-mail inexistente → 404', async () => {
      const err = (await reissue('ninguem@empresa.invalid').catch((e: unknown) => e)) as AppError;
      expect(err.code).toBe('NOT_FOUND');
    });
  });
});
