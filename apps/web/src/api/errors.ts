import type { components } from './schema';

/** Códigos do envelope da API (`SPEC.md` §8.3), tirados do OpenAPI. */
export type ServerErrorCode = components['schemas']['ErrorResponse']['error']['code'];

/**
 * Códigos que só o front produz:
 * - `NETWORK_ERROR`: a requisição não chegou a ter resposta (rede, servidor fora do ar);
 * - `UNEXPECTED_RESPONSE`: a resposta não é o envelope da API (proxy fora do ar, corpo que não é JSON).
 */
export type ClientErrorCode = 'NETWORK_ERROR' | 'UNEXPECTED_RESPONSE';

export type ApiErrorCode = ServerErrorCode | ClientErrorCode;

/**
 * Erro de chamada à API, montado a partir do envelope `{ error: { code, message, details?, requestId } }` (ADR-012).
 * `message` vem da API, em PT-BR e sem detalhe técnico, e pode ir direto ao usuário. `requestId` liga o erro ao log do
 * servidor, para o suporte.
 */
export class ApiError extends Error {
  override readonly name = 'ApiError';
  readonly status: number;
  readonly code: ApiErrorCode;
  readonly details: unknown;
  readonly requestId: string | null;

  constructor(init: { status: number; code: ApiErrorCode; message: string; details?: unknown; requestId: string | null }) {
    super(init.message);
    this.status = init.status;
    this.code = init.code;
    this.details = init.details ?? null;
    this.requestId = init.requestId;
  }
}

export const NETWORK_MESSAGE = 'Não foi possível conectar ao servidor. Verifique a conexão e tente novamente.';
export const UNEXPECTED_MESSAGE = 'O servidor retornou uma resposta inesperada. Tente novamente.';
export const UNAVAILABLE_MESSAGE = 'O servidor não está respondendo. Tente novamente em instantes.';
export const GENERIC_MESSAGE = 'Não foi possível concluir a operação. Tente novamente.';

type Envelope = { error: { code: string; message: string; details?: unknown; requestId?: string } };

/** O corpo é o envelope de erro da API? */
export function isErrorEnvelope(body: unknown): body is Envelope {
  if (typeof body !== 'object' || body === null || !('error' in body)) return false;
  const error = (body as { error: unknown }).error;
  return (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { code?: unknown }).code === 'string' &&
    typeof (error as { message?: unknown }).message === 'string'
  );
}

/**
 * Converte uma resposta de erro em `ApiError`. Com o envelope, usa código, mensagem e `details` da API. Sem ele (proxy
 * fora do ar, página de erro, corpo que não é JSON), usa uma mensagem genérica: o corpo nunca chega ao usuário.
 * `requestId`: o do envelope; senão, o do header `X-Request-Id` da resposta.
 */
export function toApiError(status: number, body: unknown, headerRequestId: string | null): ApiError {
  if (isErrorEnvelope(body)) {
    const { code, message, details, requestId } = body.error;
    return new ApiError({
      status,
      code: code as ServerErrorCode,
      message,
      details: details ?? null,
      requestId: requestId ?? headerRequestId,
    });
  }
  return new ApiError({
    status,
    code: 'UNEXPECTED_RESPONSE',
    message: status >= 502 && status <= 504 ? UNAVAILABLE_MESSAGE : UNEXPECTED_MESSAGE,
    requestId: headerRequestId,
  });
}

/** Falha de rede: a requisição não teve resposta. Leva o `X-Request-Id` enviado, que pode estar no log do proxy. */
export function networkError(requestId: string): ApiError {
  return new ApiError({ status: 0, code: 'NETWORK_ERROR', message: NETWORK_MESSAGE, requestId });
}

export function isApiError(error: unknown): error is ApiError {
  return error instanceof ApiError;
}

/** O código de um envelope de erro, sem consumir a resposta. `null` se o corpo não for o envelope. */
export async function peekErrorEnvelope(response: Response): Promise<Envelope['error'] | null> {
  const body: unknown = await response
    .clone()
    .json()
    .catch(() => null);
  return isErrorEnvelope(body) ? body.error : null;
}

/**
 * Erros de campo de um `400 VALIDATION_ERROR` (`SPEC.md` §8.3): `details.fields` traz `[{ field, message }]`, com o
 * campo no formato `<origem>.<caminho>` (`body.name`, `body.permissions.customers`, `querystring.from`). Devolve as
 * mensagens da origem pedida, pelo caminho sem a origem (`name`, `permissions.customers`); a regra que vale para o
 * corpo inteiro fica na chave `''`. Só a primeira mensagem de cada campo. Outro erro → `{}`.
 */
export function fieldErrors(error: unknown, source: 'body' | 'querystring' = 'body'): Record<string, string> {
  const errors: Record<string, string> = {};
  if (!isApiError(error) || error.code !== 'VALIDATION_ERROR') return errors;
  const fields = (error.details as { fields?: unknown } | null)?.fields;
  if (!Array.isArray(fields)) return errors;
  for (const item of fields as unknown[]) {
    if (typeof item !== 'object' || item === null) continue;
    const { field, message } = item as { field?: unknown; message?: unknown };
    if (typeof field !== 'string' || typeof message !== 'string') continue;
    const path = field === source ? '' : field.startsWith(`${source}.`) ? field.slice(source.length + 1) : null;
    if (path !== null && !(path in errors)) errors[path] = message;
  }
  return errors;
}

/** Texto do `409 REVISION_CONFLICT` nas telas (ADR-013 §2.5). */
export const REVISION_CONFLICT_MESSAGE = 'Este registro mudou em outra sessão.';

/** `409 REVISION_CONFLICT`: a `revision` enviada não é mais a atual (`SPEC.md` §8.1). */
export function isRevisionConflict(error: unknown): boolean {
  return isApiError(error) && error.code === 'REVISION_CONFLICT';
}

/**
 * O que mostrar ao usuário num aviso (ADR-013 §2.4): a `message` da API e, em "detalhes", o `requestId` para o suporte.
 * Erro que não veio da API (falha de programação) vira mensagem genérica: stack e texto técnico nunca aparecem.
 */
export function userMessage(error: unknown): { message: string; requestId: string | null } {
  if (isApiError(error)) return { message: error.message, requestId: error.requestId };
  return { message: GENERIC_MESSAGE, requestId: null };
}
