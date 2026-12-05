import { and, desc, eq, gte, lt, sql, type SQL } from 'drizzle-orm';
import type { DbOrTx } from '../../infra/db/client.js';
import { auditLog } from '../../infra/db/schema/index.js';

export interface AuditRecord {
  id: string;
  actorType: 'user' | 'service' | 'system' | 'anonymous';
  actorId: string | null;
  actorName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  before: unknown;
  after: unknown;
  requestId: string | null;
  ip: string | null;
  userAgent: string | null;
  createdAt: Date;
  /**
   * `created_at` em UTC com microssegundos (`YYYY-MM-DDTHH:MM:SS.ffffffZ`), para o cursor.
   * O `Date` do JS só tem milissegundos: usá-lo no cursor pularia ou repetiria linhas.
   */
  cursorAt: string;
}

export interface ListAuditFilter {
  action?: string;
  entityType?: string;
  entityId?: string;
  actorId?: string;
  from?: Date;
  to?: Date;
  /** Quantas linhas ler (o service pede `limit + 1` para saber se há próxima página). */
  take: number;
  /** Chave da última linha da página anterior: ordenação por `(created_at desc, id desc)`. */
  before?: { at: string; id: string };
}

/** Leitura da trilha. A escrita continua em `auditService.record`, dentro da transação de cada módulo. */
export interface AuditRepository {
  list(organizationId: string, filter: ListAuditFilter): Promise<AuditRecord[]>;
}

export class DrizzleAuditRepository implements AuditRepository {
  constructor(private readonly db: DbOrTx) {}

  async list(organizationId: string, filter: ListAuditFilter) {
    const conditions: SQL[] = [eq(auditLog.organizationId, organizationId)];
    if (filter.action) conditions.push(eq(auditLog.action, filter.action));
    if (filter.entityType) conditions.push(eq(auditLog.entityType, filter.entityType));
    if (filter.entityId) conditions.push(eq(auditLog.entityId, filter.entityId));
    if (filter.actorId) conditions.push(eq(auditLog.actorId, filter.actorId));
    if (filter.from) conditions.push(gte(auditLog.createdAt, filter.from));
    if (filter.to) conditions.push(lt(auditLog.createdAt, filter.to));
    if (filter.before) {
      const at = sql`${filter.before.at}::timestamptz`;
      // O `<=` deixa o planejador usar ix_audit_log__organization_id_created_at; a tupla desempata pelo id.
      conditions.push(sql`${auditLog.createdAt} <= ${at}`);
      conditions.push(sql`(${auditLog.createdAt}, ${auditLog.id}) < (${at}, ${filter.before.id}::uuid)`);
    }
    const rows = await this.db
      .select({
        id: auditLog.id,
        actorType: auditLog.actorType,
        actorId: auditLog.actorId,
        actorName: auditLog.actorName,
        action: auditLog.action,
        entityType: auditLog.entityType,
        entityId: auditLog.entityId,
        before: auditLog.before,
        after: auditLog.after,
        requestId: auditLog.requestId,
        ip: auditLog.ip,
        userAgent: auditLog.userAgent,
        createdAt: auditLog.createdAt,
        cursorAt: sql<string>`to_char(${auditLog.createdAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
      })
      .from(auditLog)
      .where(and(...conditions))
      .orderBy(desc(auditLog.createdAt), desc(auditLog.id))
      .limit(filter.take);
    return rows;
  }
}
