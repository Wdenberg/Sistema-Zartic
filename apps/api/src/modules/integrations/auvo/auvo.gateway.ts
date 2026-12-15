import { AUVO_BASE_URL, AuvoClient, AuvoError, createAuvoTokenCache, type AuvoClientOptions, type AuvoCredentials } from './auvo.client.js';

/** Porta do Auvo usada pelo serviço de integrações: os testes do serviço trocam por um fake. */
export interface AuvoGateway {
  /**
   * RF-30: login + uma página de `GET /v2/customers`, numa sessão isolada (não reaproveita nem grava o JWT
   * da organização). Lança `AuvoError` se o Auvo recusar.
   */
  verifyCredentials(credentials: AuvoCredentials): Promise<void>;
  /** RF-23: todos os clientes do Auvo, crus, página a página (somente leitura). */
  listCustomers(organizationId: string, credentials: AuvoCredentials): Promise<unknown[]>;
  /** RF-31: tarefas finalizadas ou chamados da competência `YYYY-MM`, crus (até 40 páginas). */
  listOperations(organizationId: string, credentials: AuvoCredentials, resource: 'tasks' | 'tickets', period: string): Promise<unknown[]>;
  /**
   * D3: as primeiras `maxPages` páginas de chamados da competência, crus, com interações, mudanças de situação e
   * campos personalizados. Para no limite, sem erro.
   */
  sampleTickets(organizationId: string, credentials: AuvoCredentials, period: string, maxPages: number): Promise<unknown[]>;
  /** RF-33: ficha de uma OS (`GET /v2/tasks/{id}`), o objeto `result` cru. */
  getTask(organizationId: string, credentials: AuvoCredentials, taskId: string): Promise<Record<string, unknown>>;
  /** Esquece o JWT da organização (credenciais trocadas). */
  forget(organizationId: string): void;
}

export type AuvoGatewayOptions = Omit<AuvoClientOptions, 'tokenCache'>;

/** Uma instância por processo: o cache de JWT por organização vive aqui (ADR-009). */
export function createAuvoGateway(options: AuvoGatewayOptions): AuvoGateway {
  const tokenCache = createAuvoTokenCache();
  return {
    async verifyCredentials(credentials) {
      // Sessão nova a cada teste, como na versão Sites: valida as duas credenciais sem reaproveitar um JWT anterior.
      const client = new AuvoClient('verify', credentials, { ...options, tokenCache: createAuvoTokenCache() });
      const probe = await client.get(new URL(`${AUVO_BASE_URL}/customers?page=1&pageSize=1`));
      const diagnostic = { resource: 'customers' as const, upstreamStatus: probe.status, page: 1 };
      if (!probe.ok) {
        await probe.body?.cancel().catch(() => undefined);
        throw new AuvoError('As credenciais autenticaram, mas o Auvo não permitiu consultar clientes. Confira as permissões da API.', diagnostic);
      }
      const body: unknown = await probe.json().catch(() => null);
      const list = (body as { result?: { entityList?: unknown } } | null)?.result?.entityList;
      if (!Array.isArray(list)) throw new AuvoError('A consulta de clientes retornou um formato não reconhecido.', diagnostic);
    },
    listCustomers: (organizationId, credentials) => new AuvoClient(organizationId, credentials, { ...options, tokenCache }).pages('customers'),
    listOperations: (organizationId, credentials, resource, period) =>
      new AuvoClient(organizationId, credentials, { ...options, tokenCache }).pages(resource, { month: period }),
    sampleTickets: (organizationId, credentials, period, maxPages) =>
      new AuvoClient(organizationId, credentials, { ...options, tokenCache }).pages('tickets', { month: period, maxPages, sample: true, ticketDetails: true }),
    async getTask(organizationId, credentials, taskId) {
      const client = new AuvoClient(organizationId, credentials, { ...options, tokenCache });
      const response = await client.get(new URL(`${AUVO_BASE_URL}/tasks/${encodeURIComponent(taskId)}`));
      const diagnostic = { resource: 'task' as const, upstreamStatus: response.status };
      if (!response.ok) {
        await response.body?.cancel().catch(() => undefined);
        throw new AuvoError(`O Auvo não retornou a ficha desta OS (HTTP ${response.status}).`, diagnostic);
      }
      const body: unknown = await response.json().catch(() => null);
      const result = (body as { result?: unknown } | null)?.result;
      if (typeof result !== 'object' || result === null || Array.isArray(result)) {
        throw new AuvoError('A ficha retornou em formato não reconhecido. Complete a análise a partir da OS no Auvo.', diagnostic);
      }
      return result as Record<string, unknown>;
    },
    forget: (organizationId) => void tokenCache.delete(organizationId),
  };
}
