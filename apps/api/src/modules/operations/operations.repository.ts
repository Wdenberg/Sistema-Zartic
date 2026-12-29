import { and, count, desc, eq, gt, gte, inArray, isNull, lt, lte, or, sql, type SQL } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { containsFolded } from '../../infra/db/search.js';
import { customers, operations, syncState } from '../../infra/db/schema/index.js';
import { CHECK_IN_LABEL } from '../integrations/auvo/auvo.operations.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';
import { changedFirstAttendances } from './first-attendance.js';

export type OperationKind = 'task' | 'ticket';
export type TicketStage = 'open' | 'closed' | 'cancelled';
/** Filtro de situação dos chamados (RF-35). */
export type TicketSituation = 'open' | 'late' | 'closed';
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
  /** Só de chamado (RN-27). `firstAt` é calculado por `refreshFirstAttendance`. */
  stage: TicketStage | null;
  firstAt: Date | null;
  slaDue: Date | null;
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
  stage: TicketStage | null;
  slaDue: Date | null;
  payload: Record<string, unknown>;
  technicalDetail: unknown;
}

export interface OperationsFilter {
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
  /** Só chamados: em aberto, atrasados (prazo vencido em `now` sem primeiro atendimento) ou encerrados. */
  situation?: { value: TicketSituation; now: Date };
}

export interface ListOperationsFilter extends OperationsFilter {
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
  /** Quantos atendimentos o filtro alcança, em todas as páginas. */
  count(organizationId: string, filter: OperationsFilter): Promise<number>;
  findById(organizationId: string, id: string): Promise<OperationRecord | null>;
  /**
   * Upsert por (`organization_id`, `kind`, `source`, `source_id`), em blocos (RN-26):
   * o `id` é preservado (revisões continuam ligadas), o `payload` é mesclado e `technical_detail`
   * gravado nunca é sobrescrito. O cliente vem de `customers` com `source = <source>` e o mesmo `source_id`.
   */
  upsertMany(organizationId: string, source: string, period: string, rows: OperationUpsert[], at: Date): Promise<{ created: number; updated: number }>;
  /**
   * Trava as escritas de atendimentos da organização até o fim da transação. Sem isso, tarefas e chamados sincronizados
   * ao mesmo tempo não veriam um ao outro, e o primeiro atendimento ficaria em branco.
   */
  lockWrites(organizationId: string): Promise<void>;
  /**
   * RN-27: recalcula o primeiro atendimento dos chamados da organização, que é o check-in mais cedo entre as OS ligadas
   * (`linkedTaskIds` do chamado ou `ticketId` da OS), a partir da abertura. Chame depois de gravar tarefa, chamado ou ficha.
   */
  refreshFirstAttendance(organizationId: string, source: string, at: Date): Promise<void>;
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

/** 16 parâmetros por linha: bem abaixo do limite de 65.535 do PostgreSQL. */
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
  stage: operations.stage,
  firstAt: operations.firstAt,
  slaDue: operations.slaDue,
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

const dateOrNull = (v: string | null): Date | null => (v && !Number.isNaN(Date.parse(v)) ? new Date(v) : null);

/** Check-in da ficha gravada (`technical_detail.times`). Leitura defensiva: é `jsonb`. */
function checkInOf(times: unknown): string | null {
  const found = Array.isArray(times) ? (times as unknown[]).find((x) => (x as { label?: unknown } | null)?.label === CHECK_IN_LABEL) : undefined;
  const value = (found as { value?: unknown } | undefined)?.value;
  return typeof value === 'string' ? value : null;
}

function inSituation({ value, now }: { value: TicketSituation; now: Date }): SQL | undefined {
  const ticket = eq(operations.kind, 'ticket');
  if (value === 'closed') return and(ticket, eq(operations.stage, 'closed'));
  const open = and(ticket, eq(operations.stage, 'open'));
  return value === 'open' ? open : and(open, lt(operations.slaDue, now), or(isNull(operations.firstAt), gt(operations.firstAt, now)));
}

class DrizzleOperationsRepository implements OperationsRepository {
  constructor(private readonly db: DbOrTx) {}

  private matching(organizationId: string, filter: OperationsFilter) {
    const where: (SQL | undefined)[] = [eq(operations.organizationId, organizationId)];
    if (filter.customerId) where.push(eq(operations.customerId, filter.customerId));
    if (filter.kind) where.push(eq(operations.kind, filter.kind));
    if (filter.from) where.push(gte(operations.scheduledAt, filter.from));
    if (filter.to) where.push(lt(operations.scheduledAt, filter.to));
    if (filter.q) where.push(or(eq(operations.sourceId, filter.q), containsFolded(operations.owner, filter.q), containsFolded(customers.name, filter.q)));
    if (filter.situation) where.push(inSituation(filter.situation));
    return where;
  }

  async count(organizationId: string, filter: OperationsFilter) {
    const [row] = await this.db
      .select({ total: count() })
      .from(operations)
      .leftJoin(customers, customerOfOperation)
      .where(and(...this.matching(organizationId, filter)));
    return row?.total ?? 0;
  }

  async list(organizationId: string, filter: ListOperationsFilter) {
    const where = this.matching(organizationId, filter);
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
            stage: r.stage,
            slaDue: r.slaDue,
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
            stage: sql`excluded.stage`,
            slaDue: sql`excluded.sla_due`,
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

  async lockWrites(organizationId: string) {
    await this.db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`operations:${organizationId}`}, 0))`);
  }

  async refreshFirstAttendance(organizationId: string, source: string, at: Date) {
    // O cruzamento é em memória: em SQL, sobre `jsonb`, o plano comparava todos com todos (8 s com 1.000 chamados).
    const own = and(eq(operations.organizationId, organizationId), eq(operations.source, source));
    const tickets = await this.db
      .select({ id: operations.id, sourceId: operations.sourceId, openedAt: operations.scheduledAt, firstAt: operations.firstAt, linked: sql<unknown>`${operations.payload} -> 'linkedTaskIds'` })
      .from(operations)
      .where(and(own, eq(operations.kind, 'ticket')));
    if (!tickets.length) return;
    const tasks = await this.db
      .select({
        sourceId: operations.sourceId,
        ticketId: sql<string | null>`${operations.payload} ->> 'ticketId'`,
        checkInAt: sql<string | null>`${operations.payload} ->> 'checkInAt'`,
        times: sql<unknown>`${operations.technicalDetail} -> 'times'`,
      })
      .from(operations)
      .where(and(own, eq(operations.kind, 'task')));
    const changed = changedFirstAttendances(
      tickets.map((t) => ({ ...t, linkedTaskIds: Array.isArray(t.linked) ? t.linked.filter((v): v is string => typeof v === 'string') : [] })),
      // O check-in vem da sincronização ou, na falta dele, da ficha consultada.
      tasks.map((t) => ({ sourceId: t.sourceId, ticketId: t.ticketId, checkInAt: dateOrNull(t.checkInAt ?? checkInOf(t.times)) })),
    );
    for (const chunk of chunks(changed, OPERATIONS_UPSERT_CHUNK_SIZE)) {
      await this.db.execute(sql`
        update operations o
        set first_at = v.first_at, updated_at = ${at.toISOString()}::timestamptz
        from jsonb_to_recordset(${JSON.stringify(chunk.map((c) => ({ id: c.id, first_at: c.firstAt })))}::jsonb) as v(id uuid, first_at timestamptz)
        where o.organization_id = ${organizationId} and o.id = v.id
      `);
    }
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
