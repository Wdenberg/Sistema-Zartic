import { QueryClient } from '@tanstack/react-query';
import { isApiError } from '../api/errors.ts';

/**
 * Nova tentativa automática (ADR-013 §2.5): só em consulta (`GET`) com falha de rede, 502 ou 503, até 2 vezes. Nunca
 * em 4xx: credencial, permissão e validação não mudam sozinhas.
 */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2 || !isApiError(error)) return false;
  return error.code === 'NETWORK_ERROR' || error.status === 502 || error.status === 503;
}

/** Padrões do ADR-013 §2.5: `staleTime` de 30 s, sem recarregar no foco da janela e mutações sem nova tentativa. */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: { staleTime: 30_000, refetchOnWindowFocus: false, retry: shouldRetry },
      mutations: { retry: false },
    },
  });
}
