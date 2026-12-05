import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';

/**
 * Contexto por requisição (mesmo padrão já usado em `lib/connector-context.ts`):
 * correlation id, IP e user-agent ficam disponíveis para serviços, auditoria e chamadas externas
 * sem precisar passar o `request` do Fastify adiante.
 */
export interface RequestContext {
  requestId: string;
  ip?: string;
  userAgent?: string;
}

const storage = new AsyncLocalStorage<RequestContext>();

export const runWithRequestContext = <T>(ctx: RequestContext, fn: () => T): T => storage.run(ctx, fn);
export const getRequestContext = (): RequestContext | undefined => storage.getStore();

/** Aceita um X-Request-Id do proxy se for seguro; caso contrário gera um UUID. */
export function resolveRequestId(header: unknown): string {
  if (typeof header === 'string' && /^[A-Za-z0-9._:-]{8,64}$/.test(header)) return header;
  return randomUUID();
}

export const REQUEST_ID_HEADER = 'x-request-id';

/** Usado como `genReqId` do Fastify: o id vira `request.id` e o campo `reqId` de cada linha de log. */
export const genReqId = (req: { headers: Record<string, string | string[] | undefined> }) => resolveRequestId(req.headers[REQUEST_ID_HEADER]);

/**
 * Abre o contexto assíncrono no início de cada requisição e devolve o id no header da resposta.
 * Hook em estilo callback: o restante do ciclo de vida roda dentro de `storage.run`.
 */
export const requestContextPlugin = fp(
  async (app: FastifyInstance) => {
    app.addHook('onRequest', (request, reply, done) => {
      reply.header(REQUEST_ID_HEADER, request.id);
      const userAgent = request.headers['user-agent'];
      storage.run({ requestId: request.id, ip: request.ip, userAgent: typeof userAgent === 'string' ? userAgent : undefined }, done);
    });
  },
  { name: 'request-context' },
);
