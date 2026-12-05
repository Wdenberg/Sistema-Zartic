import { and, desc, eq } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { organizations, serviceAccounts } from '../../infra/db/schema/index.js';
import type { Scope } from '../access/permissions.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';

/**
 * Conta de serviço como a administração enxerga. O `key_hash` não é lido por este módulo:
 * nenhum caminho de leitura daqui consegue expô-lo (RN-10).
 */
export interface ServiceAccountRecord {
  id: string;
  organizationId: string;
  name: string;
  keyPrefix: string;
  scopes: string[];
  status: 'active' | 'revoked';
  expiresAt: Date | null;
  lastUsedAt: Date | null;
  revokedAt: Date | null;
  createdBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewServiceAccount {
  organizationId: string;
  name: string;
  keyPrefix: string;
  keyHash: string;
  scopes: Scope[];
  expiresAt: Date | null;
  createdBy: string | null;
  at: Date;
}

export interface ServiceAccountsRepository {
  /** Todas as contas da organização (ativas e revogadas), das mais novas para as mais antigas. */
  list(organizationId: string): Promise<ServiceAccountRecord[]>;
  findById(organizationId: string, id: string): Promise<ServiceAccountRecord | null>;
  insert(row: NewServiceAccount): Promise<ServiceAccountRecord>;
  /** Revoga só se ainda estiver ativa. `false` = já revogada (ou inexistente) — nada foi alterado. */
  revoke(organizationId: string, id: string, at: Date): Promise<boolean>;
  /** Usado pelo CLI, que recebe o id da organização pela linha de comando. */
  organizationExists(id: string): Promise<boolean>;
}

export interface ServiceAccountsTxScope {
  repo: ServiceAccountsRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

/** Unidade de trabalho: tudo dentro de `run` é uma transação (inclusive a auditoria). */
export interface ServiceAccountsUnitOfWork {
  repo: ServiceAccountsRepository;
  run<T>(fn: (scope: ServiceAccountsTxScope) => Promise<T>): Promise<T>;
}

const columns = {
  id: serviceAccounts.id,
  organizationId: serviceAccounts.organizationId,
  name: serviceAccounts.name,
  keyPrefix: serviceAccounts.keyPrefix,
  scopes: serviceAccounts.scopes,
  status: serviceAccounts.status,
  expiresAt: serviceAccounts.expiresAt,
  lastUsedAt: serviceAccounts.lastUsedAt,
  revokedAt: serviceAccounts.revokedAt,
  createdBy: serviceAccounts.createdBy,
  createdAt: serviceAccounts.createdAt,
  updatedAt: serviceAccounts.updatedAt,
};

export class DrizzleServiceAccountsRepository implements ServiceAccountsRepository {
  constructor(private readonly db: DbOrTx) {}

  async list(organizationId: string) {
    return this.db
      .select(columns)
      .from(serviceAccounts)
      .where(eq(serviceAccounts.organizationId, organizationId))
      .orderBy(desc(serviceAccounts.createdAt), desc(serviceAccounts.id));
  }

  async findById(organizationId: string, id: string) {
    const [row] = await this.db
      .select(columns)
      .from(serviceAccounts)
      .where(and(eq(serviceAccounts.organizationId, organizationId), eq(serviceAccounts.id, id)))
      .limit(1);
    return row ?? null;
  }

  async insert(row: NewServiceAccount) {
    const [created] = await this.db
      .insert(serviceAccounts)
      .values({
        organizationId: row.organizationId,
        name: row.name,
        keyPrefix: row.keyPrefix,
        keyHash: row.keyHash,
        scopes: row.scopes,
        expiresAt: row.expiresAt,
        createdBy: row.createdBy,
        createdAt: row.at,
        updatedAt: row.at,
      })
      .returning(columns);
    if (!created) throw new Error('insert_returned_no_rows');
    return created;
  }

  async revoke(organizationId: string, id: string, at: Date) {
    const rows = await this.db
      .update(serviceAccounts)
      .set({ status: 'revoked', revokedAt: at, updatedAt: at })
      .where(and(eq(serviceAccounts.organizationId, organizationId), eq(serviceAccounts.id, id), eq(serviceAccounts.status, 'active')))
      .returning({ id: serviceAccounts.id });
    return rows.length === 1;
  }

  async organizationExists(id: string) {
    const rows = await this.db.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, id)).limit(1);
    return rows.length === 1;
  }
}

export function createServiceAccountsUnitOfWork(db: Database): ServiceAccountsUnitOfWork {
  return {
    repo: new DrizzleServiceAccountsRepository(db),
    run: (fn) =>
      db.transaction((tx) =>
        fn({ repo: new DrizzleServiceAccountsRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) }),
      ),
  };
}
