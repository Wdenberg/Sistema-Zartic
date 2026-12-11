import { readFileSync } from 'node:fs';
import Fastify, { LogController, type FastifyInstance } from 'fastify';
import { serializerCompiler, validatorCompiler, type ZodTypeProvider } from 'fastify-type-provider-zod';
import type { Redis } from 'ioredis';
import { parseTrustProxy, type Env } from './config/env.js';
import type { Cache } from './infra/cache/cache.js';
import { createArgon2Hasher, type PasswordHasher } from './infra/crypto/password.js';
import { createSecretVault } from './infra/crypto/vault.js';
import { createAccessTokenService } from './infra/crypto/tokens.js';
import type { DatabaseHandle } from './infra/db/client.js';
import { LogMailer, type Mailer } from './infra/mail/mailer.js';
import { cookieNames } from './infra/http/cookies.js';
import { createCsrfService } from './infra/http/csrf.js';
import { registerErrorHandlers } from './infra/http/error-handler.js';
import { registerCookies, registerCors, registerHelmet, registerRateLimit, registerSwagger } from './infra/http/plugins.js';
import { healthRoutes } from './infra/observability/health.js';
import { loggerOptions } from './infra/observability/logger.js';
import { createMetrics, httpMetricsPlugin, instrumentCache, instrumentStorage, metricsRoutes, type Metrics } from './infra/observability/metrics.js';
import { genReqId, requestContextPlugin } from './infra/observability/request-context.js';
import type { ObjectStorage } from './infra/storage/object-storage.js';
import guardPlugin from './modules/access/guard.plugin.js';
import { articlesRoutes } from './modules/articles/articles.routes.js';
import { ArticlesService, loadArticles } from './modules/articles/articles.service.js';
import { DrizzleAuditRepository } from './modules/audit/audit.repository.js';
import { auditRoutes } from './modules/audit/audit.routes.js';
import { AuditQueryService } from './modules/audit/audit.service.js';
import { createAuthUnitOfWork } from './modules/auth/auth.repository.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { AuthService, defaultAuthPolicy } from './modules/auth/auth.service.js';
import { createCustomersUnitOfWork } from './modules/customers/customers.repository.js';
import { customersRoutes } from './modules/customers/customers.routes.js';
import { CustomersService } from './modules/customers/customers.service.js';
import { createAuvoGateway } from './modules/integrations/auvo/auvo.gateway.js';
import { createAuvoUnitOfWork } from './modules/integrations/auvo/auvo.repository.js';
import { auvoRoutes } from './modules/integrations/auvo/auvo.routes.js';
import { AuvoService } from './modules/integrations/auvo/auvo.service.js';
import { createOperationsUnitOfWork } from './modules/operations/operations.repository.js';
import { operationsRoutes } from './modules/operations/operations.routes.js';
import { OperationsService } from './modules/operations/operations.service.js';
import { loadProcessCatalog } from './modules/processes/process-catalog.js';
import { createProcessesUnitOfWork } from './modules/processes/processes.repository.js';
import { processesRoutes } from './modules/processes/processes.routes.js';
import { ProcessesService } from './modules/processes/processes.service.js';
import { syncRoutes } from './modules/operations/sync.routes.js';
import { SyncService } from './modules/operations/sync.service.js';
import { createOverviewRepository } from './modules/overview/overview.repository.js';
import { overviewRoutes } from './modules/overview/overview.routes.js';
import { OverviewService } from './modules/overview/overview.service.js';
import { loadQuestionnaireCatalog } from './modules/recruitment/questionnaires.js';
import { createRecruitmentUnitOfWork } from './modules/recruitment/recruitment.repository.js';
import { recruitmentRoutes } from './modules/recruitment/recruitment.routes.js';
import { RecruitmentService } from './modules/recruitment/recruitment.service.js';
import { createReportsUnitOfWork } from './modules/reports/reports.repository.js';
import { reportsRoutes } from './modules/reports/reports.routes.js';
import { ReportsService } from './modules/reports/reports.service.js';
import { createServiceAccountsUnitOfWork } from './modules/service-accounts/service-accounts.repository.js';
import { serviceAccountsRoutes } from './modules/service-accounts/service-accounts.routes.js';
import { ServiceAccountsService } from './modules/service-accounts/service-accounts.service.js';
import { createUsersUnitOfWork } from './modules/users/users.repository.js';
import { usersRoutes } from './modules/users/users.routes.js';
import { UsersService } from './modules/users/users.service.js';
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
 * request-context → logger → helmet → cookie → CORS → rate limit → Zod → Swagger → guard → error handler → rotas.
 */
