import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

/**
 * Revisão de segurança (B11): cabeçalhos do helmet adequados a uma API JSON e `Cache-Control: private, no-store` em
 * toda resposta de `/api` (SPEC §8.1), autenticada ou de erro. Percorre todas as rotas do OpenAPI.
 */
type OpenApi = { paths: Record<string, Record<string, unknown>> };

const PASSWORD = 'frase longa e memorável';
const ANY_ID = '00000000-0000-4000-8000-000000000001';
const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;

function expectApiHeaders(res: LightMyRequestResponse, label: string) {
  const h = res.headers;
  expect(h['cache-control'], label).toBe('private, no-store');
  expect(h['content-security-policy'], label).toBe("default-src 'none';frame-ancestors 'none'");
  expect(h['x-content-type-options'], label).toBe('nosniff');
  expect(h['x-frame-options'], label).toBe('SAMEORIGIN');
  expect(h['cross-origin-resource-policy'], label).toBe('same-origin');
  expect(h['referrer-policy'], label).toBe('no-referrer');
  expect(h['strict-transport-security'], label).toMatch(/^max-age=\d{7,}; includeSubDomains/);
  expect(h['x-powered-by'], label).toBeUndefined();
  expect(h['x-request-id'], label).toBeTruthy();
}

describe('cabeçalhos de segurança e Cache-Control (B11)', () => {
  let ctx: TestContext;
  let operations: [string, string][];
  let jar: CookieJar;
  let ipSeq = 0;
  const nextIp = () => `10.50.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;
  const concrete = (path: string) => path.replace(/\{[^}]+\}/g, ANY_ID);

  beforeAll(async () => {
    ctx = await createTestContext();
    const doc = json<OpenApi>(await ctx.app.inject({ method: 'GET', url: '/docs/json' }));
    operations = Object.entries(doc.paths)
      .filter(([path]) => path.startsWith('/api/'))
      .flatMap(([path, item]) => METHODS.filter((m) => item[m]).map((m) => [m.toUpperCase(), path] as [string, string]));
    const owner = await seedOwner(ctx);
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { token: owner.token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    jar = storeCookies({}, res);
  });
  afterAll(async () => ctx.close());

  it('toda rota de /api, sem sessão, responde com os cabeçalhos de API e no-store', async () => {
    expect(operations.length).toBeGreaterThan(40);
    for (const [method, path] of operations) {
      const res = await ctx.app.inject({ method: method as 'GET', url: concrete(path), remoteAddress: nextIp(), headers: method === 'GET' ? {} : { origin: ORIGIN } });
      expectApiHeaders(res, `${method} ${path} → ${res.statusCode}`);
    }
  });

  it('leituras autenticadas (200 e 404) também saem com no-store', async () => {
    const reads = operations.filter(([method]) => method === 'GET');
    const statuses = new Set<number>();
    for (const [, path] of reads) {
      const res = await ctx.app.inject({ method: 'GET', url: concrete(path), remoteAddress: nextIp(), cookies: jar });
      statuses.add(res.statusCode);
      expect(res.statusCode, `GET ${path}`).toBeLessThan(500);
      expectApiHeaders(res, `GET ${path} → ${res.statusCode}`);
    }
    expect(statuses).toContain(200);
    expect(statuses).toContain(404);
  });

  it('health e métricas não são cacheáveis', async () => {
    for (const url of ['/health/live', '/health/ready', '/metrics']) {
      expect((await ctx.app.inject({ method: 'GET', url })).headers['cache-control'], url).toBe('no-store');
    }
  });
});
