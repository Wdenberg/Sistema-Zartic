// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiError, noContent, stubApi } from '../test/api-stub.ts';
import { setBrowserPath } from '../test/render.tsx';
import { logout, logoutFailure } from './logout.ts';

beforeEach(() => setBrowserPath('/login'));
afterEach(() => {
  vi.unstubAllGlobals();
});

async function run(handler: Parameters<typeof stubApi>[0]) {
  const sent = stubApi(handler);
  const navigate = vi.fn<(url: string) => void>();
  await logout(navigate);
  return { navigate, sent };
}

describe('logout (RF-03)', () => {
  it('204: POST /api/auth/logout e navegação para /login', async () => {
    const { navigate, sent } = await run(() => noContent());

    expect(sent.map((r) => `${r.method} ${new URL(r.url).pathname}`)).toEqual(['POST /api/auth/logout']);
    expect(navigate.mock.calls).toEqual([['/login']]);
  });

  it.each([
    [403, 'CSRF_INVALID', 'Falha na verificação de segurança da requisição. Atualize a página.'],
    [401, 'UNAUTHENTICATED', 'Sessão não encontrada.'],
  ])('%i %s sem o cookie CSRF (outra aba já saiu): vai para /login do mesmo jeito', async (status, code, message) => {
    const { navigate } = await run(() => apiError(status, code, message));

    expect(navigate.mock.calls).toEqual([['/login']]);
  });

  it('403 CSRF_INVALID com o cookie presente (corrida com a renovação de outra aba): saída não confirmada', async () => {
    document.cookie = 'zartic_csrf=cookie-de-outra-aba; path=/';
    try {
      const { navigate } = await run(() =>
        apiError(403, 'CSRF_INVALID', 'Falha na verificação de segurança da requisição. Atualize a página.', 'req-csrf-403'),
      );

      expect(navigate.mock.calls).toEqual([['/login?saida=erro&id=req-csrf-403']]);
    } finally {
      document.cookie = 'zartic_csrf=; path=/; max-age=0';
    }
  });

  it('erro do servidor: vai para /login com o aviso de saída não confirmada e o código', async () => {
    const { navigate } = await run(() => apiError(500, 'INTERNAL_ERROR', 'Erro interno.', 'req-saida-500'));

    expect(navigate.mock.calls).toEqual([['/login?saida=erro&id=req-saida-500']]);
  });

  it('falha de rede: o código é o X-Request-Id que o cliente mandou', async () => {
    const { navigate, sent } = await run(() => Promise.reject(new TypeError('Failed to fetch')));

    const sentId = sent[0]?.headers.get('X-Request-Id');
    expect(navigate.mock.calls).toEqual([[`/login?saida=erro&id=${sentId}`]]);
  });

  it('logoutFailure: só com saida=erro, e o id só com o formato do X-Request-Id', () => {
    expect(logoutFailure(new URLSearchParams(''))).toBeNull();
    expect(logoutFailure(new URLSearchParams('saida=ok'))).toBeNull();
    expect(logoutFailure(new URLSearchParams('saida=erro'))).toEqual({ requestId: null });
    expect(logoutFailure(new URLSearchParams('saida=erro&id=req-12345678'))).toEqual({ requestId: 'req-12345678' });
    expect(logoutFailure(new URLSearchParams('saida=erro&id=<b>x</b>'))).toEqual({ requestId: null });
  });
});
