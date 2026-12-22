import { Writable } from 'node:stream';
import type { LightMyRequestResponse } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog } from '../../src/infra/db/schema/index.js';
import { FAKE_CREDENTIALS, fakeAuvo, type FakeAuvo } from '../fakes/auvo.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

/**
 * Revisão de segurança (B11), SPEC §10, RNF-11 e RNF-14: roda uma sessão inteira com o log no nível `trace` e confere,
 * por busca automatizada, que nenhum segredo aparece no log, na auditoria ou em resposta, e que o log não tem
 * e-mail completo (só a forma mascarada `a***@dominio`).
 */
const OWNER_EMAIL = 'dona.segredo@empresa.invalid';
const MEMBER_EMAIL = 'pessoa.segredo@empresa.invalid';
const PASSWORD = 'frase longa e memorável da dona';
const NEW_PASSWORD = 'outra frase longa para a dona';
const WRONG_PASSWORD = 'tentativa errada de senha 42';
const MEMBER_PASSWORD = 'frase longa e memorável da pessoa';
/** Termos de busca com dado pessoal: vão na query string e nunca no log (D10). */
const SEARCH_TERMS = ['Moradora Sigilosa', 'Responsavel Reservado'];
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };

/** E-mail completo: parte local seguida de `@domínio.tld`. A forma mascarada (`d***@…`) não casa. */
const FULL_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/g;

