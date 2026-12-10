import { and, eq } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../../infra/db/client.js';
import { connectionSecrets } from '../../../infra/db/schema/index.js';
import { auditService, type AuditActor, type AuditEntry } from '../../audit/audit.service.js';

export interface ConnectionSecretRecord {
  /** Envelope do cofre (AES-256-GCM). Nunca sai do servidor. */
  sealed: string;
  testedAt: Date | null;
}

export interface ConnectionSecretsRepository {
  find(organizationId: string, provider: string): Promise<ConnectionSecretRecord | null>;
  /** Grava ou substitui o segredo do provedor. Devolve `true` se já existia um. */
  upsert(organizationId: string, provider: string, sealed: string, testedAt: Date): Promise<{ replaced: boolean }>;
}

export interface AuvoTxScope {
  repo: ConnectionSecretsRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

export interface AuvoUnitOfWork {
  repo: ConnectionSecretsRepository;
  run<T>(fn: (scope: AuvoTxScope) => Promise<T>): Promise<T>;
}

class DrizzleConnectionSecretsRepository implements ConnectionSecretsRepository {
  constructor(private readonly db: DbOrTx) {}

  async find(organizationId: string, provider: string) {
    const [row] = await this.db
      .select({ sealed: connectionSecrets.sealed, testedAt: connectionSecrets.testedAt })
      .from(connectionSecrets)
      .where(and(eq(connectionSecrets.organizationId, organizationId), eq(connectionSecrets.provider, provider)));
    return row ?? null;
  }

  async upsert(organizationId: string, provider: string, sealed: string, testedAt: Date) {
    const [existing] = await this.db
      .select({ provider: connectionSecrets.provider })
      .from(connectionSecrets)
      .where(and(eq(connectionSecrets.organizationId, organizationId), eq(connectionSecrets.provider, provider)))
      .for('update');
    await this.db
      .insert(connectionSecrets)
      .values({ organizationId, provider, sealed, testedAt, createdAt: testedAt, updatedAt: testedAt })
      .onConflictDoUpdate({
        target: [connectionSecrets.organizationId, connectionSecrets.provider],
        set: { sealed, testedAt, keyVersion: 1, updatedAt: testedAt },
      });
    return { replaced: existing !== undefined };
  }
}

export function createAuvoUnitOfWork(db: Database): AuvoUnitOfWork {
  return {
    repo: new DrizzleConnectionSecretsRepository(db),
    run: (fn) =>
      db.transaction((tx) => fn({ repo: new DrizzleConnectionSecretsRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
