import { createServer, type AddressInfo, type Socket } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { RedisCache } from '../../src/infra/cache/cache.js';
import { createRedis } from '../../src/infra/cache/redis.js';
import { createTestContext, json, ORIGIN, seedOwner, seedServiceAccount, storeCookies, type CookieJar, type TestContext } from './helpers.js';

/**
 * RNF-04 (B11):
 *  - o limite por IP conta antes do guard: requisição sem sessão, com chave inválida ou para rota inexistente também conta;
 *  - as rotas de lote do recrutamento contam por principal autenticado, além do limite por IP. Vários usuários atrás do
 *    mesmo IP não dividem a cota; trocar de IP não renova a cota.
 */
type ErrorBody = { error: { code: string } };

const PASSWORD = 'frase longa e memorável';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
const QUESTIONNAIRES = '/api/recruitment/questionnaires/import';
const ROBOT = '/api/recruitment/import';
const OFFICE_IP = '10.20.0.1';

interface Browser {
  jar: CookieJar;
  csrf: string;
  organizationId: string;
}

describe('limite global por IP, antes do guard (RNF-04)', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestContext({ env: { RATE_LIMIT_MAX_PER_MINUTE: '10' } });
  });
  afterAll(async () => ctx.close());

  const get = (url: string, remoteAddress: string, headers: Record<string, string> = {}) => ctx.app.inject({ method: 'GET', url, remoteAddress, headers });

  it('sem sessão: as 10 primeiras → 401, a 11ª → 429, com Retry-After', async () => {
    for (let i = 0; i < 10; i++) expect((await get('/api/customers', '10.30.0.1')).statusCode).toBe(401);
    const blocked = await get('/api/customers', '10.30.0.1');
    expect(blocked.statusCode).toBe(429);
    expect(json<ErrorBody>(blocked).error.code).toBe('RATE_LIMITED');
    expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
    // Outro IP tem a própria cota.
    expect((await get('/api/customers', '10.30.0.2')).statusCode).toBe(401);
  });

  it('chave de serviço inválida também conta (cada tentativa consulta o banco)', async () => {
    const key = { authorization: 'Bearer zsk_abcdefgh_chave-que-nao-existe' };
    for (let i = 0; i < 10; i++) expect((await get('/api/recruitment', '10.30.0.3', key)).statusCode).toBe(401);
    expect((await get('/api/recruitment', '10.30.0.3', key)).statusCode).toBe(429);
  });

  it('a cota global vale entre rotas, inclusive as inexistentes', async () => {
    for (let i = 0; i < 5; i++) expect((await get('/api/customers', '10.30.0.4')).statusCode).toBe(401);
    for (let i = 0; i < 5; i++) expect((await get('/nao-existe', '10.30.0.4')).statusCode).toBe(404);
    expect((await get('/api/operations', '10.30.0.4')).statusCode).toBe(429);
  });

  it('health e métricas ficam fora do rate limit; rota com cota própria não gasta a global', async () => {
    for (let i = 0; i < 15; i++) expect((await get('/health/live', '10.30.0.5')).statusCode).toBe(200);
    for (let i = 0; i < 9; i++) {
      const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', remoteAddress: '10.30.0.5', headers: { origin: ORIGIN }, payload: { email: 'x@empresa.invalid', password: 'senha-errada-qualquer' } });
      expect(res.statusCode).toBe(401);
    }
    expect((await get('/api/customers', '10.30.0.5')).statusCode).toBe(401);
  });
});

describe('IP do cliente atrás do proxy (TRUST_PROXY)', () => {
  let ctx: TestContext;
  beforeAll(async () => {
    ctx = await createTestContext({ env: { RATE_LIMIT_MAX_PER_MINUTE: '10', TRUST_PROXY: '10.40.0.1' } });
  });
  afterAll(async () => ctx.close());
  const get = (remoteAddress: string, forwarded: string) => ctx.app.inject({ method: 'GET', url: '/api/customers', remoteAddress, headers: { 'x-forwarded-for': forwarded } });

  it('só o proxy define o IP: X-Forwarded-For de outra origem não renova a cota', async () => {
    for (let i = 0; i < 10; i++) expect((await get('10.40.0.9', `203.0.113.${i}`)).statusCode).toBe(401);
    expect((await get('10.40.0.9', '203.0.113.99')).statusCode).toBe(429);
  });

  it('pelo proxy, cada cliente tem a própria cota, e o IP que ele forja antes do proxy não conta', async () => {
    for (let i = 0; i < 10; i++) expect((await get('10.40.0.1', `198.51.100.${i}, 10.50.0.1`)).statusCode).toBe(401);
    expect((await get('10.40.0.1', '198.51.100.99, 10.50.0.1')).statusCode).toBe(429);
    expect((await get('10.40.0.1', '10.50.0.2')).statusCode).toBe(401);
  });
});

