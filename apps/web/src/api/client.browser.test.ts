import { afterEach, describe, expect, it, vi } from 'vitest';

/**
 * A instância que o navegador usa (`client.ts`, fim do arquivo): cookie CSRF lido conforme o protocolo da página e
 * redirecionamento ao login registrado no carregamento. Cada caso simula os globais do navegador e importa o módulo de
 * novo, porque a instância nasce na importação.
 */

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const apiError = (status: number, code: string) => json(status, { error: { code, message: 'Mensagem da API.', details: null, requestId: 'srv-id' } });
const pathOf = (request: Request) => new URL(request.url).pathname;

async function loadBrowserClient(protocol: 'http:' | 'https:', cookie: string, handler: (request: Request) => Response) {
  const location = {
    origin: `${protocol}//app.zartic.invalid`,
    protocol,
    pathname: '/',
    search: '',
    hash: '#/customers',
    replace: vi.fn<(url: string) => void>(),
  };
  const sent: Request[] = [];
  vi.stubGlobal('location', location);
  vi.stubGlobal('window', { location });
  vi.stubGlobal('document', { cookie });
  vi.stubGlobal('fetch', (request: Request) => {
    sent.push(request.clone());
    return Promise.resolve(handler(request));
  });
  vi.resetModules();
  const client = await import('./client.ts');
  return { client, sent, replace: location.replace };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('instância do navegador', () => {
  it('em HTTPS manda o __Host-zartic_csrf, no POST e no refresh, e ignora um zartic_csrf plantado', async () => {
    let renewed = false;
    const { client, sent } = await loadBrowserClient('https:', 'zartic_csrf=plantado; __Host-zartic_csrf=prod', (request) => {
      if (pathOf(request) === '/api/auth/refresh') {
        renewed = true;
        return json(200, { csrfToken: 'prod', user: {}, accessExpiresAt: '2026-12-13T12:00:00.000Z' });
      }
      return renewed ? json(200, { ok: true }) : apiError(401, 'TOKEN_EXPIRED');
    });

    await expect(client.request('POST', '/api/customers', { name: 'Cliente fictício' })).resolves.toEqual({ ok: true });

    expect(sent.map(pathOf)).toEqual(['/api/customers', '/api/auth/refresh', '/api/customers']);
    expect(sent.map((r) => r.headers.get('X-CSRF-Token'))).toEqual(['prod', 'prod', 'prod']);
  });

  it('em HTTP local manda o zartic_csrf e ignora o __Host-zartic_csrf', async () => {
    const { client, sent } = await loadBrowserClient('http:', '__Host-zartic_csrf=prod; zartic_csrf=dev', () => json(200, { ok: true }));

    await client.request('POST', '/api/customers', { name: 'Cliente fictício' });

    expect(sent[0]?.headers.get('X-CSRF-Token')).toBe('dev');
  });

  it('o fim da sessão navega uma única vez para /login, com o next da tela legada', async () => {
    const { client, replace } = await loadBrowserClient('https:', '__Host-zartic_csrf=prod', (request) =>
      pathOf(request) === '/api/auth/refresh' ? apiError(401, 'SESSION_REVOKED') : apiError(401, 'TOKEN_EXPIRED'),
    );

    await expect(client.request('GET', '/api/customers')).rejects.toMatchObject({ code: 'SESSION_REVOKED' });
    await expect(client.request('GET', '/api/customers')).rejects.toMatchObject({ status: 401 });

    // A navegação sai depois do redesenho das telas.
    await new Promise((resolve) => setTimeout(resolve));
    expect(replace.mock.calls).toEqual([['/login?next=%2F%23%2Fcustomers']]);
  });
});
