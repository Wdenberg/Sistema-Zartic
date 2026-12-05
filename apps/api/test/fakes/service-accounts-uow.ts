import type { AuditActor, AuditEntry } from '../../src/modules/audit/audit.service.js';
import type {
  NewServiceAccount,
  ServiceAccountRecord,
  ServiceAccountsRepository,
  ServiceAccountsTxScope,
  ServiceAccountsUnitOfWork,
} from '../../src/modules/service-accounts/service-accounts.repository.js';

type StoredAccount = ServiceAccountRecord & { keyHash: string };

interface State {
  orgs: Set<string>;
  accounts: Map<string, StoredAccount>;
  audit: { actor: AuditActor; entry: AuditEntry }[];
}

let seq = 0;
const nextId = () => `00000000-0000-4000-a000-${String(++seq).padStart(12, '0')}`;

/** Como o repositório real, nunca devolve o hash: só as colunas de `ServiceAccountRecord`. */
function publicView(a: StoredAccount): ServiceAccountRecord {
  const { keyHash: _keyHash, ...rest } = a;
  return structuredClone(rest);
}

class FakeServiceAccountsRepository implements ServiceAccountsRepository {
  constructor(private readonly state: () => State) {}

  async list(organizationId: string) {
    return [...this.state().accounts.values()]
      .filter((a) => a.organizationId === organizationId)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : -1))
      .map(publicView);
  }
  async findById(organizationId: string, id: string) {
    const a = this.state().accounts.get(id);
    return a && a.organizationId === organizationId ? publicView(a) : null;
  }
  async insert(row: NewServiceAccount) {
    const account: StoredAccount = {
      id: nextId(),
      organizationId: row.organizationId,
      name: row.name,
      keyPrefix: row.keyPrefix,
      keyHash: row.keyHash,
      scopes: [...row.scopes],
      status: 'active',
      expiresAt: row.expiresAt,
      lastUsedAt: null,
      revokedAt: null,
      createdBy: row.createdBy,
      createdAt: row.at,
      updatedAt: row.at,
    };
    this.state().accounts.set(account.id, account);
    return publicView(account);
  }
  async revoke(organizationId: string, id: string, at: Date) {
    const a = this.state().accounts.get(id);
    if (!a || a.organizationId !== organizationId || a.status !== 'active') return false;
    a.status = 'revoked';
    a.revokedAt = at;
    a.updatedAt = at;
    return true;
  }
  async organizationExists(id: string) {
    return this.state().orgs.has(id);
  }
}

/** Unidade de trabalho em memória com rollback (estado e auditoria voltam se `run` lançar). */
export class FakeServiceAccountsUnitOfWork implements ServiceAccountsUnitOfWork {
  state: State = { orgs: new Set(), accounts: new Map(), audit: [] };
  readonly repo: ServiceAccountsRepository = new FakeServiceAccountsRepository(() => this.state);

  async run<T>(fn: (scope: ServiceAccountsTxScope) => Promise<T>): Promise<T> {
    const snapshot = structuredClone(this.state);
    const scope: ServiceAccountsTxScope = {
      repo: this.repo,
      audit: async (actor, entry) => {
        this.state.audit.push({ actor: structuredClone({ ...actor, scopes: undefined }) as AuditActor, entry: structuredClone(entry) });
      },
    };
    try {
      return await fn(scope);
    } catch (error) {
      this.state = snapshot;
      throw error;
    }
  }

  get audit() {
    return this.state.audit;
  }

  stored(id: string) {
    return this.state.accounts.get(id);
  }
}