describe('Redis fora do ar ou travado (ADR-009)', () => {
  const log = { warn: () => {} };

  it.each(['fora do ar', 'travado'])('%s: a requisição segue, sem esperar', async (how) => {
    // Travado: aceita a conexão e nunca responde. Fora do ar: a porta já foi fechada.
    const sockets = new Set<Socket>();
    const server = createServer((socket) => void sockets.add(socket.on('error', () => {})));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    if (how === 'fora do ar') await new Promise((resolve) => server.close(resolve));
    const redis = createRedis(`redis://127.0.0.1:${port}`, log);
    const ctx = await createTestContext({ redis });
    try {
      const cache = new RedisCache(redis, log);
      const started = performance.now();
      expect((await ctx.app.inject({ method: 'GET', url: '/api/customers' })).statusCode).toBe(401);
      expect(await cache.get('qualquer')).toBeUndefined();
      await cache.set('qualquer', 1, 60);
      // Antes, cada comando esperava a reconexão: de 27 s a mais de um minuto por requisição.
      expect(performance.now() - started).toBeLessThan(5_000);
    } finally {
      redis.disconnect();
      for (const socket of sockets) socket.destroy();
      server.close();
      await ctx.close();
    }
  });
});

describe('limite por principal nas rotas de lote (RNF-04)', () => {
  let ctx: TestContext;
  let owner: Browser;
  let ipSeq = 0;
  const nextIp = () => `10.9.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

  async function accept(token: string): Promise<Browser> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const body = json<{ user: { organizationId: string }; csrfToken: string }>(res);
    return { jar: storeCookies({}, res), csrf: body.csrfToken, organizationId: body.user.organizationId };
  }

  const post = (b: Browser | null, url: string, payload: unknown, remoteAddress = OFFICE_IP) =>
    ctx.app.inject({
      method: 'POST',
      url,
      remoteAddress,
      cookies: b?.jar ?? {},
      headers: { origin: ORIGIN, ...(b ? { 'x-csrf-token': b.csrf } : {}) },
      payload: payload as Record<string, unknown>,
    });

  const asService = (key: string, payload: unknown, remoteAddress = OFFICE_IP) =>
    ctx.app.inject({ method: 'POST', url: ROBOT, remoteAddress, headers: { authorization: `Bearer ${key}` }, payload: payload as Record<string, unknown> });

  async function member(email: string): Promise<Browser> {
    const res = await post(owner, '/api/admin/users/invitations', { name: 'Pessoa fictícia', email, permissions: { ...none, recruitment: 'edit' } }, nextIp());
    expect(res.statusCode, res.body).toBe(201);
    return accept(json<{ invitation: { url: string } }>(res).invitation.url.split('#token=')[1] ?? '');
  }

  beforeAll(async () => {
    ctx = await createTestContext();
    owner = await accept((await seedOwner(ctx)).token);
  });
  afterAll(async () => ctx.close());

  it('importação de questionários: 10/min por usuário, contando lotes inválidos; a 11ª → 429', async () => {
    const ana = await member('ana@empresa.invalid');
    const bia = await member('bia@empresa.invalid');

    // Lote vazio é inválido (400), mas a tentativa conta: o limite vem antes da validação.
    for (let i = 0; i < 10; i++) expect((await post(ana, QUESTIONNAIRES, { responses: [] })).statusCode).toBe(400);
    const blocked = await post(ana, QUESTIONNAIRES, { responses: [] });
    expect(blocked.statusCode).toBe(429);
    expect(json<ErrorBody>(blocked).error.code).toBe('RATE_LIMITED');

    // Trocar de IP não renova a cota.
    expect((await post(ana, QUESTIONNAIRES, { responses: [] }, nextIp())).statusCode).toBe(429);
    // Outra pessoa atrás do mesmo IP tem a própria cota.
    expect((await post(bia, QUESTIONNAIRES, { responses: [] })).statusCode).toBe(400);
  });

  it('requisição sem sessão não consome a cota de ninguém (401 antes de contar)', async () => {
    const caio = await member('caio@empresa.invalid');
    for (let i = 0; i < 12; i++) expect((await post(null, QUESTIONNAIRES, { responses: [] })).statusCode).toBe(401);
    expect((await post(caio, QUESTIONNAIRES, { responses: [] })).statusCode).toBe(400);
  });

  it('importação do robô: 60/min por conta de serviço; outra conta no mesmo IP segue', async () => {
    const robot = (await seedServiceAccount(ctx, owner.organizationId, ['recruitment:import'], 'Robô A')).key;
    const other = (await seedServiceAccount(ctx, owner.organizationId, ['recruitment:import'], 'Robô B')).key;

    for (let i = 0; i < 60; i++) expect((await asService(robot, {})).statusCode).toBe(400);
    const blocked = await asService(robot, {});
    expect(blocked.statusCode).toBe(429);
    expect(json<ErrorBody>(blocked).error.code).toBe('RATE_LIMITED');
    expect((await asService(robot, {}, nextIp())).statusCode).toBe(429);
    expect((await asService(other, {})).statusCode).toBe(400);
  });
});
