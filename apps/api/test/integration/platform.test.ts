import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createApp } from '../../src/app.js';
import { MemoryCache } from '../../src/infra/cache/cache.js';
import { createObjectStorage } from '../../src/infra/storage/storage-factory.js';
import { testPasswordHasher } from '../fakes/hasher.js';
import { createTestContext, createTestDatabase, fakeStorage, json, ORIGIN, testEnv, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string; message: string; details: { fields?: { field: string; message: string }[] } | null; requestId: string } };
type OpenApi = {
  openapi: string;
  paths: Record<string, Record<string, { security?: Record<string, string[]>[]; description?: string; responses?: Record<string, unknown> }>>;
  components: { securitySchemes: Record<string, { type: string; in?: string; name?: string; scheme?: string }>; schemas?: Record<string, unknown> };
};

describe('boot fail-closed (RNF-05)', () => {
  it('a API não sobe com uma rota sem config.access', async () => {
    const db = await createTestDatabase();
    const app = await createApp({ env: testEnv(), db, cache: new MemoryCache(), storage: fakeStorage(), hasher: testPasswordHasher() });
    const boot = async () => {
      await app.register(async (scope) => {
        scope.get('/api/esquecida', async () => ({ ok: true }));
      });
      await app.ready();
    };
    await expect(boot()).rejects.toThrow(/Rota GET \/api\/esquecida sem declaração de acesso/);
    await db.close();
  });

  it('a API não sobe com env inválido', () => {
    expect(() => testEnv({ JWT_SECRET: 'curto' })).toThrow(/JWT_SECRET/);
  });
});

