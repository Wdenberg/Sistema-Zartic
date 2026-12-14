import type { FastifyInstance, FastifyReply, FastifyRequest, RouteOptions } from 'fastify';
import fp from 'fastify-plugin';
import type { CookieNames } from '../../infra/http/cookies.js';
import { CSRF_HEADER, isAllowedOrigin, SAFE_METHODS, type CsrfService } from '../../infra/http/csrf.js';
import type { RateLimitWindow } from '../../infra/http/rate-limit.js';
import { Errors } from '../../shared/errors.js';
import type { AuthService } from '../auth/auth.service.js';
import { satisfies, type Scope, type ScopeRequirement } from './permissions.js';
import type { Principal, PrincipalKind } from './principal.js';

/**
 * Toda rota declara como é acessada. Não existe "padrão": sem declaração, a API não sobe.
 *  - `{ public: true }`              → sem autenticação (login, health…). `csrf: true` exige double-submit.
 *  - `{ scopes, principals? }`      → exige autenticação e escopo. Contas de serviço só entram
 *                                     se a rota listar `principals: ['service']` explicitamente.
 */
export type RouteAccess =
  | { public: true; csrf?: boolean }
  | { scopes: ScopeRequirement; principals?: PrincipalKind[] };

declare module 'fastify' {
  interface FastifyContextConfig {
    access?: RouteAccess;
  }
  interface FastifyRequest {
    principal: Principal | null;
  }
}

/** Atalhos legíveis nas rotas: `access: can('admin:edit')`, `access: canAny('records:edit','reports:edit')`. */
export const can = (...allOf: Scope[]): RouteAccess => ({ scopes: { allOf } });
export const canAny = (...anyOf: Scope[]): RouteAccess => ({ scopes: { anyOf } });
/** Qualquer usuário autenticado e ativo, sem escopo específico (ex.: /auth/me). */
export const authenticated = (): RouteAccess => ({ scopes: { allOf: [] } });
export const publicRoute = (opts: { csrf?: boolean } = {}): RouteAccess => ({ public: true, ...opts });

/** Rotas registradas por plugins de terceiros (Swagger UI) que não passam por aqui. */
const EXEMPT_PREFIXES = ['/docs'];

export interface GuardOptions {
  auth: AuthService;
  csrf: CsrfService;
  cookies: CookieNames;
  allowedOrigins: ReadonlySet<string>;
}

export function requireUser(request: FastifyRequest) {
  const p = request.principal;
  if (!p || p.kind !== 'user') throw Errors.unauthenticated();
  return p;
}

/** Rotas com `principals: ['service']` apenas (ex.: importação do robô de recrutamento). */
export function requireService(request: FastifyRequest) {
  const p = request.principal;
  if (!p || p.kind !== 'service') throw Errors.unauthenticated();
  return p;
}

export function requirePrincipal(request: FastifyRequest) {
  if (!request.principal) throw Errors.unauthenticated();
  return request.principal;
}

