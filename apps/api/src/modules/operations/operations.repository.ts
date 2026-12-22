import { and, desc, eq, gte, inArray, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { containsFolded } from '../../infra/db/search.js';
import { customers, operations, syncState } from '../../infra/db/schema/index.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';

export type OperationKind = 'task' | 'ticket';
export type SyncStatus = 'pending' | 'running' | 'succeeded' | 'failed';
export type SyncStateResource = 'tasks' | 'tickets' | 'customers';

/** Atendimento como gravado em `operations` (também é o que os relatórios leem). */
export interface StoredOperation {
  id: string;
  organizationId: string;
  customerId: string | null;
  kind: OperationKind;
  source: string;
  sourceId: string;
  sourcePeriod: string;
  status: string | null;
  /** Responsável, para a busca (D10). O `payload` guarda o mesmo texto, ou "Não informado". */
  owner: string | null;
  scheduledAt: Date | null;
  closedAt: Date | null;
  payload: unknown;
  technicalDetail: unknown;
  createdAt: Date;
  updatedAt: Date;
}

/** Atendimento lido com o nome do cliente vinculado (`null` sem vínculo). */
export interface OperationRecord extends StoredOperation {
  customerName: string | null;
}

/** Linha vinda da origem (já normalizada). O cliente é resolvido aqui, pelo `customerSourceId`. */
export interface OperationUpsert {
  kind: OperationKind;
  sourceId: string;
  customerSourceId: string | null;
  status: string | null;
  owner: string | null;
  scheduledAt: Date | null;
  closedAt: Date | null;
  payload: Record<string, unknown>;
  technicalDetail: unknown;
}

export interface ListOperationsFilter {
  customerId?: string;
  kind?: OperationKind;
  /** Inclusivo. */
  from?: Date;
  /** Exclusivo. */
  to?: Date;
  /**
   * Busca (D10): número exato da OS ou do chamado (`source_id`), ou parte do responsável ou do nome do cliente, sem
   * diferenciar maiúsculas nem acentos. Já aparado e não vazio.
   */
  q?: string;
  take: number;
  /** Chave da última linha da página anterior: `(scheduled_at desc nulls last, id desc)`. */
  after?: { scheduledAt: Date | null; id: string };
}

export interface SyncStateRecord {
  resource: SyncStateResource;
  period: string;
  status: SyncStatus;
  count: number | null;
  upstreamStatus: number | null;
  errorMessage: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
  updatedAt: Date;
}

export interface SyncOutcome {
  status: 'succeeded' | 'failed';
  count: number | null;
  upstreamStatus: number | null;
  errorMessage: string | null;
}

export interface OperationsRepository {
  list(organizationId: string, filter: ListOperationsFilter): Promise<OperationRecord[]>;
  findById(organizationId: string, id: string): Promise<OperationRecord | null>;
  /**
   * Upsert por (`organization_id`, `kind`, `source`, `source_id`), em blocos (RN-26):
   * o `id` é preservado (revisões continuam ligadas), o `payload` é mesclado e `technical_detail`
   * gravado nunca é sobrescrito. O cliente vem de `customers` com `source = <source>` e o mesmo `source_id`.
   */
  upsertMany(organizationId: string, source: string, period: string, rows: OperationUpsert[], at: Date): Promise<{ created: number; updated: number }>;
  /** Grava a ficha técnica; `ticketId` só substitui o do `payload` quando vem preenchido. `null` se o atendimento não existe. */
  saveTechnicalDetail(organizationId: string, id: string, detail: unknown, ticketId: string | null, at: Date): Promise<OperationRecord | null>;
}

export interface SyncStateRepository {
  /**
   * Marca `running`. Devolve `null` se já houver uma execução `running` iniciada depois de `staleBefore`
   * (a linha fica travada até o fim da transação, então duas chamadas simultâneas não passam juntas).
   */
  claim(organizationId: string, resource: SyncStateResource, period: string, at: Date, staleBefore: Date): Promise<SyncStateRecord | null>;
  finish(organizationId: string, resource: SyncStateResource, period: string, outcome: SyncOutcome, at: Date): Promise<SyncStateRecord>;
  list(organizationId: string, filter: { from?: string; to?: string }): Promise<SyncStateRecord[]>;
}

export interface OperationsTxScope {
  operations: OperationsRepository;
  syncState: SyncStateRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

export interface OperationsUnitOfWork {
  operations: OperationsRepository;
  syncState: SyncStateRepository;
  run<T>(fn: (scope: OperationsTxScope) => Promise<T>): Promise<T>;
}

/** 11 parâmetros por linha: bem abaixo do limite de 65.535 do PostgreSQL. */
export const OPERATIONS_UPSERT_CHUNK_SIZE = 500;
const CUSTOMER_LOOKUP_CHUNK_SIZE = 1000;
export const SYNC_ERROR_MESSAGE_MAX = 500;

const operationColumns = {
  id: operations.id,
  organizationId: operations.organizationId,
  customerId: operations.customerId,
  kind: operations.kind,
  source: operations.source,
  sourceId: operations.sourceId,
  sourcePeriod: operations.sourcePeriod,
  status: operations.status,
  owner: operations.owner,
  scheduledAt: operations.scheduledAt,
  closedAt: operations.closedAt,
  payload: operations.payload,
  technicalDetail: operations.technicalDetail,
  createdAt: operations.createdAt,
  updatedAt: operations.updatedAt,
};

/** Colunas da leitura, com o nome do cliente. O join repete a organização: a FK já é composta, e a leitura também. */
const readColumns = { ...operationColumns, customerName: customers.name };
const customerOfOperation = and(eq(customers.organizationId, operations.organizationId), eq(customers.id, operations.customerId));

const syncStateColumns = {
  resource: syncState.resource,
  period: syncState.period,
  status: syncState.status,
  count: syncState.count,
  upstreamStatus: syncState.upstreamStatus,
  errorMessage: syncState.errorMessage,
  startedAt: syncState.startedAt,
  finishedAt: syncState.finishedAt,
  updatedAt: syncState.updatedAt,
};

const chunks = <T>(items: readonly T[], size: number) => Array.from({ length: Math.ceil(items.length / size) }, (_, i) => items.slice(i * size, (i + 1) * size));

class DrizzleOperationsRepository implements OperationsRepository {
  constructor(private readonly db: DbOrTx) {}

  async list(organizationId: string, filter: ListOperationsFilter) {
    const where: (SQL | undefined)[] = [eq(operations.organizationId, organizationId)];
    if (filter.customerId) where.push(eq(operations.customerId, filter.customerId));
    if (filter.kind) where.push(eq(operations.kind, filter.kind));
    if (filter.from) where.push(gte(operations.scheduledAt, filter.from));
    if (filter.to) where.push(lt(operations.scheduledAt, filter.to));
    if (filter.q) where.push(or(eq(operations.sourceId, filter.q), containsFolded(operations.owner, filter.q), containsFolded(customers.name, filter.q)));
    const after = filter.after;
    if (after) {
      where.push(
        after.scheduledAt
          ? or(
              lt(operations.scheduledAt, after.scheduledAt),
              and(eq(operations.scheduledAt, after.scheduledAt), lt(operations.id, after.id)),
              isNull(operations.scheduledAt),
            )
          : and(isNull(operations.scheduledAt), lt(operations.id, after.id)),
      );
    }
    return (await this.db
      .select(readColumns)
      .from(operations)
      .leftJoin(customers, customerOfOperation)
      .where(and(...where))
      .orderBy(sql`${operations.scheduledAt} desc nulls last`, desc(operations.id))
      .limit(filter.take)) as OperationRecord[];
  }

  async findById(organizationId: string, id: string) {
    const [row] = await this.db
      .select(readColumns)
      .from(operations)
      .leftJoin(customers, customerOfOperation)
      .where(and(eq(operations.organizationId, organizationId), eq(operations.id, id)));
    return (row as OperationRecord | undefined) ?? null;
  }

  async upsertMany(organizationId: string, source: string, period: string, rows: OperationUpsert[], at: Date) {
    const customerIds = await this.resolveCustomers(organizationId, source, rows);
    let created = 0;
    let updated = 0;
    for (const chunk of chunks(rows, OPERATIONS_UPSERT_CHUNK_SIZE)) {
      const result = await this.db
        .insert(operations)
        .values(
          chunk.map((r) => ({
            organizationId,
            customerId: (r.customerSourceId && customerIds.get(r.customerSourceId)) || null,
            kind: r.kind,
            source,
            sourceId: r.sourceId,
            sourcePeriod: period,
            status: r.status,
            owner: r.owner,
            scheduledAt: r.scheduledAt,
            closedAt: r.closedAt,
            payload: r.payload,
            technicalDetail: r.technicalDetail ?? null,
            createdAt: at,
            updatedAt: at,
          })),
        )
        .onConflictDoUpdate({
          target: [operations.organizationId, operations.kind, operations.source, operations.sourceId],
          set: {
            customerId: sql`excluded.customer_id`,
            sourcePeriod: sql`excluded.source_period`,
            status: sql`excluded.status`,
            owner: sql`excluded.owner`,
            scheduledAt: sql`excluded.scheduled_at`,
            closedAt: sql`excluded.closed_at`,
            // Mescla como o json_patch da versão Sites: chaves novas substituem, as demais ficam.
            payload: sql`${operations.payload} || excluded.payload`,
            // RN-26: ficha já gravada nunca é sobrescrita pela sincronização.
            technicalDetail: sql`coalesce(${operations.technicalDetail}, excluded.technical_detail)`,
            updatedAt: sql`excluded.updated_at`,
          },
        })
        .returning({ inserted: sql<boolean>`(xmax = 0)` });
      for (const row of result) {
        if (row.inserted) created++;
        else updated++;
      }
    }
    return { created, updated };
  }

  async saveTechnicalDetail(organizationId: string, id: string, detail: unknown, ticketId: string | null, at: Date) {
    const [row] = await this.db
      .update(operations)
      .set({
        technicalDetail: detail,
        ...(ticketId ? { payload: sql`${operations.payload} || jsonb_build_object('ticketId', ${ticketId}::text)` } : {}),
        updatedAt: at,
      })
      .where(and(eq(operations.organizationId, organizationId), eq(operations.id, id)))
      .returning({ id: operations.id });
    // O `returning` do UPDATE não faz join: a leitura seguinte traz o atendimento gravado com o nome do cliente.
    return row ? this.findById(organizationId, row.id) : null;
  }

  /** `customerSourceId` → id do cliente importado da mesma origem, na mesma organização. */
  private async resolveCustomers(organizationId: string, source: string, rows: OperationUpsert[]) {
    const wanted = [...new Set(rows.map((r) => r.customerSourceId).filter((v): v is string => Boolean(v)))];
    const found = new Map<string, string>();
    for (const chunk of chunks(wanted, CUSTOMER_LOOKUP_CHUNK_SIZE)) {
      const matches = await this.db
        .select({ id: customers.id, sourceId: customers.sourceId })
        .from(customers)
        .where(and(eq(customers.organizationId, organizationId), eq(customers.source, source as 'auvo'), inArray(customers.sourceId, chunk)));
      for (const m of matches) if (m.sourceId) found.set(m.sourceId, m.id);
    }
    return found;
  }
}

class DrizzleSyncStateRepository implements SyncStateRepository {
  constructor(private readonly db: DbOrTx) {}

  async claim(organizationId: string, resource: SyncStateResource, period: string, at: Date, staleBefore: Date) {
    const running = { status: 'running' as const, count: null, upstreamStatus: null, errorMessage: null, startedAt: at, finishedAt: null, updatedAt: at };
    const [row] = await this.db
      .insert(syncState)
      .values({ organizationId, resource, period, ...running })
      .onConflictDoUpdate({
        target: [syncState.organizationId, syncState.resource, syncState.period],
        set: running,
        setWhere: sql`${syncState.status} <> 'running' or ${syncState.startedAt} is null or ${syncState.startedAt} < ${staleBefore.toISOString()}::timestamptz`,
      })
      .returning(syncStateColumns);
    return (row as SyncStateRecord | undefined) ?? null;
  }

  async finish(organizationId: string, resource: SyncStateResource, period: string, outcome: SyncOutcome, at: Date) {
    const [row] = await this.db
      .update(syncState)
      .set({
        status: outcome.status,
        count: outcome.count,
        upstreamStatus: outcome.upstreamStatus,
        errorMessage: outcome.errorMessage?.slice(0, SYNC_ERROR_MESSAGE_MAX) ?? null,
        finishedAt: at,
        updatedAt: at,
      })
      .where(and(eq(syncState.organizationId, organizationId), eq(syncState.resource, resource), eq(syncState.period, period)))
      .returning(syncStateColumns);
    if (!row) throw new Error('sync_state row missing after claim');
    return row as SyncStateRecord;
  }

  async list(organizationId: string, filter: { from?: string; to?: string }) {
    const where: (SQL | undefined)[] = [eq(syncState.organizationId, organizationId)];
    if (filter.from) where.push(gte(syncState.period, filter.from));
    if (filter.to) where.push(lte(syncState.period, filter.to));
    return (await this.db
      .select(syncStateColumns)
      .from(syncState)
      .where(and(...where))
      .orderBy(desc(syncState.period), syncState.resource)) as SyncStateRecord[];
  }
}

export function createOperationsUnitOfWork(db: Database): OperationsUnitOfWork {
  return {
    operations: new DrizzleOperationsRepository(db),
    syncState: new DrizzleSyncStateRepository(db),
    run: (fn) =>
      db.transaction((tx) =>
        fn({
          operations: new DrizzleOperationsRepository(tx),
          syncState: new DrizzleSyncStateRepository(tx),
          audit: (actor, entry) => auditService.record(tx, actor, entry),
        }),
      ),
  };
}
