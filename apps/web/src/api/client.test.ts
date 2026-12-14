import { describe, expect, it } from 'vitest';
import { installLegacyApiBridge, type LegacyApi } from '../legacy/api-bridge.ts';
import { createApiClient, loginRedirectUrl, redirectToLoginOnce, unwrap } from './client.ts';
import { ApiError, GENERIC_MESSAGE, toApiError, UNAVAILABLE_MESSAGE, UNEXPECTED_MESSAGE, userMessage } from './errors.ts';

const BASE = 'http://app.zartic.invalid';

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-request-id': 'srv-id' } });
}

const envelope = (code: string, message: string, details?: unknown) => ({ error: { code, message, details, requestId: 'req-do-envelope' } });

function setup(handler: (request: Request) => Response | Promise<Response>, cookie: string | null = 'csrf-cookie') {
  const sent: Request[] = [];
  const client = createApiClient({
    baseUrl: BASE,
    readCsrfCookie: () => cookie,
    newRequestId: () => 'req-enviado',
    fetch: async (request) => {
      sent.push(request.clone());
      return handler(request);
    },
  });
  return { client, sent };
}

describe('envelope de erro → ApiError', () => {
  it('usa código, mensagem, details e requestId do envelope', () => {
    const error = toApiError(409, envelope('REVISION_CONFLICT', 'Este registro mudou em outra sessão.', { field: 'revision' }), 'srv-id');

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toBeInstanceOf(Error);
    expect(error).toMatchObject({
      name: 'ApiError',
      status: 409,
      code: 'REVISION_CONFLICT',
      message: 'Este registro mudou em outra sessão.',
      details: { field: 'revision' },
      requestId: 'req-do-envelope',
    });
  });

  it('sem details, details é null', () => {
    expect(toApiError(404, envelope('NOT_FOUND', 'Registro não encontrado.'), null).details).toBeNull();
  });

  it('corpo que não é o envelope vira mensagem genérica, sem o conteúdo da resposta', () => {
    const html = toApiError(500, '<html><pre>Error: stack em /app/x.js</pre></html>', 'srv-id');
    expect(html).toMatchObject({ status: 500, code: 'UNEXPECTED_RESPONSE', message: UNEXPECTED_MESSAGE, requestId: 'srv-id' });
    expect(toApiError(502, undefined, null)).toMatchObject({ code: 'UNEXPECTED_RESPONSE', message: UNAVAILABLE_MESSAGE });
    expect(toApiError(400, { error: 'texto antigo' }, null).code).toBe('UNEXPECTED_RESPONSE');
  });

  it('userMessage: a mensagem da API e o requestId para "detalhes"; erro de programa vira mensagem genérica', () => {
    expect(userMessage(toApiError(403, envelope('FORBIDDEN', 'Você não tem permissão para esta operação.'), null))).toEqual({
      message: 'Você não tem permissão para esta operação.',
      requestId: 'req-do-envelope',
    });
    expect(userMessage(new TypeError("Cannot read properties of undefined (reading 'x')"))).toEqual({ message: GENERIC_MESSAGE, requestId: null });
    expect(userMessage('falha')).toEqual({ message: GENERIC_MESSAGE, requestId: null });
  });
});

