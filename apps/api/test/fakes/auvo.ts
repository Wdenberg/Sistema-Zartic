/**
 * Auvo falso para testes: emula login, JWT e paginação de `/v2/customers` sem rede.
 * Nenhum teste chama a API real (AGENTS.md §5). Dados e credenciais são fictícios.
 */
export interface FakeAuvoCall {
  method: string;
  url: URL;
  /** Nomes em minúsculas. */
  headers: Record<string, string>;
  body: unknown;
  signal: AbortSignal | null;
}

export const jsonResponse = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Página do Auvo no formato real (`result.entityList` + `pageInformation`). */
export const auvoPage = (entityList: unknown[], meta?: { totalItems: number; pageSize: number; totalPages?: number }) =>
  jsonResponse({ result: { entityList, ...(meta ? { pageInformation: meta } : {}) } });

export const FAKE_CREDENTIALS = { apiKey: 'chave-ficticia-auvo', apiToken: 'token-ficticio-auvo' } as const;

export interface FakeAuvo {
  calls: FakeAuvoCall[];
  /** Credenciais aceitas no login. */
  credentials: { apiKey: string; apiToken: string };
  tokenTtlMs: number;
  /** Clientes servidos por `/v2/customers`, paginados conforme `page`/`pageSize` da URL. */
  customers: unknown[];
  /** Tarefas e chamados servidos por `/v2/tasks` e `/v2/tickets` (o filtro `paramFilter` não é aplicado). */
  tasks: unknown[];
  tickets: unknown[];
  /** Fichas de `GET /v2/tasks/{id}`; id ausente → 404. */
  taskDetails: Map<string, unknown>;
  /** JWTs aceitos nos GETs. Limpe para simular token invalidado do lado do Auvo. */
  validTokens: Set<string>;
  /** Responde antes do comportamento padrão; `undefined` segue o padrão. */
  intercept: ((call: FakeAuvoCall) => Response | Promise<Response> | undefined) | undefined;
  logins(): number;
  gets(): FakeAuvoCall[];
  fetch: typeof fetch;
}

export function fakeAuvo(opts: { clock?: () => Date } = {}): FakeAuvo {
  const clock = opts.clock ?? (() => new Date('2026-12-02T12:00:00.000Z'));
  const calls: FakeAuvoCall[] = [];
  let tokenSeq = 0;

  const auvo: FakeAuvo = {
    calls,
    credentials: { ...FAKE_CREDENTIALS },
    tokenTtlMs: 30 * 60_000,
    customers: [],
    tasks: [],
    tickets: [],
    taskDetails: new Map(),
    validTokens: new Set<string>(),
    intercept: undefined,

    logins: () => calls.filter((c) => c.url.pathname === '/v2/login').length,
    gets: () => calls.filter((c) => c.method === 'GET'),

    fetch: (async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      const headers = Object.fromEntries(new Headers(init?.headers).entries());
      const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
      const call: FakeAuvoCall = { method: init?.method ?? 'GET', url, headers, body, signal: init?.signal ?? null };
      calls.push(call);

      const forced = await auvo.intercept?.(call);
      if (forced) return forced;

      if (url.pathname === '/v2/login') {
        const sent = body as { apiKey?: string; apiToken?: string } | undefined;
        if (call.method !== 'POST') return jsonResponse({}, 405);
        if (sent?.apiKey !== auvo.credentials.apiKey || sent?.apiToken !== auvo.credentials.apiToken) return jsonResponse({ result: null }, 404);
        const accessToken = `jwt-ficticio-${++tokenSeq}`;
        auvo.validTokens.add(accessToken);
        return jsonResponse({ result: { accessToken, expiration: new Date(clock().getTime() + auvo.tokenTtlMs).toISOString() } });
      }

      const bearer = headers.authorization?.replace(/^Bearer /, '');
      if (!bearer || !auvo.validTokens.has(bearer)) return jsonResponse({ message: 'unauthorized' }, 401);

      const detail = /^\/v2\/tasks\/(\d+)$/.exec(url.pathname);
      if (detail) {
        const result = auvo.taskDetails.get(detail[1] ?? '');
        return result === undefined ? jsonResponse({ result: null }, 404) : jsonResponse({ result });
      }
      const all = { '/v2/customers': auvo.customers, '/v2/tasks': auvo.tasks, '/v2/tickets': auvo.tickets }[url.pathname];
      if (!all) return jsonResponse({}, 404);
      const page = Number(url.searchParams.get('page') ?? '1');
      const pageSize = Number(url.searchParams.get('pageSize') ?? '100');
      const totalItems = all.length;
      return auvoPage(all.slice((page - 1) * pageSize, page * pageSize), { totalItems, pageSize, totalPages: Math.max(1, Math.ceil(totalItems / pageSize)) });
    }) as typeof fetch,
  };
  return auvo;
}

/** Cliente do Auvo fictício, no formato cru da API. */
export const rawAuvoCustomer = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  description: `Cliente Fictício ${id}`,
  cpfCnpj: '00.000.000/0001-00',
  active: true,
  address: 'Rua Exemplo, 100',
  city: 'Cidade Teste',
  manager: 'Pessoa Contato',
  email: [`contato${id}@cliente.invalid`],
  phoneNumber: ['(00) 0000-0000'],
  externalId: `EXT-${id}`,
  ...extra,
});

/** Tarefa (OS) fictícia no formato cru da API: finalizada, com data local sem fuso. */
export const rawAuvoTask = (taskID: number, extra: Record<string, unknown> = {}) => ({
  taskID,
  customerId: 10,
  taskDate: '2026-10-03T08:00:00',
  creationDate: '2026-10-01T09:30:00',
  orientation: `Visita técnica fictícia ${taskID}`,
  userToName: 'Técnico Fictício',
  taskTypeDescription: 'Preventiva',
  taskStatus: 5,
  finished: true,
  ...extra,
});

/** Chamado fictício no formato cru da API. */
export const rawAuvoTicket = (id: number, extra: Record<string, unknown> = {}) => ({
  id,
  customerId: 10,
  title: `Chamado fictício ${id}`,
  creationDate: '2026-10-05T14:00:00',
  status: 'Aberto',
  responsableUserName: 'Atendente Fictícia',
  tasks: [{ taskID: 501 }],
  ...extra,
});
