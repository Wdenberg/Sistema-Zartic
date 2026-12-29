import type { AuditActor, AuditEntry } from '../../src/modules/audit/audit.service.js';
import type {
  InsertedItem,
  ListItemsFilter,
  NewRecruitmentItem,
  PositionPage,
  RecruitmentItemRecord,
  RecruitmentRepository,
  RecruitmentTxScope,
  RecruitmentUnitOfWork,
  TriageFilter,
  TriageRecord,
} from '../../src/modules/recruitment/recruitment.repository.js';
import { RADIUS_KM, type Base, type DistanceGroup, type RecruitmentKind } from '../../src/modules/recruitment/recruitment.schemas.js';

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

type Loose = Record<string, unknown>;
const num = (v: unknown) => (typeof v === 'number' ? v : null);
/** RN-54 em JS, só para o fake (a implementação real é o SQL do repositório; a integração confere as duas juntas). */
const fakeScore = (p: Loose) => (num(p.stability) === 1 ? 40 : 0) + (num(p.operations) ?? 0) * 15 + (num(p.education) === 2 ? 15 : num(p.education) === 1 ? 10 : 0);
function fakeGroup(p: Loose, base: Base): DistanceGroup {
  const d = num((p.distance as Loose | undefined)?.[base]);
  return d === null ? 1 : d <= RADIUS_KM ? 0 : 2;
}
const text = (v: unknown) => (typeof v === 'string' ? v : '');
const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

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

  private rows(organizationId: string, kind: RecruitmentKind) {
    return [...this.state().items.values()].filter((r) => r.organizationId === organizationId && r.kind === kind);
  }

  /** O fake não aplica `q` (RF-65): a busca é do SQL, conferida na integração. */
  async triage(organizationId: string, filter: TriageFilter, page: PositionPage) {
    return this.rows(organizationId, 'candidate')
      .map((r) => ({ r, p: r.payload as Loose }))
      .map(({ r, p }) => ({ r, p, score: fakeScore(p), group: fakeGroup(p, filter.base) }))
      .filter(({ r, p, group }) => {
        if (filter.id && r.id !== filter.id) return false;
        if (filter.selection && p.selection !== filter.selection) return false;
        if (filter.reviewStatus && p.reviewStatus !== filter.reviewStatus) return false;
        if (filter.criterion === 'near') return group === 0;
        if (filter.criterion === 'pending') return group === 1;
        if (filter.criterion === 'far') return group === 2;
        if (filter.criterion === 'stable') return num(p.stability) === 1;
        return true;
      })
      .sort((a, b) => a.group - b.group || b.score - a.score || byText(text(a.p.name), text(b.p.name)) || byText(a.r.id, b.r.id))
      .slice(page.offset, page.offset + page.take)
      .map(({ r: { organizationId: _org, ...r }, score, group }): TriageRecord => ({ ...clone(r), score, distanceGroup: group }));
  }

  async triageCounts(organizationId: string, filter: { base: Base; selection?: string }) {
    const rows = this.rows(organizationId, 'candidate')
      .map((r) => r.payload as Loose)
      .filter((p) => !filter.selection || p.selection === filter.selection);
    return {
      total: rows.length,
      stable: rows.filter((p) => num(p.stability) === 1).length,
      directOperations: rows.filter((p) => num(p.operations) === 3).length,
      distancePending: rows.filter((p) => fakeGroup(p, filter.base) === 1).length,
    };
  }

  async assessments(organizationId: string, filter: { role?: string }, page: PositionPage) {
    return this.rows(organizationId, 'assessment')
      .filter((r) => !filter.role || (r.payload as Loose).role === filter.role)
      .sort((a, b) => {
        const pa = a.payload as Loose;
        const pb = b.payload as Loose;
        return byText(text(pa.role), text(pb.role)) || (num(pb.score) ?? -Infinity) - (num(pa.score) ?? -Infinity) || byText(text(pa.name), text(pb.name)) || byText(a.id, b.id);
      })
      .slice(page.offset, page.offset + page.take)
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
