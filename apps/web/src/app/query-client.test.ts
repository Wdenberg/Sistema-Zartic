import { describe, expect, it } from 'vitest';
import { networkError, toApiError } from '../api/errors.ts';
import { createQueryClient, shouldRetry } from './query-client.ts';

const status = (code: number) => toApiError(code, { error: { code: 'X', message: 'Mensagem.', details: null, requestId: 'req-1' } }, null);

describe('padrões do React Query (ADR-013 §2.5)', () => {
  it('nova tentativa só em falha de rede, 502 e 503, até 2 vezes', () => {
    for (const error of [networkError('req-1'), status(502), status(503)]) {
      expect(shouldRetry(0, error)).toBe(true);
      expect(shouldRetry(1, error)).toBe(true);
      expect(shouldRetry(2, error)).toBe(false);
    }
  });

  it('nunca em 4xx, 500 ou erro que não veio da API', () => {
    for (const error of [status(400), status(401), status(403), status(404), status(409), status(429), status(500), new TypeError('x')]) {
      expect(shouldRetry(0, error)).toBe(false);
    }
  });

  it('staleTime de 30 s, sem recarregar no foco, mutações sem nova tentativa', () => {
    const defaults = createQueryClient().getDefaultOptions();
    expect(defaults.queries).toMatchObject({ staleTime: 30_000, refetchOnWindowFocus: false, retry: shouldRetry });
    expect(defaults.mutations).toMatchObject({ retry: false });
  });
});