describe('/health/ready com o driver ativo (ADR-015)', () => {
  it('local: 200 com a raiz gravável; 503 em storage quando a raiz some', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'zartic360-ready-'));
    const root = path.join(dir, 'uploads');
    const env = testEnv({ STORAGE_DRIVER: 'local', STORAGE_LOCAL_ROOT: root });
    const db = await createTestDatabase();
    // Mesmo caminho do main.ts: o driver sai do env.
    const app = await createApp({ env, db, cache: new MemoryCache(), storage: await createObjectStorage(env), hasher: testPasswordHasher() });
    try {
      await app.ready();
      const ready = await app.inject({ method: 'GET', url: '/health/ready' });
      expect(ready.statusCode).toBe(200);
      expect(json(ready)).toEqual({ status: 'ok', checks: { database: 'ok', cache: 'ok', storage: 'ok' } });

      await rm(root, { recursive: true });
      const down = await app.inject({ method: 'GET', url: '/health/ready' });
      expect(down.statusCode).toBe(503);
      expect(json(down)).toEqual({ status: 'error', checks: { database: 'ok', cache: 'ok', storage: 'error' } });
    } finally {
      await app.close();
      await db.close();
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe('plataforma (integração)', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext({
      env: { METRICS_TOKEN: 'token-de-metricas-de-teste' },
      beforeReady: async (app) => {
        await app.register(async (scope) => {
          scope.withTypeProvider().post(
            '/api/test/echo',
            {
              config: { access: { public: true } },
              schema: { body: z.object({ email: z.email(), limit: z.number().int().max(100) }), response: { 200: z.object({ ok: z.boolean() }) } },
            },
            async () => ({ ok: true }),
          );
          scope.delete('/api/test/echo', { config: { access: { public: true } } }, async () => ({ ok: true }));
          scope.get(
            '/api/test/bad-response',
            { config: { access: { public: true } }, schema: { response: { 200: z.object({ ok: z.boolean() }) } } },
            async () => ({ ok: 'sim', segredo: 'nao-vaza' }) as never,
          );
          scope.get('/api/test/boom', { config: { access: { public: true } } }, async () => {
            throw new Error('detalhe interno que não pode vazar');
          });
          scope.get('/api/test/pg', { config: { access: { public: true } } }, async () => {
            throw Object.assign(new Error('duplicate key'), { code: '23505', constraint: 'uq_users__email', detail: 'Key (email)=(x@y.invalid)' });
          });
        });
      },
    });
  });
  afterAll(async () => ctx.close());

  describe('/docs', () => {
    it('/docs/json é OpenAPI 3 válido, com todas as rotas e os esquemas de segurança', async () => {
      const res = await ctx.app.inject({ method: 'GET', url: '/docs/json' });
      expect(res.statusCode).toBe(200);
      const doc = json<OpenApi>(res);
      expect(doc.openapi).toMatch(/^3\.1\./);
      expect(Object.keys(doc.paths)).toEqual(
        expect.arrayContaining(['/health/live', '/health/ready', '/metrics', '/api/auth/login', '/api/auth/refresh', '/api/auth/logout', '/api/auth/invitations/accept', '/api/auth/me', '/api/auth/password']),
      );
      expect(doc.components.securitySchemes).toMatchObject({
        cookieAuth: { type: 'apiKey', in: 'cookie', name: 'zartic_at' },
        refreshCookie: { type: 'apiKey', in: 'cookie', name: 'zartic_rt' },
        csrfToken: { type: 'apiKey', in: 'header', name: 'X-CSRF-Token' },
        serviceKey: { type: 'http', scheme: 'bearer' },
      });
      expect(doc.paths['/api/auth/me']?.get?.security).toEqual([{ cookieAuth: [] }]);
      expect(doc.paths['/api/auth/refresh']?.post?.security).toEqual([{ refreshCookie: [], csrfToken: [] }]);
      expect(doc.paths['/api/auth/password']?.post?.security).toEqual([{ cookieAuth: [], csrfToken: [] }]);
      expect(doc.components.schemas).toHaveProperty('ChangePasswordRequest');
      expect(doc.components.schemas).toHaveProperty('ErrorResponse');
      expect(doc.components.schemas).toHaveProperty('SessionResponse');

      // Toda referência $ref aponta para um componente existente.
      const refs = [...res.body.matchAll(/"\$ref":"#\/components\/schemas\/([^"]+)"/g)].map((m) => m[1]);
      for (const ref of refs) expect(doc.components.schemas).toHaveProperty(ref as string);
    });

    it('/docs serve a Swagger UI com CSP própria', async () => {
      const res = await ctx.app.inject({ method: 'GET', url: '/docs/' });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/html');
      expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    });
  });

  describe('health', () => {
    it('live → 200; ready → 200 com as três checagens', async () => {
      expect(json(await ctx.app.inject({ method: 'GET', url: '/health/live' }))).toEqual({ status: 'ok' });
      const ready = await ctx.app.inject({ method: 'GET', url: '/health/ready' });
      expect(ready.statusCode).toBe(200);
      expect(json(ready)).toEqual({ status: 'ok', checks: { database: 'ok', cache: 'ok', storage: 'ok' } });
    });

    it('ready → 503 quando uma dependência falha', async () => {
      ctx.storage.failPing = true;
      const res = await ctx.app.inject({ method: 'GET', url: '/health/ready' });
      ctx.storage.failPing = false;
      expect(res.statusCode).toBe(503);
      expect(json(res)).toEqual({ status: 'error', checks: { database: 'ok', cache: 'ok', storage: 'error' } });

      ctx.db.failPing = true;
      const db = await ctx.app.inject({ method: 'GET', url: '/health/ready' });
      ctx.db.failPing = false;
      expect(json(db)).toMatchObject({ checks: { database: 'error' } });
    });
  });

  describe('/metrics', () => {
    it('exige o Bearer METRICS_TOKEN', async () => {
      expect((await ctx.app.inject({ method: 'GET', url: '/metrics' })).statusCode).toBe(401);
      expect((await ctx.app.inject({ method: 'GET', url: '/metrics', headers: { authorization: 'Bearer errado' } })).statusCode).toBe(401);
    });

    it('expõe a latência HTTP rotulada pela rota registrada, não pela URL crua', async () => {
      await ctx.app.inject({ method: 'GET', url: '/health/live?x=1' });
      await ctx.app.inject({ method: 'GET', url: '/nao/existe/123' });
      const res = await ctx.app.inject({ method: 'GET', url: '/metrics', headers: { authorization: 'Bearer token-de-metricas-de-teste' } });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toContain('text/plain');
      expect(res.body).toMatch(/http_request_duration_seconds_count\{method="GET",route="\/health\/live",status="200"\} \d+/);
      expect(res.body).toContain('route="unmatched",status="404"');
      expect(res.body).not.toContain('/nao/existe/123');
      expect(res.body).toContain('cache_operations_total');
      expect(res.body).toContain('process_cpu_user_seconds_total');
    });
  });

  describe('envelope de erro (ADR-012)', () => {
    it('rota inexistente → 404 NOT_FOUND no envelope', async () => {
      const res = await ctx.app.inject({ method: 'GET', url: '/api/nada' });
      expect(res.statusCode).toBe(404);
      expect(json<ErrorBody>(res).error).toMatchObject({ code: 'NOT_FOUND', details: null });
    });

    it('Zod → 400 VALIDATION_ERROR com details.fields em PT-BR', async () => {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/test/echo', headers: { origin: ORIGIN }, payload: { email: 'x', limit: 500 } });
      expect(res.statusCode).toBe(400);
      const body = json<ErrorBody>(res);
      expect(body.error.code).toBe('VALIDATION_ERROR');
      expect(body.error.details?.fields?.map((f) => f.field).sort()).toEqual(['body.email', 'body.limit']);
      expect(body.error.details?.fields?.find((f) => f.field === 'body.email')?.message).toMatch(/inválid/i);
    });

    it('JSON vazio ou malformado → 400 VALIDATION_ERROR no envelope, em PT-BR, sem o texto técnico do Fastify', async () => {
      for (const [method, payload, reason] of [
        ['POST', '', 'empty_json_body'],
        ['POST', '{"email":', 'invalid_json_body'],
        ['POST', 'não é json', 'invalid_json_body'],
        ['DELETE', '', 'empty_json_body'],
      ] as const) {
        const res = await ctx.app.inject({ method, url: '/api/test/echo', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload });
        expect(res.statusCode, `${method} ${JSON.stringify(payload)}`).toBe(400);
        const body = json<ErrorBody & { error: { details: { reason?: string } } }>(res);
        expect(body.error).toMatchObject({ code: 'VALIDATION_ERROR', details: { reason } });
        expect(body.error.message).toMatch(/corpo da requisição/);
        expect(body.error.requestId).toBeTruthy();
        expect(res.body).not.toMatch(/FST_ERR|content-type is set|Body cannot be empty|Unexpected token/i);
      }
    });

    it('JSON malformado → 400; corpo acima de 2 MB → 413; tipo não suportado → 415', async () => {
      const bad = await ctx.app.inject({ method: 'POST', url: '/api/test/echo', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: '{"email":' });
      expect(json<ErrorBody>(bad).error.code).toBe('VALIDATION_ERROR');
      const big = await ctx.app.inject({ method: 'POST', url: '/api/test/echo', headers: { origin: ORIGIN, 'content-type': 'application/json' }, payload: JSON.stringify({ email: 'a'.repeat(2 * 1024 * 1024) }) });
      expect(big.statusCode).toBe(413);
      expect(json<ErrorBody>(big).error.code).toBe('PAYLOAD_TOO_LARGE');
      const xml = await ctx.app.inject({ method: 'POST', url: '/api/test/echo', headers: { origin: ORIGIN, 'content-type': 'application/xml' }, payload: '<a/>' });
      expect(xml.statusCode).toBe(415);
      expect(json<ErrorBody>(xml).error.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    });

    it('resposta fora do schema → 500 genérico, sem vazar campos', async () => {
      const res = await ctx.app.inject({ method: 'GET', url: '/api/test/bad-response' });
      expect(res.statusCode).toBe(500);
      expect(json<ErrorBody>(res).error.code).toBe('INTERNAL_ERROR');
      expect(res.body).not.toContain('nao-vaza');
    });

    it('erro inesperado → 500 INTERNAL_ERROR sem detalhe técnico', async () => {
      const res = await ctx.app.inject({ method: 'GET', url: '/api/test/boom' });
      expect(res.statusCode).toBe(500);
      expect(json<ErrorBody>(res).error.code).toBe('INTERNAL_ERROR');
      expect(res.body).not.toContain('detalhe interno');
    });

    it('erro do PostgreSQL passa por mapPgError', async () => {
      const res = await ctx.app.inject({ method: 'GET', url: '/api/test/pg' });
      expect(res.statusCode).toBe(409);
      expect(json<ErrorBody>(res).error).toMatchObject({ code: 'CONFLICT', details: { constraint: 'uq_users__email' } });
      expect(res.body).not.toContain('x@y.invalid');
    });
  });

  describe('correlation id e cabeçalhos', () => {
    it('X-Request-Id válido é propagado; inválido é substituído por UUID', async () => {
      const ok = await ctx.app.inject({ method: 'GET', url: '/api/nada', headers: { 'x-request-id': 'proxy-abc.123:x' } });
      expect(ok.headers['x-request-id']).toBe('proxy-abc.123:x');
      expect(json<ErrorBody>(ok).error.requestId).toBe('proxy-abc.123:x');

      const bad = await ctx.app.inject({ method: 'GET', url: '/health/live', headers: { 'x-request-id': 'curto' } });
      expect(bad.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
      const evil = await ctx.app.inject({ method: 'GET', url: '/health/live', headers: { 'x-request-id': 'a b<script>'.padEnd(20, 'x') } });
      expect(evil.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('helmet ativo; sem CORS quando CORS_ORIGINS está vazio', async () => {
      const res = await ctx.app.inject({ method: 'GET', url: '/health/live', headers: { origin: 'https://evil.invalid' } });
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['content-security-policy']).toContain("default-src 'none'");
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
    });
  });
});

describe('CORS com allowlist', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestContext({ env: { CORS_ORIGINS: 'https://parceiro.empresa.invalid' } });
  });
  afterAll(async () => ctx.close());

  it('responde só para a origem listada, com credentials e nunca "*"', async () => {
    const ok = await ctx.app.inject({ method: 'OPTIONS', url: '/api/auth/me', headers: { origin: 'https://parceiro.empresa.invalid', 'access-control-request-method': 'GET' } });
    expect(ok.headers['access-control-allow-origin']).toBe('https://parceiro.empresa.invalid');
    expect(ok.headers['access-control-allow-credentials']).toBe('true');
    const no = await ctx.app.inject({ method: 'OPTIONS', url: '/api/auth/me', headers: { origin: 'https://evil.invalid', 'access-control-request-method': 'GET' } });
    expect(no.headers['access-control-allow-origin']).toBeUndefined();
  });
});

describe('rate limit (RNF-04)', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestContext();
  });
  afterAll(async () => ctx.close());

  it('10 tentativas de login por minuto por IP; a 11ª → 429 RATE_LIMITED', async () => {
    const attempt = () =>
      ctx.app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '198.51.100.7', headers: { origin: ORIGIN }, payload: { email: 'x@empresa.invalid', password: 'qualquer-coisa' } });
    for (let i = 0; i < 10; i++) expect((await attempt()).statusCode).toBe(401);
    const blocked = await attempt();
    expect(blocked.statusCode).toBe(429);
    expect(json<ErrorBody>(blocked).error.code).toBe('RATE_LIMITED');
    expect(blocked.headers['retry-after']).toBeDefined();
  });
});
