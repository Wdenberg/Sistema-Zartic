import type { AuditActor, AuditEntry } from '../../src/modules/audit/audit.service.js';
import type { AuvoTxScope, AuvoUnitOfWork, ConnectionSecretRecord, ConnectionSecretsRepository } from '../../src/modules/integrations/auvo/auvo.repository.js';

interface State {
  /** Chave `organizationId:provider`. */
  secrets: Map<string, ConnectionSecretRecord>;
  audit: { actor: AuditActor; entry: AuditEntry }[];
}

class FakeConnectionSecretsRepository implements ConnectionSecretsRepository {
  constructor(private readonly state: () => State) {}

  async find(organizationId: string, provider: string) {
    return this.state().secrets.get(`${organizationId}:${provider}`) ?? null;
  }

  async organizationsWith(provider: string) {
    return [...this.state().secrets.keys()]
      .filter((key) => key.endsWith(`:${provider}`))
      .map((key) => key.slice(0, -provider.length - 1))
      .sort();
  }

  async upsert(organizationId: string, provider: string, sealed: string, testedAt: Date) {
    const key = `${organizationId}:${provider}`;
    const replaced = this.state().secrets.has(key);
    this.state().secrets.set(key, { sealed, testedAt });
    return { replaced };
  }
}

/** Unidade de trabalho em memória: `run` trabalha numa cópia e só publica se o callback terminar sem erro. */
export class FakeAuvoUnitOfWork implements AuvoUnitOfWork {
  state: State = { secrets: new Map(), audit: [] };
  readonly repo = new FakeConnectionSecretsRepository(() => this.state);

  async run<T>(fn: (scope: AuvoTxScope) => Promise<T>): Promise<T> {
    const draft: State = { secrets: new Map(this.state.secrets), audit: [...this.state.audit] };
    const result = await fn({
      repo: new FakeConnectionSecretsRepository(() => draft),
      audit: async (actor, entry) => {
        draft.audit.push({ actor, entry });
      },
    });
    this.state = draft;
    return result;
  }
}
