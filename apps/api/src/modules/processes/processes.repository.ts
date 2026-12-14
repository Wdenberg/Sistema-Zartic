import { and, asc, count, eq, ne, or, sql, type SQL } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { processFiles, processRuns, users } from '../../infra/db/schema/index.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';

export interface ProcessRunRecord {
  id: string;
  organizationId: string;
  sector: string;
  templateId: string | null;
  title: string;
  /** Conteúdo cru do jsonb: o service valida com `storedRunPayloadSchema`. */
  payload: unknown;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
  /** `updated_at` em UTC com microssegundos, para o cursor (o `Date` do JS só tem milissegundos). */
  cursorAt: string;
}

export interface ProcessFileRecord {
  id: string;
  runId: string;
  stepId: string;
  objectKey: string;
  name: string;
  mime: string;
  sizeBytes: number;
  uploadedBy: string | null;
  /** Nome atual de quem enviou; `null` se o usuário foi removido. */
  uploadedByName: string | null;
  createdAt: Date;
}

export interface AssigneeRecord {
  id: string;
  name: string;
  role: 'owner' | 'member';
}

export interface ListRunsFilter {
  sector?: string;
  /** RN-47: quem não vê Processos de DP não recebe esse setor. */
  excludeSector?: string;
  take: number;
  /** Última linha da página anterior: ordenação por `(updated_at desc, id desc)`. */
  before?: { at: string; id: string };
}

export interface NewFileRow {
  id: string;
  organizationId: string;
  runId: string;
  stepId: string;
  objectKey: string;
  name: string;
  mime: string;
  sizeBytes: number;
  uploadedBy: string;
  at: Date;
}

export interface ProcessesRepository {
  listRuns(organizationId: string, filter: ListRunsFilter): Promise<ProcessRunRecord[]>;
  /**
   * `forUpdate` trava a linha até o fim da transação. Alterar etapa, anexar e remover anexo travam o processo:
   * a contagem de anexos (RN-41, RN-46) não muda entre a checagem e a gravação.
   */
  findRun(organizationId: string, id: string, opts?: { forUpdate?: boolean }): Promise<ProcessRunRecord | null>;
  insertRun(row: { organizationId: string; sector: string; templateId: string; title: string; payload: unknown; at: Date }): Promise<ProcessRunRecord>;
  /** `null` se a `revision` gravada não é a esperada. */
  updateRun(organizationId: string, id: string, expectedRevision: number, payload: unknown, at: Date): Promise<ProcessRunRecord | null>;
  listFiles(organizationId: string, runId: string): Promise<ProcessFileRecord[]>;
  countStepFiles(organizationId: string, runId: string, stepId: string): Promise<number>;
  findFile(organizationId: string, fileId: string): Promise<ProcessFileRecord | null>;
  insertFile(row: NewFileRow): Promise<ProcessFileRecord>;
  deleteFile(organizationId: string, fileId: string): Promise<boolean>;
  /** RN-48: usuários `active` e o proprietário da organização; o proprietário primeiro, depois por nome. No máximo `limit`. */
  listAssignees(organizationId: string, limit: number): Promise<AssigneeRecord[]>;
  findAssignee(organizationId: string, userId: string): Promise<AssigneeRecord | null>;
}

