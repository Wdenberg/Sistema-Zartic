import { readFileSync } from 'node:fs';
import Fastify, { LogController, type FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Redis } from 'ioredis';
import type { DestinationStream } from 'pino';
import { parseTrustProxy, type Env } from './config/env.js';
import type { Cache } from './infra/cache/cache.js';
import { createArgon2Hasher, type PasswordHasher } from './infra/crypto/password.js';
import { createAccessTokenService } from './infra/crypto/tokens.js';
import type { DatabaseHandle } from './infra/db/client.js';
import { LogMailer, type Mailer } from './infra/mail/mailer.js';
import { cookieNames } from './infra/http/cookies.js';
import { createCsrfService } from './infra/http/csrf.js';
import { registerErrorHandlers } from './infra/http/error-handler.js';
import { registerCookies, registerCors, registerHelmet, registerSwagger } from './infra/http/plugins.js';
import { registerRateLimit } from './infra/http/rate-limit.js';
import { healthRoutes } from './infra/observability/health.js';
import { loggerOptions } from './infra/observability/logger.js';
import { createMetrics, httpMetricsPlugin, instrumentCache, instrumentStorage, metricsRoutes, type Metrics } from './infra/observability/metrics.js';
import { genReqId, requestContextPlugin } from './infra/observability/request-context.js';
import type { ObjectStorage } from './infra/storage/object-storage.js';
import guardPlugin from './modules/access/guard.plugin.js';
import { createAuthUnitOfWork } from './modules/auth/auth.repository.js';
import { AuthService, defaultAuthPolicy } from './modules/auth/auth.service.js';
import { appModules } from './modules/index.js';
import { registerModules } from './modules/module.js';
import { configureZodLocale } from './shared/zod.js';

/** Dependências externas injetáveis: os testes trocam banco, cache, storage, relógio e hasher. */
export interface AppDeps {
  env: Env;
  db: DatabaseHandle;
  cache: Cache;
  storage: ObjectStorage;
  /** Conexão Redis para o rate limit compartilhado. Sem ela o contador fica em memória. */
  redis?: Redis | null;
  clock?: () => Date;
  hasher?: PasswordHasher;
  metrics?: Metrics;
  /** Envio de convites. Padrão: `LogMailer` (v1 sem SMTP; o link volta na resposta). */
  mailer?: Mailer;
  /** `fetch` usado nas chamadas ao Auvo. Padrão: o global. Os testes injetam um fake: nunca chamam a API real. */
  auvoFetch?: typeof fetch;
  /**
   * Destino dos logs (padrão: stdout). O teste de varredura de segredos captura aqui o log de uma sessão inteira;
   * com destino próprio, o log de requisições fica ligado mesmo em `NODE_ENV=test`.
   */
  logDestination?: DestinationStream;
}

export type App = FastifyInstance;

/** Corpo máximo das requisições JSON (SPEC §8.1). Rotas de upload/lote declaram limites próprios. */
export const BODY_LIMIT_BYTES = 2 * 1024 * 1024;

const packageVersion = (() => {
  try {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { version?: string };
    return pkg.version ?? '0.0.0';
  } catch {
    return '0.0.0';
  }
})();

/**
 * Monta a aplicação sem abrir a porta. A ordem de registro é parte do contrato de segurança:
 * request-context → logger → helmet → cookie → CORS → rate limit (por IP antes do guard) → Zod → Swagger → guard → error handler → health e métricas →
 * módulos (`src/modules/index.ts`).
 */
export async function createApp(deps: AppDeps): Promise<App> {
  const { env } = deps;
  const clock = deps.clock ?? (() => new Date());
  const hasher = deps.hasher ?? createArgon2Hasher();
  const metrics = deps.metrics ?? createMetrics();
  const cache = instrumentCache(deps.cache, metrics);
  const storage = instrumentStorage(deps.storage, metrics);
  const secureCookies = env.COOKIE_SECURE;
  const cookies = cookieNames(secureCookies);
  const allowedOrigins = new Set([new URL(env.PUBLIC_APP_URL).origin, ...env.CORS_ORIGINS]);

  configureZodLocale();

  // Logger pino com redação (SPEC §10); o id da requisição vira `reqId` em todas as linhas.
  const app = Fastify({
    logger: deps.logDestination ? { ...loggerOptions(env, { pretty: false }), stream: deps.logDestination } : loggerOptions(env),
    genReqId,
    requestIdHeader: false,
    logController: new LogController({ requestIdLogLabel: 'reqId', disableRequestLogging: env.NODE_ENV === 'test' && !deps.logDestination }),
    trustProxy: parseTrustProxy(env.TRUST_PROXY),
    bodyLimit: BODY_LIMIT_BYTES,
  }).withTypeProvider<ZodTypeProvider>();

  await app.register(requestContextPlugin);
  await app.register(httpMetricsPlugin, { metrics });
  await registerHelmet(app);
  await registerCookies(app);
  await registerCors(app, env.CORS_ORIGINS);
  await registerRateLimit(app, { maxPerMinute: env.RATE_LIMIT_MAX_PER_MINUTE, redis: deps.redis ?? null });

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  await registerSwagger(app, { cookies, publicUrl: env.PUBLIC_APP_URL, version: packageVersion });

  const auth = new AuthService(
    createAuthUnitOfWork(deps.db.db),
    hasher,
    createAccessTokenService({ secret: env.JWT_SECRET, issuer: env.JWT_ISSUER, ttlSeconds: env.ACCESS_TOKEN_TTL_SECONDS, clock }),
    cache,
    {
      ...defaultAuthPolicy,
      accessTtlSeconds: env.ACCESS_TOKEN_TTL_SECONDS,
      refreshTtlSeconds: env.REFRESH_TOKEN_TTL_SECONDS,
      sessionMaxTtlSeconds: env.SESSION_MAX_TTL_SECONDS,
    },
    clock,
  );
  const csrf = createCsrfService(env.JWT_SECRET);

  await app.register(guardPlugin, { auth, csrf, cookies, allowedOrigins });
  registerErrorHandlers(app);

  // Respostas da API nunca vão para caches compartilhados (SPEC §8.1).
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.url.startsWith('/api/') && !reply.hasHeader('cache-control')) reply.header('cache-control', 'private, no-store');
    return payload;
  });

  await app.register(healthRoutes, {
    checks: [
      { name: 'database', check: () => deps.db.ping() },
      { name: 'cache', check: () => deps.cache.ping() },
      { name: 'storage', check: () => deps.storage.ping() },
    ],
  });
  await app.register(metricsRoutes, { metrics, token: env.METRICS_TOKEN });

  // Módulos, na ordem de src/modules/index.ts (ADR-017). Módulo novo entra na lista, não aqui.
  await registerModules(
    app,
    {
      env,
      db: deps.db.db,
      cache,
      storage,
      clock,
      log: app.log,
      metrics,
      mailer: deps.mailer ?? new LogMailer(app.log),
      auvoFetch: deps.auvoFetch ?? globalThis.fetch.bind(globalThis),
      auth,
      csrf,
      cookies,
      secureCookies,
    },
    appModules,
  );

  return app;
}
