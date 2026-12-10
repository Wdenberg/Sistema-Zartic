import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { Mailer } from '../../infra/mail/mailer.js';
import { fakeClock, type FakeClock } from '../../../test/fakes/clock.js';
import { FakeUsersUnitOfWork, ORG_A, ORG_B, viewerMatrix } from '../../../test/fakes/users-uow.js';
import { CacheKeys, MemoryCache } from '../../infra/cache/cache.js';
import { sha256 } from '../../infra/crypto/tokens.js';
import { AppError } from '../../shared/errors.js';
import { encodeCursor } from '../../shared/pagination.js';
import { fullPermissions, type PermissionMatrix } from '../access/permissions.js';
import type { UserPrincipal } from '../access/principal.js';
import { UsersService, type SessionRevoker } from './users.service.js';

const PUBLIC_URL = 'http://app.zartic.invalid';
const TTL = 72 * 3600;

const editorMatrix: PermissionMatrix = { ...viewerMatrix, admin: 'edit' };

function principal(userId: string, organizationId = ORG_A): UserPrincipal {
  return { kind: 'user', userId, organizationId, name: 'Admin', email: 'admin@empresa.invalid', role: 'member', scopes: new Set(), sessionId: 'sess-1' };
}

async function rejection(promise: Promise<unknown>): Promise<AppError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error('esperava rejeição');
}

