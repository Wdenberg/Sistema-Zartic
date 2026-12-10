import { and, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { recruitmentItems } from '../../infra/db/schema/index.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';
import type { RecruitmentKind } from './recruitment.schemas.js';

export interface RecruitmentItemRecord {
  kind: RecruitmentKind;
  id: string;
  /** jsonb cru: o service valida pelo schema do tipo antes de usar. */
  payload: unknown;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
  /** `updated_at` em UTC com microssegundos, para o cursor (o `Date` do JS só tem milissegundos). */
  cursorAt: string;
}

/** Linha inserida (sem o payload, que o service já tem). */
export type InsertedItem = Omit<RecruitmentItemRecord, 'payload'>;

export interface NewRecruitmentItem {
  kind: RecruitmentKind;
  id: string;
  payload: unknown;
}

export interface ListItemsFilter {
  kinds: readonly RecruitmentKind[];
  take: number;
  /** Chave da última linha da página anterior: ordenação por `(updated_at desc, kind desc, id desc)`. */
  before?: { at: string; kind: string; id: string };
}

export interface RecruitmentRepository {
  list(organizationId: string, filter: ListItemsFilter): Promise<RecruitmentItemRecord[]>;
  find(organizationId: string, kind: RecruitmentKind, id: string): Promise<RecruitmentItemRecord | null>;
  /**
   * `INSERT ... ON CONFLICT DO NOTHING` pela PK (organização, tipo, id): o que já existe fica como está (RN-50, RN-53).
   * Devolve só as linhas inseridas.
   */
  insertIfAbsent(organizationId: string, items: readonly NewRecruitmentItem[], at: Date): Promise<InsertedItem[]>;
  /** Grava só se a `revision` for a esperada (RN-51). `null` se divergiu ou o item não existe. */
  update(organizationId: string, kind: RecruitmentKind, id: string, revision: number, payload: unknown, at: Date): Promise<RecruitmentItemRecord | null>;
}

export interface RecruitmentTxScope {
  repo: RecruitmentRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

export interface RecruitmentUnitOfWork {
  repo: RecruitmentRepository;
  run<T>(fn: (scope: RecruitmentTxScope) => Promise<T>): Promise<T>;
}

/** Linhas por INSERT. Cada candidato pode ter dezenas de KB de texto; o lote inteiro cabe em 4 MiB. */
export const INSERT_CHUNK_SIZE = 100;

const meta = {
  kind: recruitmentItems.kind,
  id: recruitmentItems.id,
  revision: recruitmentItems.revision,
  createdAt: recruitmentItems.createdAt,
  updatedAt: recruitmentItems.updatedAt,
  cursorAt: sql<string>`to_char(${recruitmentItems.updatedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
};
const columns = { ...meta, payload: recruitmentItems.payload };

export class DrizzleRecruitmentRepository implements RecruitmentRepository {
  constructor(private readonly db: DbOrTx) {}

  async list(organizationId: string, filter: ListItemsFilter) {
    const conditions: SQL[] = [eq(recruitmentItems.organizationId, organizationId), inArray(recruitmentItems.kind, [...filter.kinds])];
    if (filter.before) {
      const at = sql`${filter.before.at}::timestamptz`;
      // O `<=` deixa o planejador usar ix_recruitment_items__organization_id_updated_at; a tupla desempata.
      conditions.push(sql`${recruitmentItems.updatedAt} <= ${at}`);
      conditions.push(sql`(${recruitmentItems.updatedAt}, ${recruitmentItems.kind}, ${recruitmentItems.id}) < (${at}, ${filter.before.kind}, ${filter.before.id})`);
    }
    const rows = await this.db
      .select(columns)
      .from(recruitmentItems)
      .where(and(...conditions))
      .orderBy(desc(recruitmentItems.updatedAt), desc(recruitmentItems.kind), desc(recruitmentItems.id))
      .limit(filter.take);
    return rows as RecruitmentItemRecord[];
  }

  async find(organizationId: string, kind: RecruitmentKind, id: string) {
    const [row] = await this.db
      .select(columns)
      .from(recruitmentItems)
      .where(and(eq(recruitmentItems.organizationId, organizationId), eq(recruitmentItems.kind, kind), eq(recruitmentItems.id, id)));
    return (row as RecruitmentItemRecord | undefined) ?? null;
  }

  async insertIfAbsent(organizationId: string, items: readonly NewRecruitmentItem[], at: Date) {
    const inserted: InsertedItem[] = [];
    for (let i = 0; i < items.length; i += INSERT_CHUNK_SIZE) {
      const chunk = items.slice(i, i + INSERT_CHUNK_SIZE);
      const rows = await this.db
        .insert(recruitmentItems)
        .values(chunk.map((item) => ({ organizationId, kind: item.kind, id: item.id, payload: item.payload, revision: 1, createdAt: at, updatedAt: at })))
        .onConflictDoNothing()
        .returning(meta);
      inserted.push(...(rows as InsertedItem[]));
    }
    return inserted;
  }

  async update(organizationId: string, kind: RecruitmentKind, id: string, revision: number, payload: unknown, at: Date) {
    const [row] = await this.db
      .update(recruitmentItems)
      .set({ payload, revision: sql`${recruitmentItems.revision} + 1`, updatedAt: at })
      .where(
        and(
          eq(recruitmentItems.organizationId, organizationId),
          eq(recruitmentItems.kind, kind),
          eq(recruitmentItems.id, id),
          eq(recruitmentItems.revision, revision),
        ),
      )
      .returning(columns);
    return (row as RecruitmentItemRecord | undefined) ?? null;
  }
}

export function createRecruitmentUnitOfWork(db: Database): RecruitmentUnitOfWork {
  return {
    repo: new DrizzleRecruitmentRepository(db),
    run: (fn) =>
      db.transaction((tx) => fn({ repo: new DrizzleRecruitmentRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
