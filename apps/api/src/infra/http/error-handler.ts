import type { FastifyError, FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { hasZodFastifySchemaValidationErrors, isResponseSerializationError } from 'fastify-type-provider-zod';
import { AppError, Errors, type ErrorCode, type ErrorResponse } from '../../shared/errors.js';
import { mapPgError } from '../db/pg-errors.js';

export interface FieldError {
  /** Caminho do campo, ex.: `body.email` ou `querystring.limit`. */
  field: string;
  message: string;
}

/** Erros 4xx do próprio Fastify/plugins → código estável do envelope. */
const statusToCode: Record<number, ErrorCode> = {
  400: 'VALIDATION_ERROR',
  401: 'UNAUTHENTICATED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  413: 'PAYLOAD_TOO_LARGE',
  415: 'UNSUPPORTED_MEDIA_TYPE',
  422: 'UNPROCESSABLE',
  429: 'RATE_LIMITED',
};

const genericMessages: Partial<Record<ErrorCode, string>> = {
  VALIDATION_ERROR: 'Dados inválidos.',
  UNAUTHENTICATED: 'Entre com seu e-mail e senha para continuar.',
  FORBIDDEN: 'Você não tem permissão para esta operação.',
  NOT_FOUND: 'Recurso não encontrado.',
  CONFLICT: 'Conflito com um registro existente.',
  PAYLOAD_TOO_LARGE: 'O conteúdo enviado é grande demais.',
  UNSUPPORTED_MEDIA_TYPE: 'Formato de conteúdo não suportado.',
  UNPROCESSABLE: 'Não foi possível processar a solicitação.',
  RATE_LIMITED: 'Muitas requisições em pouco tempo. Aguarde um instante e tente novamente.',
};

function envelope(error: AppError, requestId: string): ErrorResponse {
  return { error: { code: error.code, message: error.message, details: error.details ?? null, requestId } };
}

/**
 * Converte qualquer erro em `AppError`. Erros de cliente (4xx) nunca expõem a mensagem técnica original;
 * erros inesperados viram 500 genérico.
 */
export function toAppError(error: unknown): { appError: AppError; unexpected: boolean } {
  if (error instanceof AppError) return { appError: error, unexpected: false };

  if (hasZodFastifySchemaValidationErrors(error)) {
    const fields: FieldError[] = error.validation.map((v) => ({
      field: [error.validationContext, ...v.instancePath.split('/').filter(Boolean)].filter(Boolean).join('.'),
      message: v.message ?? 'Valor inválido.',
    }));
    return { appError: Errors.validation('Dados inválidos. Revise os campos destacados.', { fields }), unexpected: false };
  }

  if (isResponseSerializationError(error)) return { appError: Errors.internal(), unexpected: true };

  const pg = mapPgError(error);
  if (pg) return { appError: pg, unexpected: pg.statusCode >= 500 };

  const status = (error as Partial<FastifyError> | null)?.statusCode;
  if (typeof status === 'number' && status >= 400 && status < 500) {
    const code = statusToCode[status] ?? 'VALIDATION_ERROR';
    return { appError: new AppError(code, status, genericMessages[code] ?? 'Requisição inválida.'), unexpected: false };
  }

  return { appError: Errors.internal(), unexpected: true };
}

/** Handler global: todo erro sai no envelope `{ error: { code, message, details, requestId } }`. */
export function registerErrorHandlers(app: FastifyInstance) {
  app.setErrorHandler((error: unknown, request: FastifyRequest, reply: FastifyReply) => {
    const { appError, unexpected } = toAppError(error);
    if (unexpected) {
      const msg = isResponseSerializationError(error) ? 'response_serialization_failed' : 'unhandled_error';
      request.log.error({ err: error, route: request.routeOptions.url }, msg);
    } else if (appError.statusCode >= 500) {
      request.log.warn({ err: error, code: appError.code }, 'request_failed');
    } else {
      request.log.debug({ code: appError.code, status: appError.statusCode }, 'request_rejected');
    }
    if (appError.code === 'RATE_LIMITED' && !reply.hasHeader('retry-after')) reply.header('retry-after', '60');
    return reply.code(appError.statusCode).send(envelope(appError, request.id));
  });

  app.setNotFoundHandler((request: FastifyRequest, reply: FastifyReply) => {
    return reply.code(404).send(envelope(Errors.notFound('Recurso não encontrado.'), request.id));
  });
}