describe('UsersService', () => {
  let uow: FakeUsersUnitOfWork;
  let cache: MemoryCache;
  let clock: FakeClock;
  let sessions: { revokeAllSessions: Mock<SessionRevoker['revokeAllSessions']> };
  let mailer: { sendInvitation: Mock<Mailer['sendInvitation']> };
  let log: { warn: Mock<(obj: object, msg: string) => void> };
  let service: UsersService;
  let admin: UserPrincipal;
  let adminId: string;

  beforeEach(() => {
    uow = new FakeUsersUnitOfWork();
    clock = fakeClock();
    cache = new MemoryCache(() => clock().getTime());
    sessions = { revokeAllSessions: vi.fn<SessionRevoker['revokeAllSessions']>(async () => undefined) };
    mailer = { sendInvitation: vi.fn<Mailer['sendInvitation']>(async () => undefined) };
    log = { warn: vi.fn<(obj: object, msg: string) => void>() };
    service = new UsersService(uow, sessions, cache, mailer, { publicAppUrl: PUBLIC_URL, inviteTtlSeconds: TTL }, log, clock);
    adminId = uow.addUser({ email: 'admin@empresa.invalid', name: 'Admin', permissions: editorMatrix }).id;
    admin = principal(adminId);
  });

  // ─────────────────────────────── convite ───────────────────────────────

  describe('invite', () => {
    it('cria o usuário invited, o convite (só o hash) e audita user.invited', async () => {
      const out = await service.invite(admin, { name: 'Novo', email: 'novo@empresa.invalid', permissions: viewerMatrix });

      expect(out.user).toMatchObject({ name: 'Novo', email: 'novo@empresa.invalid', status: 'invited', role: 'member', revision: 1, lastLoginAt: null });
      expect(out.invitation.url).toMatch(/^http:\/\/app\.zartic\.invalid\/convite#token=[A-Za-z0-9_-]{43}$/);
      expect(out.invitation.expiresAt).toBe(new Date(clock().getTime() + TTL * 1000).toISOString());

      const token = out.invitation.url.split('#token=')[1] ?? '';
      const [inv] = uow.state.invitations;
      expect(inv).toMatchObject({ userId: out.user.id, tokenHash: sha256(token), createdBy: adminId });
      expect(JSON.stringify(uow.state)).not.toContain(token);

      expect(uow.audit).toHaveLength(1);
      expect(uow.audit[0]?.entry).toMatchObject({ action: 'user.invited', entityId: out.user.id });
      expect(JSON.stringify(uow.audit)).not.toContain(token);
    });

    it('cria o usuário na organização do administrador', async () => {
      const out = await service.invite(principal(adminId, ORG_B), { name: 'B', email: 'b@empresa.invalid', permissions: viewerMatrix });
      expect(uow.user(out.user.id)?.organizationId).toBe(ORG_B);
    });

    it('chama o Mailer com o link e nunca falha a operação se ele falhar', async () => {
      mailer.sendInvitation.mockRejectedValueOnce(new Error('smtp fora'));
      const out = await service.invite(admin, { name: 'Novo', email: 'novo@empresa.invalid', permissions: viewerMatrix });
      expect(mailer.sendInvitation).toHaveBeenCalledWith('novo@empresa.invalid', 'Novo', out.invitation.url);
      expect(log.warn).toHaveBeenCalledWith(expect.not.objectContaining({ url: expect.anything() }), 'invitation_mail_failed');
      expect(JSON.stringify(log.warn.mock.calls)).not.toContain(out.invitation.url);
    });

    it('e-mail duplicado → 409 com a mensagem de uq_users__email, sem gravar nada', async () => {
      uow.addUser({ email: 'existe@empresa.invalid', organizationId: ORG_B });
      const err = await rejection(service.invite(admin, { name: 'X', email: 'existe@empresa.invalid', permissions: viewerMatrix }));
      expect(err).toMatchObject({ statusCode: 409, code: 'CONFLICT', message: 'Este e-mail já está cadastrado. Edite o usuário existente.' });
      expect(uow.state.invitations).toHaveLength(0);
      expect(uow.audit).toHaveLength(0);
      expect(mailer.sendInvitation).not.toHaveBeenCalled();
    });

    it('RN-03: e-mail do proprietário da organização é recusado', async () => {
      uow.addUser({ email: 'dona@empresa.invalid', role: 'owner', permissions: fullPermissions });
      const err = await rejection(service.invite(admin, { name: 'X', email: 'dona@empresa.invalid', permissions: viewerMatrix }));
      expect(err).toMatchObject({ statusCode: 409, message: 'Este e-mail é do proprietário da conta e não pode ser convidado.' });
    });

    it('proprietário de OUTRA organização recebe a mensagem genérica (não revela o papel)', async () => {
      uow.addUser({ email: 'outra@empresa.invalid', role: 'owner', organizationId: ORG_B });
      const err = await rejection(service.invite(admin, { name: 'X', email: 'outra@empresa.invalid', permissions: viewerMatrix }));
      expect(err.message).toBe('Este e-mail já está cadastrado. Edite o usuário existente.');
    });
  });

  // ─────────────────────────── reenviar convite ──────────────────────────

  describe('resendInvitation', () => {
    it('revoga o convite pendente, cria outro e audita user.invitation_resent', async () => {
      const first = await service.invite(admin, { name: 'Novo', email: 'novo@empresa.invalid', permissions: viewerMatrix });
      clock.advanceSeconds(60);
      const out = await service.resendInvitation(admin, first.user.id);

      expect(out.invitation.url).not.toBe(first.invitation.url);
      const [old, fresh] = uow.state.invitations;
      expect(old?.revokedAt).toEqual(clock());
      expect(fresh).toMatchObject({ revokedAt: null, tokenHash: sha256(out.invitation.url.split('#token=')[1] ?? '') });
      expect(uow.audit.at(-1)?.entry).toMatchObject({ action: 'user.invitation_resent', entityId: first.user.id, after: { revokedInvitations: 1 } });
      expect(mailer.sendInvitation).toHaveBeenCalledTimes(2);
    });

    it('usuário que já aceitou → 422', async () => {
      const err = await rejection(service.resendInvitation(admin, adminId));
      expect(err).toMatchObject({ statusCode: 422, code: 'UNPROCESSABLE' });
      expect(uow.state.invitations).toHaveLength(0);
    });

    it('usuário de outra organização → 404', async () => {
      const other = uow.addUser({ email: 'b@empresa.invalid', organizationId: ORG_B, status: 'invited' });
      const err = await rejection(service.resendInvitation(admin, other.id));
      expect(err.statusCode).toBe(404);
    });
  });

  // ─────────────────────────────── alterar ───────────────────────────────

  describe('update', () => {
    let memberId: string;
    beforeEach(() => {
      memberId = uow.addUser({ email: 'membro@empresa.invalid', name: 'Membro' }).id;
    });

    it('altera o nome sem mexer em permission_version e audita só o campo alterado', async () => {
      await cache.set(CacheKeys.principal(memberId), { stale: true }, 60);
      const out = await service.update(admin, memberId, { revision: 1, name: 'Membro Renomeado' });

      expect(out).toMatchObject({ name: 'Membro Renomeado', revision: 2 });
      expect(uow.user(memberId)?.permissionVersion).toBe(1);
      expect(uow.audit).toEqual([
        expect.objectContaining({ entry: expect.objectContaining({ action: 'user.updated', before: { name: 'Membro' }, after: { name: 'Membro Renomeado' } }) }),
      ]);
      expect(await cache.get(CacheKeys.principal(memberId))).toBeUndefined();
      expect(sessions.revokeAllSessions).not.toHaveBeenCalled();
    });

    it('RN-07: mudar permissões incrementa permission_version e audita só os módulos alterados', async () => {
      await service.update(admin, memberId, { revision: 1, permissions: { ...viewerMatrix, reports: 'edit' } });
      expect(uow.user(memberId)).toMatchObject({ permissionVersion: 2, revision: 2 });
      expect(uow.audit[0]?.entry).toMatchObject({ action: 'user.updated', before: { permissions: { reports: 'view' } }, after: { permissions: { reports: 'edit' } } });
    });

    it('RF-12: suspender incrementa permission_version, audita user.suspended e revoga as sessões depois do commit', async () => {
      let committedStatus: string | undefined;
      sessions.revokeAllSessions.mockImplementationOnce(async () => {
        committedStatus = uow.user(memberId)?.status;
      });
      const out = await service.update(admin, memberId, { revision: 1, status: 'suspended' });

      expect(out.status).toBe('suspended');
      expect(uow.user(memberId)?.permissionVersion).toBe(2);
      expect(uow.audit[0]?.entry).toMatchObject({ action: 'user.suspended', before: { status: 'active' }, after: { status: 'suspended' } });
      expect(sessions.revokeAllSessions).toHaveBeenCalledWith(memberId, 'user_suspended');
      expect(committedStatus).toBe('suspended');
    });

    it('suspender revoga o link de redefinição pendente (RF-15): reativar não o ressuscita', async () => {
      await uow.run(({ repo }) =>
        repo.insertInvitation({ userId: memberId, tokenHash: sha256('link-de-redefinicao'), expiresAt: new Date(clock().getTime() + TTL * 1000), createdBy: adminId, at: clock() }),
      );
      await service.update(admin, memberId, { revision: 1, status: 'suspended' });
      expect(uow.state.invitations.filter((i) => i.userId === memberId)).toEqual([expect.objectContaining({ revokedAt: clock() })]);

      await service.update(admin, memberId, { revision: 2, status: 'active' });
      expect(uow.state.invitations.find((i) => i.userId === memberId)?.revokedAt).toEqual(clock());
    });

    it('mudar nome ou permissões não mexe nos links pendentes', async () => {
      await uow.run(({ repo }) =>
        repo.insertInvitation({ userId: memberId, tokenHash: sha256('link-de-redefinicao'), expiresAt: new Date(clock().getTime() + TTL * 1000), createdBy: adminId, at: clock() }),
      );
      await service.update(admin, memberId, { revision: 1, name: 'Outro nome', permissions: { ...viewerMatrix, reports: 'edit' } });
      expect(uow.state.invitations.find((i) => i.userId === memberId)?.revokedAt).toBeNull();
    });

    it('suspensão vale mesmo se a revogação das sessões falhar (loga e responde)', async () => {
      sessions.revokeAllSessions.mockRejectedValueOnce(new Error('db fora'));
      const out = await service.update(admin, memberId, { revision: 1, status: 'suspended' });
      expect(out.status).toBe('suspended');
      expect(log.warn).toHaveBeenCalledWith(expect.objectContaining({ userId: memberId }), 'user_sessions_revoke_failed');
    });

    it('reativar audita user.reactivated e não revoga sessões', async () => {
      await service.update(admin, memberId, { revision: 1, status: 'suspended' });
      sessions.revokeAllSessions.mockClear();
      const out = await service.update(admin, memberId, { revision: 2, status: 'active' });
      expect(out.status).toBe('active');
      expect(uow.audit.at(-1)?.entry.action).toBe('user.reactivated');
      expect(sessions.revokeAllSessions).not.toHaveBeenCalled();
    });

    it('nome + status na mesma chamada geram dois eventos', async () => {
      await service.update(admin, memberId, { revision: 1, name: 'Outro', status: 'suspended' });
      expect(uow.audit.map((a) => a.entry.action)).toEqual(['user.updated', 'user.suspended']);
    });

    it('sem mudança efetiva não grava, não audita e não incrementa a revisão', async () => {
      const out = await service.update(admin, memberId, { revision: 1, name: 'Membro', permissions: viewerMatrix, status: 'active' });
      expect(out.revision).toBe(1);
      expect(uow.audit).toHaveLength(0);
    });

    it('RN-03: proprietário não é editável → 403', async () => {
      const ownerId = uow.addUser({ email: 'dona@empresa.invalid', role: 'owner', permissions: fullPermissions }).id;
      const err = await rejection(service.update(admin, ownerId, { revision: 1, status: 'suspended' }));
      expect(err).toMatchObject({ statusCode: 403, code: 'FORBIDDEN', message: 'O proprietário não pode ser alterado pelo menu de administração.' });
      expect(uow.user(ownerId)?.status).toBe('active');
    });

    it('RN-04: ninguém altera o próprio acesso → 403', async () => {
      const err = await rejection(service.update(admin, adminId, { revision: 1, permissions: viewerMatrix }));
      expect(err).toMatchObject({ statusCode: 403, message: 'Você não pode alterar o seu próprio acesso. Peça a outro administrador.' });
    });

    it('revisão divergente → 409 REVISION_CONFLICT', async () => {
      const err = await rejection(service.update(admin, memberId, { revision: 7, name: 'X' }));
      expect(err).toMatchObject({ statusCode: 409, code: 'REVISION_CONFLICT' });
    });

    it('alteração concorrente entre leitura e escrita → 409 REVISION_CONFLICT e rollback', async () => {
      uow.beforeUpdate = () => {
        const u = uow.user(memberId);
        if (u) u.revision += 1;
      };
      const err = await rejection(service.update(admin, memberId, { revision: 1, name: 'X' }));
      expect(err.code).toBe('REVISION_CONFLICT');
      expect(uow.user(memberId)?.name).toBe('Membro');
      expect(uow.audit).toHaveLength(0);
    });

    it('usuário invited não muda de status → 422', async () => {
      const invited = uow.addUser({ email: 'conv@empresa.invalid', status: 'invited' });
      const err = await rejection(service.update(admin, invited.id, { revision: 1, status: 'active' }));
      expect(err).toMatchObject({ statusCode: 422, code: 'UNPROCESSABLE' });
    });

    it('usuário invited pode ter nome e permissões ajustados antes do aceite', async () => {
      const invited = uow.addUser({ email: 'conv@empresa.invalid', status: 'invited' });
      const out = await service.update(admin, invited.id, { revision: 1, name: 'Ajustado' });
      expect(out).toMatchObject({ name: 'Ajustado', status: 'invited' });
    });

    it('isolamento: usuário de outra organização → 404, sem alteração', async () => {
      const other = uow.addUser({ email: 'b@empresa.invalid', organizationId: ORG_B });
      const err = await rejection(service.update(admin, other.id, { revision: 1, status: 'suspended' }));
      expect(err.statusCode).toBe(404);
      expect(uow.user(other.id)?.status).toBe('active');
    });
  });

  // ─────────────────────────────── listar ────────────────────────────────

  describe('list', () => {
    it('pagina por (name, id) com cursor opaco, inclusive com nomes repetidos', async () => {
      ['Carla', 'Bruno', 'Bruno', 'Ana'].forEach((name, i) => uow.addUser({ email: `pessoa${i}@empresa.invalid`, name }));
      uow.addUser({ email: 'b@empresa.invalid', name: 'Aaa Outra Org', organizationId: ORG_B });

      const seen: string[] = [];
      let cursor: string | undefined;
      let pages = 0;
      do {
        const page = await service.list(admin, { limit: 2, cursor });
        seen.push(...page.items.map((u) => u.name));
        cursor = page.nextCursor ?? undefined;
        pages += 1;
      } while (cursor && pages < 10);

      expect(seen).toEqual(['Admin', 'Ana', 'Bruno', 'Bruno', 'Carla']);
      expect(pages).toBe(3);
    });

    it('filtra por status e mostra o proprietário com todas as permissões', async () => {
      uow.addUser({ email: 'dona@empresa.invalid', name: 'Dona', role: 'owner', permissions: viewerMatrix });
      uow.addUser({ email: 'conv@empresa.invalid', name: 'Conv', status: 'invited' });
      const invited = await service.list(admin, { limit: 50, status: 'invited' });
      expect(invited.items.map((u) => u.name)).toEqual(['Conv']);
      const all = await service.list(admin, { limit: 50 });
      expect(all.items.find((u) => u.role === 'owner')?.permissions).toEqual(fullPermissions);
      expect(all.nextCursor).toBeNull();
    });

    it('cursor adulterado → 400', async () => {
      expect((await rejection(service.list(admin, { limit: 10, cursor: 'nao-e-cursor' }))).statusCode).toBe(400);
      expect((await rejection(service.list(admin, { limit: 10, cursor: encodeCursor(['Ana', 'nao-uuid']) }))).statusCode).toBe(400);
      expect((await rejection(service.list(admin, { limit: 10, cursor: encodeCursor(['so-um']) }))).statusCode).toBe(400);
    });
  });

  // ─────────────────────────── cancelar convite (RF-09) ───────────────────────────

  describe('cancelInvitation', () => {
    it('remove o usuário invited e todos os convites dele, audita e limpa o cache depois do commit', async () => {
      const out = await service.invite(admin, { name: 'Cancelável', email: 'cancela@empresa.invalid', permissions: viewerMatrix });
      await service.resendInvitation(admin, out.user.id); // 1 revogado + 1 pendente
      await cache.set(CacheKeys.principal(out.user.id), { stale: true }, 60);

      await service.cancelInvitation(admin, out.user.id);

      expect(uow.user(out.user.id)).toBeUndefined();
      expect(uow.state.invitations.filter((i) => i.userId === out.user.id)).toEqual([]);
      expect(await cache.get(CacheKeys.principal(out.user.id))).toBeUndefined();
      const entry = uow.audit.find((a) => a.entry.action === 'user.invitation_cancelled')?.entry;
      expect(entry).toMatchObject({
        entityType: 'user',
        entityId: out.user.id,
        before: { name: 'Cancelável', email: 'cancela@empresa.invalid', status: 'invited' },
        after: { removed: true, pendingInvitations: 1 },
      });
      // O e-mail fica livre para um novo convite.
      await expect(service.invite(admin, { name: 'De novo', email: 'cancela@empresa.invalid', permissions: viewerMatrix })).resolves.toBeDefined();
    });

    it('422 para usuário que já entrou (active ou suspended), sem alterar nada', async () => {
      for (const status of ['active', 'suspended'] as const) {
        const u = uow.addUser({ email: `${status}@empresa.invalid`, status });
        const err = await rejection(service.cancelInvitation(admin, u.id));
        expect(err).toMatchObject({ statusCode: 422, code: 'UNPROCESSABLE' });
        expect(uow.user(u.id)?.status).toBe(status);
      }
      expect(uow.audit).toHaveLength(0);
    });

    it('404 para inexistente ou de outra organização; 403 para o proprietário (mesmo convidado) e para si mesmo', async () => {
      const otherOrg = uow.addUser({ email: 'b@empresa.invalid', status: 'invited', organizationId: ORG_B });
      expect((await rejection(service.cancelInvitation(admin, otherOrg.id))).statusCode).toBe(404);
      expect((await rejection(service.cancelInvitation(admin, '00000000-0000-4000-8000-0000000000ff'))).statusCode).toBe(404);

      const owner = uow.addUser({ email: 'dona@empresa.invalid', role: 'owner', status: 'invited', permissions: fullPermissions });
      expect((await rejection(service.cancelInvitation(admin, owner.id))).statusCode).toBe(403);
      expect((await rejection(service.cancelInvitation(admin, adminId))).statusCode).toBe(403);

      expect(uow.user(otherOrg.id)).toBeDefined();
      expect(uow.user(owner.id)).toBeDefined();
      expect(uow.audit).toHaveLength(0);
    });

    it('aceite simultâneo vence: se o status mudou antes do DELETE, responde 422 e desfaz a remoção dos convites', async () => {
      const out = await service.invite(admin, { name: 'Corrida', email: 'corrida@empresa.invalid', permissions: viewerMatrix });
      const real = uow.repo.deleteInvitations.bind(uow.repo);
      uow.repo.deleteInvitations = async (userId) => {
        const n = await real(userId);
        uow.user(userId)!.status = 'active'; // o convidado aceitou entre a leitura e o DELETE
        return n;
      };
      const err = await rejection(service.cancelInvitation(admin, out.user.id));
      expect(err.statusCode).toBe(422);
      expect(uow.user(out.user.id)).toBeDefined();
      expect(uow.state.invitations.filter((i) => i.userId === out.user.id)).toHaveLength(1); // rollback
      expect(uow.audit.map((a) => a.entry.action)).toEqual(['user.invited']);
    });
  });
});
