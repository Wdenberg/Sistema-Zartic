import type { PermissionMatrix } from '../../src/modules/access/permissions.js';
import type { AuditActor, AuditEntry } from '../../src/modules/audit/audit.service.js';
import type {
  ListUsersFilter,
  UserPatch,
  UserRecord,
  UsersRepository,
  UsersTxScope,
  UsersUnitOfWork,
} from '../../src/modules/users/users.repository.js';

export const ORG_A = '00000000-0000-4000-8000-00000000000a';
export const ORG_B = '00000000-0000-4000-8000-00000000000b';

export const viewerMatrix: PermissionMatrix = {
  recruitment: 'none', home: 'view', processes: 'none', peopleProcesses: 'none', customers: 'view',
  records: 'view', reports: 'view', articles: 'view', catalog: 'none', projects: 'none', integrations: 'none', admin: 'none',
};

interface InvitationRow {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  createdBy: string;
  acceptedAt: Date | null;
  revokedAt: Date | null;
}

interface State {
  users: Map<string, UserRecord>;
  invitations: InvitationRow[];
  audit: { actor: AuditActor; entry: AuditEntry }[];
}

let seq = 0;
const nextId = () => `00000000-0000-4000-9000-${String(++seq).padStart(12, '0')}`;

class FakeUsersRepository implements UsersRepository {
  constructor(private readonly state: () => State) {}

  async list(organizationId: string, filter: ListUsersFilter) {
    return [...this.state().users.values()]
      .filter((u) => u.organizationId === organizationId && (!filter.status || u.status === filter.status))
      .sort((a, b) => (a.name === b.name ? (a.id < b.id ? -1 : 1) : a.name < b.name ? -1 : 1))
      .filter((u) => !filter.after || u.name > filter.after.name || (u.name === filter.after.name && u.id > filter.after.id))
      .slice(0, filter.take);
  }
  async findById(organizationId: string, id: string) {
    const u = this.state().users.get(id);
    return u && u.organizationId === organizationId ? structuredClone(u) : null;
  }
  async findByEmail(email: string) {
    const u = [...this.state().users.values()].find((x) => x.email === email);
    return u ? { id: u.id, organizationId: u.organizationId, role: u.role } : null;
  }
  async insertInvited(row: { organizationId: string; name: string; email: string; permissions: PermissionMatrix; at: Date }) {
    const user: UserRecord = {
      id: nextId(),
      organizationId: row.organizationId,
      name: row.name,
      email: row.email,
      role: 'member',
      status: 'invited',
      permissions: row.permissions,
      permissionVersion: 1,
      revision: 1,
      lastLoginAt: null,
      createdAt: row.at,
      updatedAt: row.at,
    };
    this.state().users.set(user.id, user);
    return structuredClone(user);
  }
  async update(organizationId: string, id: string, expectedRevision: number, patch: UserPatch) {
    const u = this.state().users.get(id);
    if (!u || u.organizationId !== organizationId || u.revision !== expectedRevision) return null;
    if (patch.name !== undefined) u.name = patch.name;
    if (patch.permissions !== undefined) u.permissions = patch.permissions;
    if (patch.status !== undefined) u.status = patch.status;
    if (patch.bumpPermissionVersion) u.permissionVersion += 1;
    u.revision += 1;
    u.updatedAt = patch.at;
    return structuredClone(u);
  }
  async revokePendingInvitations(userId: string, at: Date) {
    let n = 0;
    for (const inv of this.state().invitations) {
      if (inv.userId === userId && !inv.acceptedAt && !inv.revokedAt) {
        inv.revokedAt = at;
        n += 1;
      }
    }
    return n;
  }
  async insertInvitation(row: { userId: string; tokenHash: string; expiresAt: Date; createdBy: string; at: Date }) {
    this.state().invitations.push({ id: nextId(), ...row, acceptedAt: null, revokedAt: null });
  }
  async deleteInvitations(userId: string) {
    const state = this.state();
    const mine = state.invitations.filter((i) => i.userId === userId);
    state.invitations = state.invitations.filter((i) => i.userId !== userId);
    return mine.filter((i) => !i.acceptedAt && !i.revokedAt).length;
  }
  async deleteInvited(organizationId: string, id: string) {
    const u = this.state().users.get(id);
    if (!u || u.organizationId !== organizationId || u.status !== 'invited' || u.role !== 'member') return false;
    this.state().users.delete(id);
    return true;
  }
}

/** Unidade de trabalho em memória com rollback (estado e auditoria voltam se `run` lançar). */
export class FakeUsersUnitOfWork implements UsersUnitOfWork {
  state: State = { users: new Map(), invitations: [], audit: [] };
  readonly repo: UsersRepository = new FakeUsersRepository(() => this.state);
  /** Simula outra sessão alterando o registro entre a leitura e a escrita. */
  beforeUpdate?: () => void;

  async run<T>(fn: (scope: UsersTxScope) => Promise<T>): Promise<T> {
    const snapshot = structuredClone(this.state);
    const repo = this.repo;
    const scope: UsersTxScope = {
      repo: new Proxy(repo, {
        get: (target, prop, receiver) => {
          if (prop === 'update' && this.beforeUpdate) {
            const hook = this.beforeUpdate;
            return async (...args: Parameters<UsersRepository['update']>) => {
              hook();
              return target.update(...args);
            };
          }
          return Reflect.get(target, prop, receiver) as unknown;
        },
      }),
      audit: async (actor, entry) => {
        this.state.audit.push({ actor: structuredClone({ ...actor, scopes: undefined }) as AuditActor, entry: structuredClone(entry) });
      },
    };
    try {
      return await fn(scope);
    } catch (error) {
      this.state = snapshot;
      throw error;
    }
  }

  get audit() {
    return this.state.audit;
  }

  addUser(user: Partial<UserRecord> & Pick<UserRecord, 'email'>): UserRecord {
    const at = new Date('2026-01-01T00:00:00Z');
    const record: UserRecord = {
      id: nextId(),
      organizationId: ORG_A,
      name: 'Usuária Teste',
      role: 'member',
      status: 'active',
      permissions: viewerMatrix,
      permissionVersion: 1,
      revision: 1,
      lastLoginAt: null,
      createdAt: at,
      updatedAt: at,
      ...user,
    };
    this.state.users.set(record.id, record);
    return structuredClone(record);
  }

  user(id: string) {
    return this.state.users.get(id);
  }
}
