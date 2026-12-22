import { foldAccents } from '../../src/infra/db/search.js';
import type { AuditActor, AuditEntry } from '../../src/modules/audit/audit.service.js';
import type {
  ListOperationsFilter,
  OperationRecord,
  OperationsRepository,
  OperationsTxScope,
  OperationsUnitOfWork,
  OperationUpsert,
  StoredOperation,
  SyncOutcome,
  SyncStateRecord,
  SyncStateRepository,
  SyncStateResource,
} from '../../src/modules/operations/operations.repository.js';

interface State {
  operations: Map<string, StoredOperation>;
  syncState: Map<string, SyncStateRecord & { organizationId: string }>;
  /** `organizationId:source:sourceId` → id do cliente (o que o repositório real lê de `customers`). */
  customers: Map<string, string>;
  /** id do cliente → nome (o que o join com `customers` traz na leitura). */
  customerNames: Map<string, string>;
  audit: { actor: AuditActor; entry: AuditEntry }[];
}

/** O mesmo que o repositório real: número exato, ou parte do responsável ou do cliente sem maiúsculas nem acentos. */
const fold = (v: string) => foldAccents(v).toLowerCase();
const matchesSearch = (r: StoredOperation, q: string, customerName: string | null) =>
  r.sourceId === q || [r.owner, customerName].some((v) => v !== null && fold(v).includes(fold(q)));

let seq = 0;
const nextId = () => `00000000-0000-4000-b000-${String(++seq).padStart(12, '0')}`;
const clone = (s: State): State => ({
  operations: new Map([...s.operations].map(([k, v]) => [k, { ...v }])),
  syncState: new Map([...s.syncState].map(([k, v]) => [k, { ...v }])),
  customers: new Map(s.customers),
  customerNames: new Map(s.customerNames),
  audit: [...s.audit],
});

class FakeOperationsRepository implements OperationsRepository {
  constructor(private readonly state: () => State) {}

  private read(r: StoredOperation): OperationRecord {
    return { ...r, customerName: (r.customerId && this.state().customerNames.get(r.customerId)) || null };
  }

  async list(organizationId: string, filter: ListOperationsFilter) {
    const key = (r: StoredOperation) => [r.scheduledAt?.getTime() ?? -Infinity, r.id] as const;
    return [...this.state().operations.values()]
      .filter((r) => r.organizationId === organizationId)
      .filter((r) => !filter.customerId || r.customerId === filter.customerId)
      .filter((r) => !filter.kind || r.kind === filter.kind)
      .filter((r) => !filter.from || (r.scheduledAt !== null && r.scheduledAt >= filter.from))
      .filter((r) => !filter.to || (r.scheduledAt !== null && r.scheduledAt < filter.to))
      .filter((r) => !filter.q || matchesSearch(r, filter.q, this.read(r).customerName))
      .sort((a, b) => {
        const [sa, ia] = key(a);
        const [sb, ib] = key(b);
        return sa === sb ? ib.localeCompare(ia) : sb - sa;
      })
      .filter((r) => {
        const after = filter.after;
        if (!after) return true;
        const [s, id] = key(r);
        const as = after.scheduledAt?.getTime() ?? -Infinity;
        return s < as || (s === as && id < after.id);
      })
      .slice(0, filter.take)
      .map((r) => this.read(r));
  }

  async findById(organizationId: string, id: string) {
    const r = this.state().operations.get(id);
    return r && r.organizationId === organizationId ? this.read(r) : null;
  }

  async upsertMany(organizationId: string, source: string, period: string, rows: OperationUpsert[], at: Date) {
    let created = 0;
    let updated = 0;
    for (const row of rows) {
      const customerId = (row.customerSourceId && this.state().customers.get(`${organizationId}:${source}:${row.customerSourceId}`)) || null;
      const existing = [...this.state().operations.values()].find(
        (r) => r.organizationId === organizationId && r.kind === row.kind && r.source === source && r.sourceId === row.sourceId,
      );
      if (existing) {
        Object.assign(existing, {
          customerId,
          sourcePeriod: period,
          status: row.status,
          owner: row.owner,
          scheduledAt: row.scheduledAt,
          closedAt: row.closedAt,
          payload: { ...(existing.payload as object), ...row.payload },
          technicalDetail: existing.technicalDetail ?? row.technicalDetail ?? null,
          updatedAt: at,
        });
        updated++;
      } else {
        const id = nextId();
        this.state().operations.set(id, {
          id,
          organizationId,
          customerId,
          kind: row.kind,
          source,
          sourceId: row.sourceId,
          sourcePeriod: period,
          status: row.status,
          owner: row.owner,
          scheduledAt: row.scheduledAt,
          closedAt: row.closedAt,
          payload: { ...row.payload },
          technicalDetail: row.technicalDetail ?? null,
          createdAt: at,
          updatedAt: at,
        });
        created++;
      }
    }
    return { created, updated };
  }

  async saveTechnicalDetail(organizationId: string, id: string, detail: unknown, ticketId: string | null, at: Date) {
    const r = this.state().operations.get(id);
    if (!r || r.organizationId !== organizationId) return null;
    r.technicalDetail = detail;
    if (ticketId) r.payload = { ...(r.payload as object), ticketId };
    r.updatedAt = at;
    return this.read(r);
  }
}

class FakeSyncStateRepository implements SyncStateRepository {
  constructor(private readonly state: () => State) {}

  async claim(organizationId: string, resource: SyncStateResource, period: string, at: Date, staleBefore: Date) {
    const key = `${organizationId}:${resource}:${period}`;
    const current = this.state().syncState.get(key);
    if (current && current.status === 'running' && current.startedAt && current.startedAt >= staleBefore) return null;
    const row = { organizationId, resource, period, status: 'running' as const, count: null, upstreamStatus: null, errorMessage: null, startedAt: at, finishedAt: null, updatedAt: at };
    this.state().syncState.set(key, row);
    return { ...row };
  }

  async finish(organizationId: string, resource: SyncStateResource, period: string, outcome: SyncOutcome, at: Date) {
    const row = this.state().syncState.get(`${organizationId}:${resource}:${period}`);
    if (!row) throw new Error('sync_state row missing after claim');
    Object.assign(row, { ...outcome, errorMessage: outcome.errorMessage?.slice(0, 500) ?? null, finishedAt: at, updatedAt: at });
    return { ...row };
  }

  async list(organizationId: string, filter: { from?: string; to?: string }) {
    return [...this.state().syncState.values()]
      .filter((r) => r.organizationId === organizationId && (!filter.from || r.period >= filter.from) && (!filter.to || r.period <= filter.to))
      .sort((a, b) => (a.period === b.period ? a.resource.localeCompare(b.resource) : b.period.localeCompare(a.period)));
  }
}

/** Unidade de trabalho em memória: `run` trabalha numa cópia e só publica se o callback terminar sem erro. */
export class FakeOperationsUnitOfWork implements OperationsUnitOfWork {
  state: State = { operations: new Map(), syncState: new Map(), customers: new Map(), customerNames: new Map(), audit: [] };
  readonly operations = new FakeOperationsRepository(() => this.state);
  readonly syncState = new FakeSyncStateRepository(() => this.state);

  async run<T>(fn: (scope: OperationsTxScope) => Promise<T>): Promise<T> {
    const draft = clone(this.state);
    const result = await fn({
      operations: new FakeOperationsRepository(() => draft),
      syncState: new FakeSyncStateRepository(() => draft),
      audit: async (actor, entry) => {
        draft.audit.push({ actor, entry });
      },
    });
    this.state = draft;
    return result;
  }
}
