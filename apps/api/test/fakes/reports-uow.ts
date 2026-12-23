import type { AuditActor, AuditEntry } from '../../src/modules/audit/audit.service.js';
import type {
  NotesRecord,
  ReportCustomer,
  ReportOperationRecord,
  ReportsRepository,
  ReportsTxScope,
  ReportsUnitOfWork,
  ReviewRecord,
  SyncStateRow,
} from '../../src/modules/reports/reports.repository.js';

interface State {
  customers: Map<string, ReportCustomer & { organizationId: string }>;
  operations: Map<string, ReportOperationRecord>;
  reviews: Map<string, ReviewRecord & { organizationId: string; reviewedBy: string }>;
  notes: Map<string, NotesRecord & { organizationId: string }>;
  syncStates: (SyncStateRow & { organizationId: string })[];
  audit: { actor: AuditActor; entry: AuditEntry }[];
}

const notesKey = (org: string, customerId: string, start: string, end: string) => `${org}:${customerId}:${start}:${end}`;
const clone = (s: State): State => ({
  customers: new Map(s.customers),
  operations: new Map(s.operations),
  reviews: new Map([...s.reviews].map(([k, v]) => [k, { ...v }])),
  notes: new Map([...s.notes].map(([k, v]) => [k, { ...v }])),
  syncStates: [...s.syncStates],
  audit: [...s.audit],
});

class FakeReportsRepository implements ReportsRepository {
  calls = { listOperations: 0 };
  constructor(private readonly state: () => State) {}

  async findCustomer(organizationId: string, customerId: string) {
    const c = this.state().customers.get(customerId);
    if (!c || c.organizationId !== organizationId) return null;
    return { id: c.id, name: c.name, source: c.source, sourceId: c.sourceId, address: c.address, city: c.city };
  }

  async listOperations(organizationId: string, customerId: string, end: Date, months: string[]) {
    this.calls.listOperations++;
    const state = this.state();
    return [...state.operations.values()]
      .filter((o) => o.organizationId === organizationId && o.customerId === customerId)
      .filter((o) => (o.scheduledAt ? o.scheduledAt < end : months.includes(o.sourcePeriod)))
      .sort((a, b) => (a.scheduledAt?.getTime() ?? Infinity) - (b.scheduledAt?.getTime() ?? Infinity) || a.kind.localeCompare(b.kind) || a.sourceId.localeCompare(b.sourceId))
      .map((operation) => {
        const r = state.reviews.get(operation.id);
        return { operation, review: r && r.organizationId === organizationId ? { operationId: r.operationId, payload: r.payload, revision: r.revision, updatedAt: r.updatedAt } : null };
      });
  }

  async listSyncStates(organizationId: string, months: string[]) {
    return this.state()
      .syncStates.filter((s) => s.organizationId === organizationId && months.includes(s.period) && (s.resource === 'tasks' || s.resource === 'tickets'))
      .map(({ organizationId: _org, ...s }) => s);
  }

  async findNotes(organizationId: string, customerId: string, startDate: string, endDate: string) {
    const n = this.state().notes.get(notesKey(organizationId, customerId, startDate, endDate));
    return n ? { customerId: n.customerId, startDate: n.startDate, endDate: n.endDate, payload: n.payload, revision: n.revision, updatedAt: n.updatedAt } : null;
  }

  async findOperation(organizationId: string, operationId: string) {
    const o = this.state().operations.get(operationId);
    return o && o.organizationId === organizationId ? { id: o.id, customerId: o.customerId } : null;
  }

  async findReview(organizationId: string, operationId: string) {
    const r = this.state().reviews.get(operationId);
    return r && r.organizationId === organizationId ? { operationId: r.operationId, payload: r.payload, revision: r.revision, updatedAt: r.updatedAt } : null;
  }

  async insertReview(organizationId: string, operationId: string, payload: unknown, reviewedBy: string, at: Date) {
    const reviews = this.state().reviews;
    if (reviews.has(operationId)) return null;
    const row = { organizationId, operationId, payload, reviewedBy, revision: 1, updatedAt: at };
    reviews.set(operationId, row);
    return { operationId, payload, revision: 1, updatedAt: at };
  }

  async updateReview(organizationId: string, operationId: string, revision: number, payload: unknown, reviewedBy: string, at: Date) {
    const current = this.state().reviews.get(operationId);
    if (!current || current.organizationId !== organizationId || current.revision !== revision) return null;
    Object.assign(current, { payload, reviewedBy, revision: revision + 1, updatedAt: at });
    return { operationId, payload, revision: revision + 1, updatedAt: at };
  }

  async insertNotes(organizationId: string, customerId: string, startDate: string, endDate: string, payload: unknown, at: Date) {
    const key = notesKey(organizationId, customerId, startDate, endDate);
    const notes = this.state().notes;
    if (notes.has(key)) return null;
    const row = { organizationId, customerId, startDate, endDate, payload, revision: 1, updatedAt: at };
    notes.set(key, row);
    return { customerId, startDate, endDate, payload, revision: 1, updatedAt: at };
  }

  async updateNotes(organizationId: string, customerId: string, startDate: string, endDate: string, revision: number, payload: unknown, at: Date) {
    const current = this.state().notes.get(notesKey(organizationId, customerId, startDate, endDate));
    if (!current || current.revision !== revision) return null;
    Object.assign(current, { payload, revision: revision + 1, updatedAt: at });
    return { customerId, startDate, endDate, payload, revision: revision + 1, updatedAt: at };
  }
}

/** Unidade de trabalho em memória: `run` trabalha numa cópia e só publica se não houver erro (como a transação). */
export class FakeReportsUnitOfWork implements ReportsUnitOfWork {
  state: State = { customers: new Map(), operations: new Map(), reviews: new Map(), notes: new Map(), syncStates: [], audit: [] };
  readonly reports = new FakeReportsRepository(() => this.state);

  async run<T>(fn: (scope: ReportsTxScope) => Promise<T>): Promise<T> {
    const draft = clone(this.state);
    const result = await fn({
      reports: new FakeReportsRepository(() => draft),
      audit: async (actor, entry) => {
        draft.audit.push({ actor, entry });
      },
    });
    this.state = draft;
    return result;
  }

  addCustomer(organizationId: string, id: string, name = 'Cliente fictício', sourceId: string | null = '101', city: string | null = null) {
    this.state.customers.set(id, { organizationId, id, name, source: 'auvo', sourceId, address: null, city });
  }

  addOperation(op: Partial<ReportOperationRecord> & Pick<ReportOperationRecord, 'id' | 'organizationId' | 'sourceId'>) {
    const at = new Date('2026-10-01T00:00:00Z');
    this.state.operations.set(op.id, {
      customerId: null,
      kind: 'task',
      source: 'auvo',
      sourcePeriod: '2026-10',
      status: null,
      stage: null,
      scheduledAt: null,
      closedAt: null,
      payload: {},
      technicalDetail: null,
      createdAt: at,
      updatedAt: at,
      ...op,
    });
  }

  addSyncState(organizationId: string, row: Partial<SyncStateRow> & Pick<SyncStateRow, 'resource' | 'period' | 'status'>) {
    this.state.syncStates.push({ organizationId, count: null, upstreamStatus: null, errorMessage: null, updatedAt: new Date('2026-10-26T14:00:00Z'), ...row });
  }

  setReview(organizationId: string, operationId: string, payload: unknown, revision = 1) {
    this.state.reviews.set(operationId, { organizationId, operationId, payload, reviewedBy: 'u', revision, updatedAt: new Date('2026-10-20T00:00:00Z') });
  }
}
