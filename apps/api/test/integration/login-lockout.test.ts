import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, users } from '../../src/infra/db/schema/index.js';
import { createTestContext, json, ORIGIN, seedOwner, type TestContext } from './helpers.js';

const PASSWORD = 'frase longa e memorável';

describe('bloqueio por falhas de login sob concorrência (RNF-04)', () => {
  let ctx: TestContext;
  let owner: Awaited<ReturnType<typeof seedOwner>>;

  // Cada tentativa vem de um IP diferente: o rate limit por IP (10/min em /api/auth) não mascara o bloqueio da conta.
  const login = (password: string, i: number) =>
    ctx.app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: `10.0.0.${i + 1}`, headers: { origin: ORIGIN }, payload: { email: owner.email, password } });

  beforeAll(async () => {
    ctx = await createTestContext();
    owner = await seedOwner(ctx);
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', headers: { origin: ORIGIN }, payload: { token: owner.token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
  });
  afterAll(async () => ctx.close());

  it('10 senhas erradas simultâneas: só 5 são conferidas, a conta bloqueia e as demais recebem 429', async () => {
    const results = await Promise.all(Array.from({ length: 10 }, (_, i) => login(`senha-errada-${i}-xyz`, i)));
    const statuses = results.map((r) => r.statusCode).sort();
    expect(statuses).toEqual([401, 401, 401, 401, 401, 429, 429, 429, 429, 429]);
    for (const r of results.filter((x) => x.statusCode === 429)) expect(json<{ error: { code: string } }>(r).error.code).toBe('RATE_LIMITED');

    const [row] = await ctx.db.db.select({ count: users.failedLoginCount, lockedUntil: users.lockedUntil }).from(users).where(eq(users.id, owner.userId));
    expect(row?.count).toBe(5);
    expect(row?.lockedUntil?.getTime()).toBe(ctx.clock().getTime() + 15 * 60_000);

    const actions = (await ctx.db.db.select({ action: auditLog.action }).from(auditLog).where(eq(auditLog.entityId, owner.userId))).map((a) => a.action);
    expect(actions.filter((a) => a === 'auth.login_failed')).toHaveLength(4);
    expect(actions.filter((a) => a === 'auth.account_locked')).toHaveLength(1);

    // Bloqueada: nem a senha certa entra até o fim do prazo.
    expect((await login(PASSWORD, 20)).statusCode).toBe(429);
    ctx.clock.advanceSeconds(15 * 60 + 1);
    expect((await login(PASSWORD, 21)).statusCode).toBe(200);
    const [after] = await ctx.db.db.select({ count: users.failedLoginCount, lockedUntil: users.lockedUntil }).from(users).where(eq(users.id, owner.userId));
    expect(after).toEqual({ count: 0, lockedUntil: null });
  });
});