describe('cliente tipado (openapi-fetch)', () => {
  it('unwrap devolve o data no sucesso', async () => {
    const me = { user: { id: 'u1' }, scopes: ['customers:view'] };
    const { client, sent } = setup(() => json(200, me));

    await expect(unwrap(client.api.GET('/api/auth/me'))).resolves.toEqual(me);
    expect(new URL(sent[0]!.url).pathname).toBe('/api/auth/me');
    expect(sent[0]!.headers.get('X-Request-Id')).toBe('req-enviado');
  });

  it('unwrap lança ApiError a partir do envelope', async () => {
    const { client } = setup(() => json(403, envelope('FORBIDDEN', 'Você não tem permissão para esta operação.')));

    const error = await unwrap(client.api.GET('/api/admin/users')).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 403, code: 'FORBIDDEN', requestId: 'req-do-envelope' });
  });

  it('POST sem corpo (logout) vai com CSRF e sem Content-Type', async () => {
    const { client, sent } = setup(() => new Response(null, { status: 204, headers: { 'x-request-id': 'srv-id' } }));

    await expect(unwrap(client.api.POST('/api/auth/logout'))).resolves.toBeUndefined();
    expect(sent[0]!.method).toBe('POST');
    expect(sent[0]!.headers.get('Content-Type')).toBeNull();
    expect(sent[0]!.headers.get('X-CSRF-Token')).toBe('csrf-cookie');
  });

  it('hasCsrfCookie: só o cookie conta, nunca o csrfToken em memória', async () => {
    let cookie: string | null = null;
    const client = createApiClient({
      baseUrl: BASE,
      readCsrfCookie: () => cookie,
      newRequestId: () => 'req-enviado',
      fetch: async () => json(200, { user: {}, csrfToken: 'csrf-do-login', accessExpiresAt: '2026-12-13T12:15:00.000Z' }),
    });

    await unwrap(client.api.POST('/api/auth/login', { body: { email: 'ana@empresa.invalid', password: 'uma senha de teste' } }));
    expect(client.hasCsrfCookie()).toBe(false);

    cookie = 'csrf-cookie';
    expect(client.hasCsrfCookie()).toBe(true);
  });

  it('o login guarda o csrfToken da resposta para as próximas chamadas', async () => {
    const { client, sent } = setup(
      (request) =>
        new URL(request.url).pathname === '/api/auth/login'
          ? json(200, { user: {}, csrfToken: 'csrf-do-login', accessExpiresAt: '2026-12-13T12:15:00.000Z' })
          : json(200, {}),
      null,
    );

    await unwrap(client.api.POST('/api/auth/login', { body: { email: 'ana@empresa.invalid', password: 'uma senha de teste' } }));
    await client.request('POST', '/api/auth/password', { currentPassword: 'a', newPassword: 'b' });

    expect(sent[0]!.headers.get('Content-Type')).toBe('application/json');
    expect(sent[1]!.headers.get('X-CSRF-Token')).toBe('csrf-do-login');
  });
});

