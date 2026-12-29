import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from './errors.ts';
import { createSessionFetch, newRequestId, RACE_WAIT_MS, readCsrfCookie, SESSION_ENDED, type SessionEndedEvent } from './session-fetch.ts';

const BASE = 'http://app.zartic.invalid';
const REFRESH = '/api/auth/refresh';

type Sent = { method: string; path: string; headers: Headers; body: string; credentials: RequestCredentials; cache: RequestCache };
type Handler = (request: Request, sent: Sent) => Response | Promise<Response>;

function json(status: number, body: unknown, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-request-id': 'srv-id', ...headers } });
}

function apiError(status: number, code: string, details?: unknown) {
  return json(status, { error: { code, message: `Mensagem de ${code}.`, details, requestId: 'srv-id' } });
}

const session = (csrfToken = 'csrf-novo') => json(200, { user: {}, csrfToken, accessExpiresAt: '2026-12-13T12:15:00.000Z' });

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => (resolve = r));
  return { promise, resolve };
}

/** Uma volta do event loop (timer de 0 ms): deixa as leituras de corpo pendentes terminarem. */
const turn = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** API falsa: registra cada requisição enviada e responde pelo handler. */
function setup(handler: Handler, opts: { cookie?: string | null } = {}) {
  const sent: Sent[] = [];
  const ended: SessionEndedEvent[] = [];
  const events = new EventTarget();
  events.addEventListener(SESSION_ENDED, (event) => ended.push(event as SessionEndedEvent));
  let cookie = opts.cookie === undefined ? 'csrf-cookie' : opts.cookie;
  let ids = 0;
  const sessionFetch = createSessionFetch({
    baseUrl: BASE,
    events,
    readCsrfCookie: () => cookie,
    newRequestId: () => `req-${++ids}`,
    fetch: async (request) => {
      const entry: Sent = {
        method: request.method,
        path: new URL(request.url).pathname,
        headers: request.headers,
        body: await request.clone().text(),
        credentials: request.credentials,
        cache: request.cache,
      };
      sent.push(entry);
      return handler(request, entry);
    },
  });
  const call = (path: string, init: RequestInit = {}) => sessionFetch(new Request(`${BASE}${path}`, init));
  const count = (path: string) => sent.filter((s) => s.path === path).length;
  return { sessionFetch, call, sent, ended, count, setCookie: (value: string | null) => (cookie = value), cookieIs: (value: string) => cookie === value };
}

