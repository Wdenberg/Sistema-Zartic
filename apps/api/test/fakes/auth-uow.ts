import type {
  AuthRepository,
  AuthTxScope,
  AuthUnitOfWork,
  AuthUserRecord,
  InvitationRecord,
  NewRefreshToken,
  RefreshTokenRecord,
  RevokeReason,
  ServiceAccountRecord,
} from '../../src/modules/auth/auth.repository.js';
import type { AuditActor, AuditEntry } from '../../src/modules/audit/audit.service.js';

interface State {
  users: Map<string, AuthUserRecord & { lastLoginAt: Date | null }>;
  tokens: Map<string, RefreshTokenRecord & { ip: string | null; userAgent: string | null }>;
  invitations: Map<string, InvitationRecord>;
  serviceAccounts: Map<string, ServiceAccountRecord & { prefix: string }>;
  audit: { actor: AuditActor; entry: AuditEntry }[];
}

const emptyState = (): State => ({ users: new Map(), tokens: new Map(), invitations: new Map(), serviceAccounts: new Map(), audit: [] });

function cloneState(s: State): State {
  return structuredClone(s);
}

class FakeAuthRepository implements AuthRepository {
  constructor(private readonly state: () => State) {}

  async findUserByEmail(email: string) {
    return [...this.state().users.values()].find((u) => u.email === email) ?? null;
  }
  async findUserById(id: string) {
    return this.state().users.get(id) ?? null;
  }
  async registerLoginSuccess(userId: string, at: Date, rehashedPassword?: string) {
    const u = this.state().users.get(userId);
    if (!u) return;
    u.failedLoginCount = 0;
    u.lockedUntil = null;
    u.lastLoginAt = at;
    if (rehashedPassword) u.passwordHash = rehashedPassword;
  }
  async reserveLoginAttempt(userId: string, now: Date, maxFailures: number, lockUntil: Date) {
    const u = this.state().users.get(userId);
    if (!u || (u.lockedUntil && u.lockedUntil > now)) return null;
    u.failedLoginCount += 1;
    if (u.failedLoginCount >= maxFailures) u.lockedUntil = lockUntil;
    return u.failedLoginCount;
  }
  async clearLoginFailures(userId: string) {
    const u = this.state().users.get(userId);
    if (!u) return;
    u.failedLoginCount = 0;
    u.lockedUntil = null;
  }
  async insertRefreshToken(row: NewRefreshToken) {
    this.state().tokens.set(row.id, {
      ...row,
      revokedAt: null,
      revokedReason: null,
      replacedById: null,
      ip: row.ip ?? null,
      userAgent: row.userAgent ?? null,
    });
  }
  async findRefreshTokenByHash(hash: string) {
    return [...this.state().tokens.values()].find((t) => t.tokenHash === hash) ?? null;
  }
  async markRotated(id: string, replacedById: string, at: Date) {
    const t = this.state().tokens.get(id);
    if (!t || t.revokedAt) return false;
    Object.assign(t, { revokedAt: at, revokedReason: 'rotated', replacedById });
    return true;
  }
  async revokeFamily(familyId: string, reason: RevokeReason, at: Date) {
    let n = 0;
    for (const t of this.state().tokens.values()) {
      if (t.familyId === familyId && !t.revokedAt) {
        Object.assign(t, { revokedAt: at, revokedReason: reason });
        n += 1;
      }
    }
    return n;
  }
  async revokeAllForUser(userId: string, reason: RevokeReason, at: Date, exceptFamilyId?: string) {
    const families = new Set<string>();
    for (const t of this.state().tokens.values()) {
      if (t.userId === userId && !t.revokedAt && t.familyId !== exceptFamilyId) {
        Object.assign(t, { revokedAt: at, revokedReason: reason });
        families.add(t.familyId);
      }
    }
    return [...families];
  }
  async updatePassword(userId: string, passwordHash: string, _at: Date) {
    const u = this.state().users.get(userId);
    if (!u || u.status !== 'active') return false;
    Object.assign(u, { passwordHash, failedLoginCount: 0, lockedUntil: null });
    return true;
  }
  async findInvitationByHash(hash: string) {
    return [...this.state().invitations.values()].find((i) => i.tokenHash === hash) ?? null;
  }
  async acceptInvitation(invitation: InvitationRecord, passwordHash: string, at: Date, expectedStatus: 'invited' | 'active') {
    const inv = this.state().invitations.get(invitation.id);
    if (!inv || inv.acceptedAt || inv.revokedAt) return false;
    const user = this.state().users.get(invitation.userId);
    if (!user || user.status !== expectedStatus) return false;
    inv.acceptedAt = at;
    Object.assign(user, { passwordHash, status: 'active', failedLoginCount: 0, lockedUntil: null, permissionVersion: user.permissionVersion + 1 });
    for (const other of this.state().invitations.values()) {
      if (other.userId === user.id && !other.acceptedAt && !other.revokedAt) other.revokedAt = at;
    }
    return true;
  }
  async findServiceAccountByPrefix(prefix: string) {
    return [...this.state().serviceAccounts.values()].find((s) => s.prefix === prefix) ?? null;
  }
  async touchServiceAccount(id: string, at: Date) {
    const s = this.state().serviceAccounts.get(id);
    if (s) s.lastUsedAt = at;
  }
}

/**
 * Unidade de trabalho em memória com semântica de transação: se `run` lança, o estado volta
 * ao que era antes (rollback), inclusive a auditoria.
 */
export class FakeAuthUnitOfWork implements AuthUnitOfWork {
  state: State = emptyState();
  readonly repo: AuthRepository = new FakeAuthRepository(() => this.state);
  transactions = 0;

  async run<T>(fn: (scope: AuthTxScope) => Promise<T>): Promise<T> {
    const snapshot = cloneState(this.state);
    this.transactions += 1;
    try {
      return await fn({
        repo: this.repo,
        audit: async (actor, entry) => {
          this.state.audit.push({ actor: structuredClone({ ...actor, scopes: undefined }) as AuditActor, entry: structuredClone(entry) });
        },
      });
    } catch (error) {
      this.state = snapshot;
      throw error;
    }
  }

  get audit() {
    return this.state.audit;
  }

  addUser(user: Partial<AuthUserRecord> & Pick<AuthUserRecord, 'id' | 'email'>) {
    const record = {
      organizationId: '00000000-0000-4000-8000-00000000000a',
      name: 'Usuária Teste',
      passwordHash: null,
      role: 'member' as const,
      status: 'active' as const,
      permissions: {
        recruitment: 'none', home: 'view', processes: 'none', peopleProcesses: 'none', customers: 'view',
        records: 'edit', reports: 'edit', articles: 'view', catalog: 'none', projects: 'none', integrations: 'none', admin: 'none',
      } as AuthUserRecord['permissions'],
      permissionVersion: 1,
      failedLoginCount: 0,
      lockedUntil: null,
      lastLoginAt: null,
      ...user,
    };
    this.state.users.set(record.id, record);
    return record;
  }

  addInvitation(inv: InvitationRecord) {
    this.state.invitations.set(inv.id, { ...inv });
  }

  addServiceAccount(sa: ServiceAccountRecord & { prefix: string }) {
    this.state.serviceAccounts.set(sa.id, { ...sa });
  }

  tokensOfFamily(familyId: string) {
    return [...this.state.tokens.values()].filter((t) => t.familyId === familyId);
  }
}
