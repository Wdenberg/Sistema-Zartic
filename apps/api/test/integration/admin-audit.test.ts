import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog } from '../../src/infra/db/schema/index.js';
import { createTestContext, json, ORIGIN, seedOwner, seedServiceAccount, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string; message: string } };
type Entry = {
  id: string;
  actorType: string;
  actorId: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  requestId: string | null;
  createdAt: string;
};
type ListBody = { items: Entry[]; nextCursor: string | null };

const PASSWORD = 'frase longa e memorável';
const viewer = { home: 'view', customers: 'view', records: 'view', reports: 'view', articles: 'view', integrations: 'none', admin: 'none' };

interface Browser {
  jar: CookieJar;
  csrf: string;
  userId: string;
}

describe('GET /api/admin/audit (integração)', () => {
  let ctx: TestContext;
  let owner: Browser;
  let orgA: string;
  let ownerB: Browser;
  let orgB: string;

  async function accept(token: string): Promise<Browser> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const body = json<{ user: { id: string }; csrfToken: string }>(res);
    return { jar: storeCookies({}, res), csrf: body.csrfToken, userId: body.user.id };
  }

  const get = (b: Browser | null, url: string) => ctx.app.inject({ method: 'GET', url, cookies: b?.jar ?? {} });
  const post = (b: Browser, url: string, payload: Record<string, unknown>) =>
    ctx.app.inject({ method: 'POST', url, cookies: b.jar, headers: { origin: ORIGIN, 'x-csrf-token': b.csrf }, payload });

  async function invite(b: Browser, email: string, permissions: Record<string, string> = viewer) {
    const res = await post(b, '/api/admin/users/invitations', { name: `Pessoa ${email.split('@')[0]}`, email, permissions });
    expect(res.statusCode).toBe(201);
    return json<{ user: { id: string }; invitation: { url: string } }>(res);
  }

  async function all(b: Browser, query: string, limit = 2): Promise<{ items: Entry[]; pages: number }> {
    const items: Entry[] = [];
    let cursor: string | null = null;
    let pages = 0;
    do {
      const res = await get(b, `/api/admin/audit?limit=${limit}${query}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      expect(res.statusCode, res.body).toBe(200);
      const body = json<ListBody>(res);
      expect(body.items.length).toBeLessThanOrEqual(limit);
      items.push(...body.items);
      cursor = body.nextCursor;
      pages += 1;
    } while (cursor && pages < 100);
    return { items, pages };
  }

  beforeAll(async () => {
    ctx = await createTestContext();
    const seededA = await seedOwner(ctx);
    orgA = seededA.organizationId;
    owner = await accept(seededA.token);
    // Volume com eventos na mesma transação (mesmo created_at): organization.created + user.invited.
    for (const n of [1, 2, 3, 4]) await invite(owner, `pessoa${n}@empresa.invalid`);
    await post(owner, '/api/admin/service-accounts', { name: 'Robô', scopes: ['recruitment:import'] });

    const seededB = await seedOwner(ctx, 'dona-b-audit@empresa.invalid');
    orgB = seededB.organizationId;
    ownerB = await accept(seededB.token);
    await invite(ownerB, 'so-da-b@empresa.invalid');
  });
  afterAll(async () => ctx.close());

  it('401 sem sessão; 403 sem admin:view; 403 para conta de serviço', async () => {
    const anon = await get(null, '/api/admin/audit');
    expect(anon.statusCode).toBe(401);
    expect(json<ErrorBody>(anon).error.code).toBe('UNAUTHENTICATED');

    const plain = await accept(new URL((await invite(owner, 'sem-admin-audit@empresa.invalid')).invitation.url).hash.replace('#token=', ''));
    const denied = await get(plain, '/api/admin/audit');
    expect(denied.statusCode).toBe(403);
    expect(json<ErrorBody>(denied).error.code).toBe('FORBIDDEN');

    const { key } = await seedServiceAccount(ctx, orgA, ['admin:view']);
    const asService = await ctx.app.inject({ method: 'GET', url: '/api/admin/audit', headers: { authorization: `Bearer ${key}` } });
    expect(asService.statusCode).toBe(403);
  });

  it('pagina por (created_at desc, id desc) sem repetir nem pular registros e só com a organização do principal', async () => {
    // limit=1: toda fronteira de página passa pelo cursor, inclusive entre registros da mesma transação.
    const { items, pages } = await all(owner, '', 1);
    const rowsA = await ctx.db.db.select({ id: auditLog.id }).from(auditLog).where(eq(auditLog.organizationId, orgA));
    expect(pages).toBe(rowsA.length);
    const stamps = items.map((i) => i.createdAt);
    expect(new Set(stamps).size, 'há empates de created_at para o id desempatar').toBeLessThan(stamps.length);
    expect(new Set(items.map((i) => i.id)).size).toBe(items.length);
    expect(items.map((i) => i.id).sort()).toEqual(rowsA.map((r) => r.id).sort());

    for (let i = 1; i < items.length; i++) {
      const prev = items[i - 1] as Entry;
      const cur = items[i] as Entry;
      expect(prev.createdAt >= cur.createdAt, `${prev.createdAt} >= ${cur.createdAt}`).toBe(true);
    }
    const actions = items.map((i) => i.action);
    expect(actions).toEqual(expect.arrayContaining(['organization.created', 'user.invited', 'user.invitation_accepted', 'service_account.created']));
    expect(actions.at(-1)).toMatch(/^(organization\.created|user\.invited)$/); // os dois mais antigos (mesma transação)
  });

  /** Registro `user.invited` de `pessoa1`, criado no `beforeAll` (não depende da ordem dos testes). */
  async function invitedPessoa1(): Promise<Entry> {
    const invited = (await all(owner, '&action=user.invited', 100)).items;
    const entry = invited.find((i) => (i.after as { email?: string } | null)?.email === 'pessoa1@empresa.invalid');
    expect(entry).toBeDefined();
    return entry as Entry;
  }

  it('cursor preserva microssegundos: registros no mesmo milissegundo não são pulados nem repetidos', async () => {
    // O PGlite grava now() com milissegundos; o PostgreSQL real, com microssegundos. Insere direto para cobrir o caso real.
    const seededC = await seedOwner(ctx, 'dona-c-audit@empresa.invalid');
    const ownerC = await accept(seededC.token);
    const stamps = ['2026-12-02T12:00:00.123100Z', '2026-12-02T12:00:00.123456Z', '2026-12-02T12:00:00.123456Z', '2026-12-02T12:00:00.123456Z', '2026-12-02T12:00:00.123900Z'];
    const ids = stamps.map((_, i) => `00000000-0000-4000-8000-${String(i + 1).padStart(12, '0')}`);
    for (const [i, at] of stamps.entries()) {
      await ctx.db.client.query(
        `insert into audit_log (id, organization_id, actor_type, action, entity_type, entity_id, created_at) values ($1, $2, 'system', 'test.created', 'test', $3, $4::timestamptz)`,
        [ids[i], seededC.organizationId, String(i), at],
      );
    }
    const { items } = await all(ownerC, '&action=test.created', 1);
    // created_at desc, id desc: .123900 → .123456 (ids 4, 3, 2) → .123100
    expect(items.map((i) => i.id)).toEqual([ids[4], ids[3], ids[2], ids[1], ids[0]]);
    expect(new Set(items.map((i) => i.createdAt))).toEqual(new Set(['2026-12-02T12:00:00.123Z']));
  });

  it('isolamento: a organização B só vê os próprios registros', async () => {
    const { items } = await all(ownerB, '', 100);
    const rowsB = await ctx.db.db.select({ id: auditLog.id }).from(auditLog).where(eq(auditLog.organizationId, orgB));
    expect(items.map((i) => i.id).sort()).toEqual(rowsB.map((r) => r.id).sort());
    expect(JSON.stringify(items)).not.toContain('pessoa1@empresa.invalid');
    // Filtrar pelo id de uma entidade da A não vaza nada para a B.
    const userA = await invitedPessoa1();
    const leak = json<ListBody>(await get(ownerB, `/api/admin/audit?entityType=user&entityId=${userA.entityId ?? 'x'}`));
    expect(leak.items).toEqual([]);
  });

  it('filtra por action, entityType + entityId, actorId e período', async () => {
    const invited = (await all(owner, '&action=user.invited', 100)).items;
    const invitedInDb = await ctx.db.db.select({ id: auditLog.id, org: auditLog.organizationId }).from(auditLog).where(eq(auditLog.action, 'user.invited'));
    expect(invited.map((i) => i.id).sort()).toEqual(invitedInDb.filter((r) => r.org === orgA).map((r) => r.id).sort());
    expect(invited.length).toBeGreaterThanOrEqual(5); // proprietário + 4 convites do beforeAll

    const target = await invitedPessoa1();
    const byEntity = (await all(owner, `&entityType=user&entityId=${target.entityId}`, 100)).items;
    expect(byEntity.map((i) => i.action)).toEqual(['user.invited']);

    const byActor = (await all(owner, `&actorId=${owner.userId}`, 100)).items;
    expect(byActor.length).toBeGreaterThan(0);
    expect(byActor.every((i) => i.actorId === owner.userId)).toBe(true);

    const everything = (await all(owner, '', 100)).items;
    const newest = everything[0] as Entry;
    const oldest = everything.at(-1) as Entry;
    // `to` é exclusivo: o registro mais antigo some quando to = created_at dele.
    const beforeOldest = (await all(owner, `&to=${encodeURIComponent(oldest.createdAt)}`, 100)).items;
    expect(beforeOldest.map((i) => i.id)).not.toContain(oldest.id);
    // `from` é inclusivo (com precisão de milissegundos).
    const fromNewest = (await all(owner, `&from=${encodeURIComponent(newest.createdAt)}`, 100)).items;
    expect(fromNewest.map((i) => i.id)).toContain(newest.id);
    const future = (await all(owner, '&from=2999-01-01T00:00:00Z', 100)).items;
    expect(future).toEqual([]);
  });

  it('não expõe segredos: tokens de convite e chaves ficam fora da trilha', async () => {
    const { items } = await all(owner, '', 100);
    const dump = JSON.stringify(items);
    expect(dump).not.toMatch(/#token=|zsk_|password|keyHash|tokenHash/i);
    expect(items.every((i) => typeof i.requestId === 'string' || i.requestId === null)).toBe(true);
  });

  it('400 para limit fora de 1–100, cursor adulterado, período invertido e filtros inválidos', async () => {
    for (const q of [
      'limit=0',
      'limit=101',
      'cursor=xyz',
      `cursor=${Buffer.from(JSON.stringify(['2026-12-02T12:00:00.000Z', owner.userId])).toString('base64url')}`,
      'actorId=nao-uuid',
      'from=ontem',
      'from=2026-12-02T00:00:00Z&to=2026-12-01T00:00:00Z',
      'from=2026-12-02T00:00:00Z&to=2026-12-02T00:00:00Z',
      `action=${'a'.repeat(81)}`,
    ]) {
      const res = await get(owner, `/api/admin/audit?${q}`);
      expect(res.statusCode, q).toBe(400);
      expect(json<ErrorBody>(res).error.code).toBe('VALIDATION_ERROR');
    }
  });

  it('OpenAPI documenta a rota com escopo', async () => {
    const doc = json<{ paths: Record<string, Record<string, { description?: string; parameters?: { name: string }[] }>> }>(await ctx.app.inject({ method: 'GET', url: '/docs/json' }));
    const op = doc.paths['/api/admin/audit']?.get;
    expect(op?.description).toContain('`admin:view`');
    expect(op?.parameters?.map((p) => p.name)).toEqual(expect.arrayContaining(['action', 'entityType', 'entityId', 'actorId', 'from', 'to', 'limit', 'cursor']));
  });
});
