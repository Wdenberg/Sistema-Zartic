import fastifyCookie from '@fastify/cookie';
import fastifyCors from '@fastify/cors';
import fastifyHelmet from '@fastify/helmet';
import fastifyRateLimit from '@fastify/rate-limit';
import fastifySwagger from '@fastify/swagger';
import fastifySwaggerUi from '@fastify/swagger-ui';
import type { FastifyInstance } from 'fastify';
import { jsonSchemaTransform, jsonSchemaTransformObject } from 'fastify-type-provider-zod';
import type { Redis } from 'ioredis';
import { Errors } from '../../shared/errors.js';
import { REQUEST_ID_HEADER } from '../observability/request-context.js';
import type { CookieNames } from './cookies.js';
import { CSRF_HEADER } from './csrf.js';

/** API pura (JSON): nada pode ser carregado nem embutido a partir das respostas. */
export async function registerHelmet(app: FastifyInstance) {
  await app.register(fastifyHelmet, {
    contentSecurityPolicy: { useDefaults: false, directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } },
    crossOriginResourcePolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'no-referrer' },
  });
}

export async function registerCookies(app: FastifyInstance) {
  await app.register(fastifyCookie);
}

/** CORS só existe com allowlist explícita (ADR-005). Vazio = mesma origem, sem cabeçalhos CORS. */
export async function registerCors(app: FastifyInstance, origins: readonly string[]) {
  if (origins.length === 0) return;
  await app.register(fastifyCors, {
    origin: [...origins],
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['content-type', CSRF_HEADER, REQUEST_ID_HEADER],
    exposedHeaders: [REQUEST_ID_HEADER],
    maxAge: 600,
  });
}

/**
 * Limite global por IP (RNF-04). Com Redis o contador é compartilhado entre instâncias.
 * Rotas podem reduzir o limite (`config.rateLimit`) ou desligá-lo (`rateLimit: false`, só health/metrics).
 */
export async function registerRateLimit(app: FastifyInstance, opts: { maxPerMinute: number; redis?: Redis | null }) {
  await app.register(fastifyRateLimit, {
    global: true,
    max: opts.maxPerMinute,
    timeWindow: '1 minute',
    ...(opts.redis ? { redis: opts.redis, nameSpace: 'zartic360:rl:' } : {}),
    // Falha do Redis não derruba a API (ADR-009).
    skipOnError: true,
    errorResponseBuilder: () => Errors.rateLimited(),
  });
}

/** OpenAPI 3 gerado dos schemas Zod, com os esquemas de segurança usados pelo guard. */
export async function registerSwagger(app: FastifyInstance, opts: { cookies: CookieNames; publicUrl: string; version: string }) {
  await app.register(fastifySwagger, {
    openapi: {
      openapi: '3.1.0',
      info: {
        title: 'Zartic 360° API',
        version: opts.version,
        description:
          'API interna do Zartic 360°. Erros seguem o envelope `{ error: { code, message, details, requestId } }`. ' +
          'Usuários autenticam por cookie (métodos não seguros exigem `X-CSRF-Token`); contas de serviço por `Authorization: Bearer zsk_…`.',
      },
      servers: [{ url: opts.publicUrl }],
      components: {
        securitySchemes: {
          cookieAuth: { type: 'apiKey', in: 'cookie', name: opts.cookies.access, description: 'Access token (JWT, 15 min).' },
          refreshCookie: { type: 'apiKey', in: 'cookie', name: opts.cookies.refresh, description: 'Refresh token opaco, enviado só para /api/auth.' },
          csrfToken: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token', description: 'Mesmo valor do cookie CSRF. Obrigatório em métodos não seguros.' },
          serviceKey: { type: 'http', scheme: 'bearer', bearerFormat: 'zsk_<prefixo>_<segredo>', description: 'Chave de conta de serviço.' },
          metricsToken: { type: 'http', scheme: 'bearer', description: 'METRICS_TOKEN, quando definido.' },
        },
      },
    },
    transform: jsonSchemaTransform,
    transformObject: jsonSchemaTransformObject,
  });
  await app.register(fastifySwaggerUi, {
    routePrefix: '/docs',
    uiConfig: { docExpansion: 'list', deepLinking: true, withCredentials: true, validatorUrl: null },
    // CSP padrão do swagger-ui sem `upgrade-insecure-requests` (quebraria http://localhost) e sem o validador externo.
    staticCSP:
      "default-src 'self'; base-uri 'self'; font-src 'self' data:; frame-ancestors 'none'; img-src 'self' data:; object-src 'none'; script-src 'self'; script-src-attr 'none'; style-src 'self' https:; connect-src 'self'",
  });
}
