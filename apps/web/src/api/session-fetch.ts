import { networkError, peekErrorEnvelope } from './errors.ts';

/**
 * `fetch` de sessão (ADR-013 §2.4; `SPEC.md` §8.2; ADR-004 e ADR-005). Toda chamada à API passa por ele:
 * - `credentials: 'include'` e `cache: 'no-store'`;
 * - `X-Request-Id` novo em cada requisição enviada;
 * - `X-CSRF-Token` nos métodos não seguros, com o valor do cookie CSRF ou, sem ele, o `csrfToken` guardado em memória;
 * - renovação da sessão: um único `POST /api/auth/refresh` compartilhado (single-flight), e a chamada original repetida
 *   **uma** vez, a partir de uma cópia feita antes do envio;
 * - fim de sessão: o evento `session:ended`.
 *
 * Nunca define `Content-Type`: quem monta a requisição põe `application/json` quando há corpo JSON. Com `FormData`, o
 * navegador define o `multipart/form-data` com o boundary.
 */

export const SESSION_ENDED = 'session:ended';
export const REQUEST_ID_HEADER = 'X-Request-Id';
export const CSRF_HEADER = 'X-CSRF-Token';
export const REFRESH_PATH = '/api/auth/refresh';

/**
 * Depois de um `409 refresh_race`, quanto esperar pelos cookies novos da outra aba antes de repetir a chamada, e de
 * quanto em quanto tempo olhar o cookie CSRF.
 */
export const RACE_WAIT_MS = 2_000;
const RACE_POLL_MS = 25;

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Rotas em que um 401 é a resposta do próprio fluxo de autenticação (credencial errada, convite inválido), não sessão
 * vencida. Nelas não há renovação nem repetição.
 */
const AUTH_FLOW_PATHS = new Set(['/api/auth/login', REFRESH_PATH, '/api/auth/logout', '/api/auth/invitations/accept']);

/** Respostas de sucesso que trazem o `csrfToken` da sessão nova (`SessionResponse`). */
const SESSION_START_PATHS = new Set(['/api/auth/login', '/api/auth/invitations/accept', REFRESH_PATH]);

export type SessionEndedReason = 'SESSION_REVOKED' | 'UNAUTHENTICATED';
export type SessionEndedEvent = CustomEvent<{ reason: SessionEndedReason }>;

export interface SessionFetchDeps {
  /** O `fetch` real. No navegador, `(request) => globalThis.fetch(request)`. */
  fetch: (request: Request) => Promise<Response>;
  /** Valor atual do cookie CSRF do ambiente (`readCsrfCookie`: `__Host-zartic_csrf` em HTTPS, `zartic_csrf` em HTTP local), lido a cada requisição. */
  readCsrfCookie: () => string | null;
  /** Gera o `X-Request-Id` de cada requisição. */
  newRequestId: () => string;
  /** Origem da API (a mesma do app), para montar o refresh. */
  baseUrl: string;
  /** Onde `session:ended` é emitido. */
  events: EventTarget;
}

/** Leva a requisição até a API no lugar do `fetch`: o envio com progresso (`xhr-upload.ts`). */
export type Transport = (outgoing: { method: string; url: string; headers: Headers; body: Blob; signal: AbortSignal }) => Promise<Response>;

export interface SessionFetch {
  /** `transport` troca só o envio desta chamada (e da repetição dela); a renovação da sessão usa sempre o `fetch`. */
  (request: Request, transport?: Transport): Promise<Response>;
  /** Guarda o `csrfToken` em memória (o login e a renovação já fazem isso sozinhos). `null` limpa. */
  setCsrfToken(token: string | null): void;
}

type RenewResult = { ok: true } | { ok: false; failure: Response | null };

