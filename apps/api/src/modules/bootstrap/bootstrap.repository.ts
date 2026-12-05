import { eq } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { organizations, serviceAccounts, userInvitations, users } from '../../infra/db/schema/index.js';
import type { PermissionMatrix, Scope } from '../access/permissions.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';

export interface BootstrapRepository {
  insertOrganization(row: { name: string; at: Date }): Promise<{ id: string }>;
  organizationExists(id: string): Promise<boolean>;
  insertOwner(row: { organizationId: string; name: string; email: string; permissions: PermissionMatrix; at: Date }): Promise<{ id: string }>;
  insertInvitation(row: { userId: string; tokenHash: string; expiresAt: Date; at: Date }): Promise<{ id: string }>;
  insertServiceAccount(row: {
    organizationId: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
    scopes: Scope[];
    expiresAt: Date | null;
    at: Date;
  }): Promise<{ id: string }>;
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

  async organizationExists(id: string) {
    const rows = await this.db.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, id)).limit(1);
    return rows.length === 1;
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

  async insertInvitation(row: { userId: string; tokenHash: string; expiresAt: Date; at: Date }) {
    return first(
      await this.db
        .insert(userInvitations)
        .values({ userId: row.userId, tokenHash: row.tokenHash, expiresAt: row.expiresAt, createdAt: row.at })
        .returning({ id: userInvitations.id }),
    );
  }

  async insertServiceAccount(row: {
    organizationId: string;
    name: string;
    keyPrefix: string;
    keyHash: string;
    scopes: Scope[];
    expiresAt: Date | null;
    at: Date;
  }) {
    return first(
      await this.db
        .insert(serviceAccounts)
        .values({
          organizationId: row.organizationId,
          name: row.name,
          keyPrefix: row.keyPrefix,
          keyHash: row.keyHash,
          scopes: row.scopes,
          expiresAt: row.expiresAt,
          createdAt: row.at,
          updatedAt: row.at,
        })
        .returning({ id: serviceAccounts.id }),
    );
  }
}

export function createBootstrapUnitOfWork(db: Database): BootstrapUnitOfWork {
  return {
    run: (fn) =>
      db.transaction((tx) => fn({ repo: new DrizzleBootstrapRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
