import { and, eq, isNull, lte, ne, or, sql } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { refreshTokens, serviceAccounts, userInvitations, users, type UserRole, type UserStatus } from '../../infra/db/schema/index.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';
import { withStoredPermissions, type PermissionMatrix } from '../access/permissions.js';

export interface AuthUserRecord {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  passwordHash: string | null;
  role: UserRole;
  status: UserStatus;
  permissions: PermissionMatrix;
  permissionVersion: number;
  failedLoginCount: number;
  lockedUntil: Date | null;
}

export interface RefreshTokenRecord {
  id: string;
  userId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  sessionExpiresAt: Date;
  revokedAt: Date | null;
  revokedReason: string | null;
  replacedById: string | null;
}

export type NewRefreshToken = Omit<RefreshTokenRecord, 'revokedAt' | 'revokedReason' | 'replacedById'> & {
  ip?: string | null;
  userAgent?: string | null;
};

export interface InvitationRecord {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  acceptedAt: Date | null;
  revokedAt: Date | null;
}

export interface ServiceAccountRecord {
  id: string;
  organizationId: string;
  name: string;
  keyHash: string;
  scopes: string[];
  status: 'active' | 'revoked';
  expiresAt: Date | null;
  lastUsedAt: Date | null;
}

export type RevokeReason = 'logout' | 'rotated' | 'reuse_detected' | 'user_suspended' | 'password_changed' | 'admin';

export interface AuthRepository {
  findUserByEmail(email: string): Promise<AuthUserRecord | null>;
  findUserById(id: string): Promise<AuthUserRecord | null>;
  registerLoginSuccess(userId: string, at: Date, rehashedPassword?: string): Promise<void>;
  /**
   * Reserva, numa única instrução atômica, uma tentativa de senha (RNF-04): incrementa o contador e,
   * se ele atingir `maxFailures`, já grava o bloqueio. Retorna o número da tentativa, ou `null` se a
   * conta está bloqueada (nada é alterado). Requisições simultâneas não conseguem passar do limite.
   */
  reserveLoginAttempt(userId: string, now: Date, maxFailures: number, lockUntil: Date): Promise<number | null>;
  /** Zera contador e bloqueio sem registrar acesso (senha certa de usuário não ativo). */
  clearLoginFailures(userId: string): Promise<void>;
  insertRefreshToken(row: NewRefreshToken): Promise<void>;
  findRefreshTokenByHash(hash: string): Promise<RefreshTokenRecord | null>;
  /** Marca como rotacionado apenas se ainda estiver ativo. `false` = outra requisição já rotacionou. */
  markRotated(id: string, replacedById: string, at: Date): Promise<boolean>;
  revokeFamily(familyId: string, reason: RevokeReason, at: Date): Promise<number>;
  /** Revoga todas as famílias ativas do usuário, menos `exceptFamilyId` (a sessão atual). Retorna as revogadas. */
  revokeAllForUser(userId: string, reason: RevokeReason, at: Date, exceptFamilyId?: string): Promise<string[]>;
  /** RF-08: grava a senha nova e zera falhas e bloqueio. `false` se o usuário não está mais `active`. */
  updatePassword(userId: string, passwordHash: string, at: Date): Promise<boolean>;
  findInvitationByHash(hash: string): Promise<InvitationRecord | null>;
  /**
   * Define a senha, deixa o usuário `active` e consome o convite. Só vale se o status ainda for `expectedStatus`
   * (`invited` = primeiro acesso; `active` = redefinição pelo link do RF-15). Zera falhas e bloqueio e
   * incrementa `permission_version`, o que invalida access tokens anteriores. `false` se o convite já foi usado
   * ou o status mudou.
   */
  acceptInvitation(invitation: InvitationRecord, passwordHash: string, at: Date, expectedStatus: 'invited' | 'active'): Promise<boolean>;
  findServiceAccountByPrefix(prefix: string): Promise<ServiceAccountRecord | null>;
  touchServiceAccount(id: string, at: Date): Promise<void>;
}

