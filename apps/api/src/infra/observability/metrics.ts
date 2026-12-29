import type { FastifyInstance } from 'fastify';
import fp from 'fastify-plugin';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { collectDefaultMetrics, Counter, Histogram, Registry } from 'prom-client';
import { z } from 'zod';
import type { RouteAccess } from '../../modules/access/guard.plugin.js';
import { Errors, errorResponseSchema } from '../../shared/errors.js';
import type { Cache } from '../cache/cache.js';
import { safeEqual } from '../crypto/tokens.js';
import type { ObjectStorage } from '../storage/object-storage.js';

/**
 * Registro de métricas por instância da aplicação (não o global do prom-client),
 * para que várias instâncias em testes não colidam.
 */
export interface Metrics {
  registry: Registry;
  httpDuration: Histogram<'method' | 'route' | 'status'>;
  cacheOperations: Counter<'op' | 'result'>;
  /** Chamadas ao Auvo por recurso e status HTTP (`timeout`/`error` quando não houve resposta). */
  auvoRequests: Counter<'resource' | 'status'>;
  auvoDuration: Histogram<'resource'>;
  /** Operações da porta `ObjectStorage` (disco ou S3) por tipo e resultado. O `_count` com `result="error"` conta as falhas. */
  storageDuration: Histogram<'op' | 'result'>;
}

export function createMetrics(opts: { defaultMetrics?: boolean } = {}): Metrics {
  const registry = new Registry();
  if (opts.defaultMetrics ?? true) collectDefaultMetrics({ register: registry });
  return {
    registry,
    httpDuration: new Histogram({
      name: 'http_request_duration_seconds',
      help: 'Duração das requisições HTTP por método, rota registrada e status.',
      labelNames: ['method', 'route', 'status'] as const,
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 0.8, 1, 2.5, 5, 10],
      registers: [registry],
    }),
    cacheOperations: new Counter({
      name: 'cache_operations_total',
      help: 'Operações de cache por tipo e resultado.',
      labelNames: ['op', 'result'] as const,
      registers: [registry],
    }),
    auvoRequests: new Counter({
      name: 'auvo_requests_total',
      help: 'Requisições ao Auvo por recurso e status HTTP (timeout/error sem resposta).',
      labelNames: ['resource', 'status'] as const,
      registers: [registry],
    }),
    auvoDuration: new Histogram({
      name: 'auvo_request_duration_seconds',
      help: 'Duração das requisições ao Auvo por recurso.',
      labelNames: ['resource'] as const,
      buckets: [0.05, 0.1, 0.25, 0.5, 1, 2, 5, 10, 15],
      registers: [registry],
    }),
    storageDuration: new Histogram({
      name: 'storage_operation_duration_seconds',
      help: 'Duração das operações de armazenamento de arquivos por tipo (put/get/delete) e resultado (ok/not_found/error).',
      labelNames: ['op', 'result'] as const,
      buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10],
      registers: [registry],
    }),
  };
}

/** Rótulo de rota: o padrão registrado (`/api/users/:id`), nunca a URL crua — evita explosão de cardinalidade. */
export const UNMATCHED_ROUTE = 'unmatched';

/** Mede todas as respostas, inclusive 404 e erros. */
export const httpMetricsPlugin = fp(
  async (app: FastifyInstance, opts: { metrics: Metrics }) => {
    app.addHook('onResponse', async (request, reply) => {
      opts.metrics.httpDuration.observe(
        { method: request.method, route: request.routeOptions.url ?? UNMATCHED_ROUTE, status: String(reply.statusCode) },
        reply.elapsedTime / 1000,
      );
    });
  },
  { name: 'http-metrics' },
);

const publicAccess: RouteAccess = { public: true };

/** `GET /metrics` no formato Prometheus; exige `Authorization: Bearer <METRICS_TOKEN>` quando o token está definido. */
export const metricsRoutes: FastifyPluginAsyncZod<{ metrics: Metrics; token: string | undefined }> = async (app, opts) => {
  app.get(
    '/metrics',
    {
      config: { access: publicAccess, ipRateLimit: false },
      schema: {
        tags: ['Plataforma'],
        summary: 'Métricas no formato Prometheus',
        description: 'Protegido por `Authorization: Bearer <METRICS_TOKEN>` quando a variável está definida. Em produção, restrito à rede interna no proxy.',
        ...(opts.token ? { security: [{ metricsToken: [] }] } : {}),
        response: { 200: z.string().describe('Texto no formato de exposição do Prometheus'), 401: errorResponseSchema },
      },
    },
    async (request, reply) => {
      if (opts.token) {
        const header = request.headers.authorization ?? '';
        const [scheme, value] = header.split(' ');
        if (scheme?.toLowerCase() !== 'bearer' || !value || !safeEqual(value, opts.token)) {
          throw Errors.unauthenticated('Credencial de métricas inválida.');
        }
      }
      reply.header('content-type', opts.metrics.registry.contentType);
      reply.header('cache-control', 'no-store');
      return opts.metrics.registry.metrics();
    },
  );
};

/** Decora uma porta `Cache` com o contador `cache_operations_total`. Não altera o comportamento. */
export function instrumentCache(cache: Cache, metrics: Pick<Metrics, 'cacheOperations'>): Cache {
  const count = (op: string, result: string) => metrics.cacheOperations.inc({ op, result });
  return {
    async get<T>(key: string) {
      const value = await cache.get<T>(key);
      count('get', value === undefined ? 'miss' : 'hit');
      return value;
    },
    async set<T>(key: string, value: T, ttlSeconds: number, opts?: { retry?: boolean }) {
      await cache.set(key, value, ttlSeconds, opts);
      count('set', 'ok');
    },
    async del(...keys: string[]) {
      await cache.del(...keys);
      count('del', 'ok');
    },
    ping: () => cache.ping(),
  };
}

/**
 * Decora a porta `ObjectStorage` com `storage_operation_duration_seconds`. Não altera o comportamento: erros seguem
 * para quem chamou. No `get`, mede até o stream ficar disponível, não a transferência inteira.
 */
export function instrumentStorage(storage: ObjectStorage, metrics: Pick<Metrics, 'storageDuration'>): ObjectStorage {
  async function timed<T>(op: 'put' | 'get' | 'delete', fn: () => Promise<T>, resultOf: (value: T) => string = () => 'ok'): Promise<T> {
    const end = metrics.storageDuration.startTimer({ op });
    try {
      const value = await fn();
      end({ result: resultOf(value) });
      return value;
    } catch (error) {
      end({ result: 'error' });
      throw error;
    }
  }
  return {
    put: (key, body, contentType, metadata) => timed('put', () => storage.put(key, body, contentType, metadata)),
    get: (key) => timed('get', () => storage.get(key), (object) => (object ? 'ok' : 'not_found')),
    delete: (key) => timed('delete', () => storage.delete(key)),
    ping: () => storage.ping(),
  };
}