describe('nenhum segredo em log, auditoria ou resposta (varredura)', () => {
  let ctx: TestContext;
  const auvo: FakeAuvo = fakeAuvo();
  const logLines: string[] = [];
  const responses: LightMyRequestResponse[] = [];
  /** Tudo que é segredo nesta sessão: credenciais, tokens, cookies, chaves. */
  const secrets = new Map<string, string>();
  let ipSeq = 0;
  const nextIp = () => `10.40.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

  const remember = (label: string, value: string | undefined) => {
    if (value && value.length >= 8) secrets.set(value, label);
  };

  interface Browser {
    jar: CookieJar;
    csrf: string;
  }

  async function call(b: Browser | null, method: 'GET' | 'POST' | 'PUT' | 'PATCH', url: string, payload?: unknown, headers: Record<string, string> = {}) {
    const res = await ctx.app.inject({
      method,
      url,
      remoteAddress: nextIp(),
      cookies: b?.jar ?? {},
      headers: { ...(method === 'GET' ? {} : { origin: ORIGIN, ...(b ? { 'x-csrf-token': b.csrf } : {}) }), ...headers },
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });
    responses.push(res);
    if (b) storeCookies(b.jar, res);
    for (const c of res.cookies as { name: string; value: string }[]) remember(`cookie ${c.name}`, c.value);
    const csrf = res.body.startsWith('{') ? (res.json() as { csrfToken?: string }).csrfToken : undefined;
    if (csrf) {
      remember('csrfToken', csrf);
      if (b) b.csrf = csrf;
    }
    return res;
  }

  async function accept(token: string, password: string): Promise<Browser> {
    remember('token de convite', token);
    const b: Browser = { jar: {}, csrf: '' };
    const res = await call(null, 'POST', '/api/auth/invitations/accept', { token, password });
    expect(res.statusCode, res.body).toBe(200);
    storeCookies(b.jar, res);
    b.csrf = json<{ csrfToken: string }>(res).csrfToken;
    return b;
  }

  beforeAll(async () => {
    const sink = new Writable({
      write(chunk: Buffer, _encoding, done) {
        logLines.push(...chunk.toString('utf8').split('\n').filter(Boolean));
        done();
      },
    });
    ctx = await createTestContext({ env: { LOG_LEVEL: 'trace' }, auvoFetch: auvo.fetch, logDestination: sink });
    for (const [label, value] of [
      ['senha', PASSWORD],
      ['senha nova', NEW_PASSWORD],
      ['senha errada', WRONG_PASSWORD],
      ['senha do membro', MEMBER_PASSWORD],
      ['JWT_SECRET', ctx.env.JWT_SECRET],
      ['INTEGRATION_VAULT_KEY', ctx.env.INTEGRATION_VAULT_KEY],
      ['apiKey do Auvo', FAKE_CREDENTIALS.apiKey],
      ['apiToken do Auvo', FAKE_CREDENTIALS.apiToken],
    ] as const) remember(label, value);

    // Sessão completa: convite, login errado e certo, refresh, troca de senha, convite de membro, conta de serviço,
    // credencial do Auvo e logout.
    const owner = await accept((await seedOwner(ctx, OWNER_EMAIL)).token, PASSWORD);
    expect((await call(null, 'POST', '/api/auth/login', { email: OWNER_EMAIL, password: WRONG_PASSWORD })).statusCode).toBe(401);
    expect((await call(null, 'POST', '/api/auth/login', { email: 'ninguem@empresa.invalid', password: WRONG_PASSWORD })).statusCode).toBe(401);
    expect((await call(owner, 'POST', '/api/auth/login', { email: OWNER_EMAIL, password: PASSWORD })).statusCode).toBe(200);
    expect((await call(owner, 'GET', '/api/auth/me')).statusCode).toBe(200);
    expect((await call(owner, 'POST', '/api/auth/refresh')).statusCode).toBe(200);
    expect((await call(owner, 'POST', '/api/auth/password', { currentPassword: WRONG_PASSWORD, newPassword: NEW_PASSWORD })).statusCode).toBe(400);
    expect((await call(owner, 'POST', '/api/auth/password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD })).statusCode).toBe(204);

    const invited = await call(owner, 'POST', '/api/admin/users/invitations', { name: 'Pessoa Segredo', email: MEMBER_EMAIL, permissions: { ...none, admin: 'view' } });
    expect(invited.statusCode, invited.body).toBe(201);
    const invitation = json<{ user: { id: string }; invitation: { url: string } }>(invited);
    remember('token de convite', invitation.invitation.url.split('#token=')[1]);
    const resent = await call(owner, 'POST', `/api/admin/users/${invitation.user.id}/invitations`);
    expect(resent.statusCode, resent.body).toBe(201);
    const member = await accept(json<{ invitation: { url: string } }>(resent).invitation.url.split('#token=')[1] ?? '', MEMBER_PASSWORD);
    expect((await call(member, 'GET', '/api/admin/users')).statusCode).toBe(200);

    const created = await call(owner, 'POST', '/api/admin/service-accounts', { name: 'Robô de teste', scopes: ['recruitment:import'] });
    expect(created.statusCode, created.body).toBe(201);
    const key = json<{ key: string }>(created).key;
    remember('chave de serviço', key);
    remember('segredo da chave de serviço', key.split('_').at(-1));
    expect((await call(null, 'POST', '/api/recruitment/import', {}, { authorization: `Bearer ${key}` })).statusCode).toBe(400);
    expect((await call(null, 'GET', '/api/recruitment', undefined, { authorization: `Bearer ${key.slice(0, -4)}xxxx` })).statusCode).toBe(401);

    expect((await call(owner, 'PUT', '/api/integrations/auvo/credentials', FAKE_CREDENTIALS)).statusCode).toBe(200);
    expect((await call(owner, 'POST', '/api/integrations/auvo/customers-preview')).statusCode).toBe(200);
    for (const token of auvo.validTokens) remember('JWT do Auvo', token);

    for (const [path, term] of [['/api/customers', SEARCH_TERMS[0]], ['/api/operations', SEARCH_TERMS[1]]] as const) {
      expect((await call(owner, 'GET', `${path}?q=${encodeURIComponent(term ?? '')}&limit=5`)).statusCode).toBe(200);
    }

    expect((await call(owner, 'POST', '/api/auth/logout')).statusCode).toBe(204);
  });
  afterAll(async () => ctx.close());

  const leaks = (text: string, values: Iterable<[string, string]>) => [...values].filter(([value]) => text.includes(value)).map(([, label]) => label);

  it('o log da sessão foi capturado (inclusive o log de requisições)', () => {
    expect(logLines.length).toBeGreaterThan(30);
    expect(logLines.some((l) => l.includes('"reqId"') && l.includes('/api/auth/login'))).toBe(true);
  });

  it('o log não contém segredo nenhum', () => {
    const text = logLines.join('\n');
    expect(leaks(text, secrets)).toEqual([]);
    expect(text).not.toContain('$argon2');
    expect(text).not.toMatch(/zsk_[A-Za-z0-9]/);
    expect(text).not.toMatch(/Bearer\s+[A-Za-z0-9._~+/-]{8,}/);
  });

  it('o log das requisições guarda o caminho sem a query string: a busca não aparece (D10)', () => {
    const text = logLines.join('\n');
    expect(logLines.some((l) => l.includes('"url":"/api/operations"'))).toBe(true);
    expect(logLines.some((l) => l.includes('"url":"/api/customers"'))).toBe(true);
    for (const term of SEARCH_TERMS) {
      expect(text).not.toContain(term);
      expect(text).not.toContain(encodeURIComponent(term));
    }
    expect(text).not.toContain('?q=');
  });

  it('o log não contém e-mail completo, só a forma mascarada (RNF-14)', () => {
    expect(logLines.join('\n').match(FULL_EMAIL) ?? []).toEqual([]);
    // A forma mascarada aparece onde o e-mail ajuda a investigar (ex.: login com falha).
    expect(logLines.some((l) => /[a-z]\*\*\*@empresa\.invalid/.test(l))).toBe(true);
  });

  it('a auditoria não contém segredo (e-mail na auditoria é permitido: não é log de aplicação)', async () => {
    const rows = await ctx.db.db.select().from(auditLog);
    expect(rows.length).toBeGreaterThan(5);
    const text = JSON.stringify(rows);
    expect(leaks(text, secrets)).toEqual([]);
    expect(text).not.toContain('$argon2');
  });

  it('nenhuma resposta devolve senha, hash, credencial do Auvo ou segredo do servidor', () => {
    const neverReturned = [...secrets].filter(([, label]) => /senha|apiKey|apiToken|JWT_SECRET|INTEGRATION_VAULT_KEY|JWT do Auvo/.test(label));
    const text = responses.map((r) => `${JSON.stringify(r.headers)}\n${r.body}`).join('\n');
    expect(leaks(text, neverReturned)).toEqual([]);
    expect(text).not.toContain('$argon2');
    expect(text).not.toMatch(/"(passwordHash|sealed|tokenHash|secretHash)"/);
  });
});