export interface AuthTxScope {
  repo: AuthRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

/** Unidade de trabalho: tudo dentro de `run` é uma transação (inclusive a auditoria). */
export interface AuthUnitOfWork {
  repo: AuthRepository;
  run<T>(fn: (scope: AuthTxScope) => Promise<T>): Promise<T>;
}

const userColumns = {
  id: users.id,
  organizationId: users.organizationId,
  name: users.name,
  email: users.email,
  passwordHash: users.passwordHash,
  role: users.role,
  status: users.status,
  permissions: users.permissions,
  permissionVersion: users.permissionVersion,
  failedLoginCount: users.failedLoginCount,
  lockedUntil: users.lockedUntil,
};

const tokenColumns = {
  id: refreshTokens.id,
  userId: refreshTokens.userId,
  familyId: refreshTokens.familyId,
  tokenHash: refreshTokens.tokenHash,
  expiresAt: refreshTokens.expiresAt,
  sessionExpiresAt: refreshTokens.sessionExpiresAt,
  revokedAt: refreshTokens.revokedAt,
  revokedReason: refreshTokens.revokedReason,
  replacedById: refreshTokens.replacedById,
};

export class DrizzleAuthRepository implements AuthRepository {
  constructor(private readonly db: DbOrTx) {}

  async findUserByEmail(email: string) {
    const [row] = await this.db.select(userColumns).from(users).where(eq(users.email, email)).limit(1);
    return row ? withStoredPermissions(row) : null;
  }

  async findUserById(id: string) {
    const [row] = await this.db.select(userColumns).from(users).where(eq(users.id, id)).limit(1);
    return row ? withStoredPermissions(row) : null;
  }

  async registerLoginSuccess(userId: string, at: Date, rehashedPassword?: string) {
    await this.db
      .update(users)
      .set({ failedLoginCount: 0, lockedUntil: null, lastLoginAt: at, ...(rehashedPassword ? { passwordHash: rehashedPassword } : {}) })
      .where(eq(users.id, userId));
  }

  async reserveLoginAttempt(userId: string, now: Date, maxFailures: number, lockUntil: Date) {
    // No SET, `failed_login_count` é o valor anterior; o RETURNING devolve o novo.
    const [row] = await this.db
      .update(users)
      .set({
        failedLoginCount: sql`${users.failedLoginCount} + 1`,
        lockedUntil: sql`case when ${users.failedLoginCount} + 1 >= ${maxFailures} then ${lockUntil.toISOString()}::timestamptz else ${users.lockedUntil} end`,
      })
      .where(and(eq(users.id, userId), or(isNull(users.lockedUntil), lte(users.lockedUntil, now))))
      .returning({ count: users.failedLoginCount });
    return row ? row.count : null;
  }

  async clearLoginFailures(userId: string) {
    await this.db.update(users).set({ failedLoginCount: 0, lockedUntil: null }).where(eq(users.id, userId));
  }

  async insertRefreshToken(row: NewRefreshToken) {
    await this.db.insert(refreshTokens).values({ ...row, ip: row.ip ?? null, userAgent: row.userAgent?.slice(0, 400) ?? null });
  }

  async findRefreshTokenByHash(hash: string) {
    const [row] = await this.db.select(tokenColumns).from(refreshTokens).where(eq(refreshTokens.tokenHash, hash)).limit(1);
    return row ?? null;
  }

  async markRotated(id: string, replacedById: string, at: Date) {
    const rows = await this.db
      .update(refreshTokens)
      .set({ revokedAt: at, revokedReason: 'rotated', replacedById })
      .where(and(eq(refreshTokens.id, id), isNull(refreshTokens.revokedAt)))
      .returning({ id: refreshTokens.id });
    return rows.length === 1;
  }

