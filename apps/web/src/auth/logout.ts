import { api, unwrap } from '../api/client.ts';
import { isApiError } from '../api/errors.ts';
import type { NavigateFn } from './session.ts';

/** Parâmetro do `/login` que marca uma saída não confirmada pelo servidor. */
const LOGOUT_FAILED_PARAM = 'saida';
/** Formato do `X-Request-Id` aceito pela API (`SPEC.md` §10). */
const REQUEST_ID = /^[A-Za-z0-9._:-]{8,64}$/;

/**
 * Logout (RF-03; ADR-013 §2.5): `POST /api/auth/logout` e navegação completa para `/login`, qualquer que seja a
 * resposta. O usuário nunca fica preso na tela:
 * - 204: a sessão acabou;
 * - 401 ou 403: a sessão já tinha acabado. Se outra aba saiu antes, o cookie CSRF sumiu e a API responde
 *   `403 CSRF_INVALID` (`SPEC.md` §8.2; ADR-018, proposto);
 * - outro erro (rede, 5xx): o servidor pode não ter encerrado a sessão. O login recebe `?saida=erro`, mostra o aviso
 *   com o código para o suporte e oferece sair de novo, sem seguir sozinho de volta para o app.
 */
export async function logout(navigate: NavigateFn): Promise<void> {
  let target = '/login';
  try {
    await unwrap(api.POST('/api/auth/logout'));
  } catch (error) {
    if (!isApiError(error) || (error.status !== 401 && error.status !== 403)) target = logoutFailedUrl(error);
  }
  navigate(target);
}

function logoutFailedUrl(error: unknown): string {
  const params = new URLSearchParams({ [LOGOUT_FAILED_PARAM]: 'erro' });
  const requestId = isApiError(error) ? error.requestId : null;
  if (requestId && REQUEST_ID.test(requestId)) params.set('id', requestId);
  return `/login?${params.toString()}`;
}

/** A saída não confirmada, lida da URL do `/login`, ou `null`. O id só vale com o formato do `X-Request-Id`. */
export function logoutFailure(params: URLSearchParams): { requestId: string | null } | null {
  if (params.get(LOGOUT_FAILED_PARAM) !== 'erro') return null;
  const id = params.get('id');
  return { requestId: id && REQUEST_ID.test(id) ? id : null };
}
