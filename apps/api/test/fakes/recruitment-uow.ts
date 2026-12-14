import type { AuditActor, AuditEntry } from '../../src/modules/audit/audit.service.js';
import type {
  InsertedItem,
  ListItemsFilter,
  NewRecruitmentItem,
  RecruitmentItemRecord,
  RecruitmentRepository,
  RecruitmentTxScope,
  RecruitmentUnitOfWork,
} from '../../src/modules/recruitment/recruitment.repository.js';
import type { RecruitmentKind } from '../../src/modules/recruitment/recruitment.schemas.js';

interface StoredItem extends RecruitmentItemRecord {
  organizationId: string;
}

interface State {
  items: Map<string, StoredItem>;
  audit: { actor: AuditActor; entry: AuditEntry }[];
}

const key = (organizationId: string, kind: string, id: string) => `${organizationId}|${kind}|${id}`;
/** Mesmo formato do `to_char(... 'US')` do repositório: milissegundos do JS + "000". */
const cursorAt = (d: Date) => d.toISOString().replace('Z', '000Z');
const clone = <T>(v: T): T => structuredClone(v);

/** Ordem `(updated_at desc, kind desc, id desc)`. */
function compareDesc(a: { cursorAt: string; kind: string; id: string }, b: { cursorAt: string; kind: string; id: string }) {
  if (a.cursorAt !== b.cursorAt) return a.cursorAt < b.cursorAt ? 1 : -1;
  if (a.kind !== b.kind) return a.kind < b.kind ? 1 : -1;
  if (a.id !== b.id) return a.id < b.id ? 1 : -1;
  return 0;
}

class FakeRecruitmentRepository implements RecruitmentRepository {
  constructor(private readonly state: () => State) {}

  async list(organizationId: string, filter: ListItemsFilter) {
    return [...this.state().items.values()]
      .filter((r) => r.organizationId === organizationId && filter.kinds.includes(r.kind))
      .sort(compareDesc)
      .filter((r) => !filter.before || compareDesc(r, { cursorAt: filter.before.at, kind: filter.before.kind, id: filter.before.id }) > 0)
      .slice(0, filter.take)
      .map(({ organizationId: _org, ...r }) => clone(r));
  }

  async find(organizationId: string, kind: RecruitmentKind, id: string) {
    const row = this.state().items.get(key(organizationId, kind, id));
    if (!row) return null;
    const { organizationId: _org, ...rest } = row;
    return clone(rest);
  }

  async insertIfAbsent(organizationId: string, items: readonly NewRecruitmentItem[], at: Date) {
    const inserted: InsertedItem[] = [];
    for (const item of items) {
      const k = key(organizationId, item.kind, item.id);
      if (this.state().items.has(k)) continue;
      const row: StoredItem = { organizationId, kind: item.kind, id: item.id, payload: clone(item.payload), revision: 1, createdAt: at, updatedAt: at, cursorAt: cursorAt(at) };
      this.state().items.set(k, row);
      inserted.push({ kind: row.kind, id: row.id, revision: 1, createdAt: at, updatedAt: at, cursorAt: row.cursorAt });
    }
    return inserted;
  }

  async update(organizationId: string, kind: RecruitmentKind, id: string, revision: number, payload: unknown, at: Date) {
    const k = key(organizationId, kind, id);
    const row = this.state().items.get(k);
    if (!row || row.revision !== revision) return null;
    const next: StoredItem = { ...row, payload: clone(payload), revision: row.revision + 1, updatedAt: at, cursorAt: cursorAt(at) };
    this.state().items.set(k, next);
    const { organizationId: _org, ...rest } = next;
    return clone(rest);
  }
}

/** Fake com transação simulada: em erro, o estado volta ao que era antes de `run`. */
export class FakeRecruitmentUnitOfWork implements RecruitmentUnitOfWork {
  state: State = { items: new Map(), audit: [] };
  readonly repo = new FakeRecruitmentRepository(() => this.state);

  /** Grava um item direto no estado (ex.: payload ilegível vindo de migração). */
  seed(organizationId: string, kind: RecruitmentKind, id: string, payload: unknown, at: Date, revision = 1) {
    this.state.items.set(key(organizationId, kind, id), { organizationId, kind, id, payload, revision, createdAt: at, updatedAt: at, cursorAt: cursorAt(at) });
  }

  count(organizationId: string, kind?: RecruitmentKind) {
    return [...this.state.items.values()].filter((r) => r.organizationId === organizationId && (!kind || r.kind === kind)).length;
  }

  async run<T>(fn: (scope: RecruitmentTxScope) => Promise<T>): Promise<T> {
    const snapshot: State = { items: new Map(this.state.items), audit: [...this.state.audit] };
    try {
      return await fn({ repo: this.repo, audit: async (actor, entry) => void this.state.audit.push({ actor, entry }) });
    } catch (error) {
      this.state = snapshot;
      throw error;
    }
  }
}