export interface ProcessesTxScope {
  processes: ProcessesRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

export interface ProcessesUnitOfWork {
  processes: ProcessesRepository;
  run<T>(fn: (scope: ProcessesTxScope) => Promise<T>): Promise<T>;
}

const runColumns = {
  id: processRuns.id,
  organizationId: processRuns.organizationId,
  sector: processRuns.sector,
  templateId: processRuns.templateId,
  title: processRuns.title,
  payload: processRuns.payload,
  revision: processRuns.revision,
  createdAt: processRuns.createdAt,
  updatedAt: processRuns.updatedAt,
  cursorAt: sql<string>`to_char(${processRuns.updatedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
};

const fileColumns = {
  id: processFiles.id,
  runId: processFiles.runId,
  stepId: processFiles.stepId,
  objectKey: processFiles.objectKey,
  name: processFiles.name,
  mime: processFiles.mime,
  sizeBytes: processFiles.sizeBytes,
  uploadedBy: processFiles.uploadedBy,
  uploadedByName: users.name,
  createdAt: processFiles.createdAt,
};

/** RN-48: ativo ou proprietário (o proprietário não é suspenso pelo menu, RN-03). */
const eligibleAssignee = or(eq(users.status, 'active'), eq(users.role, 'owner'));

class DrizzleProcessesRepository implements ProcessesRepository {
  constructor(private readonly db: DbOrTx) {}

  async listRuns(organizationId: string, filter: ListRunsFilter) {
    const conditions: SQL[] = [eq(processRuns.organizationId, organizationId)];
    if (filter.sector) conditions.push(eq(processRuns.sector, filter.sector));
    if (filter.excludeSector) conditions.push(ne(processRuns.sector, filter.excludeSector));
    if (filter.before) {
      const at = sql`${filter.before.at}::timestamptz`;
      // O `<=` deixa o planejador usar ix_process_runs__organization_id_updated_at_id; a tupla desempata pelo id.
      conditions.push(sql`${processRuns.updatedAt} <= ${at}`);
      conditions.push(sql`(${processRuns.updatedAt}, ${processRuns.id}) < (${at}, ${filter.before.id}::uuid)`);
    }
    return this.db
      .select(runColumns)
      .from(processRuns)
      .where(and(...conditions))
      // Mesma ordem do índice (DESC NULLS LAST), para o planejador usá-lo.
      .orderBy(sql`${processRuns.updatedAt} desc nulls last`, sql`${processRuns.id} desc nulls last`)
      .limit(filter.take);
  }

  async findRun(organizationId: string, id: string, opts: { forUpdate?: boolean } = {}) {
    const query = this.db
      .select(runColumns)
      .from(processRuns)
      .where(and(eq(processRuns.organizationId, organizationId), eq(processRuns.id, id)))
      .limit(1);
    const [row] = opts.forUpdate ? await query.for('update') : await query;
    return row ?? null;
  }

  async insertRun(row: { organizationId: string; sector: string; templateId: string; title: string; payload: unknown; at: Date }) {
    const [created] = await this.db
      .insert(processRuns)
      .values({
        organizationId: row.organizationId,
        sector: row.sector,
        templateId: row.templateId,
        title: row.title,
        payload: row.payload,
        revision: 1,
        createdAt: row.at,
        updatedAt: row.at,
      })
      .returning(runColumns);
    if (!created) throw new Error('insert_returned_no_rows');
    return created;
  }

  async updateRun(organizationId: string, id: string, expectedRevision: number, payload: unknown, at: Date) {
    const [row] = await this.db
      .update(processRuns)
      .set({ payload, revision: sql`${processRuns.revision} + 1`, updatedAt: at })
      .where(and(eq(processRuns.organizationId, organizationId), eq(processRuns.id, id), eq(processRuns.revision, expectedRevision)))
      .returning(runColumns);
    return row ?? null;
  }

  private filesQuery() {
    return this.db
      .select(fileColumns)
      .from(processFiles)
      .leftJoin(users, and(eq(users.organizationId, processFiles.organizationId), eq(users.id, processFiles.uploadedBy)));
  }

  async listFiles(organizationId: string, runId: string) {
    return this.filesQuery()
      .where(and(eq(processFiles.organizationId, organizationId), eq(processFiles.runId, runId)))
      .orderBy(asc(processFiles.createdAt), asc(processFiles.id));
  }

  async countStepFiles(organizationId: string, runId: string, stepId: string) {
    const [row] = await this.db
      .select({ n: count() })
      .from(processFiles)
      .where(and(eq(processFiles.organizationId, organizationId), eq(processFiles.runId, runId), eq(processFiles.stepId, stepId)));
    return row?.n ?? 0;
  }

  async findFile(organizationId: string, fileId: string) {
    const [row] = await this.filesQuery()
      .where(and(eq(processFiles.organizationId, organizationId), eq(processFiles.id, fileId)))
      .limit(1);
    return row ?? null;
  }

  async insertFile(row: NewFileRow) {
    const [created] = await this.db
      .insert(processFiles)
      .values({
        id: row.id,
        organizationId: row.organizationId,
        runId: row.runId,
        stepId: row.stepId,
        objectKey: row.objectKey,
        name: row.name,
        mime: row.mime,
        sizeBytes: row.sizeBytes,
        uploadedBy: row.uploadedBy,
        createdAt: row.at,
      })
      .returning({ id: processFiles.id });
    if (!created) throw new Error('insert_returned_no_rows');
    const file = await this.findFile(row.organizationId, created.id);
    if (!file) throw new Error('inserted_row_not_found');
    return file;
  }

  async deleteFile(organizationId: string, fileId: string) {
    const rows = await this.db
      .delete(processFiles)
      .where(and(eq(processFiles.organizationId, organizationId), eq(processFiles.id, fileId)))
      .returning({ id: processFiles.id });
    return rows.length > 0;
  }

  async listAssignees(organizationId: string, limit: number) {
    return this.db
      .select({ id: users.id, name: users.name, role: users.role })
      .from(users)
      .where(and(eq(users.organizationId, organizationId), eligibleAssignee))
      .orderBy(sql`(${users.role} = 'owner') desc`, asc(users.name), asc(users.id))
      .limit(limit);
  }

  async findAssignee(organizationId: string, userId: string) {
    const [row] = await this.db
      .select({ id: users.id, name: users.name, role: users.role })
      .from(users)
      .where(and(eq(users.organizationId, organizationId), eq(users.id, userId), eligibleAssignee))
      .limit(1);
    return row ?? null;
  }
}

export function createProcessesUnitOfWork(db: Database): ProcessesUnitOfWork {
  return {
    processes: new DrizzleProcessesRepository(db),
    run: (fn) => db.transaction((tx) => fn({ processes: new DrizzleProcessesRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
