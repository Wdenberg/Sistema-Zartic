import { and, eq, isNull } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { articles, categories, organizations, userInvitations, users, type UserRole, type UserStatus } from '../../infra/db/schema/index.js';
import type { PermissionMatrix } from '../access/permissions.js';
import type { InitialArticle } from '../articles/articles.content.js';
import type { InitialCategory } from '../catalog/catalog.content.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';

export interface BootstrapUserRecord {
  id: string;
  organizationId: string;
  name: string;
  email: string;
  role: UserRole;
  status: UserStatus;
}

export interface BootstrapRepository {
  insertOrganization(row: { name: string; at: Date }): Promise<{ id: string }>;
  insertOwner(row: { organizationId: string; name: string; email: string; permissions: PermissionMatrix; at: Date }): Promise<{ id: string }>;
  /** Artigos com que a organização começa (RN-83). */
  insertArticles(rows: InitialArticle[]): Promise<void>;
  /** Categorias do catálogo com que a organização começa (RF-102). */
  insertCategories(rows: InitialCategory[]): Promise<void>;
  insertInvitation(row: { userId: string; tokenHash: string; expiresAt: Date; at: Date }): Promise<{ id: string }>;
  /** Busca em todo o sistema: o e-mail é único globalmente (RN-01). Só o operador do servidor chega aqui (CLI). */
  findUserByEmail(email: string): Promise<BootstrapUserRecord | null>;
  /** Revoga os convites pendentes (não aceitos e não revogados) do usuário. Retorna quantos foram revogados. */
  revokePendingInvitations(userId: string, at: Date): Promise<number>;
}

export interface BootstrapTxScope {
  repo: BootstrapRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

export interface BootstrapUnitOfWork {
  run<T>(fn: (scope: BootstrapTxScope) => Promise<T>): Promise<T>;
}

function first<T>(rows: T[]): T {
  const [row] = rows;
  if (!row) throw new Error('insert_returned_no_rows');
  return row;
}

export class DrizzleBootstrapRepository implements BootstrapRepository {
  constructor(private readonly db: DbOrTx) {}

  async insertOrganization(row: { name: string; at: Date }) {
    return first(await this.db.insert(organizations).values({ name: row.name, createdAt: row.at, updatedAt: row.at }).returning({ id: organizations.id }));
  }

  async insertOwner(row: { organizationId: string; name: string; email: string; permissions: PermissionMatrix; at: Date }) {
    return first(
      await this.db
        .insert(users)
        .values({
          organizationId: row.organizationId,
          name: row.name,
          email: row.email,
          role: 'owner',
          status: 'invited',
          permissions: row.permissions,
          createdAt: row.at,
          updatedAt: row.at,
        })
        .returning({ id: users.id }),
    );
  }

  async insertArticles(rows: InitialArticle[]) {
    await this.db.insert(articles).values(rows.map(({ at, ...row }) => ({ ...row, createdAt: at, updatedAt: at })));
  }

  async insertCategories(rows: InitialCategory[]) {
    await this.db.insert(categories).values(rows.map(({ at, ...row }) => ({ ...row, createdAt: at, updatedAt: at })));
  }

  async insertInvitation(row: { userId: string; tokenHash: string; expiresAt: Date; at: Date }) {
    return first(
      await this.db
        .insert(userInvitations)
        .values({ userId: row.userId, tokenHash: row.tokenHash, expiresAt: row.expiresAt, createdAt: row.at })
        .returning({ id: userInvitations.id }),
    );
  }

  async findUserByEmail(email: string) {
    const [row] = await this.db
      .select({ id: users.id, organizationId: users.organizationId, name: users.name, email: users.email, role: users.role, status: users.status })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);
    return row ?? null;
  }

  async revokePendingInvitations(userId: string, at: Date) {
    const rows = await this.db
      .update(userInvitations)
      .set({ revokedAt: at })
      .where(and(eq(userInvitations.userId, userId), isNull(userInvitations.acceptedAt), isNull(userInvitations.revokedAt)))
      .returning({ id: userInvitations.id });
    return rows.length;
  }
}

export function createBootstrapUnitOfWork(db: Database): BootstrapUnitOfWork {
  return {
    run: (fn) =>
      db.transaction((tx) => fn({ repo: new DrizzleBootstrapRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
