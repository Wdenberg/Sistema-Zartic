import { describe, expect, it } from 'vitest';
import { fakeClock } from '../../../test/fakes/clock.js';
import { sha256 } from '../../infra/crypto/tokens.js';
import { AppError } from '../../shared/errors.js';
import { fullPermissions } from '../access/permissions.js';
import type { AuditActor, AuditEntry } from '../audit/audit.service.js';
import type { BootstrapRepository, BootstrapUnitOfWork } from './bootstrap.repository.js';
import { BootstrapService, invitationUrl } from './bootstrap.service.js';

function fakeUow() {
  const state = {
    orgs: [] as { id: string; name: string }[],
    users: [] as Parameters<BootstrapRepository['insertOwner']>[0][],
    invitations: [] as Parameters<BootstrapRepository['insertInvitation']>[0][],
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
    insertInvitation: async (row) => (state.invitations.push(row), { id: `inv-${++seq}` }),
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

describe('helpers', () => {
  it('invitationUrl coloca o token no fragmento', () => {
    expect(invitationUrl('https://a.invalid//', 'tok')).toBe('https://a.invalid/convite#token=tok');
  });
});
