import { beforeEach, describe, expect, it } from 'vitest';
import { auvoPage, FAKE_CREDENTIALS, fakeAuvo, jsonResponse, type FakeAuvo } from '../../../../test/fakes/auvo.js';
import { fakeClock, type FakeClock } from '../../../../test/fakes/clock.js';
import { createMetrics, type Metrics } from '../../../infra/observability/metrics.js';
import { runWithRequestContext } from '../../../infra/observability/request-context.js';
import {
  AUVO_BASE_URL,
  AuvoClient,
  AuvoError,
  AuvoPathNotAllowedError,
  createAuvoTokenCache,
  DEFAULT_MAX_PAGES,
  operationFilter,
  type AuvoClientOptions,
  type AuvoTokenCache,
} from './auvo.client.js';

const ORG_A = '00000000-0000-4000-a000-00000000000a';
const ORG_B = '00000000-0000-4000-a000-00000000000b';

describe('AuvoClient', () => {
  let clock: FakeClock;
  let auvo: FakeAuvo;
  let tokenCache: AuvoTokenCache;
  let metrics: Metrics;

  const client = (overrides: Partial<AuvoClientOptions> & { org?: string; credentials?: { apiKey: string; apiToken: string } } = {}) =>
    new AuvoClient(overrides.org ?? ORG_A, overrides.credentials ?? FAKE_CREDENTIALS, {
      fetch: auvo.fetch,
      clock,
      tokenCache,
      metrics: { requests: metrics.auvoRequests, duration: metrics.auvoDuration },
      requestId: () => undefined,
      ...overrides,
    });

  const customers = (n: number) => Array.from({ length: n }, (_, i) => ({ id: i + 1, description: `Cliente ${i + 1}` }));
  const caught = async (promise: Promise<unknown>) => {
    try {
      await promise;
    } catch (err) {
      return err;
    }
    throw new Error('deveria ter falhado');
  };

  beforeEach(() => {
    clock = fakeClock();
    auvo = fakeAuvo({ clock });
    tokenCache = createAuvoTokenCache();
    metrics = createMetrics({ defaultMetrics: false });
  });

  describe('allowlist (RN-22)', () => {
    it.each([
      ['caminho fora da lista', `${AUVO_BASE_URL}/users`],
      ['login por GET', `${AUVO_BASE_URL}/login`],
      ['tarefa com id não numérico', `${AUVO_BASE_URL}/tasks/abc`],
      ['subcaminho', `${AUVO_BASE_URL}/customers/1`],
      ['outra origem', 'https://auvo.invalid/v2/customers'],
      ['http sem TLS', 'http://api.auvo.com.br/v2/customers'],
    ])('recusa %s sem nenhuma chamada de rede', async (_, url) => {
      await expect(client().get(new URL(url))).rejects.toBeInstanceOf(AuvoPathNotAllowedError);
      expect(auvo.calls).toHaveLength(0);
    });

    it('aceita os quatro caminhos de leitura, e só o login usa POST', async () => {
      auvo.taskDetails.set('123', { taskID: 123 });
      for (const path of ['customers', 'tickets', 'tasks', 'tasks/123']) {
        const res = await client().get(new URL(`${AUVO_BASE_URL}/${path}`));
        expect(res.status, path).toBe(200);
      }
      expect(auvo.calls.map((c) => `${c.method} ${c.url.pathname}`)).toEqual([
        'POST /v2/login',
        'GET /v2/customers',
        'GET /v2/tickets',
        'GET /v2/tasks',
        'GET /v2/tasks/123',
      ]);
    });
  });

  describe('paginação', () => {
    it('percorre todas as páginas informadas pelo Auvo com page, pageSize e order', async () => {
      auvo.customers = customers(250);
      const all = await client().pages('customers');
      expect(all).toHaveLength(250);
      const gets = auvo.gets();
      expect(gets.map((c) => c.url.searchParams.get('page'))).toEqual(['1', '2', '3']);
      expect(gets.every((c) => c.url.searchParams.get('pageSize') === '100' && c.url.searchParams.get('order') === 'asc')).toBe(true);
      expect(gets.every((c) => c.headers.authorization === 'Bearer jwt-ficticio-1')).toBe(true);
      expect(auvo.logins()).toBe(1);
    });

    it('sem metadados, para na primeira página menor que pageSize', async () => {
      auvo.intercept = (call) => (call.method === 'GET' ? auvoPage(call.url.searchParams.get('page') === '1' ? customers(100) : customers(130).slice(100)) : undefined);
      expect(await client().pages('customers')).toHaveLength(130);
      expect(auvo.gets()).toHaveLength(2);
    });

    it('para em 204', async () => {
      auvo.intercept = (call) => (call.method === 'GET' ? (call.url.searchParams.get('page') === '1' ? auvoPage(customers(100)) : jsonResponse(null, 204)) : undefined);
      expect(await client().pages('customers')).toHaveLength(100);
    });

    it('página repetida interrompe a leitura (evita duplicidade)', async () => {
      auvo.intercept = (call) => (call.method === 'GET' ? auvoPage(customers(100), { totalItems: 300, pageSize: 100 }) : undefined);
      const err = await caught(client().pages('customers'));
      expect(err).toBeInstanceOf(AuvoError);
      expect((err as AuvoError).message).toBe('A paginação Auvo repetiu uma página. Importação interrompida para evitar duplicidades.');
      expect((err as AuvoError).diagnostic).toEqual({ resource: 'customers', upstreamStatus: 200, page: 2 });
      expect(auvo.gets()).toHaveLength(2);
    });

    it('lista vazia antes do total informado é erro', async () => {
      auvo.intercept = (call) =>
        call.method === 'GET' ? auvoPage(call.url.searchParams.get('page') === '1' ? customers(100) : [], { totalItems: 300, pageSize: 100 }) : undefined;
      await expect(client().pages('customers')).rejects.toThrow('A consulta terminou antes do total informado pelo Auvo.');
    });

    it(`limite padrão de ${DEFAULT_MAX_PAGES} páginas, configurável`, async () => {
      let n = 0;
      auvo.intercept = (call) => (call.method === 'GET' ? auvoPage(customers(100).map((c) => ({ ...c, id: ++n }))) : undefined);
      await expect(client().pages('customers')).rejects.toThrow('O volume excede o limite desta primeira carga.');
      expect(auvo.gets()).toHaveLength(DEFAULT_MAX_PAGES);

      auvo.calls.length = 0;
      await expect(client({ maxPages: 3 }).pages('customers')).rejects.toThrow('O volume excede o limite');
      expect(auvo.gets()).toHaveLength(3);
    });

    it('resposta sem JSON ou fora do formato é erro do Auvo', async () => {
      auvo.intercept = (call) => (call.method === 'GET' ? new Response('<html>', { status: 200 }) : undefined);
      await expect(client().pages('customers')).rejects.toThrow('não é um JSON válido');
      auvo.intercept = (call) => (call.method === 'GET' ? jsonResponse({ result: { items: [] } }) : undefined);
      await expect(client().pages('customers')).rejects.toThrow('Formato de resposta Auvo não reconhecido para clientes.');
    });

    it('filtro por competência em tarefas finalizadas e chamados', async () => {
      await client().pages('tasks', { month: '2028-02' });
      await client().pages('tickets', { month: '2028-02' });
      const [tasks, tickets] = auvo.gets().map((c) => JSON.parse(c.url.searchParams.get('paramFilter') ?? 'null'));
      expect(tasks).toEqual({ startDate: '2028-02-01', endDate: '2028-02-29', status: 4 });
      // A sync não pede interações, mudanças de situação nem campos personalizados (só a amostra da D3).
      expect(tickets).toEqual({
        startDate: '2028-02-01T00:00:00',
        endDate: '2028-02-29T23:59:59',
        searchTasks: true,
        searchInteractions: false,
        searchModifications: false,
        searchCustomFields: false,
        searchStatusChanges: false,
      });
      expect(auvo.gets()[1]?.url.searchParams.get('pageSize')).toBe('10');
      expect(() => operationFilter('2028-13', 'tasks')).toThrow('Selecione uma competência válida.');
    });
  });

  describe('JWT (RN-23)', () => {
    it('em 401 renova e repete uma vez', async () => {
      await client().get(new URL(`${AUVO_BASE_URL}/customers`));
      auvo.validTokens.clear(); // o Auvo invalidou o JWT
      const res = await client().get(new URL(`${AUVO_BASE_URL}/customers`));
      expect(res.status).toBe(200);
      expect(auvo.logins()).toBe(2);
      expect(auvo.gets().map((c) => c.headers.authorization)).toEqual(['Bearer jwt-ficticio-1', 'Bearer jwt-ficticio-1', 'Bearer jwt-ficticio-2']);
    });

    it('segundo 401 seguido não renova de novo: falha com diagnóstico', async () => {
      auvo.intercept = (call) => (call.method === 'GET' ? jsonResponse({}, 401) : undefined);
      const err = await caught(client().get(new URL(`${AUVO_BASE_URL}/customers?page=3`)));
      expect(err).toBeInstanceOf(AuvoError);
      expect((err as AuvoError).message).toBe('O Auvo recusou a consulta mesmo após renovar o token (HTTP 401). Confira as credenciais.');
      expect((err as AuvoError).details).toEqual({ resource: 'customers', upstreamStatus: 401 });
      expect((err as AuvoError).diagnostic.page).toBe(3);
      expect(auvo.logins()).toBe(2);
      expect(auvo.gets()).toHaveLength(2);
    });

    it('reaproveita o JWT até faltarem 2 min para expirar', async () => {
      auvo.tokenTtlMs = 10 * 60_000;
      const url = new URL(`${AUVO_BASE_URL}/customers`);
      await client().get(url);
      clock.advance(8 * 60_000 - 1); // faltam 2 min + 1 ms
      await client().get(url);
      expect(auvo.logins()).toBe(1);
      clock.advance(2);
      await client().get(url);
      expect(auvo.logins()).toBe(2);
    });

    it('sem expiração no login, assume 30 min', async () => {
      auvo.intercept = (call) => (call.method === 'POST' ? jsonResponse({ result: { accessToken: 'jwt-sem-validade' } }) : undefined);
      auvo.validTokens.add('jwt-sem-validade');
      await client().get(new URL(`${AUVO_BASE_URL}/customers`));
      clock.advance(27 * 60_000);
      await client().get(new URL(`${AUVO_BASE_URL}/customers`));
      expect(auvo.logins()).toBe(1);
      clock.advance(2 * 60_000);
      await client().get(new URL(`${AUVO_BASE_URL}/customers`));
      expect(auvo.logins()).toBe(2);
    });

    it('cache por organização; credencial trocada descarta o JWT anterior', async () => {
      const url = new URL(`${AUVO_BASE_URL}/customers`);
      await client({ org: ORG_A }).get(url);
      await client({ org: ORG_A }).get(url);
      await client({ org: ORG_B }).get(url);
      expect(auvo.logins()).toBe(2);
      expect(auvo.gets().map((c) => c.headers.authorization)).toEqual(['Bearer jwt-ficticio-1', 'Bearer jwt-ficticio-1', 'Bearer jwt-ficticio-2']);

      auvo.credentials = { apiKey: 'outra-chave-ficticia', apiToken: 'outro-token-ficticio' };
      await client({ org: ORG_A, credentials: auvo.credentials }).get(url);
      expect(auvo.logins()).toBe(3);
    });

    it('chamadas simultâneas compartilham uma única renovação', async () => {
      const url = new URL(`${AUVO_BASE_URL}/customers`);
      const results = await Promise.all([client().get(url), client().get(url), client().get(url)]);
      expect(results.map((r) => r.status)).toEqual([200, 200, 200]);
      expect(auvo.logins()).toBe(1);
    });

    it('falha no login não deixa entrada no cache: a próxima chamada tenta de novo', async () => {
      auvo.intercept = (call) => (call.method === 'POST' ? jsonResponse({}, 500) : undefined);
      await expect(client().get(new URL(`${AUVO_BASE_URL}/customers`))).rejects.toThrow('O Auvo não autorizou a conexão.');
      expect(tokenCache.size).toBe(0);
      auvo.intercept = undefined;
      expect((await client().get(new URL(`${AUVO_BASE_URL}/customers`))).status).toBe(200);
    });
  });

  describe('erros do Auvo → 502 UPSTREAM_ERROR', () => {
    it.each([
      [404, 'O Auvo não reconheceu as credenciais. Confira a API Key e o API Token em Menu > Integração.'],
      [400, 'O Auvo não reconheceu as credenciais. Confira a API Key e o API Token em Menu > Integração.'],
      [403, 'O Auvo limitou as consultas. Aguarde cerca de 60 segundos antes de tentar novamente.'],
      [429, 'O Auvo limitou as consultas. Aguarde cerca de 60 segundos antes de tentar novamente.'],
      [500, 'O Auvo não autorizou a conexão. Verifique a liberação e as credenciais da API.'],
    ])('login HTTP %i', async (status, message) => {
      auvo.intercept = (call) => (call.method === 'POST' ? jsonResponse({}, status) : undefined);
      const err = await caught(client().get(new URL(`${AUVO_BASE_URL}/customers`)));
      expect(err).toBeInstanceOf(AuvoError);
      expect(err).toMatchObject({ code: 'UPSTREAM_ERROR', statusCode: 502, message, details: { resource: 'login', upstreamStatus: status } });
    });

    it('login sem accessToken', async () => {
      auvo.intercept = (call) => (call.method === 'POST' ? jsonResponse({ result: {} }) : undefined);
      await expect(client().get(new URL(`${AUVO_BASE_URL}/customers`))).rejects.toThrow('Resposta de autenticação Auvo incompatível.');
    });

    it.each([429, 403])('HTTP %i numa página: falha sem repetir, com recurso e status', async (status) => {
      auvo.intercept = (call) => (call.method === 'GET' ? jsonResponse({}, status) : undefined);
      const err = await caught(client().pages('customers'));
      expect(err).toMatchObject({
        code: 'UPSTREAM_ERROR',
        statusCode: 502,
        message: `O Auvo limitou ou recusou a consulta de clientes (HTTP ${status}). Aguarde antes de repetir.`,
        details: { resource: 'customers', upstreamStatus: status },
      });
      expect(auvo.gets()).toHaveLength(1);
    });

    it('outro status numa página', async () => {
      auvo.intercept = (call) => (call.method === 'GET' ? jsonResponse({}, 500) : undefined);
      await expect(client().pages('tickets')).rejects.toThrow('O Auvo recusou a consulta de chamados (HTTP 500).');
    });

    it('timeout e falha de rede viram 502 sem status do Auvo', async () => {
      auvo.intercept = () => Promise.reject(new DOMException('The operation was aborted due to timeout', 'TimeoutError'));
      const timeout = await caught(client({ timeoutMs: 5000 }).get(new URL(`${AUVO_BASE_URL}/customers`)));
      expect(timeout).toMatchObject({ code: 'UPSTREAM_ERROR', message: 'O Auvo não respondeu em 5 s. Tente novamente em instantes.', details: { resource: 'login', upstreamStatus: null } });

      auvo.intercept = () => Promise.reject(new TypeError('fetch failed'));
      await expect(client().get(new URL(`${AUVO_BASE_URL}/customers`))).rejects.toThrow('Não foi possível conectar ao Auvo.');
    });

    it('nenhuma mensagem ou detalhe de erro contém as credenciais', async () => {
      for (const status of [400, 403, 500]) {
        auvo.intercept = (call) => (call.method === 'POST' ? jsonResponse({}, status) : undefined);
        const err = (await caught(client().get(new URL(`${AUVO_BASE_URL}/customers`)))) as AuvoError;
        const text = JSON.stringify({ message: err.message, details: err.details, diagnostic: err.diagnostic });
        expect(text).not.toContain(FAKE_CREDENTIALS.apiKey);
        expect(text).not.toContain(FAKE_CREDENTIALS.apiToken);
      }
    });
  });

  describe('transporte', () => {
    it('credenciais só no corpo do login; toda chamada leva timeout e X-Request-Id', async () => {
      await runWithRequestContext({ requestId: 'req-ficticio-0001' }, () =>
        new AuvoClient(ORG_A, FAKE_CREDENTIALS, { fetch: auvo.fetch, clock, tokenCache }).get(new URL(`${AUVO_BASE_URL}/customers?page=1`)),
      );
      const [login, get] = auvo.calls;
      expect(login?.body).toEqual(FAKE_CREDENTIALS);
      for (const call of auvo.calls) {
        expect(call.url.href).not.toContain(FAKE_CREDENTIALS.apiKey);
        expect(call.url.href).not.toContain(FAKE_CREDENTIALS.apiToken);
        expect(call.headers['x-request-id']).toBe('req-ficticio-0001');
        expect(call.signal).toBeInstanceOf(AbortSignal);
      }
      expect(JSON.stringify(get?.headers)).not.toContain(FAKE_CREDENTIALS.apiToken);
    });

    it('métricas por recurso e status', async () => {
      auvo.customers = customers(150);
      await client().pages('customers');
      auvo.intercept = () => Promise.reject(new DOMException('timeout', 'TimeoutError'));
      await caught(client({ org: ORG_B }).get(new URL(`${AUVO_BASE_URL}/tickets`)));

      const counts = Object.fromEntries((await metrics.auvoRequests.get()).values.map((v) => [`${v.labels.resource}:${v.labels.status}`, v.value]));
      expect(counts).toEqual({ 'login:200': 1, 'customers:200': 2, 'login:timeout': 1 });
      const durations = (await metrics.auvoDuration.get()).values.filter((v) => v.metricName === 'auvo_request_duration_seconds_count');
      expect(Object.fromEntries(durations.map((v) => [v.labels.resource, v.value]))).toEqual({ login: 2, customers: 2 });
    });
  });
});
