import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, userInvitations, users } from '../../src/infra/db/schema/index.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string; message: string; details: { fields?: { field: string; message: string }[] } | null } };
type UserBody = { id: string; name: string; email: string; role: string; status: string; permissions: Record<string, string>; revision: number };
type InviteBody = { user: UserBody; invitation: { url: string; expiresAt: string } };

const PASSWORD = 'frase longa e memorável';
const viewer = { home: 'view', customers: 'view', records: 'view', reports: 'view', articles: 'view', integrations: 'none', admin: 'none' };
const adminViewer = { ...viewer, admin: 'view' };

interface Browser {
  jar: CookieJar;
  csrf: string;
  userId: string;
}

describe('administração de usuários e convites (integração)', () => {
  let ctx: TestContext;
  let owner: Browser;

  const tokenOf = (url: string) => url.split('#token=')[1] ?? '';

  // Cada aceite vem de um IP próprio: o rate limit de /api/auth (10/min por IP) não interfere nos cenários.
  let ipSeq = 0;
  const nextIp = () => `10.1.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

  async function accept(token: string): Promise<Browser> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const body = json<{ user: { id: string }; csrfToken: string }>(res);
    return { jar: storeCookies({}, res), csrf: body.csrfToken, userId: body.user.id };
  }

  const send = (b: Browser | null, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: unknown) =>
    ctx.app.inject({
      method,
      url,
      cookies: b?.jar ?? {},
      headers: method === 'GET' ? {} : { origin: ORIGIN, ...(b ? { 'x-csrf-token': b.csrf } : {}) },
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });

  async function invite(b: Browser, email: string, permissions: Record<string, string> = viewer) {
    const res = await send(b, 'POST', '/api/admin/users/invitations', { name: `Pessoa ${email.split('@')[0]}`, email, permissions });
    expect(res.statusCode).toBe(201);
    return json<InviteBody>(res);
  }

  beforeAll(async () => {
    ctx = await createTestContext();
    const seeded = await seedOwner(ctx);
    owner = await accept(seeded.token);
  });
  afterAll(async () => ctx.close());

  describe('autenticação e autorização', () => {
    it('401 sem sessão', async () => {
      for (const [method, url] of [
        ['GET', '/api/admin/users'],
        ['POST', '/api/admin/users/invitations'],
        ['PATCH', '/api/admin/users/00000000-0000-4000-8000-000000000001'],
      ] as const) {
        const res = await send(null, method, url, method === 'GET' ? undefined : {});
        expect(res.statusCode, `${method} ${url}`).toBe(401);
        expect(json<ErrorBody>(res).error.code).toBe('UNAUTHENTICATED');
      }
    });

    it('403 sem admin:edit (usuário só com admin:view consegue listar, mas não convidar nem editar)', async () => {
      const created = await invite(owner, 'leitor@empresa.invalid', adminViewer);
      const reader = await accept(tokenOf(created.invitation.url));

      expect((await send(reader, 'GET', '/api/admin/users')).statusCode).toBe(200);
      const inv = await send(reader, 'POST', '/api/admin/users/invitations', { name: 'X', email: 'x@empresa.invalid', permissions: viewer });
      expect(inv.statusCode).toBe(403);
      expect(json<ErrorBody>(inv).error.code).toBe('FORBIDDEN');
      expect((await send(reader, 'PATCH', `/api/admin/users/${owner.userId}`, { revision: 1, name: 'X' })).statusCode).toBe(403);
      expect((await send(reader, 'POST', `/api/admin/users/${created.user.id}/invitations`)).statusCode).toBe(403);
    });

    it('403 sem admin:view para listar', async () => {
      const created = await invite(owner, 'semadmin@empresa.invalid');
      const plain = await accept(tokenOf(created.invitation.url));
      expect((await send(plain, 'GET', '/api/admin/users')).statusCode).toBe(403);
    });
  });

  describe('POST /api/admin/users/invitations', () => {
    it('201: cria invited, devolve o link e grava só o hash do token + auditoria na mesma transação', async () => {
      const out = await invite(owner, '  Nova.Pessoa@Empresa.INVALID ');
      expect(out.user).toMatchObject({ email: 'nova.pessoa@empresa.invalid', status: 'invited', role: 'member', revision: 1 });
      expect(out.user.permissions).toMatchObject({ recruitment: 'none', processes: 'none', peopleProcesses: 'none', reports: 'view' });
      expect(out.invitation.url.startsWith(`${ORIGIN}/convite#token=`)).toBe(true);

      const token = tokenOf(out.invitation.url);
      const invs = await ctx.db.db.select().from(userInvitations).where(eq(userInvitations.userId, out.user.id));
      expect(invs).toHaveLength(1);
      expect(invs[0]?.tokenHash).not.toBe(token);
      expect(invs[0]?.createdBy).toBe(owner.userId);

      const audit = await ctx.db.db.select().from(auditLog).where(eq(auditLog.entityId, out.user.id));
      expect(audit.map((a) => a.action)).toEqual(['user.invited']);
      expect(audit[0]).toMatchObject({ actorType: 'user', actorId: owner.userId });
      expect(JSON.stringify(audit)).not.toContain(token);
    });

    it('400 com payload inválido (campo faltando, módulo desconhecido, edit em módulo somente leitura, campo extra)', async () => {
      const cases = [
        { name: 'X', email: 'x@empresa.invalid' },
        { name: 'X', email: 'nao-email', permissions: viewer },
        { name: 'X', email: 'x@empresa.invalid', permissions: { ...viewer, financeiro: 'edit' } },
        { name: 'X', email: 'x@empresa.invalid', permissions: { ...viewer, articles: 'edit' } },
        { name: 'X', email: 'x@empresa.invalid', permissions: viewer, role: 'owner' },
        { name: '', email: 'x@empresa.invalid', permissions: viewer },
      ];
      for (const payload of cases) {
        const res = await send(owner, 'POST', '/api/admin/users/invitations', payload);
        expect(res.statusCode, JSON.stringify(payload)).toBe(400);
        expect(json<ErrorBody>(res).error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('409 para e-mail duplicado e para o e-mail do proprietário', async () => {
      await invite(owner, 'duplicado@empresa.invalid');
      const dup = await send(owner, 'POST', '/api/admin/users/invitations', { name: 'X', email: 'DUPLICADO@empresa.invalid', permissions: viewer });
      expect(dup.statusCode).toBe(409);
      expect(json<ErrorBody>(dup).error).toMatchObject({ code: 'CONFLICT', message: 'Este e-mail já está cadastrado. Edite o usuário existente.' });

      const own = await send(owner, 'POST', '/api/admin/users/invitations', { name: 'X', email: 'dona@empresa.invalid', permissions: viewer });
      expect(own.statusCode).toBe(409);
      expect(json<ErrorBody>(own).error.message).toBe('Este e-mail é do proprietário da conta e não pode ser convidado.');
    });
  });

  describe('POST /api/admin/users/{id}/invitations', () => {
    it('201: revoga o link anterior (que deixa de funcionar) e o novo ativa a conta', async () => {
      const first = await invite(owner, 'reenvio@empresa.invalid');
      const res = await send(owner, 'POST', `/api/admin/users/${first.user.id}/invitations`);
      expect(res.statusCode).toBe(201);
      const { invitation } = json<{ invitation: { url: string } }>(res);

      const old = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', headers: { origin: ORIGIN }, payload: { token: tokenOf(first.invitation.url), password: PASSWORD } });
      expect(old.statusCode).toBe(400);
      await accept(tokenOf(invitation.url));

      const again = await send(owner, 'POST', `/api/admin/users/${first.user.id}/invitations`);
      expect(again.statusCode).toBe(422);
      expect(json<ErrorBody>(again).error.code).toBe('UNPROCESSABLE');

      const actions = (await ctx.db.db.select().from(auditLog).where(eq(auditLog.entityId, first.user.id))).map((a) => a.action);
      expect(actions).toEqual(expect.arrayContaining(['user.invited', 'user.invitation_resent', 'user.invitation_accepted']));
    });

    it('404 para id inexistente e 400 para id inválido', async () => {
      expect((await send(owner, 'POST', '/api/admin/users/00000000-0000-4000-8000-0000000000ff/invitations')).statusCode).toBe(404);
      expect((await send(owner, 'POST', '/api/admin/users/nao-uuid/invitations')).statusCode).toBe(400);
    });
  });

  describe('DELETE /api/admin/users/{id} (RF-09: cancelar convite)', () => {
    it('204: remove o convidado e os convites; o link para de funcionar e o e-mail pode ser convidado de novo', async () => {
      const created = await invite(owner, 'cancelar@empresa.invalid');
      const res = await send(owner, 'DELETE', `/api/admin/users/${created.user.id}`);
      expect(res.statusCode).toBe(204);
      expect(res.body).toBe('');

      expect(await ctx.db.db.select().from(users).where(eq(users.id, created.user.id))).toEqual([]);
      expect(await ctx.db.db.select().from(userInvitations).where(eq(userInvitations.userId, created.user.id))).toEqual([]);
      const stale = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/invitations/accept',
        remoteAddress: nextIp(),
        headers: { origin: ORIGIN },
        payload: { token: tokenOf(created.invitation.url), password: PASSWORD },
      });
      expect(stale.statusCode).toBe(400);

      const audit = await ctx.db.db.select().from(auditLog).where(eq(auditLog.entityId, created.user.id));
      expect(audit.map((a) => a.action)).toEqual(expect.arrayContaining(['user.invited', 'user.invitation_cancelled']));
      expect(audit.find((a) => a.action === 'user.invitation_cancelled')).toMatchObject({ actorId: owner.userId, after: { removed: true, pendingInvitations: 1 } });
      expect(JSON.stringify(audit)).not.toContain(tokenOf(created.invitation.url));

      await invite(owner, 'cancelar@empresa.invalid');
    });

    it('422 para quem já entrou; 403 para o proprietário; 404 para inexistente; 400 para id inválido', async () => {
      const created = await invite(owner, 'ja-entrou@empresa.invalid');
      const member = await accept(tokenOf(created.invitation.url));
      const res = await send(owner, 'DELETE', `/api/admin/users/${member.userId}`);
      expect(res.statusCode).toBe(422);
      expect(json<ErrorBody>(res).error.code).toBe('UNPROCESSABLE');
      expect((await send(owner, 'DELETE', `/api/admin/users/${owner.userId}`)).statusCode).toBe(403);
      expect((await send(owner, 'DELETE', '/api/admin/users/00000000-0000-4000-8000-0000000000ff')).statusCode).toBe(404);
      expect((await send(owner, 'DELETE', '/api/admin/users/nao-uuid')).statusCode).toBe(400);
    });

    it('401 sem sessão; 403 sem admin:edit; 404 para convidado de outra organização', async () => {
      const created = await invite(owner, 'protegido@empresa.invalid');
      expect((await send(null, 'DELETE', `/api/admin/users/${created.user.id}`)).statusCode).toBe(401);

      const reader = await accept(tokenOf((await invite(owner, 'leitor-del@empresa.invalid', adminViewer)).invitation.url));
      expect((await send(reader, 'DELETE', `/api/admin/users/${created.user.id}`)).statusCode).toBe(403);

      const ownerB = await accept((await seedOwner(ctx, 'dona-b-del@empresa.invalid')).token);
      expect((await send(ownerB, 'DELETE', `/api/admin/users/${created.user.id}`)).statusCode).toBe(404);
      expect(await ctx.db.db.select({ id: users.id }).from(users).where(eq(users.id, created.user.id))).toHaveLength(1);
    });

    it('Content-Type JSON com corpo vazio → 400 VALIDATION_ERROR no envelope, em PT-BR (o front não deve enviar)', async () => {
      const created = await invite(owner, 'corpo-vazio@empresa.invalid');
      for (const [method, url] of [
        ['DELETE', `/api/admin/users/${created.user.id}`],
        ['POST', `/api/admin/users/${created.user.id}/invitations`],
      ] as const) {
        const res = await ctx.app.inject({ method, url, cookies: owner.jar, headers: { origin: ORIGIN, 'x-csrf-token': owner.csrf, 'content-type': 'application/json' }, payload: '' });
        expect(res.statusCode, `${method} ${url}`).toBe(400);
        expect(json<ErrorBody & { error: { details: { reason: string } } }>(res).error).toMatchObject({
          code: 'VALIDATION_ERROR',
          message: 'O corpo da requisição está vazio. Envie um JSON válido ou não envie o cabeçalho Content-Type.',
          details: { reason: 'empty_json_body' },
        });
      }
      expect(await ctx.db.db.select({ id: users.id }).from(users).where(eq(users.id, created.user.id))).toHaveLength(1);
    });
  });

  describe('PATCH /api/admin/users/{id}', () => {
    it('200: altera permissões, incrementa revisão e permission_version', async () => {
      const created = await invite(owner, 'editar@empresa.invalid');
      const res = await send(owner, 'PATCH', `/api/admin/users/${created.user.id}`, { revision: 1, permissions: { ...viewer, reports: 'edit' } });
      expect(res.statusCode).toBe(200);
      expect(json<UserBody>(res)).toMatchObject({ revision: 2, permissions: { reports: 'edit' } });
      const [row] = await ctx.db.db.select({ pv: users.permissionVersion }).from(users).where(eq(users.id, created.user.id));
      expect(row?.pv).toBe(2);
    });

    it('400: e-mail é imutável (RN-01), corpo vazio e status inválido', async () => {
      const created = await invite(owner, 'imutavel@empresa.invalid');
      const email = await send(owner, 'PATCH', `/api/admin/users/${created.user.id}`, { revision: 1, email: 'outro@empresa.invalid' });
      expect(email.statusCode).toBe(400);
      expect(json<ErrorBody>(email).error.details?.fields).toEqual([
        { field: 'body.email', message: 'O e-mail não pode ser alterado. Para trocar, suspenda o usuário e convide outro com o e-mail novo.' },
      ]);
      expect((await send(owner, 'PATCH', `/api/admin/users/${created.user.id}`, { revision: 1 })).statusCode).toBe(400);
      expect((await send(owner, 'PATCH', `/api/admin/users/${created.user.id}`, { revision: 1, status: 'invited' })).statusCode).toBe(400);
    });

    it('409 REVISION_CONFLICT com revisão desatualizada', async () => {
      const created = await invite(owner, 'revisao@empresa.invalid');
      expect((await send(owner, 'PATCH', `/api/admin/users/${created.user.id}`, { revision: 1, name: 'Primeira' })).statusCode).toBe(200);
      const stale = await send(owner, 'PATCH', `/api/admin/users/${created.user.id}`, { revision: 1, name: 'Segunda' });
      expect(stale.statusCode).toBe(409);
      expect(json<ErrorBody>(stale).error.code).toBe('REVISION_CONFLICT');
    });

    it('403: proprietário não é editável e ninguém altera o próprio acesso', async () => {
      const ownerEdit = await send(owner, 'PATCH', `/api/admin/users/${owner.userId}`, { revision: 2, status: 'suspended' });
      expect(ownerEdit.statusCode).toBe(403);

      const created = await invite(owner, 'admin2@empresa.invalid', { ...viewer, admin: 'edit' });
      const admin2 = await accept(tokenOf(created.invitation.url));
      const [me] = await ctx.db.db.select({ revision: users.revision }).from(users).where(eq(users.id, admin2.userId));
      const self = await send(admin2, 'PATCH', `/api/admin/users/${admin2.userId}`, { revision: me?.revision ?? 0, permissions: { ...viewer, admin: 'edit', reports: 'edit' } });
      expect(self.statusCode).toBe(403);
      expect(json<ErrorBody>(self).error.message).toBe('Você não pode alterar o seu próprio acesso. Peça a outro administrador.');
    });

    it('suspender derruba o acesso do usuário na requisição seguinte, inclusive o refresh; reativar exige novo login', async () => {
      const created = await invite(owner, 'suspensa@empresa.invalid');
      const member = await accept(tokenOf(created.invitation.url));
      expect((await send(member, 'GET', '/api/auth/me')).statusCode).toBe(200);

      const [row] = await ctx.db.db.select({ revision: users.revision }).from(users).where(eq(users.id, member.userId));
      const suspend = await send(owner, 'PATCH', `/api/admin/users/${member.userId}`, { revision: row?.revision ?? 0, status: 'suspended' });
      expect(suspend.statusCode).toBe(200);
      expect(json<UserBody>(suspend).status).toBe('suspended');

      const me = await send(member, 'GET', '/api/auth/me');
      expect(me.statusCode).toBe(401);
      expect(json<ErrorBody>(me).error.code).toBe('SESSION_REVOKED');
      const refresh = await send(member, 'POST', '/api/auth/refresh');
      expect(refresh.statusCode).toBe(401);
      const login = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN }, payload: { email: 'suspensa@empresa.invalid', password: PASSWORD } });
      expect(login.statusCode).toBe(403);

      const audit = await ctx.db.db.select().from(auditLog).where(eq(auditLog.entityId, member.userId));
      expect(audit.find((a) => a.action === 'user.suspended')).toMatchObject({ before: { status: 'active' }, after: { status: 'suspended' } });

      const reactivate = await send(owner, 'PATCH', `/api/admin/users/${member.userId}`, { revision: json<UserBody>(suspend).revision, status: 'active' });
      expect(reactivate.statusCode).toBe(200);
      expect((await send(member, 'GET', '/api/auth/me')).statusCode).toBe(401);
      const relogin = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN }, payload: { email: 'suspensa@empresa.invalid', password: PASSWORD } });
      expect(relogin.statusCode).toBe(200);
    });

    it('mudança de permissão força o access token antigo a renovar (TOKEN_EXPIRED)', async () => {
      const created = await invite(owner, 'renovar@empresa.invalid');
      const member = await accept(tokenOf(created.invitation.url));
      const [row] = await ctx.db.db.select({ revision: users.revision }).from(users).where(eq(users.id, member.userId));
      await send(owner, 'PATCH', `/api/admin/users/${member.userId}`, { revision: row?.revision ?? 0, permissions: { ...viewer, admin: 'view' } });

      const me = await send(member, 'GET', '/api/auth/me');
      expect(me.statusCode).toBe(401);
      expect(json<ErrorBody>(me).error.code).toBe('TOKEN_EXPIRED');
      const refresh = await send(member, 'POST', '/api/auth/refresh');
      expect(refresh.statusCode).toBe(200);
      storeCookies(member.jar, refresh);
      member.csrf = json<{ csrfToken: string }>(refresh).csrfToken;
      expect((await send(member, 'GET', '/api/admin/users')).statusCode).toBe(200);
    });
  });

  describe('GET /api/admin/users', () => {
    it('pagina com cursor e filtra por status', async () => {
      const names: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const res = await send(owner, 'GET', `/api/admin/users?limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
        expect(res.statusCode).toBe(200);
        const body = json<{ items: UserBody[]; nextCursor: string | null }>(res);
        expect(body.items.length).toBeLessThanOrEqual(2);
        names.push(...body.items.map((u) => `${u.name}|${u.id}`));
        cursor = body.nextCursor;
        pages += 1;
      } while (cursor && pages < 50);

      const [me] = await ctx.db.db.select({ org: users.organizationId }).from(users).where(eq(users.id, owner.userId));
      const total = await ctx.db.db.select({ id: users.id }).from(users).where(eq(users.organizationId, me?.org ?? ''));
      expect(new Set(names).size).toBe(total.length);
      // Compara a tupla (nome, id) — não a string "nome|id", em que um nome prefixo de outro inverteria a ordem.
      const key = (s: string) => [s.slice(0, s.lastIndexOf('|')), s.slice(s.lastIndexOf('|') + 1)] as const;
      const cmp = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
      expect(names).toEqual([...names].sort((a, b) => cmp(key(a)[0], key(b)[0]) || cmp(key(a)[1], key(b)[1])));

      const invited = json<{ items: UserBody[] }>(await send(owner, 'GET', '/api/admin/users?status=invited&limit=100'));
      expect(invited.items.length).toBeGreaterThan(0);
      expect(invited.items.every((u) => u.status === 'invited')).toBe(true);
      const body = JSON.stringify(invited);
      expect(body).not.toMatch(/password|hash|failedLogin|lockedUntil|permissionVersion/i);
    });

    it('400 para limit fora de 1–100 e cursor adulterado', async () => {
      expect((await send(owner, 'GET', '/api/admin/users?limit=0')).statusCode).toBe(400);
      expect((await send(owner, 'GET', '/api/admin/users?limit=101')).statusCode).toBe(400);
      expect((await send(owner, 'GET', '/api/admin/users?cursor=xyz')).statusCode).toBe(400);
      expect((await send(owner, 'GET', '/api/admin/users?status=removido')).statusCode).toBe(400);
    });
  });

  describe('isolamento entre organizações', () => {
    it('administrador da organização B não vê nem altera usuários da A', async () => {
      const seededB = await seedOwner(ctx, 'dona-b@empresa.invalid');
      const ownerB = await accept(seededB.token);
      const userA = await invite(owner, 'so-da-a@empresa.invalid');

      const list = json<{ items: UserBody[] }>(await send(ownerB, 'GET', '/api/admin/users?limit=100'));
      expect(list.items.map((u) => u.email)).toEqual(['dona-b@empresa.invalid']);

      const patch = await send(ownerB, 'PATCH', `/api/admin/users/${userA.user.id}`, { revision: 1, status: 'suspended' });
      expect(patch.statusCode).toBe(404);
      expect((await send(ownerB, 'POST', `/api/admin/users/${userA.user.id}/invitations`)).statusCode).toBe(404);
      const [row] = await ctx.db.db.select({ status: users.status, revision: users.revision }).from(users).where(eq(users.id, userA.user.id));
      expect(row).toEqual({ status: 'invited', revision: 1 });

      const inB = await invite(ownerB, 'da-b@empresa.invalid');
      const [created] = await ctx.db.db.select({ org: users.organizationId }).from(users).where(eq(users.id, inB.user.id));
      expect(created?.org).toBe(seededB.organizationId);
      const auditB = await ctx.db.db.select().from(auditLog).where(eq(auditLog.entityId, inB.user.id));
      expect(auditB[0]?.organizationId).toBe(seededB.organizationId);
    });
  });

  it('OpenAPI documenta as rotas de administração com escopos', async () => {
    const doc = json<{ paths: Record<string, Record<string, { description?: string; security?: unknown[] }>> }>(await ctx.app.inject({ method: 'GET', url: '/docs/json' }));
    expect(Object.keys(doc.paths)).toEqual(expect.arrayContaining(['/api/admin/users', '/api/admin/users/invitations', '/api/admin/users/{id}/invitations', '/api/admin/users/{id}']));
    expect(doc.paths['/api/admin/users/{id}']?.patch?.description).toContain('`admin:edit`');
    expect(doc.paths['/api/admin/users/{id}']?.delete?.description).toContain('`admin:edit`');
    expect(doc.paths['/api/admin/users']?.get?.security).toEqual([{ cookieAuth: [] }]);
  });
});
