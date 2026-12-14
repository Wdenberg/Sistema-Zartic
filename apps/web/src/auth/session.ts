import { useQuery } from '@tanstack/react-query';
import { api, unwrap } from '../api/client.ts';
import { isApiError } from '../api/errors.ts';
import type { components } from '../api/schema';

/** Usuário autenticado e escopos efetivos (`GET /api/auth/me`, RF-04). */
export type Me = components['schemas']['MeResponse'];

/** A sessão é a consulta `['auth', 'me']` (ADR-013 §2.5). */
export const ME_QUERY_KEY = ['auth', 'me'] as const;

/** `GET /api/auth/me`. Com o access vencido, o cliente renova a sessão e repete a chamada (`SPEC.md` §8.2). */
export function fetchMe(): Promise<Me> {
  return unwrap(api.GET('/api/auth/me'));
}

/** Bootstrap do app: a sessão atual, com as novas tentativas padrão do `QueryClient` (falha de rede, 502 e 503). */
export function useMe() {
  return useQuery({ queryKey: ME_QUERY_KEY, queryFn: fetchMe });
}

/**
 * O usuário tem o escopo `<módulo>:<nível>`? A API já inclui `:view` quando dá `:edit` (editar implica visualizar,
 * RN-05). Serve só para mostrar ou ocultar menus e ações (ADR-013 §2.6): a API continua sendo a autoridade.
 */
export function hasScope(scopes: readonly string[], module: string, level: 'view' | 'edit' = 'view'): boolean {
  return scopes.includes(`${module}:${level}`);
}

/** 401: não há sessão (nunca houve, venceu ou foi revogada). O cliente já emitiu `session:ended`. */
export function isUnauthenticated(error: unknown): boolean {
  return isApiError(error) && error.status === 401;
}

/** Mensagem própria para 429 nas telas de entrada: vale para o limite por IP e para a conta bloqueada (RNF-04). */
export const TOO_MANY_ATTEMPTS_MESSAGE = 'Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente novamente.';

/** A mensagem do aviso de erro das telas de entrada: a própria no 429, a da API nos outros casos. */
export function credentialErrorMessage(error: unknown): string | undefined {
  return isApiError(error) && error.status === 429 ? TOO_MANY_ATTEMPTS_MESSAGE : undefined;
}

/** Navegação completa (descarta o estado em memória, inclusive o do legado; ADR-013 §2.5), com `replace`. */
export type NavigateFn = (url: string) => void;
export const replaceLocation: NavigateFn = (url) => window.location.replace(url);
