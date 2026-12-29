import { randomUUID } from 'node:crypto';
import type { AuditActor, AuditEntry } from '../../src/modules/audit/audit.service.js';
import type {
  AssigneeRecord,
  ListRunsFilter,
  NewFileRow,
  ProcessesRepository,
  ProcessesTxScope,
  ProcessesUnitOfWork,
  ProcessesSummaryRecord,
  ProcessFileRecord,
  ProcessRunRecord,
} from '../../src/modules/processes/processes.repository.js';

interface FakeUser extends AssigneeRecord {
  organizationId: string;
  status: 'invited' | 'active' | 'suspended';
}

interface StoredFile extends Omit<ProcessFileRecord, 'uploadedByName'> {
  organizationId: string;
}

interface State {
  runs: Map<string, Omit<ProcessRunRecord, 'cursorAt'>>;
  files: Map<string, StoredFile>;
  users: FakeUser[];
  audit: { actor: AuditActor; entry: AuditEntry }[];
}

/** Mesmo formato do repositório real: microssegundos em UTC (o fake só tem milissegundos). */
const cursorAt = (d: Date) => d.toISOString().replace('Z', '000Z');
const withCursor = (run: Omit<ProcessRunRecord, 'cursorAt'>): ProcessRunRecord => ({ ...run, payload: structuredClone(run.payload), cursorAt: cursorAt(run.updatedAt) });
const clone = (s: State): State => ({
  runs: new Map([...s.runs].map(([k, v]) => [k, { ...v, payload: structuredClone(v.payload) }])),
  files: new Map([...s.files].map(([k, v]) => [k, { ...v }])),
  users: s.users.map((u) => ({ ...u })),
  audit: [...s.audit],
});
const eligible = (u: FakeUser) => u.status === 'active' || u.role === 'owner';

class FakeProcessesRepository implements ProcessesRepository {
  constructor(
    private readonly state: () => State,
    private readonly hooks: { beforeInsertFile?: () => void },
  ) {}

  /** Filtros recebidos. O fake não aplica `q` nem `situation`: as regras são do SQL, conferidas na integração. */
  readonly listFilters: ListRunsFilter[] = [];

  async listRuns(organizationId: string, filter: ListRunsFilter) {
    this.listFilters.push(filter);
    return [...this.state().runs.values()]
      .filter((r) => r.organizationId === organizationId)
      .filter((r) => !filter.sector || r.sector === filter.sector)
      .filter((r) => !filter.excludeSector || r.sector !== filter.excludeSector)
      .map(withCursor)
      .filter((r) => !filter.before || r.cursorAt < filter.before.at || (r.cursorAt === filter.before.at && r.id < filter.before.id))
      .sort((a, b) => b.cursorAt.localeCompare(a.cursorAt) || b.id.localeCompare(a.id))
      .slice(0, filter.take);
  }

  /** Mesmas regras da consulta real (RF-53); datas fora do formato UTC da API não entram na conta. */
  async summary(organizationId: string, filter: { excludeSector?: string }, now: Date): Promise<ProcessesSummaryRecord> {
    const iso = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?Z$/.test(v);
    const runs = [...this.state().runs.values()].filter((r) => r.organizationId === organizationId && (!filter.excludeSector || r.sector !== filter.excludeSector));
    const steps = runs.flatMap((r) => ((r.payload as { steps?: unknown }).steps as Record<string, unknown>[] | undefined) ?? []);
    const done = (s: Record<string, unknown>) => s.status === 'Concluída';
    const open = steps.filter((s) => !done(s));
    const completed = steps.filter(done);
    const eligibleIds = new Set(this.state().users.filter((u) => u.organizationId === organizationId && eligible(u)).map((u) => u.id));
    const withOriginal = completed.filter((s) => iso(s.originalDue));
    return {
      runs: runs.length,
      openSteps: open.length,
      unassignedSteps: open.filter((s) => typeof s.assignee !== 'string' || !eligibleIds.has(s.assignee)).length,
      lateSteps: open.filter((s) => iso(s.due) && s.due < now.toISOString()).length,
      completedSteps: completed.length,
      completedWithOriginalDue: withOriginal.length,
      completedOnTime: withOriginal.filter((s) => iso(s.completedAt) && s.completedAt <= (s.originalDue as string)).length,
      hours: steps.reduce((sum, s) => sum + (typeof s.hours === 'number' ? s.hours : 0), 0),
    };
  }

  async findRun(organizationId: string, id: string) {
    const run = this.state().runs.get(id);
    return run && run.organizationId === organizationId ? withCursor(run) : null;
  }

