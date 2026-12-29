import { describe, expect, it } from 'vitest';
import { fakeClock } from '../../../test/fakes/clock.js';
import { sha256 } from '../../infra/crypto/tokens.js';
import { AppError } from '../../shared/errors.js';
import { fullPermissions } from '../access/permissions.js';
import type { AuditActor, AuditEntry } from '../audit/audit.service.js';
import type { BootstrapRepository, BootstrapUnitOfWork, BootstrapUserRecord } from './bootstrap.repository.js';
import { BootstrapService, invitationUrl } from './bootstrap.service.js';

type InvitationRow = Parameters<BootstrapRepository['insertInvitation']>[0] & { revokedAt: Date | null };

function fakeUow() {
  const state = {
    orgs: [] as { id: string; name: string }[],
    users: [] as Parameters<BootstrapRepository['insertOwner']>[0][],
    existingUsers: [] as BootstrapUserRecord[],
    invitations: [] as InvitationRow[],
    articles: [] as Parameters<BootstrapRepository['insertArticles']>[0],
    categories: [] as Parameters<BootstrapRepository['insertCategories']>[0],
    audit: [] as { actor: AuditActor; entry: AuditEntry }[],
  };
  let seq = 0;
  const repo: BootstrapRepository = {
    insertOrganization: async (row) => {
      const id = `org-${++seq}`;
      state.orgs.push({ id, name: row.name });
      return { id };
    },
    insertOwner: async (row) => (state.users.push(row), { id: `user-${++seq}` }),
    insertArticles: async (rows) => void state.articles.push(...rows),
    insertCategories: async (rows) => void state.categories.push(...rows),
    insertInvitation: async (row) => (state.invitations.push({ ...row, revokedAt: null }), { id: `inv-${++seq}` }),
    findUserByEmail: async (email) => state.existingUsers.find((u) => u.email === email) ?? null,
    revokePendingInvitations: async (userId, at) => {
      const pending = state.invitations.filter((i) => i.userId === userId && !i.revokedAt);
      for (const i of pending) i.revokedAt = at;
      return pending.length;
    },
  };
  const uow: BootstrapUnitOfWork = {
    run: (fn) => fn({ repo, audit: async (actor, entry) => void state.audit.push({ actor, entry }) }),
  };
  return { state, uow };
}

const actor: AuditActor = { kind: 'system', name: 'cli:test' };

describe('BootstrapService.createOwner', () => {
  it('cria organização + proprietário convidado + convite de 72 h e audita', async () => {
    const clock = fakeClock();
    const { state, uow } = fakeUow();
    const service = new BootstrapService(uow, { publicAppUrl: 'https://zartic360.empresa.invalid/', inviteTtlSeconds: 72 * 3600 }, clock);

    const result = await service.createOwner({ organizationName: ' Zartic ', name: 'Dona Teste', email: ' Dona@Empresa.INVALID ' }, actor);

    expect(state.orgs[0]?.name).toBe('Zartic');
    // RN-83: a organização nova começa com os artigos do content/articles.json.
    expect(state.articles).toHaveLength(8);
    expect(state.articles[0]).toMatchObject({ organizationId: result.organizationId, slug: 'acesso', active: true });
    // RF-102: e com as categorias CFTV e INFRA.
    expect(state.categories.map((c) => [c.organizationId, c.slug, c.sortOrder])).toEqual([[result.organizationId, 'cftv', 1], [result.organizationId, 'infra', 2]]);
    expect(state.users[0]).toMatchObject({ email: 'dona@empresa.invalid', name: 'Dona Teste', permissions: fullPermissions });
    expect(result.expiresAt).toEqual(new Date(clock().getTime() + 72 * 3_600_000));
    const token = /#token=(.+)$/.exec(result.invitationUrl)?.[1] ?? '';
    expect(result.invitationUrl).toBe(`https://zartic360.empresa.invalid/convite#token=${token}`);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(state.invitations[0]?.tokenHash).toBe(sha256(token));
    expect(state.audit.map((a) => a.entry.action)).toEqual(['organization.created', 'user.invited']);
    expect(JSON.stringify(state.audit)).not.toContain(token);
  });

  it('valida a entrada antes de gravar', async () => {
    const { state, uow } = fakeUow();
    const service = new BootstrapService(uow, { publicAppUrl: 'http://localhost:3000', inviteTtlSeconds: 3600 });
    const err = await service.createOwner({ organizationName: '', name: 'X', email: 'não-é-email' }, actor).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('VALIDATION_ERROR');
    expect((err as AppError).details).toMatchObject({ fields: expect.arrayContaining([expect.objectContaining({ field: 'organizationName' })]) });
    expect(state.orgs).toHaveLength(0);
  });
});

