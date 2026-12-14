import fastifyRateLimit, { normalizeIP } from '@fastify/rate-limit';
import type { FastifyInstance, FastifyReply, FastifyRequest, RouteOptions } from 'fastify';
import type { Redis } from 'ioredis';
import type { Principal } from '../../modules/access/principal.js';
import { Errors } from '../../shared/errors.js';

/** Janela de um limite: `max` requisições a cada `timeWindow` (`'1 minute'`, `'30 seconds'`, `'1 hour'`). */
export interface RateLimitWindow {
  max: number;
  timeWindow: string;
}

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Limite próprio da rota por IP (RNF-04). `false` = fora do rate limit (só health/metrics). Ausente = limite global. */
    ipRateLimit?: RateLimitWindow | false;
    /**
     * Limite por principal autenticado (id do usuário ou da conta de serviço), além do limite por IP.
     * Vários usuários atrás do mesmo IP não dividem a cota, e trocar de IP não a renova.
     */
    principalRateLimit?: RateLimitWindow;
  }
}

interface CompiledLimit {
  /** Prefixo da chave: `global` (cota única por IP) ou a rota, quando ela tem cota própria. */
  scope: string;
  max: number;
  windowMs: number;
}

interface RouteLimits {
  /** `null` = rota fora do rate limit. */
  ip: CompiledLimit | null;
  principal: CompiledLimit | null;
}

const UNITS: Record<string, number> = { second: 1000, minute: 60_000, hour: 3_600_000 };

/** `'1 minute'` → 60000. Janela inválida derruba o boot, como rota sem `config.access`. */
export function parseTimeWindow(value: string): number {
  const match = /^(\d+)\s+(second|minute|hour)s?$/.exec(value.trim());
  const unit = match ? UNITS[match[2] ?? ''] : undefined;
  if (!match || unit === undefined || Number(match[1]) <= 0) throw new Error(`Janela de rate limit inválida: "${value}" (use "1 minute", "30 seconds"...).`);
  return Number(match[1]) * unit;
}

/** Chave do limite por principal. Sem principal (não acontece depois do guard), cai no IP. */
function principalKey(request: FastifyRequest): string {
  const p = (request as FastifyRequest & { principal?: Principal | null }).principal;
  if (!p) return `ip:${normalizeIP(request.ip)}`;
  return p.kind === 'user' ? `user:${p.userId}` : `service:${p.serviceAccountId}`;
}

const PENDING = Symbol('zartic360.rateLimit.pending');
type WithPending = FastifyRequest & { [PENDING]?: { key: string; max: number; windowMs: number } };
const pending = (request: FastifyRequest) => {
  const p = (request as WithPending)[PENDING];
  if (!p) throw new Error('rate limit sem limite pendente');
  return p;
};

/**
 * Rate limit (RNF-04), em dois pontos do ciclo da requisição:
 *  - **por IP**, num hook `onRequest` de instância registrado ANTES do guard: requisição recusada pelo guard (sem sessão,
 *    chave inválida, CSRF, Origin) e rota inexistente também contam. Cota global (`RATE_LIMIT_MAX_PER_MINUTE`), salvo
 *    `config.ipRateLimit` (cota própria da rota) ou `ipRateLimit: false` (health/metrics);
 *  - **por principal** (`config.principalRateLimit`), no `preValidation`: depois do guard autenticar e antes da
 *    validação, então um lote inválido também conta.
 * O contador fica no store do `@fastify/rate-limit` (Redis com `zartic360:rl:`, ou memória sem Redis). Falha do Redis
 * não derruba a API (ADR-009): a requisição passa sem contar.
 */
export async function registerRateLimit(app: FastifyInstance, opts: { maxPerMinute: number; redis?: Redis | null }) {
  // `global: false`: o plugin não pendura hooks próprios nas rotas (eles rodariam depois do guard). Só o store e o
  // contador são usados, pelo `createRateLimit`; a chave, o máximo e a janela vêm do limite pendente da requisição.
  await app.register(fastifyRateLimit, {
    global: false,
    keyGenerator: (request) => pending(request).key,
    max: (request) => pending(request).max,
    timeWindow: (request) => pending(request).windowMs,
    ...(opts.redis ? { redis: opts.redis, nameSpace: 'zartic360:rl:' } : {}),
    skipOnError: true,
  });
  const limiter = app.createRateLimit();

  const globalLimit: CompiledLimit = { scope: 'global', max: opts.maxPerMinute, windowMs: 60_000 };
  const routes = new Map<string, RouteLimits>();

  app.addHook('onRoute', (route: RouteOptions) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    const id = `${methods.join(',')} ${route.url}`;
    const compile = (w: RateLimitWindow, scope: string): CompiledLimit => ({ scope, max: w.max, windowMs: parseTimeWindow(w.timeWindow) });
    const ip = route.config?.ipRateLimit;
    const principal = route.config?.principalRateLimit;
    const limits: RouteLimits = {
      ip: ip === false ? null : ip ? compile(ip, `route:${id}`) : globalLimit,
      principal: principal ? compile(principal, `principal:${id}`) : null,
    };
    for (const method of methods) routes.set(`${method} ${route.url}`, limits);
  });

  async function enforce(request: FastifyRequest, reply: FastifyReply, limit: CompiledLimit, key: string, headers: boolean) {
    (request as WithPending)[PENDING] = { key: `${limit.scope}|${key}`, max: limit.max, windowMs: limit.windowMs };
    const result = await limiter(request);
    if (result.isAllowed) return;
    if (headers) {
      reply.header('x-ratelimit-limit', result.max);
      reply.header('x-ratelimit-remaining', result.remaining);
      reply.header('x-ratelimit-reset', result.ttlInSeconds);
    }
    if (result.isExceeded) {
      reply.header('retry-after', result.ttlInSeconds);
      throw Errors.rateLimited();
    }
  }

  const limitsOf = (request: FastifyRequest) => routes.get(`${request.method} ${request.routeOptions.url}`);

  app.addHook('onRequest', async (request, reply) => {
    // Rota inexistente (404) entra na cota global.
    const limits = limitsOf(request);
    const ip = limits ? limits.ip : globalLimit;
    if (ip) await enforce(request, reply, ip, `ip:${normalizeIP(request.ip)}`, true);
  });

  app.addHook('preValidation', async (request, reply) => {
    const principal = limitsOf(request)?.principal;
    if (principal) await enforce(request, reply, principal, principalKey(request), false);
  });
}
