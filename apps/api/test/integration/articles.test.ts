import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string } };
type ArticleList = { items: { id: string; title: string; sections: ({ title: string; text: string } | { title: string; items: string[] })[] }[] };

const PASSWORD = 'frase longa e memorável';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };

describe('artigos 360 (integração)', () => {
  let ctx: TestContext;
  let owner: { jar: CookieJar; csrf: string };
  let reader: CookieJar;
  let outsider: CookieJar;
  let ipSeq = 0;
  const nextIp = () => `10.10.0.${++ipSeq}`;

  async function accept(token: string) {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    return { jar: storeCookies({}, res), csrf: json<{ csrfToken: string }>(res).csrfToken };
  }

  async function member(email: string, permissions: Record<string, string>) {
    const res = await ctx.app.inject({
      method: 'POST',
      url: '/api/admin/users/invitations',
      cookies: owner.jar,
      headers: { origin: ORIGIN, 'x-csrf-token': owner.csrf },
      payload: { name: `Pessoa ${email.split('@')[0]}`, email, permissions: { ...none, ...permissions } },
    });
    expect(res.statusCode, res.body).toBe(201);
    return (await accept(json<{ invitation: { url: string } }>(res).invitation.url.split('#token=')[1] ?? '')).jar;
  }

  const getArticles = (cookies: CookieJar = {}) => ctx.app.inject({ method: 'GET', url: '/api/articles', cookies });

  beforeAll(async () => {
    ctx = await createTestContext();
    owner = await accept((await seedOwner(ctx)).token);
    reader = await member('leitura@empresa.invalid', { articles: 'view' });
    outsider = await member('inicio@empresa.invalid', { home: 'view' });
  });
  afterAll(async () => ctx.close());

  it('401 sem sessão', async () => {
    const res = await getArticles();
    expect(res.statusCode).toBe(401);
    expect(json<ErrorBody>(res).error.code).toBe('UNAUTHENTICATED');
  });

  it('403 sem articles:view', async () => {
    const res = await getArticles(outsider);
    expect(res.statusCode).toBe(403);
    expect(json<ErrorBody>(res).error.code).toBe('FORBIDDEN');
  });

  it('articles:view lê os artigos da versão Sites, com as seções', async () => {
    const res = await getArticles(reader);
    expect(res.statusCode).toBe(200);
    const body = json<ArticleList>(res);
    expect(body.items.map((a) => a.id)).toEqual(['acesso', 'cameras', 'chamado', 'portao', 'pendencias', 'rede', 'cadastro', 'privacidade']);
    expect(body.items[2]).toMatchObject({
      title: 'Do chamado à solução: entenda cada etapa',
      sections: expect.arrayContaining([expect.objectContaining({ title: 'Validação e encerramento', text: expect.stringContaining('confirmar a solução') })]),
    });
  });

  it('documentado no /docs com o contrato Article', async () => {
    const doc = json<{ paths: Record<string, { get?: { security?: unknown[] } }>; components: { schemas: Record<string, unknown> } }>(
      await ctx.app.inject({ method: 'GET', url: '/docs/json' }),
    );
    expect(doc.paths['/api/articles']?.get?.security).toEqual([{ cookieAuth: [] }]);
    expect(doc.components.schemas).toHaveProperty('Article');
    expect(doc.components.schemas).toHaveProperty('Overview');
  });
});
