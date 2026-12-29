import { and, asc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { customers, operations, recordReviews, reportNotes, syncState } from '../../infra/db/schema/index.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';

export interface ReportCustomer {
  id: string;
  name: string;
  source: string;
  sourceId: string | null;
  address: string | null;
  city: string | null;
}

/** Atendimento como gravado (mesmas colunas que o módulo de atendimentos lê). */
export interface ReportOperationRecord {
  id: string;
  organizationId: string;
  customerId: string | null;
  kind: 'task' | 'ticket';
  source: string;
  sourceId: string;
  sourcePeriod: string;
  status: string | null;
  stage: 'open' | 'closed' | 'cancelled' | null;
  scheduledAt: Date | null;
  closedAt: Date | null;
  payload: unknown;
  technicalDetail: unknown;
  createdAt: Date;
  updatedAt: Date;
}

export interface ReviewRecord {
  operationId: string;
  payload: unknown;
  revision: number;
  updatedAt: Date;
}

export interface NotesRecord {
  customerId: string;
  startDate: string;
  endDate: string;
  payload: unknown;
  revision: number;
  updatedAt: Date;
}

export interface SyncStateRow {
  resource: string;
  period: string;
  status: string;
  count: number | null;
  upstreamStatus: number | null;
  errorMessage: string | null;
  updatedAt: Date;
}

export interface ReportsRepository {
  findCustomer(organizationId: string, customerId: string): Promise<ReportCustomer | null>;
  /**
   * Atendimentos do cliente com data de referência antes de `end` (o histórico liga retornos e ações anteriores)
   * e os sem data das competências do período, com a revisão gravada. Ordem estável: data, tipo, número.
   */
  listOperations(organizationId: string, customerId: string, end: Date, months: string[]): Promise<{ operation: ReportOperationRecord; review: ReviewRecord | null }[]>;
  listSyncStates(organizationId: string, months: string[]): Promise<SyncStateRow[]>;
  findNotes(organizationId: string, customerId: string, startDate: string, endDate: string): Promise<NotesRecord | null>;
  findOperation(organizationId: string, operationId: string): Promise<{ id: string; customerId: string | null } | null>;
  findReview(organizationId: string, operationId: string): Promise<ReviewRecord | null>;
  /** `null` se a revisão já existe (outra sessão criou antes). */
  insertReview(organizationId: string, operationId: string, payload: unknown, reviewedBy: string, at: Date): Promise<ReviewRecord | null>;
  /** `null` se a `revision` gravada não é a esperada. */
  updateReview(organizationId: string, operationId: string, revision: number, payload: unknown, reviewedBy: string, at: Date): Promise<ReviewRecord | null>;
  insertNotes(organizationId: string, customerId: string, startDate: string, endDate: string, payload: unknown, at: Date): Promise<NotesRecord | null>;
  updateNotes(organizationId: string, customerId: string, startDate: string, endDate: string, revision: number, payload: unknown, at: Date): Promise<NotesRecord | null>;
}

export interface ReportsTxScope {
  reports: ReportsRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

export interface ReportsUnitOfWork {
  reports: ReportsRepository;
  run<T>(fn: (scope: ReportsTxScope) => Promise<T>): Promise<T>;
}

const operationColumns = {
  id: operations.id,
  organizationId: operations.organizationId,
  customerId: operations.customerId,
  kind: operations.kind,
  source: operations.source,
  sourceId: operations.sourceId,
  sourcePeriod: operations.sourcePeriod,
  status: operations.status,
  stage: operations.stage,
  scheduledAt: operations.scheduledAt,
  closedAt: operations.closedAt,
  payload: operations.payload,
  technicalDetail: operations.technicalDetail,
  createdAt: operations.createdAt,
  updatedAt: operations.updatedAt,
};

const reviewColumns = {
  operationId: recordReviews.operationId,
  payload: recordReviews.payload,
  revision: recordReviews.revision,
  updatedAt: recordReviews.updatedAt,
};

const notesColumns = {
  customerId: reportNotes.customerId,
  startDate: reportNotes.startDate,
  endDate: reportNotes.endDate,
  payload: reportNotes.payload,
  revision: reportNotes.revision,
  updatedAt: reportNotes.updatedAt,
};

class DrizzleReportsRepository implements ReportsRepository {
  constructor(private readonly db: DbOrTx) {}

  async findCustomer(organizationId: string, customerId: string) {
    const [row] = await this.db
      .select({
        id: customers.id,
        name: customers.name,
        source: customers.source,
        sourceId: customers.sourceId,
        address: customers.address,
        city: customers.city,
      })
      .from(customers)
      .where(and(eq(customers.organizationId, organizationId), eq(customers.id, customerId)));
    return row ?? null;
  }

  async listOperations(organizationId: string, customerId: string, end: Date, months: string[]) {
    const rows = await this.db
      .select({ operation: operationColumns, review: reviewColumns })
      .from(operations)
      .leftJoin(recordReviews, and(eq(recordReviews.organizationId, operations.organizationId), eq(recordReviews.operationId, operations.id)))
      .where(
        and(
          eq(operations.organizationId, organizationId),
          eq(operations.customerId, customerId),
          or(lt(operations.scheduledAt, end), and(isNull(operations.scheduledAt), inArray(operations.sourcePeriod, months))),
        ),
      )
      .orderBy(sql`${operations.scheduledAt} asc nulls last`, asc(operations.kind), asc(operations.sourceId));
    return rows.map((r) => ({ operation: r.operation as ReportOperationRecord, review: r.review?.operationId ? (r.review as ReviewRecord) : null }));
  }

  async listSyncStates(organizationId: string, months: string[]) {
    if (!months.length) return [];
    return this.db
      .select({
        resource: syncState.resource,
        period: syncState.period,
        status: syncState.status,
        count: syncState.count,
        upstreamStatus: syncState.upstreamStatus,
        errorMessage: syncState.errorMessage,
        updatedAt: syncState.updatedAt,
      })
      .from(syncState)
      .where(and(eq(syncState.organizationId, organizationId), inArray(syncState.resource, ['tasks', 'tickets']), inArray(syncState.period, months)));
  }

  async findNotes(organizationId: string, customerId: string, startDate: string, endDate: string) {
    const [row] = await this.db
      .select(notesColumns)
      .from(reportNotes)
      .where(and(eq(reportNotes.organizationId, organizationId), eq(reportNotes.customerId, customerId), eq(reportNotes.startDate, startDate), eq(reportNotes.endDate, endDate)));
    return row ?? null;
  }

  async findOperation(organizationId: string, operationId: string) {
    const [row] = await this.db
      .select({ id: operations.id, customerId: operations.customerId })
      .from(operations)
      .where(and(eq(operations.organizationId, organizationId), eq(operations.id, operationId)));
    return row ?? null;
  }

  async findReview(organizationId: string, operationId: string) {
    const [row] = await this.db
      .select(reviewColumns)
      .from(recordReviews)
      .where(and(eq(recordReviews.organizationId, organizationId), eq(recordReviews.operationId, operationId)));
    return row ?? null;
  }

  async insertReview(organizationId: string, operationId: string, payload: unknown, reviewedBy: string, at: Date) {
    const [row] = await this.db
      .insert(recordReviews)
      .values({ organizationId, operationId, payload, reviewedBy, revision: 1, createdAt: at, updatedAt: at })
      .onConflictDoNothing()
      .returning(reviewColumns);
    return row ?? null;
  }

  async updateReview(organizationId: string, operationId: string, revision: number, payload: unknown, reviewedBy: string, at: Date) {
    const [row] = await this.db
      .update(recordReviews)
      .set({ payload, reviewedBy, revision: sql`${recordReviews.revision} + 1`, updatedAt: at })
      .where(and(eq(recordReviews.organizationId, organizationId), eq(recordReviews.operationId, operationId), eq(recordReviews.revision, revision)))
      .returning(reviewColumns);
    return row ?? null;
  }

  async insertNotes(organizationId: string, customerId: string, startDate: string, endDate: string, payload: unknown, at: Date) {
    const [row] = await this.db
      .insert(reportNotes)
      .values({ organizationId, customerId, startDate, endDate, payload, revision: 1, createdAt: at, updatedAt: at })
      .onConflictDoNothing()
      .returning(notesColumns);
    return row ?? null;
  }

  async updateNotes(organizationId: string, customerId: string, startDate: string, endDate: string, revision: number, payload: unknown, at: Date) {
    const [row] = await this.db
      .update(reportNotes)
      .set({ payload, revision: sql`${reportNotes.revision} + 1`, updatedAt: at })
      .where(
        and(
          eq(reportNotes.organizationId, organizationId),
          eq(reportNotes.customerId, customerId),
          eq(reportNotes.startDate, startDate),
          eq(reportNotes.endDate, endDate),
          eq(reportNotes.revision, revision),
        ),
      )
      .returning(notesColumns);
    return row ?? null;
  }
}

export function createReportsUnitOfWork(db: Database): ReportsUnitOfWork {
  return {
    reports: new DrizzleReportsRepository(db),
    run: (fn) => db.transaction((tx) => fn({ reports: new DrizzleReportsRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
