import { and, asc, eq, isNull, sql, type SQL } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { userInvitations, users, type UserRole, type UserStatus } from '../../infra/db/schema/index.js';
import { withStoredPermissions, type PermissionMatrix } from '../access/permissions.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';

/** Usuário como a administração enxerga: sem hash de senha, contadores de falha ou bloqueio. */
export interface UserRecord {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
  permissions: PermissionMatrix;
  permissionVersion: number;
  revision: number;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ListUsersFilter {
  status?: UserStatus;
  /** Quantas linhas ler (o service pede `limit + 1` para saber se há próxima página). */
  take: number;
  /** Chave da última linha da página anterior: ordenação por `(name, id)`. */
  after?: { name: string; id: string };
}

export interface UserPatch {
  name?: string;
  permissions?: PermissionMatrix;
  status?: 'active' | 'suspended';
  /** RN-07: mudança de permissão ou status invalida os access tokens já emitidos. */
  bumpPermissionVersion: boolean;
  at: Date;
}

export interface UsersRepository {
  list(organizationId: string, filter: ListUsersFilter): Promise<UserRecord[]>;
  findById(organizationId: string, id: string): Promise<UserRecord | null>;
  /** Busca global: o e-mail é único em todo o sistema (RN-01). */
  findByEmail(email: string): Promise<Pick<UserRecord, 'id' | 'organizationId' | 'role'> | null>;
  insertInvited(row: { organizationId: string; name: string; email: string; permissions: PermissionMatrix; at: Date }): Promise<UserRecord>;
  /** Atualiza só se a revisão ainda for `expectedRevision`. `null` = outra sessão alterou antes. */
  update(organizationId: string, id: string, expectedRevision: number, patch: UserPatch): Promise<UserRecord | null>;
  /** Revoga convites pendentes (não aceitos e não revogados). Retorna quantos foram revogados. */
  revokePendingInvitations(userId: string, at: Date): Promise<number>;
  insertInvitation(row: { userId: string; tokenHash: string; expiresAt: Date; createdBy: string; at: Date }): Promise<void>;
  /** Apaga todos os convites do usuário. Retorna quantos ainda estavam pendentes (não aceitos e não revogados). */
  deleteInvitations(userId: string): Promise<number>;
  /** RF-09: apaga o usuário só se ainda for `member`/`invited`. `false` = mudou de status (ex.: aceitou agora). */
  deleteInvited(organizationId: string, id: string): Promise<boolean>;
}

export interface UsersTxScope {
  repo: UsersRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

/** Unidade de trabalho: tudo dentro de `run` é uma transação (inclusive a auditoria). */
export interface UsersUnitOfWork {
  repo: UsersRepository;
  run<T>(fn: (scope: UsersTxScope) => Promise<T>): Promise<T>;
}

const columns = {
  id: users.id,
  organizationId: users.organizationId,
  name: users.name,
  email: users.email,
  role: users.role,
  status: users.status,
  permissions: users.permissions,
  permissionVersion: users.permissionVersion,
  revision: users.revision,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

export class DrizzleUsersRepository implements UsersRepository {
  constructor(private readonly db: DbOrTx) {}

  async list(organizationId: string, filter: ListUsersFilter) {
    const conditions: SQL[] = [eq(users.organizationId, organizationId)];
    if (filter.status) conditions.push(eq(users.status, filter.status));
    // Comparação de tupla: usa o índice ix_users__organization_id_name e é estável com nomes repetidos.
    if (filter.after) conditions.push(sql`(${users.name}, ${users.id}) > (${filter.after.name}, ${filter.after.id}::uuid)`);
    const rows = await this.db
      .select(columns)
      .from(users)
      .where(and(...conditions))
      .orderBy(asc(users.name), asc(users.id))
      .limit(filter.take);
    return rows.map(withStoredPermissions);
  }

  async findById(organizationId: string, id: string) {
    const [row] = await this.db
      .select(columns)
      .from(users)
      .where(and(eq(users.organizationId, organizationId), eq(users.id, id)))
      .limit(1);
    return row ? withStoredPermissions(row) : null;
  }

  async findByEmail(email: string) {
    const [row] = await this.db
      .select({ id: users.id, organizationId: users.organizationId, role: users.role })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    return row ?? null;
  }

  async insertInvited(row: { organizationId: string; name: string; email: string; permissions: PermissionMatrix; at: Date }) {
    const [created] = await this.db
      .insert(users)
      .values({
        organizationId: row.organizationId,
        name: row.name,
        email: row.email,
        role: 'member',
        status: 'invited',
        permissions: row.permissions,
        createdAt: row.at,
        updatedAt: row.at,
      })
      .returning(columns);
    if (!created) throw new Error('insert_returned_no_rows');
    return created;
  }

  async update(organizationId: string, id: string, expectedRevision: number, patch: UserPatch) {
    const [row] = await this.db
      .update(users)
      .set({
        ...(patch.name !== undefined ? { name: patch.name } : {}),
        ...(patch.permissions !== undefined ? { permissions: patch.permissions } : {}),
        ...(patch.status !== undefined ? { status: patch.status } : {}),
        ...(patch.bumpPermissionVersion ? { permissionVersion: sql`${users.permissionVersion} + 1` } : {}),
        revision: sql`${users.revision} + 1`,
        updatedAt: patch.at,
      })
      .where(and(eq(users.organizationId, organizationId), eq(users.id, id), eq(users.revision, expectedRevision)))
      .returning(columns);
    return row ? withStoredPermissions(row) : null;
  }

  async revokePendingInvitations(userId: string, at: Date) {
    const rows = await this.db
      .update(userInvitations)
      .set({ revokedAt: at })
      .where(and(eq(userInvitations.userId, userId), isNull(userInvitations.acceptedAt), isNull(userInvitations.revokedAt)))
      .returning({ id: userInvitations.id });
    return rows.length;
  }

  async insertInvitation(row: { userId: string; tokenHash: string; expiresAt: Date; createdBy: string; at: Date }) {
    await this.db.insert(userInvitations).values({
      userId: row.userId,
      tokenHash: row.tokenHash,
      expiresAt: row.expiresAt,
      createdBy: row.createdBy,
      createdAt: row.at,
    });
  }

  async deleteInvitations(userId: string) {
    const rows = await this.db
      .delete(userInvitations)
      .where(eq(userInvitations.userId, userId))
      .returning({ acceptedAt: userInvitations.acceptedAt, revokedAt: userInvitations.revokedAt });
    return rows.filter((r) => !r.acceptedAt && !r.revokedAt).length;
  }

  async deleteInvited(organizationId: string, id: string) {
    const rows = await this.db
      .delete(users)
      .where(and(eq(users.organizationId, organizationId), eq(users.id, id), eq(users.status, 'invited'), eq(users.role, 'member')))
      .returning({ id: users.id });
    return rows.length === 1;
  }
}

export function createUsersUnitOfWork(db: Database): UsersUnitOfWork {
  return {
    repo: new DrizzleUsersRepository(db),
    run: (fn) =>
      db.transaction((tx) => fn({ repo: new DrizzleUsersRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
