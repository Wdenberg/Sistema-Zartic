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
  let readerSession: { jar: CookieJar; csrf: string };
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
    return accept(json<{ invitation: { url: string } }>(res).invitation.url.split('#token=')[1] ?? '');
  }

  const getArticles = (cookies: CookieJar = {}) => ctx.app.inject({ method: 'GET', url: '/api/articles', cookies });

  beforeAll(async () => {
    ctx = await createTestContext();
    owner = await accept((await seedOwner(ctx)).token);
    readerSession = await member('leitura@empresa.invalid', { articles: 'view' });
    reader = readerSession.jar;
    outsider = (await member('inicio@empresa.invalid', { home: 'view' })).jar;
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

  const BODY = { title: 'Câmeras à noite', category: 'CFTV', minutes: 2, summary: 'Resumo fictício.', intro: 'Introdução fictícia.', sections: [{ title: 'Passos', items: ['Um.'] }] };
  type Session = { jar: CookieJar; csrf: string };
  const send = (session: Session | null, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', url: string, payload?: Record<string, unknown>) =>
    ctx.app.inject({
      method,
      url,
      cookies: session?.jar ?? {},
      headers: { origin: ORIGIN, ...(session ? { 'x-csrf-token': session.csrf } : {}) },
      ...(payload ? { payload } : {}),
    });

  describe('escrita (RF-72 a RF-74)', () => {
    const writes: ['POST' | 'PATCH' | 'DELETE', string, Record<string, unknown> | undefined][] = [
      ['POST', '/api/articles', BODY],
      ['PATCH', '/api/articles/acesso', { revision: 1, active: false }],
      ['DELETE', '/api/articles/acesso', undefined],
    ];

    it('401 sem sessão; 403 só com articles:view; 403 sem CSRF; nada muda', async () => {
      for (const [method, url, payload] of writes) {
        const unauthenticated = await send(null, method, url, payload);
        expect(unauthenticated.statusCode, method).toBe(401);
        const forbidden = await send(readerSession, method, url, payload);
        expect(forbidden.statusCode, method).toBe(403);
        expect(json<ErrorBody>(forbidden).error.code).toBe('FORBIDDEN');
        const noCsrf = await send({ jar: owner.jar, csrf: '' }, method, url, payload);
        expect(json<ErrorBody>(noCsrf).error.code, method).toBe('CSRF_INVALID');
      }
      expect(json<ArticleList>(await getArticles(reader)).items).toHaveLength(8);
    });

    it('400 com payload inválido', async () => {
      const posts = [{}, { ...BODY, title: ' ' }, { ...BODY, title: 'x'.repeat(201) }, { ...BODY, minutes: 0 }, { ...BODY, color: 'red' }, { ...BODY, sections: [] }, { ...BODY, sections: [{ title: 'Sem corpo' }] }, { ...BODY, id: 'meu-id' }, { ...BODY, organizationId: 'x' }];
      for (const payload of posts) expect((await send(owner, 'POST', '/api/articles', payload)).statusCode, JSON.stringify(payload)).toBe(400);
      const patches = [{ title: 'Sem revision' }, { revision: 1 }, { revision: 1, id: 'outro' }, { revision: 0, minutes: 2 }];
      for (const payload of patches) expect((await send(owner, 'PATCH', '/api/articles/acesso', payload)).statusCode, JSON.stringify(payload)).toBe(400);
      expect((await send(owner, 'DELETE', '/api/articles/ID_Invalido')).statusCode).toBe(400);
      expect((await send(owner, 'GET', '/api/articles?status=tudo')).statusCode).toBe(400);
    });

    it('membro com articles:edit cria, altera, desativa, reativa e exclui, com auditoria', async () => {
      const editor = await member('edicao@empresa.invalid', { articles: 'edit' });
      ctx.clock.advance(1000);
      const created = await send(editor, 'POST', '/api/articles', BODY);
      expect(created.statusCode, created.body).toBe(201);
      expect(json(created)).toMatchObject({ ...BODY, id: 'cameras-a-noite', icon: 'book', color: null, active: true, revision: 1 });
      // Entra no fim da lista.
      expect(json<ArticleList>(await getArticles(reader)).items.at(-1)?.id).toBe('cameras-a-noite');

      const url = '/api/articles/cameras-a-noite';
      const updated = await send(editor, 'PATCH', url, { revision: 1, title: 'Outro título', color: 'mint' });
      expect(json(updated)).toMatchObject({ id: 'cameras-a-noite', title: 'Outro título', color: 'mint', revision: 2 });
      const stale = await send(editor, 'PATCH', url, { revision: 1, title: 'Velho' });
      expect(stale.statusCode).toBe(409);
      expect(json<ErrorBody>(stale).error.code).toBe('REVISION_CONFLICT');

      expect(json(await send(editor, 'PATCH', url, { revision: 2, active: false }))).toMatchObject({ active: false, revision: 3 });
      expect(json<ArticleList>(await getArticles(reader)).items).toHaveLength(8);
      expect((await send(readerSession, 'GET', url)).statusCode).toBe(404);
      expect((await send(readerSession, 'GET', '/api/articles?status=all')).statusCode).toBe(403);
      expect((await send(editor, 'GET', url)).statusCode).toBe(200);
      expect(json<ArticleList>(await send(editor, 'GET', '/api/articles?status=inactive')).items.map((a) => a.id)).toEqual(['cameras-a-noite']);

      expect(json(await send(editor, 'PATCH', url, { revision: 3, active: true }))).toMatchObject({ active: true, revision: 4 });
      expect((await send(readerSession, 'GET', url)).statusCode).toBe(200);
      expect((await send(editor, 'DELETE', url)).statusCode).toBe(204);
      expect((await send(editor, 'DELETE', url)).statusCode).toBe(404);
      expect((await send(editor, 'GET', url)).statusCode).toBe(404);

      const { rows } = await ctx.db.client.query<{ action: string }>(`select action from audit_log where entity_type = 'article' order by created_at, id`);
      expect(rows.map((r) => r.action).sort()).toEqual(['article.activated', 'article.created', 'article.deactivated', 'article.deleted', 'article.updated']);
    });

    it('isolamento: a organização B não lê, altera nem exclui artigo da A, e usa o mesmo endereço', async () => {
      const second = await accept((await seedOwner(ctx, 'dono.b@empresa.invalid')).token);
      const secret = await send(owner, 'POST', '/api/articles', { ...BODY, title: 'Só da A' });
      expect(secret.statusCode).toBe(201);
      const url = '/api/articles/so-da-a';
      expect((await send(second, 'GET', url)).statusCode).toBe(404);
      expect((await send(second, 'PATCH', url, { revision: 1, title: 'Invadido' })).statusCode).toBe(404);
      expect((await send(second, 'DELETE', url)).statusCode).toBe(404);
      expect(json<ArticleList>(await send(second, 'GET', '/api/articles?status=all')).items.map((a) => a.id)).not.toContain('so-da-a');
      expect(json(await send(second, 'POST', '/api/articles', { ...BODY, title: 'Só da A' }))).toMatchObject({ id: 'so-da-a' });
      // Excluir na B não toca na A.
      expect((await send(second, 'DELETE', '/api/articles/acesso')).statusCode).toBe(204);
      expect((await send(owner, 'GET', '/api/articles/acesso')).statusCode).toBe(200);
      expect(json(await send(owner, 'GET', url))).toMatchObject({ title: 'Só da A', revision: 1 });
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