  async insertRun(row: { organizationId: string; sector: string; templateId: string; title: string; payload: unknown; at: Date }) {
    const run = { id: randomUUID(), organizationId: row.organizationId, sector: row.sector, templateId: row.templateId, title: row.title, payload: structuredClone(row.payload), revision: 1, createdAt: row.at, updatedAt: row.at };
    this.state().runs.set(run.id, run);
    return withCursor(run);
  }

  async updateRun(organizationId: string, id: string, expectedRevision: number, payload: unknown, at: Date) {
    const run = this.state().runs.get(id);
    if (!run || run.organizationId !== organizationId || run.revision !== expectedRevision) return null;
    Object.assign(run, { payload: structuredClone(payload), revision: run.revision + 1, updatedAt: at });
    return withCursor(run);
  }

  private toRecord(file: StoredFile): ProcessFileRecord {
    const { organizationId, ...rest } = file;
    const user = this.state().users.find((u) => u.organizationId === organizationId && u.id === file.uploadedBy);
    return { ...rest, uploadedByName: user?.name ?? null };
  }

  async listFiles(organizationId: string, runId: string) {
    return [...this.state().files.values()]
      .filter((f) => f.organizationId === organizationId && f.runId === runId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
      .map((f) => this.toRecord(f));
  }

  async countStepFiles(organizationId: string, runId: string, stepId: string) {
    return [...this.state().files.values()].filter((f) => f.organizationId === organizationId && f.runId === runId && f.stepId === stepId).length;
  }

  async findFile(organizationId: string, fileId: string) {
    const file = this.state().files.get(fileId);
    return file && file.organizationId === organizationId ? this.toRecord(file) : null;
  }

  async insertFile(row: NewFileRow) {
    this.hooks.beforeInsertFile?.();
    const run = this.state().runs.get(row.runId);
    // Como a FK composta: processo de outra organização não existe.
    if (!run || run.organizationId !== row.organizationId) throw new Error('fk_process_files__organization_id_run_id');
    const file: StoredFile = {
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
    };
    this.state().files.set(file.id, file);
    return this.toRecord(file);
  }

  async deleteFile(organizationId: string, fileId: string) {
    const file = this.state().files.get(fileId);
    if (!file || file.organizationId !== organizationId) return false;
    return this.state().files.delete(fileId);
  }

  async listAssignees(organizationId: string, limit: number) {
    return this.state()
      .users.filter((u) => u.organizationId === organizationId && eligible(u))
      .sort((a, b) => Number(b.role === 'owner') - Number(a.role === 'owner') || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
      .slice(0, limit)
      .map(({ id, name, role }) => ({ id, name, role }));
  }

  async findAssignee(organizationId: string, userId: string) {
    const u = this.state().users.find((x) => x.organizationId === organizationId && x.id === userId && eligible(x));
    return u ? { id: u.id, name: u.name, role: u.role } : null;
  }
}

/** Unidade de trabalho em memória: `run` trabalha numa cópia e só publica se não houver erro (como a transação). */
export class FakeProcessesUnitOfWork implements ProcessesUnitOfWork {
  state: State = { runs: new Map(), files: new Map(), users: [], audit: [] };
  /** Ganchos para simular falhas dentro da transação. */
  readonly hooks: { beforeInsertFile?: () => void } = {};
  readonly processes = new FakeProcessesRepository(() => this.state, this.hooks);

  async run<T>(fn: (scope: ProcessesTxScope) => Promise<T>): Promise<T> {
    const draft = clone(this.state);
    const result = await fn({
      processes: new FakeProcessesRepository(() => draft, this.hooks),
      audit: async (actor, entry) => {
        draft.audit.push({ actor, entry });
      },
    });
    this.state = draft;
    return result;
  }

  addUser(organizationId: string, user: { id: string; name: string; role?: 'owner' | 'member'; status?: FakeUser['status'] }) {
    this.state.users.push({ organizationId, role: 'member', status: 'active', ...user });
  }

  /** Grava um anexo direto no estado (sem passar pelo armazenamento). */
  addFile(organizationId: string, runId: string, stepId: string, id = randomUUID(), at = new Date('2026-12-01T00:00:00Z')) {
    this.state.files.set(id, {
      id,
      organizationId,
      runId,
      stepId,
      objectKey: `processes/${organizationId}/${runId}/${id}`,
      name: 'documento.pdf',
      mime: 'application/pdf',
      sizeBytes: 10,
      uploadedBy: null,
      createdAt: at,
    });
    return id;
  }
}
