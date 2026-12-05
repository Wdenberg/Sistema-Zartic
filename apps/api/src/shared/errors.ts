import { z } from 'zod';

export const errorCodes = [
  'VALIDATION_ERROR',
  'UNAUTHENTICATED',
  'TOKEN_EXPIRED',
  'SESSION_REVOKED',
  'FORBIDDEN',
  'CSRF_INVALID',
  'ORIGIN_NOT_ALLOWED',
  'NOT_FOUND',
  'CONFLICT',
  'REVISION_CONFLICT',
  'UNPROCESSABLE',
  'RATE_LIMITED',
  'PAYLOAD_TOO_LARGE',
  'UNSUPPORTED_MEDIA_TYPE',
  'UPSTREAM_ERROR',
  'SERVICE_UNAVAILABLE',
  'INTERNAL_ERROR',
] as const;
export type ErrorCode = (typeof errorCodes)[number];

export class AppError extends Error {
  constructor(
    public readonly code: ErrorCode,
    public readonly statusCode: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const Errors = {
  validation: (message = 'Dados inválidos.', details?: unknown) => new AppError('VALIDATION_ERROR', 400, message, details),
  unauthenticated: (message = 'Entre com seu e-mail e senha para continuar.') => new AppError('UNAUTHENTICATED', 401, message),
  tokenExpired: () => new AppError('TOKEN_EXPIRED', 401, 'Sessão expirada. Renove o acesso.'),
  sessionRevoked: (message = 'Sua sessão foi encerrada. Entre novamente.') => new AppError('SESSION_REVOKED', 401, message),
  forbidden: (message = 'Você não tem permissão para esta operação.') => new AppError('FORBIDDEN', 403, message),
  csrf: () => new AppError('CSRF_INVALID', 403, 'Falha na verificação de segurança da requisição. Atualize a página.'),
  origin: () => new AppError('ORIGIN_NOT_ALLOWED', 403, 'Origem da solicitação não permitida.'),
  notFound: (message = 'Registro não encontrado.') => new AppError('NOT_FOUND', 404, message),
  conflict: (message = 'Conflito com um registro existente.', details?: unknown) => new AppError('CONFLICT', 409, message, details),
  revision: () => new AppError('REVISION_CONFLICT', 409, 'Este registro mudou em outra sessão. Atualize e tente novamente.'),
  unprocessable: (message: string, details?: unknown) => new AppError('UNPROCESSABLE', 422, message, details),
  rateLimited: (message = 'Muitas requisições em pouco tempo. Aguarde um instante e tente novamente.') =>
    new AppError('RATE_LIMITED', 429, message),
  payloadTooLarge: (message = 'O conteúdo enviado é grande demais.') => new AppError('PAYLOAD_TOO_LARGE', 413, message),
  unsupportedMediaType: (message = 'Formato de conteúdo não suportado.') => new AppError('UNSUPPORTED_MEDIA_TYPE', 415, message),
  upstream: (message: string, details?: unknown) => new AppError('UPSTREAM_ERROR', 502, message, details),
  unavailable: (message = 'Serviço temporariamente indisponível. Tente novamente.') => new AppError('SERVICE_UNAVAILABLE', 503, message),
  internal: () => new AppError('INTERNAL_ERROR', 500, 'Erro inesperado. Tente novamente; se persistir, informe o código da requisição ao suporte.'),
};

/** Envelope único de erro — documentado no OpenAPI e usado por todas as rotas. */
export const errorResponseSchema = z
  .object({
    error: z.object({
      code: z.enum(errorCodes),
      message: z.string(),
      details: z.unknown().optional(),
      requestId: z.string(),
    }),
  })
  .meta({ id: 'ErrorResponse' });

export type ErrorResponse = z.infer<typeof errorResponseSchema>;

/** Respostas de erro padrão para declarar nas rotas. */
export const stdErrors = {
  400: errorResponseSchema,
  401: errorResponseSchema,
  403: errorResponseSchema,
  429: errorResponseSchema,
  500: errorResponseSchema,
} as const;
