import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CacheKeys } from '../../src/infra/cache/cache.js';
import { auditLog, customers } from '../../src/infra/db/schema/index.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string; message: string; details: { fields?: { field: string; message: string }[]; duplicates?: string[] } | null } };
type CustomerBody = { id: string; source: string; sourceId: string | null; name: string; document: string; active: boolean; city: string | null; attributes: Record<string, unknown>; revision: number };
type ListBody = { items: CustomerBody[]; nextCursor: string | null };

const PASSWORD = 'frase longa e memorável';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };

interface Browser {
  jar: CookieJar;
  csrf: string;
  organizationId: string;
}

describe('clientes (integração)', () => {
  let ctx: TestContext;
  let owner: Browser;
  let otherOwner: Browser;
  let ipSeq = 0;
  const nextIp = () => `10.3.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

  async function accept(token: string): Promise<Browser> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const body = json<{ user: { organizationId: string }; csrfToken: string }>(res);
    return { jar: storeCookies({}, res), csrf: body.csrfToken, organizationId: body.user.organizationId };
  }

  const send = (b: Browser | null, method: 'GET' | 'POST', url: string, payload?: unknown) =>
    ctx.app.inject({
      method,
      url,
      cookies: b?.jar ?? {},
      headers: method === 'GET' ? {} : { origin: ORIGIN, ...(b ? { 'x-csrf-token': b.csrf } : {}) },
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });

  /** Usuário da organização do `admin` com a matriz informada (o resto `none`). */
  async function member(email: string, permissions: Record<string, string>): Promise<Browser> {
    const res = await send(owner, 'POST', '/api/admin/users/invitations', { name: `Pessoa ${email.split('@')[0]}`, email, permissions: { ...none, ...permissions } });
    expect(res.statusCode).toBe(201);
    return accept(json<{ invitation: { url: string } }>(res).invitation.url.split('#token=')[1] ?? '');
  }

  const importCsv = (b: Browser, list: unknown[], source = 'csv') => send(b, 'POST', '/api/customers/import', { source, customers: list });
  const list = async (b: Browser, query = '') => {
    const res = await send(b, 'GET', `/api/customers${query}`);
    expect(res.statusCode, res.body).toBe(200);
    return json<ListBody>(res);
  };

  beforeAll(async () => {
    ctx = await createTestContext();
    owner = await accept((await seedOwner(ctx)).token);
    otherOwner = await accept((await seedOwner(ctx, 'dona-b@empresa.invalid')).token);
  });
  afterAll(async () => ctx.close());

  describe('autenticação e autorização', () => {
    it('401 sem sessão', async () => {
      for (const [method, url] of [
        ['GET', '/api/customers'],
        ['POST', '/api/customers'],
        ['POST', '/api/customers/import'],
      ] as const) {
        const res = await send(null, method, url, method === 'GET' ? undefined : {});
        expect(res.statusCode, `${method} ${url}`).toBe(401);
        expect(json<ErrorBody>(res).error.code).toBe('UNAUTHENTICATED');
      }
    });

    it('403 para quem só tem records:view (nem lista, nem cadastra, nem importa)', async () => {
      const records = await member('atendimentos@empresa.invalid', { records: 'view' });
      for (const [method, url, body] of [
        ['GET', '/api/customers', undefined],
        ['POST', '/api/customers', { name: 'X' }],
        ['POST', '/api/customers/import', { source: 'csv', customers: [{ sourceId: '1', name: 'X' }] }],
      ] as const) {
        const res = await send(records, method, url, body);
        expect(res.statusCode, `${method} ${url}`).toBe(403);
        expect(json<ErrorBody>(res).error.code).toBe('FORBIDDEN');
      }
    });

    it('reports:view lista (RF-20 ∨ relatórios); customers:view não cadastra nem importa', async () => {
      const reports = await member('relatorios@empresa.invalid', { reports: 'view' });
      expect((await send(reports, 'GET', '/api/customers')).statusCode).toBe(200);
      expect((await send(reports, 'POST', '/api/customers', { name: 'X' })).statusCode).toBe(403);

      const viewer = await member('leitor-clientes@empresa.invalid', { customers: 'view' });
      expect((await send(viewer, 'GET', '/api/customers')).statusCode).toBe(200);
      expect((await send(viewer, 'POST', '/api/customers', { name: 'X' })).statusCode).toBe(403);
      expect((await importCsv(viewer, [{ sourceId: '1', name: 'X' }])).statusCode).toBe(403);
    });
  });

  describe('POST /api/customers (RF-21)', () => {
    it('201 cria cliente manual e audita customer.created na mesma organização', async () => {
      const res = await send(owner, 'POST', '/api/customers', { name: '  Condomínio Manual Fictício ', document: '11.222.333/0001-81', city: 'Cidade Fictícia' });
      expect(res.statusCode, res.body).toBe(201);
      const created = json<CustomerBody>(res);
      expect(created).toMatchObject({ source: 'manual', sourceId: null, name: 'Condomínio Manual Fictício', active: true, city: 'Cidade Fictícia', attributes: {}, revision: 1 });

      const [row] = await ctx.db.db.select().from(customers).where(eq(customers.id, created.id));
      expect(row?.organizationId).toBe(owner.organizationId);
      const [audit] = await ctx.db.db.select().from(auditLog).where(and(eq(auditLog.action, 'customer.created'), eq(auditLog.entityId, created.id)));
      expect(audit).toMatchObject({ organizationId: owner.organizationId, entityType: 'customer', after: { name: 'Condomínio Manual Fictício', source: 'manual' } });
    });

    it('400: sem nome, campo desconhecido, texto acima do limite', async () => {
      for (const body of [{}, { name: '   ' }, { name: 'X', source: 'auvo' }, { name: 'X', document: '1'.repeat(31) }]) {
        const res = await send(owner, 'POST', '/api/customers', body);
        expect(res.statusCode, JSON.stringify(body)).toBe(400);
        expect(json<ErrorBody>(res).error.code).toBe('VALIDATION_ERROR');
      }
      const res = await send(owner, 'POST', '/api/customers', {});
      expect(json<ErrorBody>(res).error.details?.fields).toEqual([{ field: 'body.name', message: 'Todo cliente precisa ter nome.' }]);
    });
  });

  describe('POST /api/customers/import (RF-22, RN-20/21)', () => {
    it('upsert idempotente: importar duas vezes não duplica; a mudança atualiza e incrementa a revisão', async () => {
      const batch = [
        { sourceId: '101', name: 'Cliente fictício 101', active: true, document: '11.222.333/0001-81' },
        { sourceId: '102', name: 'Cliente fictício 102', attributes: { externalId: 'ext-102' } },
      ];
      const first = await importCsv(owner, batch, 'auvo');
      expect(first.statusCode, first.body).toBe(200);
      expect(json(first)).toEqual({ created: 2, updated: 0, total: 2 });

      const again = await importCsv(owner, batch, 'auvo');
      expect(json(again)).toEqual({ created: 0, updated: 0, total: 2 });

      const changed = await importCsv(owner, [{ sourceId: '101', name: 'Nome atualizado', active: false, document: '11.222.333/0001-81' }], 'auvo');
      expect(json(changed)).toEqual({ created: 0, updated: 1, total: 1 });

      const rows = await ctx.db.db
        .select()
        .from(customers)
        .where(and(eq(customers.organizationId, owner.organizationId), eq(customers.source, 'auvo')));
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.sourceId === '101')).toMatchObject({ name: 'Nome atualizado', active: false, revision: 2 });
      expect(rows.find((r) => r.sourceId === '102')).toMatchObject({ attributes: { externalId: 'ext-102' }, revision: 1 });
    });

    it('D9: item sem `attributes` preserva os gravados; com `attributes` (mesmo vazio), substitui', async () => {
      const saved = async (sourceId: string) => {
        const [row] = await ctx.db.db
          .select()
          .from(customers)
          .where(and(eq(customers.organizationId, owner.organizationId), eq(customers.source, 'auvo'), eq(customers.sourceId, sourceId)));
        return row;
      };
      await importCsv(owner, [
        { sourceId: 'd9-1', name: 'Preservado Fictício', attributes: { externalId: 'ext-1' } },
        { sourceId: 'd9-2', name: 'Substituído Fictício', attributes: { externalId: 'ext-2' } },
        { sourceId: 'd9-3', name: 'Limpo Fictício', attributes: { externalId: 'ext-3' } },
      ], 'auvo');

      // Igual ao gravado, sem `attributes` (o CSV com auvo_id): nada muda.
      expect(json(await importCsv(owner, [{ sourceId: 'd9-1', name: 'Preservado Fictício' }], 'auvo'))).toEqual({ created: 0, updated: 0, total: 1 });
      expect(await saved('d9-1')).toMatchObject({ attributes: { externalId: 'ext-1' }, revision: 1 });

      // Os dois tipos de item no mesmo lote, com um cliente novo.
      const mixed = await importCsv(owner, [
        { sourceId: 'd9-1', name: 'Preservado Fictício', city: 'Cidade Nova' },
        { sourceId: 'd9-2', name: 'Substituído Fictício', attributes: { outro: 'valor' } },
        { sourceId: 'd9-3', name: 'Limpo Fictício', attributes: {} },
        { sourceId: 'd9-4', name: 'Novo Fictício' },
      ], 'auvo');
      expect(json(mixed)).toEqual({ created: 1, updated: 3, total: 4 });
      expect(await saved('d9-1')).toMatchObject({ city: 'Cidade Nova', attributes: { externalId: 'ext-1' }, revision: 2 });
      expect((await saved('d9-2'))?.attributes).toEqual({ outro: 'valor' });
      expect((await saved('d9-3'))?.attributes).toEqual({});
      expect((await saved('d9-4'))?.attributes).toEqual({});
    });

    it('CNPJ igual não mescla (RN-21); o mesmo sourceId em csv e auvo são clientes distintos', async () => {
      const doc = '99.888.777/0001-66';
      expect(json(await importCsv(owner, [{ sourceId: 'u1', name: 'Unidade Norte', document: doc }, { sourceId: 'u2', name: 'Unidade Sul', document: doc }]))).toEqual({
        created: 2,
        updated: 0,
        total: 2,
      });
      expect(json(await importCsv(owner, [{ sourceId: 'u1', name: 'Unidade Norte (Auvo)', document: doc }], 'auvo'))).toEqual({ created: 1, updated: 0, total: 1 });
      const sameDoc = await ctx.db.db.select().from(customers).where(and(eq(customers.organizationId, owner.organizationId), eq(customers.document, doc)));
      expect(sameDoc).toHaveLength(3);
    });

    it('IDs repetidos no lote → 400 com a mensagem da versão Sites e details.duplicates; nada é gravado', async () => {
      const res = await importCsv(owner, [{ sourceId: 'd1', name: 'A' }, { sourceId: 'd2', name: 'B' }, { sourceId: 'd1', name: 'C' }]);
      expect(res.statusCode).toBe(400);
      expect(json<ErrorBody>(res).error).toMatchObject({
        code: 'VALIDATION_ERROR',
        message: 'A importação contém IDs repetidos. Corrija antes de salvar.',
        details: { duplicates: ['d1'], duplicateCount: 1 },
      });
      const rows = await ctx.db.db.select().from(customers).where(and(eq(customers.organizationId, owner.organizationId), eq(customers.sourceId, 'd2')));
      expect(rows).toEqual([]);
    });

    it('400 com a mensagem da versão Sites no campo: lista vazia, sem nome, sem sourceId', async () => {
      const cases: [unknown[], string, string][] = [
        [[], 'body.customers', 'Informe de 1 a 1000 clientes por importação.'],
        [[{ sourceId: '1' }], 'body.customers.0.name', 'Todo cliente precisa ter nome.'],
        [[{ name: 'Sem ID' }], 'body.customers.0.sourceId', 'A importação exige um ID por cliente.'],
      ];
      for (const [batch, field, message] of cases) {
        const res = await importCsv(owner, batch);
        expect(res.statusCode).toBe(400);
        expect(json<ErrorBody>(res).error.details?.fields).toEqual([{ field, message }]);
      }
      expect((await send(owner, 'POST', '/api/customers/import', { source: 'manual', customers: [{ sourceId: '1', name: 'X' }] })).statusCode).toBe(400);
    });

    it('1000 clientes (dois blocos de 500) numa transação; auditoria só com contagens; visão geral invalidada', async () => {
      await ctx.cache.set(CacheKeys.overview(owner.organizationId), { customers: 0 }, 60);
      const batch = Array.from({ length: 1000 }, (_, i) => ({ sourceId: `lote-${i}`, name: `Cliente em lote ${String(i).padStart(4, '0')}`, email: `lote${i}@cliente.invalid` }));
      const res = await importCsv(owner, batch);
      expect(res.statusCode, res.body).toBe(200);
      expect(json(res)).toEqual({ created: 1000, updated: 0, total: 1000 });
      expect(await ctx.cache.get(CacheKeys.overview(owner.organizationId))).toBeUndefined();

      const audits = await ctx.db.db.select().from(auditLog).where(and(eq(auditLog.action, 'customer.imported'), eq(auditLog.organizationId, owner.organizationId)));
      const last = audits.find((a) => (a.after as { total?: number } | null)?.total === 1000);
      expect(last?.after).toEqual({ source: 'csv', created: 1000, updated: 0, total: 1000 });
      expect(JSON.stringify(audits)).not.toContain('@cliente.invalid');
    });
  });

  describe('GET /api/customers (RF-20)', () => {
    it('busca por nome/documento com % e _ literais, só dígitos do documento, filtro active e paginação', async () => {
      await importCsv(owner, [
        { sourceId: 'q1', name: 'Loja 50% Fictícia', document: '12.345.678/0001-90' },
        { sourceId: 'q2', name: 'Loja 500 Fictícia', document: '98.765.432/0001-10' },
        { sourceId: 'q3', name: 'Mercado_Fictício', document: '' },
        { sourceId: 'q4', name: 'MercadoXFictício', active: false },
      ]);
      expect((await list(owner, '?q=50%25')).items.map((c) => c.name)).toEqual(['Loja 50% Fictícia']);
      expect((await list(owner, '?q=mercado_')).items.map((c) => c.name)).toEqual(['Mercado_Fictício']);
      expect((await list(owner, '?q=12345678')).items.map((c) => c.name)).toEqual(['Loja 50% Fictícia']);
      expect((await list(owner, '?q=765.432')).items.map((c) => c.name)).toEqual(['Loja 500 Fictícia']);
      expect((await list(owner, '?q=mercado&active=false')).items.map((c) => c.name)).toEqual(['MercadoXFictício']);
      expect((await list(owner, '?q=mercado&active=true')).items.map((c) => c.name)).toEqual(['Mercado_Fictício']);
    });

    it('D8: busca pelo ID de origem exato e por parte da cidade, sem diferenciar acentos; o contato fica de fora', async () => {
      await importCsv(owner, [
        { sourceId: '770045', name: 'Edifício São José Fictício', city: 'Jaboatão dos Guararapes', contact: 'Contato Reservado' },
        { sourceId: '7700451', name: 'Edifício Vizinho Fictício', city: 'Cidade_Modelo' },
      ], 'auvo');
      const names = async (q: string, b = owner) => (await list(b, `?q=${encodeURIComponent(q)}`)).items.map((c) => c.name);
      // ID inteiro: o que só começa igual não vem.
      expect(await names('770045')).toEqual(['Edifício São José Fictício']);
      expect(await names('77004')).toEqual([]);
      expect(await names('JABOATAO')).toEqual(['Edifício São José Fictício']);
      expect(await names('sao jose')).toEqual(['Edifício São José Fictício']);
      expect(await names('são josé')).toEqual(['Edifício São José Fictício']);
      expect(await names('cidade_')).toEqual(['Edifício Vizinho Fictício']);
      expect(await names('Contato Reservado')).toEqual([]);
      // Combina com o filtro de situação e não sai da organização.
      expect((await list(owner, '?q=770045&active=false')).items).toEqual([]);
      expect(await names('770045', otherOwner)).toEqual([]);
      expect(await names('jaboatao', otherOwner)).toEqual([]);
    });

    it('paginação por (nome, id) com nomes repetidos cobre todos sem repetir', async () => {
      await importCsv(owner, [
        { sourceId: 'p1', name: 'Zeta Repetido' },
        { sourceId: 'p2', name: 'Zeta Repetido' },
        { sourceId: 'p3', name: 'Zeta Repetido' },
      ]);
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page: ListBody = await list(owner, `?q=zeta%20repetido&limit=2${cursor ? `&cursor=${cursor}` : ''}`);
        seen.push(...page.items.map((c) => c.id));
        cursor = page.nextCursor;
      } while (cursor);
      expect(seen).toHaveLength(3);
      expect(new Set(seen).size).toBe(3);
      expect((await send(owner, 'GET', '/api/customers?cursor=adulterado')).statusCode).toBe(400);
      expect((await send(owner, 'GET', '/api/customers?limit=101')).statusCode).toBe(400);
    });

    it('isolamento: a outra organização não vê nem altera os clientes desta, e o mesmo sourceId lá é outro cliente', async () => {
      expect((await list(otherOwner, '?q=Cliente%20fict%C3%ADcio')).items).toEqual([]);
      const res = await importCsv(otherOwner, [{ sourceId: '101', name: 'Cliente da organização B' }], 'auvo');
      expect(json(res)).toEqual({ created: 1, updated: 0, total: 1 });
      const mine = await ctx.db.db
        .select()
        .from(customers)
        .where(and(eq(customers.organizationId, owner.organizationId), eq(customers.sourceId, '101')));
      expect(mine.map((c) => c.name)).toEqual(['Nome atualizado']);
      expect((await list(otherOwner)).items.map((c) => c.name)).toEqual(['Cliente da organização B']);
    });
  });

  it('/docs lista as rotas de clientes', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/docs/json' });
    const doc = json<{ paths: Record<string, Record<string, unknown>> }>(res);
    expect(Object.keys(doc.paths['/api/customers'] ?? {}).sort()).toEqual(['get', 'post']);
    expect(Object.keys(doc.paths['/api/customers/import'] ?? {})).toEqual(['post']);
  });
});