async function guardPlugin(app: FastifyInstance, opts: GuardOptions) {
  app.decorateRequest('principal', null);

  // 1) Fail-closed na inicialização: rota sem `config.access` derruba o boot.
  app.addHook('onRoute', (route: RouteOptions) => {
    if (EXEMPT_PREFIXES.some((p) => route.url === p || route.url.startsWith(`${p}/`))) return;
    const access = (route.config as { access?: RouteAccess } | undefined)?.access;
    if (!access) throw new Error(`Rota ${String(route.method)} ${route.url} sem declaração de acesso (config.access).`);
    // `x-access` no OpenAPI: a tabela rota × escopo (docs/security/rotas-escopos.md) é gerada dele.
    if (route.schema) route.schema = { ...route.schema, 'x-access': describeAccess(access, route) } as typeof route.schema;
    // Documenta no OpenAPI a autenticação e os escopos exigidos.
    if (route.schema && !('public' in access)) {
      const kinds = access.principals ?? ['user'];
      const scopes = 'allOf' in access.scopes ? access.scopes.allOf : access.scopes.anyOf;
      const label = 'allOf' in access.scopes ? 'todos' : 'qualquer um';
      const methods = Array.isArray(route.method) ? route.method : [route.method];
      const needsCsrf = methods.some((m) => !SAFE_METHODS.has(m));
      route.schema = {
        ...route.schema,
        security: [
          ...(kinds.includes('user') ? [needsCsrf ? { cookieAuth: [], csrfToken: [] } : { cookieAuth: [] }] : []),
          ...(kinds.includes('service') ? [{ serviceKey: scopes }] : []),
        ],
        description: `${(route.schema as { description?: string }).description ?? ''}\n\n${
          scopes.length ? `**Escopos exigidos (${label}):** \`${scopes.join('`, `')}\`` : '**Acesso:** qualquer usuário autenticado.'
        }`.trim(),
      } as typeof route.schema;
    }
  });

  // 2) Em cada requisição: origem → autenticação → tipo de principal → CSRF → escopo.
  app.addHook('onRequest', async (request: FastifyRequest, _reply: FastifyReply) => {
    const access = request.routeOptions.config?.access;
    if (!access) return; // apenas rotas isentas (docs)

    const bearer = parseBearer(request.headers.authorization);
    const unsafe = !SAFE_METHODS.has(request.method);

    // Cookies são credenciais "ambientes": requisições que mudam estado precisam vir da nossa origem.
    if (unsafe && !bearer && !isAllowedOrigin(header(request, 'origin'), header(request, 'referer'), opts.allowedOrigins)) {
      throw Errors.origin();
    }

    if ('public' in access) {
      if (access.csrf && unsafe && !opts.csrf.verify({ header: header(request, CSRF_HEADER), cookie: request.cookies[opts.cookies.csrf] })) {
        throw Errors.csrf();
      }
      return;
    }

    let principal: Principal;
    if (bearer) {
      principal = await opts.auth.authenticateServiceKey(bearer);
    } else {
      const token = request.cookies[opts.cookies.access];
      if (!token) throw Errors.unauthenticated();
      principal = await opts.auth.authenticateAccessToken(token);
    }

    const allowedKinds = access.principals ?? ['user'];
    if (!allowedKinds.includes(principal.kind)) throw Errors.forbidden('Este tipo de credencial não pode usar esta operação.');

    if (principal.kind === 'user' && unsafe) {
      const ok = opts.csrf.verify({ header: header(request, CSRF_HEADER), cookie: request.cookies[opts.cookies.csrf], sessionId: principal.sessionId });
      if (!ok) throw Errors.csrf();
    }

    if (!satisfies(principal.scopes, access.scopes)) {
      request.log.warn({ principal: describe(principal), required: access.scopes }, 'access_denied');
      throw Errors.forbidden();
    }

    request.principal = principal;
    request.log = request.log.child({ actor: describe(principal) });
  });
}

/** Declaração de acesso legível por máquina: quem entra, com que escopo, corpo máximo e limites de taxa. */
export interface AccessDescription {
  public: boolean;
  /** Exige `X-CSRF-Token` (usuário com cookie em método não seguro, ou rota pública com `csrf: true`). */
  csrf: boolean;
  principals: PrincipalKind[];
  mode: 'allOf' | 'anyOf' | null;
  scopes: Scope[];
  /** Bytes; `null` = padrão da API (`BODY_LIMIT_BYTES`). */
  bodyLimit: number | null;
  /** Limite por IP: próprio da rota (`config.ipRateLimit`), `false` = fora do rate limit, `null` = limite global. */
  rateLimit: RateLimitWindow | false | null;
  /** Limite por principal autenticado (`config.principalRateLimit`), somado ao limite por IP. */
  principalRateLimit: RateLimitWindow | null;
}

function describeAccess(access: RouteAccess, route: RouteOptions): AccessDescription {
  const config = route.config;
  const window = (w: RateLimitWindow) => ({ max: w.max, timeWindow: w.timeWindow });
  const rateLimit = config?.ipRateLimit === false ? false : config?.ipRateLimit ? window(config.ipRateLimit) : null;
  const principalRateLimit = config?.principalRateLimit ? window(config.principalRateLimit) : null;
  const bodyLimit = route.bodyLimit ?? null;
  const unsafe = (Array.isArray(route.method) ? route.method : [route.method]).some((m) => !SAFE_METHODS.has(m));
  if ('public' in access) {
    return { public: true, csrf: access.csrf === true && unsafe, principals: [], mode: null, scopes: [], bodyLimit, rateLimit, principalRateLimit };
  }
  const principals = access.principals ?? ['user'];
  const mode = 'allOf' in access.scopes ? 'allOf' : 'anyOf';
  const scopes = 'allOf' in access.scopes ? access.scopes.allOf : access.scopes.anyOf;
  return { public: false, csrf: principals.includes('user') && unsafe, principals, mode, scopes: [...scopes], bodyLimit, rateLimit, principalRateLimit };
}

function parseBearer(value: string | undefined): string | null {
  if (!value) return null;
  const [scheme, token] = value.split(' ');
  return scheme?.toLowerCase() === 'bearer' && token ? token.trim() : null;
}

function header(request: FastifyRequest, name: string): string | undefined {
  const v = request.headers[name];
  return Array.isArray(v) ? v[0] : v;
}

const describe = (p: Principal) => (p.kind === 'user' ? { kind: 'user', id: p.userId, org: p.organizationId } : { kind: 'service', id: p.serviceAccountId, org: p.organizationId });

export default fp(guardPlugin, { name: 'access-guard', dependencies: ['@fastify/cookie'] });