export function createSessionFetch(deps: SessionFetchDeps): SessionFetch {
  let csrfInMemory: string | null = null;
  /** Aumenta a cada renovação. Uma resposta 401 de requisição enviada antes da última renovação só repete a chamada. */
  let generation = 0;
  let renewing: Promise<RenewResult> | null = null;

  const csrfToken = () => deps.readCsrfCookie() ?? csrfInMemory;

  function endSession(reason: SessionEndedReason) {
    csrfInMemory = null;
    deps.events.dispatchEvent(new CustomEvent(SESSION_ENDED, { detail: { reason } }));
  }

  /** Envia uma requisição com os cabeçalhos da sessão. Falha de rede vira `ApiError` `NETWORK_ERROR`. */
  async function send(request: Request, transport?: Transport): Promise<Response> {
    const requestId = deps.newRequestId();
    const { method, url, signal } = request;
    const sessionHeaders = () => {
      const headers = new Headers(request.headers);
      headers.set(REQUEST_ID_HEADER, requestId);
      const token = SAFE_METHODS.has(method) ? null : csrfToken();
      if (token) headers.set(CSRF_HEADER, token);
      return headers;
    };

    let response: Response;
    try {
      if (transport) {
        // O corpo vem antes do token: outra aba pode renovar a sessão durante a leitura, e o cookie já seria outro.
        const body = await request.blob();
        response = await transport({ method, url, headers: sessionHeaders(), body, signal });
      } else {
        response = await deps.fetch(new Request(request, { headers: sessionHeaders(), credentials: 'include', cache: 'no-store' }));
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') throw error;
      throw networkError(requestId);
    }
    // Sem o header (resposta que não veio da API), devolve o id enviado: é ele que aparece em "detalhes" para o suporte.
    if (response.headers.has(REQUEST_ID_HEADER)) return response;
    const withId = new Headers(response.headers);
    withId.set(REQUEST_ID_HEADER, requestId);
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers: withId });
  }

  async function rememberCsrfToken(response: Response) {
    const body: unknown = await response
      .clone()
      .json()
      .catch(() => null);
    const token = (body as { csrfToken?: unknown } | null)?.csrfToken;
    if (typeof token === 'string') csrfInMemory = token;
  }

  /**
   * O 409 pode chegar antes da resposta que traz os cookies novos à outra aba: repetir na hora levaria um 401. O access é
   * HttpOnly, mas chega na mesma resposta que o cookie CSRF, e este dá para ler. No limite, segue e repete assim mesmo.
   */
  async function waitForOtherTabCookies(sentWith: string) {
    // Prazo pelo relógio, não por voltas: o navegador atrasa os timers de uma aba oculta.
    const deadline = performance.now() + RACE_WAIT_MS;
    while (performance.now() < deadline && deps.readCsrfCookie() === sentWith) {
      await new Promise((resolve) => setTimeout(resolve, RACE_POLL_MS));
    }
  }

  async function refresh(): Promise<RenewResult> {
    // Sem cookie CSRF não há sessão para renovar: ele dura o mesmo que o cookie de refresh e some no logout (também no
    // de outra aba). Só o cookie conta: a API exige o header igual ao cookie, e o token em memória não renova nada.
    const csrfCookie = deps.readCsrfCookie();
    if (!csrfCookie) {
      endSession('UNAUTHENTICATED');
      return { ok: false, failure: null };
    }
    const response = await send(new Request(`${deps.baseUrl}${REFRESH_PATH}`, { method: 'POST' }));
    if (response.ok) {
      await rememberCsrfToken(response);
      generation += 1;
      return { ok: true };
    }
    const error = await peekErrorEnvelope(response);
    // Outra aba renovou primeiro (janela de 10 s, ADR-004): repete quando os cookies novos chegarem a este navegador.
    if (response.status === 409 && (error?.details as { reason?: unknown } | undefined)?.reason === 'refresh_race') {
      await waitForOtherTabCookies(csrfCookie);
      // A outra aba saiu enquanto esta esperava: não há mais sessão.
      if (!deps.readCsrfCookie()) {
        endSession('UNAUTHENTICATED');
        return { ok: false, failure: null };
      }
      generation += 1;
      return { ok: true };
    }
    if (error?.code === 'SESSION_REVOKED' || error?.code === 'UNAUTHENTICATED') endSession(error.code);
    // O cookie sumiu entre a checagem e o envio (logout em outra aba). Com o cookie presente, o 403 é corrida com a
    // renovação de outra aba, que trocou o cookie: a sessão continua.
    else if (error?.code === 'CSRF_INVALID' && !deps.readCsrfCookie()) endSession('UNAUTHENTICATED');
    return { ok: false, failure: response };
  }

  /** `401 SESSION_REVOKED` (sessão revogada ou usuário suspenso, `SPEC.md` §8.3) encerra a sessão. */
  async function endIfRevoked(response: Response): Promise<Response> {
    if (response.status === 401 && (await peekErrorEnvelope(response))?.code === 'SESSION_REVOKED') endSession('SESSION_REVOKED');
    return response;
  }

  /** Single-flight: quem chega durante uma renovação espera a mesma. */
  function renew(): Promise<RenewResult> {
    renewing ??= refresh().finally(() => {
      renewing = null;
    });
    return renewing;
  }

  const sessionFetch = async (request: Request, transport?: Transport): Promise<Response> => {
    const url = new URL(request.url);
    // CSRF e cookies só vão para a API (a mesma origem do app). O `openapi-fetch` aceita `baseUrl` por chamada.
    if (deps.baseUrl && url.origin !== new URL(deps.baseUrl).origin) throw new TypeError(`Requisição fora da origem da API: ${url.origin}`);
    const path = url.pathname;
    if (AUTH_FLOW_PATHS.has(path)) {
      const response = await send(request);
      if (response.ok && SESSION_START_PATHS.has(path)) await rememberCsrfToken(response);
      if (response.ok && path === '/api/auth/logout') csrfInMemory = null;
      return response;
    }

    // A cópia sai antes do envio: o corpo de uma requisição só pode ser lido uma vez.
    const retry = request.clone();
    const sentAt = generation;
    const response = await send(request, transport);
    if (response.status !== 401) return response;

    const error = await peekErrorEnvelope(response);
    if (error?.code === 'SESSION_REVOKED') {
      endSession('SESSION_REVOKED');
      return response;
    }
    // TOKEN_EXPIRED: access vencido ou com permissões antigas (SPEC.md §8.3). UNAUTHENTICATED: o cookie do access dura
    // o mesmo que o token, e o navegador o apaga ao vencer; quem ainda tem o cookie CSRF tem sessão para renovar.
    if (error?.code !== 'TOKEN_EXPIRED' && error?.code !== 'UNAUTHENTICATED') return response;

    if (generation === sentAt) {
      const result = await renew();
      // Cada chamada recebe a própria cópia da falha: o corpo de uma resposta só pode ser lido uma vez.
      if (!result.ok) return result.failure ? result.failure.clone() : response;
    }
    // Uma única repetição. Suspenso entre a renovação e a repetição: a sessão acaba aqui, não na próxima chamada.
    return endIfRevoked(await send(retry, transport));
  };

  return Object.assign(sessionFetch, {
    setCsrfToken(token: string | null) {
      csrfInMemory = token;
    },
  });
}

/** Valor de um cookie em `document.cookie`, ou `null`. */
export function readCookie(cookieHeader: string, name: string): string | null {
  for (const part of cookieHeader.split(';')) {
    const index = part.indexOf('=');
    if (index < 0 || part.slice(0, index).trim() !== name) continue;
    const value = part.slice(index + 1).trim();
    try {
      return decodeURIComponent(value);
    } catch {
      return value;
    }
  }
  return null;
}

/**
 * Cookie CSRF da API, conforme o ambiente (ADR-004): `__Host-zartic_csrf` em HTTPS, `zartic_csrf` em HTTP local. Em
 * HTTPS, um `zartic_csrf` sem prefixo pode ter sido plantado por um subdomínio irmão e não vale.
 */
export function readCsrfCookie(cookieHeader: string, secure: boolean): string | null {
  return readCookie(cookieHeader, secure ? '__Host-zartic_csrf' : 'zartic_csrf');
}

/** `X-Request-Id` no formato aceito pela API (8–64 caracteres `[A-Za-z0-9._:-]`, `SPEC.md` §10): um UUID v4. */
export function newRequestId(): string {
  // `randomUUID` só existe em contexto seguro (HTTPS ou localhost); `getRandomValues` existe sempre.
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