describe('request (ponte do legado)', () => {
  it('GET devolve o JSON; POST com objeto vai como JSON', async () => {
    const { client, sent } = setup(() => json(200, { items: [] }));

    await expect(client.request('GET', '/api/internal/access')).resolves.toEqual({ items: [] });
    await client.request('POST', '/api/internal/customers', { customers: [] });

    expect(sent[0]!.method).toBe('GET');
    expect(sent[1]!.method).toBe('POST');
    expect(sent[1]!.headers.get('Content-Type')).toBe('application/json');
    expect(await sent[1]!.text()).toBe('{"customers":[]}');
  });

  it('GET nunca leva corpo, e null é "sem corpo" (o legado passa o corpo "falso" junto com GET)', async () => {
    const { client, sent } = setup(() => json(200, { ok: true }));

    for (const body of [null, 0, '', false]) await expect(client.request('GET', '/api/recruitment/import', body)).resolves.toEqual({ ok: true });
    await client.request('POST', '/api/auth/logout', null);

    expect(sent.map((r) => r.method)).toEqual(['GET', 'GET', 'GET', 'GET', 'POST']);
    expect(sent.every((r) => r.headers.get('Content-Type') === null)).toBe(true);
    expect(await sent[4]!.text()).toBe('');
  });

  it('FormData vai sem Content-Type JSON (o boundary é do navegador)', async () => {
    const { client, sent } = setup(() => json(200, { ok: true }));
    const form = new FormData();
    form.set('file', new Blob(['x']), 'anexo.pdf');

    await client.request('POST', '/api/processes/upload', form);

    expect(sent[0]!.headers.get('Content-Type')).toMatch(/^multipart\/form-data; boundary=/);
  });

  it('resposta sem corpo devolve null; corpo inválido no sucesso é erro', async () => {
    let body: string | null = null;
    const { client } = setup(() => new Response(body, { status: 200, headers: { 'x-request-id': 'srv-id' } }));

    await expect(client.request('POST', '/api/internal/x', {})).resolves.toBeNull();
    body = '<html>';
    await expect(client.request('GET', '/api/internal/x')).rejects.toMatchObject({ code: 'UNEXPECTED_RESPONSE', message: UNEXPECTED_MESSAGE });
  });

  it('erro lança ApiError com a mensagem da API, que o legado mostra em error.message', async () => {
    const { client } = setup(() => json(404, envelope('NOT_FOUND', 'Registro não encontrado.')));

    const error = await client.request('GET', '/api/internal/data').catch((e: unknown) => e);

    expect(error).toBeInstanceOf(ApiError);
    expect((error as Error).message).toBe('Registro não encontrado.');
  });

  it('recusa caminho fora de /api/ (outra origem não recebe a sessão)', async () => {
    const { client, sent } = setup(() => json(200, {}));

    for (const path of ['//evil.invalid/api/x', 'https://evil.invalid/api/x', '/health/ready', 'api/x']) {
      await expect(client.request('GET', path)).rejects.toThrow(TypeError);
    }
    expect(sent).toHaveLength(0);
  });

  it('a ponte window.ZarticApi delega ao cliente', async () => {
    const { client, sent } = setup(() => json(200, { ok: true }));
    const target = {} as Window;

    installLegacyApiBridge(target, client);

    await expect(target.ZarticApi?.request('POST', '/api/recruitment/', { a: 1 })).resolves.toEqual({ ok: true });
    expect(sent[0]!.headers.get('X-CSRF-Token')).toBe('csrf-cookie');
    expect(Object.isFrozen(target.ZarticApi)).toBe(true);
  });

  it('a ponte não pode ser trocada nem apagada depois de instalada', () => {
    const { client } = setup(() => json(200, { ok: true }));
    const target = {} as Window;
    installLegacyApiBridge(target, client);
    const bridge = target.ZarticApi;
    const fake: LegacyApi = { request: () => Promise.resolve('falso') };

    expect(() => {
      // @ts-expect-error -- a propriedade é somente leitura; o teste confere que a atribuição falha em tempo de execução.
      target.ZarticApi = fake;
    }).toThrow(TypeError);
    expect(() => {
      // @ts-expect-error -- idem, para `delete`.
      delete target.ZarticApi;
    }).toThrow(TypeError);
    expect(() => Object.defineProperty(target, 'ZarticApi', { value: fake })).toThrow(TypeError);
    expect(target.ZarticApi).toBe(bridge);
  });
});

describe('redirecionamento ao fim da sessão', () => {
  const at = (pathname: string, search = '', hash = '') => loginRedirectUrl({ pathname, search, hash });

  it('vai para /login com o next da tela atual', () => {
    expect(at('/')).toBe('/login');
    expect(at('/customers')).toBe('/login?next=%2Fcustomers');
    expect(at('/reports/abc', '?period=2026-11')).toBe('/login?next=%2Freports%2Fabc%3Fperiod%3D2026-11');
    expect(at('/', '', '#/processes')).toBe('/login?next=%2F%23%2Fprocesses');
  });

  it('não sai de /login nem de /convite', () => {
    expect(at('/login')).toBeNull();
    expect(at('/convite', '', '#token=segredo')).toBeNull();
  });

  it('fragmento que não é rota do legado não entra na URL', () => {
    expect(at('/customers', '', '#token=segredo')).toBe('/login?next=%2Fcustomers');
    expect(at('/', '', '#token=segredo')).toBe('/login');
  });

  it('session:ended navega uma única vez, com replace, e nunca a partir de /login', async () => {
    const { client } = setup((request) =>
      new URL(request.url).pathname === '/api/auth/refresh' ? json(401, envelope('SESSION_REVOKED', 'Sessão encerrada.')) : json(401, envelope('TOKEN_EXPIRED', 'Expirou.')),
    );
    const replaced: string[] = [];
    const location = { pathname: '/customers', search: '', hash: '', replace: (url: string) => replaced.push(url) };
    client.onSessionEnded(redirectToLoginOnce(location));

    await client.request('GET', '/api/customers').catch(() => undefined);
    await client.request('GET', '/api/customers').catch(() => undefined);

    expect(replaced).toEqual(['/login?next=%2Fcustomers']);

    const onLogin = { pathname: '/login', search: '', hash: '', replace: (url: string) => replaced.push(url) };
    redirectToLoginOnce(onLogin)();
    expect(replaced).toHaveLength(1);
  });
});