  async revokeFamily(familyId: string, reason: RevokeReason, at: Date) {
    const rows = await this.db
      .update(refreshTokens)
      .set({ revokedAt: at, revokedReason: reason })
      .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)))
      .returning({ id: refreshTokens.id });
    return rows.length;
  }

  async revokeAllForUser(userId: string, reason: RevokeReason, at: Date, exceptFamilyId?: string) {
    const rows = await this.db
      .update(refreshTokens)
      .set({ revokedAt: at, revokedReason: reason })
      .where(
        and(
          eq(refreshTokens.userId, userId),
          isNull(refreshTokens.revokedAt),
          exceptFamilyId ? ne(refreshTokens.familyId, exceptFamilyId) : undefined,
        ),
      )
      .returning({ familyId: refreshTokens.familyId });
    return [...new Set(rows.map((r) => r.familyId))];
  }

  async updatePassword(userId: string, passwordHash: string, at: Date) {
    const rows = await this.db
      .update(users)
      .set({ passwordHash, failedLoginCount: 0, lockedUntil: null, updatedAt: at })
      .where(and(eq(users.id, userId), eq(users.status, 'active')))
      .returning({ id: users.id });
    return rows.length === 1;
  }

  async findInvitationByHash(hash: string) {
    const [row] = await this.db
      .select({
        id: userInvitations.id,
        userId: userInvitations.userId,
        tokenHash: userInvitations.tokenHash,
        expiresAt: userInvitations.expiresAt,
        acceptedAt: userInvitations.acceptedAt,
        revokedAt: userInvitations.revokedAt,
      })
      .from(userInvitations)
      .where(eq(userInvitations.tokenHash, hash))
      .limit(1);
    return row ?? null;
  }

  async acceptInvitation(invitation: InvitationRecord, passwordHash: string, at: Date, expectedStatus: 'invited' | 'active') {
    const consumed = await this.db
      .update(userInvitations)
      .set({ acceptedAt: at })
      .where(and(eq(userInvitations.id, invitation.id), isNull(userInvitations.acceptedAt), isNull(userInvitations.revokedAt)))
      .returning({ id: userInvitations.id });
    if (consumed.length !== 1) return false;
    const activated = await this.db
      .update(users)
      .set({
        passwordHash,
        status: 'active',
        failedLoginCount: 0,
        lockedUntil: null,
        permissionVersion: sql`${users.permissionVersion} + 1`,
        revision: sql`${users.revision} + 1`,
        updatedAt: at,
      })
      .where(and(eq(users.id, invitation.userId), eq(users.status, expectedStatus)))
      .returning({ id: users.id });
    if (activated.length !== 1) return false;
    // Convites anteriores do mesmo usuário deixam de valer.
    await this.db
      .update(userInvitations)
      .set({ revokedAt: at })
      .where(and(eq(userInvitations.userId, invitation.userId), isNull(userInvitations.acceptedAt), isNull(userInvitations.revokedAt)));
    return true;
  }

  async findServiceAccountByPrefix(prefix: string) {
    const [row] = await this.db
      .select({
        id: serviceAccounts.id,
        organizationId: serviceAccounts.organizationId,
        name: serviceAccounts.name,
        keyHash: serviceAccounts.keyHash,
        scopes: serviceAccounts.scopes,
        status: serviceAccounts.status,
        expiresAt: serviceAccounts.expiresAt,
        lastUsedAt: serviceAccounts.lastUsedAt,
      })
      .from(serviceAccounts)
      .where(eq(serviceAccounts.keyPrefix, prefix))
      .limit(1);
    return row ?? null;
  }

  async touchServiceAccount(id: string, at: Date) {
    await this.db.update(serviceAccounts).set({ lastUsedAt: at }).where(eq(serviceAccounts.id, id));
  }
}

export function createAuthUnitOfWork(db: Database): AuthUnitOfWork {
  return {
    repo: new DrizzleAuthRepository(db),
    run: (fn) =>
      db.transaction((tx) =>
        fn({ repo: new DrizzleAuthRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) }),
      ),
  };
}