describe('BootstrapService.reissueAccess (RF-15)', () => {
  const ORG = '00000000-0000-4000-8000-00000000000a';
  const cli: AuditActor = { kind: 'system', name: 'cli:user:reinvite' };
  const setup = (status: BootstrapUserRecord['status'], role: BootstrapUserRecord['role'] = 'member') => {
    const clock = fakeClock();
    const { state, uow } = fakeUow();
    state.existingUsers.push({ id: 'user-1', organizationId: ORG, name: 'Ana', email: 'ana@empresa.invalid', role, status });
    const service = new BootstrapService(uow, { publicAppUrl: 'https://zartic360.empresa.invalid', inviteTtlSeconds: 72 * 3600 }, clock);
    return { clock, state, service };
  };

  it('convidado (ex.: proprietário com link vencido): revoga o link anterior, emite outro de 72 h e audita', async () => {
    const { clock, state, service } = setup('invited', 'owner');
    state.invitations.push({ userId: 'user-1', tokenHash: 'antigo', expiresAt: clock(), at: clock(), revokedAt: null });

    const result = await service.reissueAccess({ email: ' Ana@Empresa.INVALID ' }, cli);

    expect(result).toMatchObject({ userId: 'user-1', organizationId: ORG, role: 'owner', status: 'invited', revokedInvitations: 1 });
    expect(result.expiresAt).toEqual(new Date(clock().getTime() + 72 * 3_600_000));
    const token = /#token=(.+)$/.exec(result.invitationUrl)?.[1] ?? '';
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(state.invitations.map((i) => [i.tokenHash, i.revokedAt])).toEqual([
      ['antigo', clock()],
      [sha256(token), null],
    ]);
    expect(state.audit).toEqual([
      {
        actor: cli,
        entry: expect.objectContaining({
          action: 'user.invitation_resent',
          entityId: 'user-1',
          organizationId: ORG,
          after: { status: 'invited', invitationExpiresAt: result.expiresAt, revokedInvitations: 1 },
        }),
      },
    ]);
    expect(JSON.stringify(state.audit)).not.toContain(token);
  });

  it('usuário ativo: emite o link de redefinição sem mexer na senha atual', async () => {
    const { state, service } = setup('active');
    const result = await service.reissueAccess({ email: 'ana@empresa.invalid' }, cli);
    expect(result).toMatchObject({ status: 'active', revokedInvitations: 0 });
    expect(state.invitations).toHaveLength(1);
    expect(state.audit[0]?.entry.after).toMatchObject({ status: 'active' });
  });

  it('usuário suspenso → 422, nada é gravado', async () => {
    const { state, service } = setup('suspended');
    const err = await service.reissueAccess({ email: 'ana@empresa.invalid' }, cli).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect((err as AppError).code).toBe('UNPROCESSABLE');
    expect(state.invitations).toHaveLength(0);
    expect(state.audit).toHaveLength(0);
  });

  it('e-mail inexistente → 404; e-mail inválido → 400', async () => {
    const { service } = setup('active');
    const missing = await service.reissueAccess({ email: 'outra@empresa.invalid' }, cli).catch((e: unknown) => e);
    expect((missing as AppError).code).toBe('NOT_FOUND');
    const invalid = await service.reissueAccess({ email: 'não-é-email' }, cli).catch((e: unknown) => e);
    expect((invalid as AppError).code).toBe('VALIDATION_ERROR');
  });
});

describe('helpers', () => {
  it('invitationUrl coloca o token no fragmento', () => {
    expect(invitationUrl('https://a.invalid//', 'tok')).toBe('https://a.invalid/convite#token=tok');
  });
});
