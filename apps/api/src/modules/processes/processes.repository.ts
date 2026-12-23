import { and, asc, count, eq, ne, or, sql, type SQL } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { processFiles, processRuns, users } from '../../infra/db/schema/index.js';
import { containsFolded } from '../../infra/db/search.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';
import type { ProcessSituation } from './processes.schemas.js';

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
  /** RF-54: termo cru; o repositório escapa os curingas. */
  q?: string;
  /** RF-54: situação do processo no momento `now`. */
  situation?: { is: ProcessSituation; now: Date };
  sector?: string;
  /** RN-47: quem não vê Processos de DP não recebe esse setor. */
  excludeSector?: string;
  take: number;
  /** Última linha da página anterior: ordenação por `(updated_at desc, id desc)`. */
  before?: { at: string; id: string };
}

/** Contagens do `GET /api/processes/summary` (RF-53), sobre os processos que a pessoa vê. */
export interface ProcessesSummaryRecord {
  runs: number;
  openSteps: number;
  unassignedSteps: number;
  lateSteps: number;
  completedSteps: number;
  completedWithOriginalDue: number;
  completedOnTime: number;
  hours: number;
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
  /** RF-53: contagens das etapas de todos os processos da organização, sem o setor `excludeSector` (RN-47). */
  summary(organizationId: string, filter: { excludeSector?: string }, now: Date): Promise<ProcessesSummaryRecord>;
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

/** Status de etapa concluída (RN-40). */
const DONE_STATUS = 'Concluída';
/**
 * Data como a API grava (`toISOString()`, UTC). Comparada como texto em `COLLATE "C"`, que segue a ordem cronológica
 * nesse formato. Data em outro formato não entra na conta e nunca derruba a consulta (sem cast). Mesma regra do
 * "atrasado" da visão geral (`overview.repository.ts`).
 */
const UTC_ISO_PATTERN = '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?Z$';
const payloadSteps = sql`case when jsonb_typeof(${processRuns.payload} -> 'steps') = 'array' then ${processRuns.payload} -> 'steps' else '[]'::jsonb end`;
const isoField = (field: string) => sql`(step ->> ${field}) ~ ${UTC_ISO_PATTERN}`;
const stepOpen = sql`(step ->> 'status') is distinct from ${DONE_STATUS}`;
const stepDone = sql`(step ->> 'status') = ${DONE_STATUS}`;
/** Soma, sobre os processos filtrados, as etapas de cada um que atendem `condition`. */
const countSteps = (condition: SQL) =>
  sql<number>`coalesce(sum((select count(*) from jsonb_array_elements(${payloadSteps}) as step where ${condition})), 0)::int`;

/** O processo tem alguma etapa que atende `condition`. */
const hasStep = (condition: SQL) => sql`exists (select 1 from jsonb_array_elements(${payloadSteps}) as step where ${condition})`;
/** RN-48: o responsável da etapa é um usuário `active` ou o proprietário da organização. */
const stepAssigned = (organizationId: string) => sql`exists (
  select 1 from ${users}
  where ${users.organizationId} = ${organizationId}
    and ${users.id}::text = (step ->> 'assignee')
    and (${users.status} = 'active' or ${users.role} = 'owner')
)`;
/** Etapa aberta com prazo antes de `at`. Prazo ausente ou fora do formato da API → falso (nunca `null`). */
const stepDueBefore = (at: Date) => sql`(${stepOpen} and coalesce(${isoField('due')} and (step ->> 'due') collate "C" < ${at.toISOString()}, false))`;

const DAY_MS = 24 * 3600 * 1000;

/** RF-54: as regras de `processSituation` do front (`apps/web/src/modules/processes/status.ts`), no banco. */
function situationCondition(organizationId: string, { is, now }: { is: ProcessSituation; now: Date }): SQL {
  const open = hasStep(stepOpen);
  const late = hasStep(stepDueBefore(now));
  const attention = hasStep(sql`${stepOpen} and (
    (step ->> 'status') in ('Bloqueada', 'Em validação')
    or not coalesce(${isoField('due')}, false)
    or ${stepDueBefore(new Date(now.getTime() + DAY_MS))}
    or not ${stepAssigned(organizationId)}
  )`);
  switch (is) {
    case 'completed':
      return sql`not ${open}`;
    case 'late':
      return late;
    case 'attention':
      return sql`(not ${late} and ${attention})`;
    case 'on_track':
      return sql`(${open} and not ${late} and not ${attention})`;
    case 'unassigned':
      return hasStep(sql`${stepOpen} and not ${stepAssigned(organizationId)}`);
  }
}

class DrizzleProcessesRepository implements ProcessesRepository {
  constructor(private readonly db: DbOrTx) {}

  async listRuns(organizationId: string, filter: ListRunsFilter) {
    const conditions: SQL[] = [eq(processRuns.organizationId, organizationId)];
    if (filter.sector) conditions.push(eq(processRuns.sector, filter.sector));
    if (filter.excludeSector) conditions.push(ne(processRuns.sector, filter.excludeSector));
    if (filter.q) {
      const any = or(
        containsFolded(processRuns.title, filter.q),
        containsFolded(sql`(${processRuns.payload} ->> 'reference')`, filter.q),
        containsFolded(sql`(${processRuns.payload} ->> 'templateName')`, filter.q),
      );
      if (any) conditions.push(any);
    }
    if (filter.situation) conditions.push(situationCondition(organizationId, filter.situation));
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

  /**
   * Uma consulta só, filtrada pela organização (servida por `ix_process_runs__organization_id_sector`). As regras são as
   * da versão Sites: etapa sem responsável é a aberta sem responsável elegível (RN-48: ativo ou proprietário), e a
   * pontualidade compara a conclusão com o prazo original (RN-43).
   */
  async summary(organizationId: string, filter: { excludeSector?: string }, now: Date) {
    const conditions: SQL[] = [eq(processRuns.organizationId, organizationId)];
    if (filter.excludeSector) conditions.push(ne(processRuns.sector, filter.excludeSector));
    const eligible = stepAssigned(organizationId);
    const onTime = sql`${stepDone} and ${isoField('originalDue')} and ${isoField('completedAt')}
      and (step ->> 'completedAt') collate "C" <= (step ->> 'originalDue') collate "C"`;
    const [row] = await this.db
      .select({
        runs: sql<number>`count(*)::int`,
        openSteps: countSteps(stepOpen),
        unassignedSteps: countSteps(sql`${stepOpen} and not ${eligible}`),
        lateSteps: countSteps(sql`${stepOpen} and ${isoField('due')} and (step ->> 'due') collate "C" < ${now.toISOString()}`),
        completedSteps: countSteps(stepDone),
        completedWithOriginalDue: countSteps(sql`${stepDone} and ${isoField('originalDue')}`),
        completedOnTime: countSteps(onTime),
        hours: sql<number>`coalesce(sum((
          select sum((step ->> 'hours')::numeric) from jsonb_array_elements(${payloadSteps}) as step
          where jsonb_typeof(step -> 'hours') = 'number'
        )), 0)::float8`,
      })
      .from(processRuns)
      .where(and(...conditions));
    return row ?? { runs: 0, openSteps: 0, unassignedSteps: 0, lateSteps: 0, completedSteps: 0, completedWithOriginalDue: 0, completedOnTime: 0, hours: 0 };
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
