import type { AuditActor, AuditEntry } from '../../src/modules/audit/audit.service.js';
import type {
  CustomerRecord,
  CustomersRepository,
  CustomersTxScope,
  CustomersUnitOfWork,
  CustomerValues,
  ImportedCustomerRow,
  ListCustomersFilter,
} from '../../src/modules/customers/customers.repository.js';
import type { ImportSource } from '../../src/modules/customers/customers.schemas.js';

interface State {
  customers: Map<string, CustomerRecord>;
  audit: { actor: AuditActor; entry: AuditEntry }[];
}

let seq = 0;
const nextId = () => `00000000-0000-4000-a000-${String(++seq).padStart(12, '0')}`;
const sameValues = (a: Omit<CustomerValues, 'attributes'> & { attributes: Record<string, unknown> }, b: CustomerValues) =>
  (['name', 'document', 'active', 'address', 'city', 'contact', 'email', 'phone'] as const).every((k) => a[k] === b[k]) &&
  JSON.stringify(a.attributes) === JSON.stringify(b.attributes);

class FakeCustomersRepository implements CustomersRepository {
  /** Chamadas de upsert recebidas (para conferir a normalização feita pelo service). */
  upsertCalls: { organizationId: string; source: ImportSource; rows: ImportedCustomerRow[] }[] = [];

  constructor(private readonly state: () => State) {}

  async list(organizationId: string, filter: ListCustomersFilter) {
    const q = filter.q?.toLowerCase();
    return [...this.state().customers.values()]
      .filter((c) => c.organizationId === organizationId)
      .filter((c) => filter.active === undefined || c.active === filter.active)
      .filter((c) => !q || c.name.toLowerCase().includes(q) || c.document.toLowerCase().includes(q))
      .sort((a, b) => (a.name === b.name ? a.id.localeCompare(b.id) : a.name < b.name ? -1 : 1))
      .filter((c) => !filter.after || c.name > filter.after.name || (c.name === filter.after.name && c.id > filter.after.id))
      .slice(0, filter.take);
  }

  async insertManual(organizationId: string, values: CustomerValues, at: Date) {
    const row: CustomerRecord = { id: nextId(), organizationId, source: 'manual', sourceId: null, ...values, revision: 1, createdAt: at, updatedAt: at };
    this.state().customers.set(row.id, row);
    return row;
  }

  async upsertImported(organizationId: string, source: ImportSource, rows: ImportedCustomerRow[], at: Date) {
    this.upsertCalls.push({ organizationId, source, rows });
    let created = 0;
    let updated = 0;
    for (const { sourceId, keepAttributes, ...input } of rows) {
      const existing = [...this.state().customers.values()].find((c) => c.organizationId === organizationId && c.source === source && c.sourceId === sourceId);
      const values = existing && keepAttributes ? { ...input, attributes: existing.attributes as Record<string, string> } : input;
      if (!existing) {
        const row: CustomerRecord = { id: nextId(), organizationId, source, sourceId, ...values, revision: 1, createdAt: at, updatedAt: at };
        this.state().customers.set(row.id, row);
        created++;
      } else if (!sameValues(existing, values)) {
        this.state().customers.set(existing.id, { ...existing, ...values, revision: existing.revision + 1, updatedAt: at });
        updated++;
      }
    }
    return { created, updated };
  }
}

/** Fake com transação simulada: em erro, o estado volta ao que era antes de `run`. */
export class FakeCustomersUnitOfWork implements CustomersUnitOfWork {
  state: State = { customers: new Map(), audit: [] };
  readonly repo = new FakeCustomersRepository(() => this.state);

  async run<T>(fn: (scope: CustomersTxScope) => Promise<T>): Promise<T> {
    const snapshot: State = { customers: new Map(this.state.customers), audit: [...this.state.audit] };
    try {
      return await fn({ repo: this.repo, audit: async (actor, entry) => void this.state.audit.push({ actor, entry }) });
    } catch (error) {
      this.state = snapshot;
      throw error;
    }
  }
}