export async function createApp(deps: AppDeps): Promise<App> {
  const { env } = deps;
  const clock = deps.clock ?? (() => new Date());
  const hasher = deps.hasher ?? createArgon2Hasher();
  const metrics = deps.metrics ?? createMetrics();
  const cache = instrumentCache(deps.cache, metrics);
  const storage = instrumentStorage(deps.storage, metrics);
  // Catálogo de processos validado no boot: JSON inválido impede a API de subir (SPEC §9).
  const processCatalog = loadProcessCatalog();
  const secureCookies = env.COOKIE_SECURE;
  const cookies = cookieNames(secureCookies);
  const allowedOrigins = new Set([new URL(env.PUBLIC_APP_URL).origin, ...env.CORS_ORIGINS]);

  configureZodLocale();

  // Logger pino com redação (SPEC §10); o id da requisição vira `reqId` em todas as linhas.
  const app = Fastify({
    logger: loggerOptions(env),
    genReqId,
    requestIdHeader: false,
    logController: new LogController({ requestIdLogLabel: 'reqId', disableRequestLogging: env.NODE_ENV === 'test' }),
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
  await app.register(authRoutes, { prefix: '/api/auth', auth, csrf, cookies, secureCookies, clock });

  const users = new UsersService(
    createUsersUnitOfWork(deps.db.db),
    auth,
    cache,
    deps.mailer ?? new LogMailer(app.log),
    { publicAppUrl: env.PUBLIC_APP_URL, inviteTtlSeconds: env.INVITE_TTL_SECONDS },
    app.log,
    clock,
  );
  await app.register(usersRoutes, { prefix: '/api/admin/users', users });

  const serviceAccounts = new ServiceAccountsService(createServiceAccountsUnitOfWork(deps.db.db), clock);
  await app.register(serviceAccountsRoutes, { prefix: '/api/admin/service-accounts', serviceAccounts });

  await app.register(auditRoutes, { prefix: '/api/admin/audit', audit: new AuditQueryService(new DrizzleAuditRepository(deps.db.db)) });

  const customers = new CustomersService(createCustomersUnitOfWork(deps.db.db), cache, clock);
  await app.register(customersRoutes, { prefix: '/api/customers', customers });

  const auvoGateway = createAuvoGateway({
    fetch: deps.auvoFetch ?? globalThis.fetch.bind(globalThis),
    clock,
    metrics: { requests: metrics.auvoRequests, duration: metrics.auvoDuration },
  });
  const auvo = new AuvoService(createAuvoUnitOfWork(deps.db.db), auvoGateway, createSecretVault(env.INTEGRATION_VAULT_KEY), app.log, clock, env.AUVO_TIMEZONE);
  await app.register(auvoRoutes, { prefix: '/api/integrations/auvo', auvo });

  const operationsUow = createOperationsUnitOfWork(deps.db.db);
  await app.register(syncRoutes, { prefix: '/api/integrations/auvo', sync: new SyncService(operationsUow, auvo, cache, app.log, clock) });
  await app.register(operationsRoutes, { prefix: '/api/operations', operations: new OperationsService(operationsUow, auvo, cache, clock, env.AUVO_TIMEZONE) });
  await app.register(reportsRoutes, { prefix: '/api/reports', reports: new ReportsService(createReportsUnitOfWork(deps.db.db), cache, app.log, clock, env.AUVO_TIMEZONE) });

  const processes = new ProcessesService(createProcessesUnitOfWork(deps.db.db), storage, processCatalog, app.log, clock);
  await app.register(processesRoutes, { prefix: '/api/processes', processes });

  // Catálogo de questionários validado no boot: JSON inválido impede a API de subir.
  const recruitment = new RecruitmentService(createRecruitmentUnitOfWork(deps.db.db), loadQuestionnaireCatalog(), app.log, clock);
  await app.register(recruitmentRoutes, { prefix: '/api/recruitment', recruitment });

  await app.register(overviewRoutes, { prefix: '/api/overview', overview: new OverviewService(createOverviewRepository(deps.db.db), cache, clock, env.AUVO_TIMEZONE) });
  // Conteúdo validado no boot: arquivo inválido impede a API de subir.
  await app.register(articlesRoutes, { prefix: '/api/articles', articles: new ArticlesService(loadArticles()) });

  return app;
}