describe('fetch de sessão: renovação', () => {
  it('single-flight: 5 chamadas simultâneas com o access vencido geram 1 refresh e repetem cada uma 1 vez', async () => {
    const refreshGate = deferred<Response>();
    let renewed = false;
    let expired = 0;
    const api = setup((request, sent) => {
      if (sent.path === REFRESH) return refreshGate.promise.then((r) => ((renewed = true), r));
      if (renewed) return json(200, { path: sent.path });
      expired += 1;
      return apiError(401, 'TOKEN_EXPIRED');
    });

    const paths = [1, 2, 3, 4, 5].map((n) => `/api/customers/${n}`);
    const calls = Promise.all(paths.map((p) => api.call(p)));
    // Todas recebem o 401 e esperam o refresh, que só responde depois disso.
    while (expired < 5 || api.count(REFRESH) < 1) await turn();
    for (let i = 0; i < 5; i += 1) await turn();
    expect(api.count(REFRESH)).toBe(1);
    refreshGate.resolve(session());

    const responses = await calls;
    expect(responses.map((r) => r.status)).toEqual([200, 200, 200, 200, 200]);
    expect(api.count(REFRESH)).toBe(1);
    for (const p of paths) expect(api.count(p)).toBe(2);
    expect(api.ended).toEqual([]);
  });

  it('repete a chamada original uma única vez, mesmo se a repetição também vier 401', async () => {
    const api = setup((_request, sent) => (sent.path === REFRESH ? session() : apiError(401, 'TOKEN_EXPIRED')));

    const response = await api.call('/api/customers');

    expect(response.status).toBe(401);
    expect(api.count('/api/customers')).toBe(2);
    expect(api.count(REFRESH)).toBe(1);
  });

  it('a repetição leva o mesmo método e corpo, com X-Request-Id e CSRF novos', async () => {
    let first = true;
    const api = setup((_request, sent) => {
      if (sent.path === REFRESH) {
        api.setCookie('csrf-renovado');
        return session('csrf-renovado');
      }
      if (first) {
        first = false;
        return apiError(401, 'TOKEN_EXPIRED');
      }
      return json(201, { ok: true });
    });

    const response = await api.call('/api/customers', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Cliente Exemplo' }),
    });

    expect(response.status).toBe(201);
    const [original, retry] = api.sent.filter((s) => s.path === '/api/customers');
    expect(retry?.method).toBe('POST');
    expect(retry?.body).toBe(original?.body);
    expect(retry?.body).toBe('{"name":"Cliente Exemplo"}');
    expect(retry?.headers.get('X-Request-Id')).not.toBe(original?.headers.get('X-Request-Id'));
    expect(original?.headers.get('X-CSRF-Token')).toBe('csrf-cookie');
    expect(retry?.headers.get('X-CSRF-Token')).toBe('csrf-renovado');
  });

  it('401 de requisição enviada antes de uma renovação já concluída só repete, sem outro refresh', async () => {
    const lateResponse = deferred<Response>();
    let renewed = false;
    const api = setup((_request, sent) => {
      if (sent.path === REFRESH) {
        renewed = true;
        return session();
      }
      if (sent.path === '/api/slow' && !renewed) return lateResponse.promise;
      return renewed ? json(200, {}) : apiError(401, 'TOKEN_EXPIRED');
    });

    const slow = api.call('/api/slow');
    await api.call('/api/fast'); // vence, renova e repete
    lateResponse.resolve(apiError(401, 'TOKEN_EXPIRED')); // chega depois da renovação

    expect((await slow).status).toBe(200);
    expect(api.count(REFRESH)).toBe(1);
    expect(api.count('/api/slow')).toBe(2);
  });

  describe('409 refresh_race no refresh (outra aba renovou)', () => {
    /** A chamada só passa com o cookie novo da outra aba, como na API. */
    function race() {
      const api = setup((_request, sent) => {
        if (sent.path === REFRESH) return apiError(409, 'CONFLICT', { reason: 'refresh_race' });
        return api.cookieIs('csrf-da-outra-aba') ? json(200, { ok: true }) : apiError(401, 'TOKEN_EXPIRED');
      });
      return api;
    }
    beforeEach(() => {
      vi.useFakeTimers();
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    it('repete a original uma vez, só quando o cookie CSRF novo chega', async () => {
      const api = race();
      const call = api.call('/api/customers');
      await vi.advanceTimersByTimeAsync(500);
      expect(api.count('/api/customers')).toBe(1);

      api.setCookie('csrf-da-outra-aba');
      await vi.advanceTimersByTimeAsync(50);
      expect((await call).status).toBe(200);
      expect(api.count('/api/customers')).toBe(2);
      expect(api.count(REFRESH)).toBe(1);
      expect(api.ended).toEqual([]);
    });

    it('sem cookie novo até o limite, repete assim mesmo uma vez e devolve a resposta, sem encerrar a sessão', async () => {
      const api = race();
      const call = api.call('/api/customers');
      await vi.advanceTimersByTimeAsync(RACE_WAIT_MS + 50);
      expect((await call).status).toBe(401);
      expect(api.count('/api/customers')).toBe(2);
      expect(api.count(REFRESH)).toBe(1);
      expect(api.ended).toEqual([]);
    });

    it('o limite é de tempo: com os timers atrasados (aba oculta), não cresce', async () => {
      const api = race();
      const timer = globalThis.setTimeout;
      const slow = vi.spyOn(globalThis, 'setTimeout').mockImplementation(((run: () => void) => timer(run, 1_000)) as typeof setTimeout);
      try {
        const call = api.call('/api/customers');
        await vi.advanceTimersByTimeAsync(RACE_WAIT_MS + 1_000);
        expect(api.count('/api/customers')).toBe(2);
        expect((await call).status).toBe(401);
      } finally {
        slow.mockRestore();
      }
    });

    it('o cookie some durante a espera (a outra aba saiu): a sessão acaba, sem repetir', async () => {
      const api = race();
      const call = api.call('/api/customers');
      await vi.advanceTimersByTimeAsync(100);
      api.setCookie(null);
      await vi.advanceTimersByTimeAsync(50);
      expect((await call).status).toBe(401);
      expect(api.count('/api/customers')).toBe(1);
      expect(api.ended.map((event) => event.detail.reason)).toEqual(['UNAUTHENTICATED']);
    });
  });

  it('401 UNAUTHENTICATED com cookie CSRF (o cookie do access venceu): renova e repete', async () => {
    let renewed = false;
    const api = setup((_request, sent) => {
      if (sent.path === REFRESH) {
        renewed = true;
        return session();
      }
      return renewed ? json(200, {}) : apiError(401, 'UNAUTHENTICATED');
    });

    expect((await api.call('/api/auth/me')).status).toBe(200);
    expect(api.count(REFRESH)).toBe(1);
  });

  it('não renova em rotas do fluxo de autenticação (login, refresh, logout, convite)', async () => {
    const api = setup(() => apiError(401, 'UNAUTHENTICATED'));

    for (const path of ['/api/auth/login', '/api/auth/logout', '/api/auth/invitations/accept', REFRESH]) {
      expect((await api.call(path, { method: 'POST' })).status).toBe(401);
    }
    expect(api.sent.map((s) => s.path)).toEqual(['/api/auth/login', '/api/auth/logout', '/api/auth/invitations/accept', REFRESH]);
    expect(api.ended).toEqual([]);
  });

  it('não renova em outros erros (403, 404, 409 de negócio)', async () => {
    const api = setup((_request, sent) =>
      sent.path === '/api/a' ? apiError(403, 'FORBIDDEN') : sent.path === '/api/b' ? apiError(404, 'NOT_FOUND') : apiError(409, 'REVISION_CONFLICT'),
    );

    for (const path of ['/api/a', '/api/b', '/api/c']) await api.call(path);
    expect(api.count(REFRESH)).toBe(0);
    expect(api.sent).toHaveLength(3);
  });
});

describe('fetch de sessão: fim de sessão', () => {
  it.each(['SESSION_REVOKED', 'UNAUTHENTICATED'])('refresh recusado com %s: emite session:ended e devolve o erro do refresh', async (code) => {
    const api = setup((_request, sent) => (sent.path === REFRESH ? apiError(401, code) : apiError(401, 'TOKEN_EXPIRED')));

    const responses = await Promise.all([api.call('/api/customers'), api.call('/api/operations')]);

    expect(api.ended.map((e) => e.detail.reason)).toEqual([code]);
    for (const response of responses) {
      expect(response.status).toBe(401);
      expect(((await response.json()) as { error: { code: string } }).error.code).toBe(code);
    }
    expect(api.count(REFRESH)).toBe(1);
    expect(api.count('/api/customers')).toBe(1);
  });

  it('sem cookie CSRF não há sessão para renovar: emite session:ended sem chamar o refresh', async () => {
    const api = setup(() => apiError(401, 'UNAUTHENTICATED'), { cookie: null });

    const response = await api.call('/api/auth/me');

    expect(response.status).toBe(401);
    expect(api.count(REFRESH)).toBe(0);
    expect(api.ended.map((e) => e.detail.reason)).toEqual(['UNAUTHENTICATED']);
  });

  it('cookie CSRF apagado depois de uma renovação (logout em outra aba): session:ended sem chamar o refresh', async () => {
    let phase: 'renovar' | 'saiu' = 'renovar';
    let renewed = false;
    const api = setup((_request, sent) => {
      if (sent.path === REFRESH) {
        renewed = true;
        return session('csrf-em-memoria');
      }
      if (phase === 'saiu') return apiError(401, 'UNAUTHENTICATED');
      return renewed ? json(200, {}) : apiError(401, 'TOKEN_EXPIRED');
    });
    await api.call('/api/customers'); // renova: o csrfToken da resposta fica em memória
    expect(api.count(REFRESH)).toBe(1);

    phase = 'saiu';
    api.setCookie(null); // o logout em outra aba apaga os cookies
    const response = await api.call('/api/customers');

    expect(response.status).toBe(401);
    expect(api.count(REFRESH)).toBe(1);
    expect(api.ended.map((e) => e.detail.reason)).toEqual(['UNAUTHENTICATED']);
  });

  it('refresh recusado com 403 CSRF_INVALID porque o cookie sumiu no caminho: session:ended', async () => {
    const api = setup((_request, sent) => {
      if (sent.path === REFRESH) {
        api.setCookie(null);
        return apiError(403, 'CSRF_INVALID');
      }
      return apiError(401, 'TOKEN_EXPIRED');
    });

    const response = await api.call('/api/customers');

    expect(response.status).toBe(403);
    expect(api.ended.map((e) => e.detail.reason)).toEqual(['UNAUTHENTICATED']);
  });

  it('refresh com 403 CSRF_INVALID e o cookie ainda presente (cookie trocado por outra aba): não encerra a sessão', async () => {
    const api = setup((_request, sent) => (sent.path === REFRESH ? apiError(403, 'CSRF_INVALID') : apiError(401, 'TOKEN_EXPIRED')));

    expect((await api.call('/api/customers')).status).toBe(403);
    expect(api.ended).toEqual([]);
  });

  it('401 SESSION_REVOKED na repetição (suspenso entre o refresh e a repetição): emite session:ended', async () => {
    let renewed = false;
    const api = setup((_request, sent) => {
      if (sent.path === REFRESH) {
        renewed = true;
        return session();
      }
      return renewed ? apiError(401, 'SESSION_REVOKED') : apiError(401, 'TOKEN_EXPIRED');
    });

    const response = await api.call('/api/customers');

    expect(response.status).toBe(401);
    expect(api.count('/api/customers')).toBe(2);
    expect(api.ended.map((e) => e.detail.reason)).toEqual(['SESSION_REVOKED']);
  });

  it('401 SESSION_REVOKED numa chamada de negócio (usuário suspenso): emite session:ended sem refresh', async () => {
    const api = setup(() => apiError(401, 'SESSION_REVOKED'));

    expect((await api.call('/api/customers')).status).toBe(401);
    expect(api.count(REFRESH)).toBe(0);
    expect(api.ended.map((e) => e.detail.reason)).toEqual(['SESSION_REVOKED']);
  });

  it('refresh com 429 ou 503 não encerra a sessão: a chamada recebe o erro do refresh', async () => {
    const api = setup((_request, sent) => (sent.path === REFRESH ? apiError(429, 'RATE_LIMITED') : apiError(401, 'TOKEN_EXPIRED')));

    const response = await api.call('/api/customers');

    expect(response.status).toBe(429);
    expect(api.ended).toEqual([]);
  });

  it('falha de rede no refresh: as chamadas pendentes recebem NETWORK_ERROR, sem encerrar a sessão', async () => {
    const api = setup((_request, sent) => {
      if (sent.path === REFRESH) throw new TypeError('fetch failed');
      return apiError(401, 'TOKEN_EXPIRED');
    });

    const results = await Promise.allSettled([api.call('/api/a'), api.call('/api/b')]);

    for (const result of results) {
      expect(result.status).toBe('rejected');
      expect((result as PromiseRejectedResult).reason).toMatchObject({ name: 'ApiError', code: 'NETWORK_ERROR', status: 0 });
    }
    expect(api.count(REFRESH)).toBe(1);
    expect(api.ended).toEqual([]);
  });
});

describe('fetch de sessão: cabeçalhos', () => {
  it('X-CSRF-Token presente em POST, PUT, PATCH e DELETE e ausente em GET', async () => {
    const api = setup(() => json(200, {}));

    for (const method of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE']) await api.call('/api/customers', { method });

    expect(api.sent.map((s) => [s.method, s.headers.get('X-CSRF-Token')])).toEqual([
      ['GET', null],
      ['POST', 'csrf-cookie'],
      ['PUT', 'csrf-cookie'],
      ['PATCH', 'csrf-cookie'],
      ['DELETE', 'csrf-cookie'],
    ]);
  });

  it('sem cookie CSRF, usa o csrfToken guardado em memória no login, e o logout o apaga', async () => {
    const api = setup((_request, sent) => (sent.path === '/api/auth/login' ? session('csrf-do-login') : json(200, {})), { cookie: null });

    await api.call('/api/customers', { method: 'POST' });
    await api.call('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
    await api.call('/api/customers', { method: 'POST' });
    await api.call('/api/auth/logout', { method: 'POST' });
    await api.call('/api/customers', { method: 'POST' });

    expect(api.sent.map((s) => [s.path, s.headers.get('X-CSRF-Token')])).toEqual([
      ['/api/customers', null],
      ['/api/auth/login', null],
      ['/api/customers', 'csrf-do-login'],
      ['/api/auth/logout', 'csrf-do-login'],
      ['/api/customers', null],
    ]);
  });

  it('o cookie CSRF tem precedência sobre a memória (outra aba pode ter renovado)', async () => {
    const api = setup(() => json(200, {}));
    api.sessionFetch.setCsrfToken('csrf-antigo');

    await api.call('/api/customers', { method: 'POST' });

    expect(api.sent[0]?.headers.get('X-CSRF-Token')).toBe('csrf-cookie');
  });

  it('X-Request-Id novo em cada requisição; credentials include e cache no-store', async () => {
    const api = setup(() => json(200, {}));

    await api.call('/api/a');
    await api.call('/api/b');

    expect(api.sent.map((s) => s.headers.get('X-Request-Id'))).toEqual(['req-1', 'req-2']);
    expect(api.sent.every((s) => s.credentials === 'include' && s.cache === 'no-store')).toBe(true);
  });

  it('POST sem corpo e upload FormData não recebem Content-Type application/json', async () => {
    const api = setup(() => json(200, {}));
    const form = new FormData();
    form.set('file', new Blob(['conteúdo'], { type: 'text/plain' }), 'anexo.txt');

    await api.call('/api/auth/logout', { method: 'POST' });
    await api.call('/api/processes/files', { method: 'POST', body: form });

    expect(api.sent[0]?.headers.get('Content-Type')).toBeNull();
    expect(api.sent[1]?.headers.get('Content-Type')).toMatch(/^multipart\/form-data; boundary=/);
    expect(api.sent[1]?.body).toContain('conteúdo');
  });

  it('recusa requisição para outra origem: CSRF e cookies só vão para a API', async () => {
    const api = setup(() => json(200, {}));

    const error = await api.sessionFetch(new Request('https://outra.invalid/api/customers', { method: 'POST' })).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(TypeError);
    expect(api.sent).toHaveLength(0);
  });

  it('falha de rede vira ApiError NETWORK_ERROR com o X-Request-Id enviado', async () => {
    const api = setup(() => {
      throw new TypeError('fetch failed');
    });

    const error = await api.call('/api/customers').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 0, code: 'NETWORK_ERROR', requestId: 'req-1' });
    expect((error as ApiError).message).not.toMatch(/fetch failed/);
  });

  it('resposta sem X-Request-Id (proxy) recebe o id enviado', async () => {
    const api = setup(() => new Response('<html>Bad Gateway</html>', { status: 502 }));

    const response = await api.call('/api/customers');

    expect(response.status).toBe(502);
    expect(response.headers.get('X-Request-Id')).toBe('req-1');
  });
});

describe('cookie CSRF e X-Request-Id', () => {
  it('em HTTPS lê só o cookie com prefixo __Host-; em HTTP local, só o sem prefixo', () => {
    expect(readCsrfCookie('a=1; __Host-zartic_csrf=n1.h1; b=2', true)).toBe('n1.h1');
    // Sem prefixo em HTTPS pode ter sido plantado por um subdomínio irmão: não vale.
    expect(readCsrfCookie('zartic_csrf=plantado', true)).toBeNull();
    expect(readCsrfCookie('zartic_csrf=plantado; __Host-zartic_csrf=prod', true)).toBe('prod');
    expect(readCsrfCookie('zartic_csrf=n2.h2', false)).toBe('n2.h2');
    expect(readCsrfCookie('__Host-zartic_csrf=prod', false)).toBeNull();
    expect(readCsrfCookie('outro_zartic_csrf=x', false)).toBeNull();
    expect(readCsrfCookie('', true)).toBeNull();
    expect(readCsrfCookie('zartic_csrf=a%2Bb', false)).toBe('a+b');
  });

  it('gera ids no formato aceito pela API', () => {
    const ids = new Set(Array.from({ length: 50 }, newRequestId));
    expect(ids.size).toBe(50);
    for (const id of ids) expect(id).toMatch(/^[A-Za-z0-9._:-]{8,64}$/);
  });
});

describe('envio com transporte próprio', () => {
  const photo = () => new Request(`${BASE}/api/x`, { method: 'POST', body: 'foto' });

  it('o CSRF é o do cookie depois de ler o corpo, mesmo se outra aba renovar durante a leitura', async () => {
    const { sessionFetch, setCookie } = setup(() => json(500, {}));
    const request = photo();
    const reading = deferred<Blob>();
    vi.spyOn(request, 'blob').mockReturnValue(reading.promise);
    const transport = vi.fn(async (_: { headers: Headers; body: Blob }) => json(201, {}));
    const response = sessionFetch(request, transport);
    await turn();
    expect(transport).not.toHaveBeenCalled();
    setCookie('csrf-da-outra-aba');
    reading.resolve(new Blob(['foto']));
    expect((await response).status).toBe(201);
    expect(transport.mock.calls[0]![0].headers.get('x-csrf-token')).toBe('csrf-da-outra-aba');
  });

  it('401: renova pelo fetch e repete pelo transporte, com o corpo inteiro e o CSRF novo', async () => {
    const { sessionFetch, sent, setCookie } = setup(() => {
      setCookie('csrf-novo');
      return session();
    });
    const got: string[] = [];
    const answers = [apiError(401, 'UNAUTHENTICATED'), json(201, {})];
    const response = await sessionFetch(photo(), async ({ headers, body }) => {
      got.push(`${headers.get('x-csrf-token')} ${await body.text()}`);
      return answers.shift()!;
    });
    expect(response.status).toBe(201);
    expect(got).toEqual(['csrf-cookie foto', 'csrf-novo foto']);
    expect(sent.map((s) => s.path)).toEqual([REFRESH]);
  });
});
