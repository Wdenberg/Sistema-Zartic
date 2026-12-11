import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { RouteAccess } from '../../modules/access/guard.plugin.js';

/** Dependência verificada pelo readiness. `check` rejeita (ou estoura o tempo) quando está indisponível. */
export interface HealthCheck {
  name: 'database' | 'cache' | 'storage';
  check: () => Promise<void>;
}

export const HEALTH_CHECK_TIMEOUT_MS = 2_000;

const checkStatus = z.enum(['ok', 'error']);
export const readinessSchema = z
  .object({
    status: checkStatus,
    checks: z.object({ database: checkStatus, cache: checkStatus, storage: checkStatus }),
  })
  .meta({ id: 'Readiness' });

const livenessSchema = z.object({ status: z.literal('ok') }).meta({ id: 'Liveness' });

function withTimeout(promise: Promise<void>, ms: number): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`timeout after ${ms}ms`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

/** Executa as checagens em paralelo, cada uma com timeout próprio. */
export async function runHealthChecks(checks: HealthCheck[], timeoutMs = HEALTH_CHECK_TIMEOUT_MS, onFailure?: (name: string, err: unknown) => void) {
  const entries = await Promise.all(
    checks.map(async ({ name, check }) => {
      try {
        await withTimeout(Promise.resolve().then(check), timeoutMs);
        return [name, 'ok'] as const;
      } catch (err) {
        onFailure?.(name, err);
        return [name, 'error'] as const;
      }
    }),
  );
  const results = Object.fromEntries(entries) as Record<HealthCheck['name'], 'ok' | 'error'>;
  return { status: entries.every(([, s]) => s === 'ok') ? ('ok' as const) : ('error' as const), checks: results };
}

const publicAccess: RouteAccess = { public: true };

export const healthRoutes: FastifyPluginAsyncZod<{ checks: HealthCheck[]; timeoutMs?: number }> = async (app, opts) => {
  app.get(
    '/health/live',
    {
      config: { access: publicAccess, ipRateLimit: false },
      schema: {
        tags: ['Plataforma'],
        summary: 'Processo no ar (liveness)',
        response: { 200: livenessSchema },
      },
    },
    async (_request, reply) => {
      reply.header('cache-control', 'no-store');
      return { status: 'ok' as const };
    },
  );

  app.get(
    '/health/ready',
    {
      config: { access: publicAccess, ipRateLimit: false },
      schema: {
        tags: ['Plataforma'],
        summary: 'Dependências prontas (readiness)',
        description: `Checa PostgreSQL, cache e storage em paralelo, com timeout de ${HEALTH_CHECK_TIMEOUT_MS / 1000} s cada. Responde 503 se alguma falhar.`,
        response: { 200: readinessSchema, 503: readinessSchema },
      },
    },
    async (request, reply) => {
      const result = await runHealthChecks(opts.checks, opts.timeoutMs, (name, err) =>
        request.log.warn({ dependency: name, err }, 'health_check_failed'),
      );
      reply.header('cache-control', 'no-store');
      return reply.code(result.status === 'ok' ? 200 : 503).send(result);
    },
  );
};
