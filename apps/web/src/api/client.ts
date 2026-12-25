import createClient from 'openapi-fetch';
import { ApiError, toApiError, UNEXPECTED_MESSAGE } from './errors.ts';
import type { paths } from './schema';
import {
  createSessionFetch,
  newRequestId,
  readCsrfCookie,
  REQUEST_ID_HEADER,
  SESSION_ENDED,
  type SessionEndedEvent,
  type SessionFetchDeps,
} from './session-fetch.ts';
import { xhrTransport } from './xhr-upload.ts';

/**
 * Camada única de acesso à API (ADR-013 §2.4). Só `src/api/` chama `fetch` (regra de lint no resto de `src/`).
 * - `api`: cliente `openapi-fetch` tipado pelos `paths` do OpenAPI (`schema.d.ts`, gerado por `pnpm --filter web gen:api`).
 *   Os módulos chamam por `unwrap(api.GET(...))`, nas funções do `src/modules/<m>/api.ts`.
 * - `upload`: o envio de um arquivo com progresso (as fotos dos projetos);
 * - `request`: chamada sem tipos, para o que o `openapi-fetch` não monta (o envio `multipart` de Processos).
 */

export type ApiClientDeps = Omit<SessionFetchDeps, 'events'>;

export function createApiClient(deps: ApiClientDeps) {
  const events = new EventTarget();
  const sessionFetch = createSessionFetch({ ...deps, events });
  const api = createClient<paths>({ baseUrl: deps.baseUrl, fetch: sessionFetch });

  /**
   * Chamada sem tipos. Corpo JSON vira `application/json`; `FormData` segue sem `Content-Type` (o navegador põe o
   * boundary). `undefined` e `null` são "sem corpo", e GET/HEAD nunca levam corpo. Devolve o JSON da resposta, ou
   * `null` sem corpo.
   * Erro → `ApiError`.
   */
  async function request(method: string, path: string, body?: unknown): Promise<unknown> {
    // Só caminhos da própria API: `//outro.host` ou uma URL absoluta mandariam a sessão para outra origem.
    if (!path.startsWith('/api/')) throw new TypeError(`Caminho fora da API: ${path}`);
    const init: RequestInit = { method: method.toUpperCase() };
    const withBody = body !== undefined && body !== null && init.method !== 'GET' && init.method !== 'HEAD';
    if (withBody && body instanceof FormData) init.body = body;
    else if (withBody) {
      init.body = JSON.stringify(body);
      init.headers = { 'Content-Type': 'application/json' };
    }
    return readJson(await sessionFetch(new Request(`${deps.baseUrl}${path}`, init)));
  }

  /** Envia um arquivo no campo `file`, com o progresso e com cancelamento (que rejeita com `AbortError`). */
  async function upload(path: string, file: File, { signal, onProgress }: { signal: AbortSignal; onProgress: (sent: number) => void }): Promise<unknown> {
    if (!path.startsWith('/api/')) throw new TypeError(`Caminho fora da API: ${path}`);
    const body = new FormData();
    body.set('file', file);
    return readJson(await sessionFetch(new Request(`${deps.baseUrl}${path}`, { method: 'POST', body, signal }), xhrTransport(onProgress)));
  }

  async function readJson(response: Response): Promise<unknown> {
    const text = await response.text();
    let data: unknown = null;
    if (text) {
      try {
        data = JSON.parse(text);
      } catch {
        data = undefined;
      }
    }
    const requestId = response.headers.get(REQUEST_ID_HEADER);
    if (!response.ok) throw toApiError(response.status, data, requestId);
    if (data === undefined) throw new ApiError({ status: response.status, code: 'UNEXPECTED_RESPONSE', message: UNEXPECTED_MESSAGE, requestId });
    return data;
  }

  /** Avisa quando a sessão acaba (refresh recusado, sessão revogada). Devolve a função que cancela o aviso. */
  function onSessionEnded(listener: (event: SessionEndedEvent) => void): () => void {
    const handler = (event: Event) => listener(event as SessionEndedEvent);
    events.addEventListener(SESSION_ENDED, handler);
    return () => events.removeEventListener(SESSION_ENDED, handler);
  }

  /**
   * Há cookie CSRF agora? Ele dura o mesmo que o refresh e sai no logout: sem ele, não há sessão neste navegador
   * (`SPEC.md` §8.2). O logout usa isso para saber se um `403 CSRF_INVALID` quer dizer "outra aba já saiu".
   */
  const hasCsrfCookie = () => deps.readCsrfCookie() !== null;

  return { api, request, upload, sessionFetch, onSessionEnded, setCsrfToken: sessionFetch.setCsrfToken, hasCsrfCookie };
}

export type ApiClient = ReturnType<typeof createApiClient>;

/**
 * Resultado de uma chamada do `openapi-fetch`: o `data` no sucesso, ou `ApiError` a partir do envelope de erro.
 * Uso: `const me = await unwrap(api.GET('/api/auth/me'))`.
 */
export async function unwrap<T>(call: Promise<{ data?: T; error?: unknown; response: Response }>): Promise<T> {
  const { data, error, response } = await call;
  if (!response.ok) throw toApiError(response.status, error, response.headers.get(REQUEST_ID_HEADER));
  return data as T;
}

/**
 * Para onde ir quando a sessão acaba: `/login?next=<onde estava>` (ADR-013 §2.5 e §2.6). Em `/login` e em `/convite`
 * não há para onde ir (`null`). O fragmento só entra quando é um endereço antigo da versão Sites (`/#/customers`, no
 * caminho `/`, que o app leva ao módulo depois do login): em `/convite` ele é o token do convite, e nenhum outro
 * fragmento vai para a URL.
 */
export function loginRedirectUrl(location: Pick<Location, 'pathname' | 'search' | 'hash'>): string | null {
  const { pathname, search, hash } = location;
  if (pathname === '/login' || pathname === '/convite') return null;
  const oldAddress = pathname === '/' && /^#\/[A-Za-z]+$/.test(hash) ? hash : '';
  const next = `${pathname}${search}${oldAddress}`;
  return next === '/' ? '/login' : `/login?next=${encodeURIComponent(next)}`;
}

/** Instância do navegador: mesma origem do app, cookie CSRF lido de `document.cookie`. */
const browser = createApiClient({
  baseUrl: globalThis.location?.origin ?? '',
  // Chamado sem `this`: `fetch` solto de `window` falha com "Illegal invocation".
  fetch: (request) => globalThis.fetch(request),
  readCsrfCookie: () => (typeof document === 'undefined' ? null : readCsrfCookie(document.cookie, globalThis.location?.protocol === 'https:')),
  newRequestId,
});

export const { api, request, upload, onSessionEnded, setCsrfToken, hasCsrfCookie } = browser;

// Fim de sessão: navegação completa para o login, que descarta todo o estado em memória
// (ADR-013 §2.5). `replace`: voltar não reabre a tela sem sessão.
// Depois do redesenho: a tela que reage ao fim da sessão (a fila de fotos para) já desligou o aviso de saída do navegador.
if (typeof window !== 'undefined') {
  const redirect = redirectToLoginOnce(window.location);
  onSessionEnded(() => setTimeout(redirect));
}

/** Listener de `session:ended`: navega uma única vez para o login (`loginRedirectUrl`), nunca a partir de /login. */
export function redirectToLoginOnce(location: Pick<Location, 'pathname' | 'search' | 'hash' | 'replace'>): () => void {
  let leaving = false;
  return () => {
    if (leaving) return;
    const target = loginRedirectUrl(location);
    if (!target) return;
    leaving = true;
    location.replace(target);
  };
}
