import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type Session = { jar: CookieJar; csrf: string };
type ErrorBody = { error: { code: string; message: string; details?: { fields?: { field: string; message: string }[] } } };
type Item = { id: string; name: string; revision: number };
type Category = Item & { slug: string; sortOrder: number };
type Product = Item & { offers: Offer[]; categoryIds: string[] };
type Offer = { id: string; priceCents: number; revision: number; supplierName: string; active: boolean };
type List<T> = { items: T[]; nextCursor: string | null };

const PASSWORD = 'frase longa e memorável';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
const GHOST = '00000000-0000-4000-a000-0000000000ff';

describe('catálogo (integração)', () => {
  let ctx: TestContext;
  let owner: Session;
  let editor: Session;
  let reader: Session;
  let outsider: Session;
  let second: Session;
  let cftv: Category;
  let infra: Category;
  let ipSeq = 0;

  async function accept(token: string): Promise<Session> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: `10.20.0.${++ipSeq}`, headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    return { jar: storeCookies({}, res), csrf: json<{ csrfToken: string }>(res).csrfToken };
  }
  const send = (session: Session | null, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: Record<string, unknown>) =>
    ctx.app.inject({
      method,
      url: `/api/catalog${path}`,
      cookies: session?.jar ?? {},
      headers: { origin: ORIGIN, ...(session ? { 'x-csrf-token': session.csrf } : {}) },
      ...(payload ? { payload } : {}),
    });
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
  async function create<T>(session: Session, path: string, payload: Record<string, unknown>): Promise<T> {
    const res = await send(session, 'POST', path, payload);
    expect(res.statusCode, res.body).toBe(201);
    return json<T>(res);
  }
  const categoriesOf = async (session: Session) => json<List<Category>>(await send(session, 'GET', '/categories')).items;
  const newProduct = (patch: Record<string, unknown> = {}) => create<Product>(editor, '/products', { name: 'Produto', primaryCategoryId: cftv.id, categoryIds: [cftv.id], ...patch });

  beforeAll(async () => {
    ctx = await createTestContext();
    owner = await accept((await seedOwner(ctx)).token);
    editor = await member('edicao@empresa.invalid', { catalog: 'edit' });
    reader = await member('leitura@empresa.invalid', { catalog: 'view' });
    // `projects:edit` não abre as telas do catálogo (§2).
    outsider = await member('projetos@empresa.invalid', { projects: 'edit' });
    second = await accept((await seedOwner(ctx, 'dono.b@empresa.invalid')).token);
    [cftv, infra] = (await categoriesOf(owner)) as [Category, Category];
  });
  afterAll(async () => ctx.close());

  it('organização nova começa com CFTV e INFRA (RF-102)', async () => {
    expect((await categoriesOf(reader)).map((c) => [c.name, c.slug, c.sortOrder])).toEqual([['CFTV', 'cftv', 1], ['INFRA', 'infra', 2]]);
    expect((await categoriesOf(second)).map((c) => c.slug)).toEqual(['cftv', 'infra']);
  });

  it('401 sem sessão, 403 sem escopo, 403 sem CSRF, em todas as rotas', async () => {
    const supplier = await create<Item>(editor, '/suppliers', { name: 'Fornecedor das permissões' });
    const product = await newProduct({ name: 'Produto das permissões' });
    const offer = await create<Offer>(editor, `/products/${product.id}/offers`, { supplierId: supplier.id, supplierCode: 'PERM', priceCents: 1 });
    const group = await create<Item>(editor, '/markup-groups', { name: 'Markup das permissões', markupMillis: 1600 });
    const reads = ['/suppliers', '/categories', '/markup-groups', '/products', `/products/${product.id}`, `/offers/${offer.id}/price-history`];
    const writes: ['POST' | 'PATCH' | 'DELETE', string, Record<string, unknown>?][] = [
      ['POST', '/markup-groups', { name: 'X', markupMillis: 1600 }],
      ['PATCH', `/markup-groups/${group.id}`, { revision: 1, name: 'X' }],
      ['DELETE', `/markup-groups/${group.id}`],
      ['POST', '/suppliers', { name: 'X' }],
      ['DELETE', `/suppliers/${supplier.id}`],
      ['DELETE', `/products/${product.id}`],
      ['POST', '/suppliers/delete', { ids: [supplier.id] }],
      ['POST', '/products/delete', { ids: [product.id] }],
      ['POST', '/categories/delete', { ids: [infra.id] }],
      ['PATCH', `/suppliers/${supplier.id}`, { revision: 1, name: 'X' }],
      ['POST', '/categories', { name: 'X' }],
      ['PATCH', `/categories/${cftv.id}`, { revision: 1, name: 'X' }],
      ['POST', '/products', { name: 'X', primaryCategoryId: cftv.id, categoryIds: [cftv.id] }],
      ['PATCH', `/products/${product.id}`, { revision: 1, name: 'X' }],
      ['POST', `/products/${product.id}/offers`, { supplierId: supplier.id, supplierCode: 'X', priceCents: 1 }],
      ['PATCH', `/offers/${offer.id}`, { revision: 1, priceCents: 2 }],
    ];
    for (const path of reads) {
      expect((await send(null, 'GET', path)).statusCode, path).toBe(401);
      expect((await send(outsider, 'GET', path)).statusCode, path).toBe(403);
      expect((await send(reader, 'GET', path)).statusCode, path).toBe(200);
    }
    for (const [method, path, payload] of writes) {
      expect((await send(null, method, path, payload)).statusCode, path).toBe(401);
      const forbidden = await send(reader, method, path, payload);
      expect(forbidden.statusCode, path).toBe(403);
      expect(json<ErrorBody>(forbidden).error.code).toBe('FORBIDDEN');
      expect(json<ErrorBody>(await send({ jar: editor.jar, csrf: '' }, method, path, payload)).error.code, path).toBe('CSRF_INVALID');
    }
    // Categoria só se exclui pelo lote, e oferta não se exclui (RN-104).
    for (const path of [`/categories/${cftv.id}`, `/offers/${offer.id}`]) {
      expect((await send(owner, 'DELETE', path)).statusCode, path).toBe(404);
    }
  });

  it('grupos de markup: cadastro, uso no produto, exclusão e isolamento (RF-112, RN-137, RN-138)', async () => {
    const group = await create<Item & { markupMillis: number }>(editor, '/markup-groups', { name: 'Câmeras', markupMillis: 1650 });
    expect((await send(editor, 'POST', '/markup-groups', { name: 'CÂMERAS', markupMillis: 2000 })).statusCode).toBe(409);
    expect((await send(editor, 'POST', '/markup-groups', { name: 'Baixo', markupMillis: 999 })).statusCode).toBe(400);
    const product = await newProduct({ name: 'Produto com markup', markupGroupId: group.id });
    const listed = json<List<Item & { productsCount: number }>>(await send(reader, 'GET', '/markup-groups')).items.find((g) => g.id === group.id);
    expect(listed).toMatchObject({ markupMillis: 1650, productsCount: 1 });
    expect((await send(editor, 'DELETE', `/markup-groups/${group.id}`)).statusCode).toBe(422);

    // Outra organização não vê, não usa, não altera nem apaga.
    expect(json<List<Item>>(await send(second, 'GET', '/markup-groups')).items).toEqual([]);
    expect((await send(second, 'PATCH', `/markup-groups/${group.id}`, { revision: 1, name: 'X' })).statusCode).toBe(404);
    expect((await send(second, 'DELETE', `/markup-groups/${group.id}`)).statusCode).toBe(404);
    const [theirs] = await categoriesOf(second);
    expect((await send(second, 'POST', '/products', { name: 'X', primaryCategoryId: theirs!.id, categoryIds: [theirs!.id], markupGroupId: group.id })).statusCode).toBe(400);

    expect((await send(editor, 'PATCH', `/products/${product.id}`, { revision: product.revision, markupGroupId: null })).statusCode).toBe(200);
    expect((await send(editor, 'DELETE', `/markup-groups/${group.id}`)).statusCode).toBe(204);
  });

  it('400 com payload inválido', async () => {
    const base = { name: 'X', primaryCategoryId: cftv.id, categoryIds: [cftv.id] };
    const bad: ['POST' | 'PATCH', string, Record<string, unknown>][] = [
      ['POST', '/suppliers', { name: ' ' }],
      ['POST', '/suppliers', { name: 'X', document: '123' }],
      ['POST', '/suppliers', { name: 'X', document: '12.345.678/0001-90' }],
      ['POST', '/suppliers', { name: 'X', organizationId: GHOST }],
      ['PATCH', `/suppliers/${GHOST}`, { revision: 1 }],
      ['PATCH', '/suppliers/nao-uuid', { revision: 1, name: 'X' }],
      ['POST', '/categories', { name: 'X', slug: 'Com Espaço' }],
      ['POST', '/categories', { name: 'X', sortOrder: -1 }],
      ['POST', '/products', { ...base, categoryIds: [] }],
      ['POST', '/products', { ...base, categoryIds: [infra.id] }],
      ['POST', '/products', { ...base, ean: 'abc' }],
      ['POST', `/products/${GHOST}/offers`, { supplierId: GHOST, supplierCode: 'X', priceCents: 19.99 }],
      ['POST', `/products/${GHOST}/offers`, { supplierId: GHOST, supplierCode: 'X', priceCents: -1 }],
      ['PATCH', `/offers/${GHOST}`, { revision: 1, priceCents: '10' }],
    ];
    for (const [method, path, payload] of bad) expect((await send(editor, method, path, payload)).statusCode, JSON.stringify([path, payload])).toBe(400);
    for (const path of ['/products?limit=101', '/products?cursor=%25', '/products?categoryId=x', '/suppliers?active=sim']) expect((await send(editor, 'GET', path)).statusCode, path).toBe(400);
  });

  it('fornecedores: cria, busca, pagina, altera, desativa; CNPJ repetido → 409', async () => {
    const a = await create<Item>(editor, '/suppliers', { name: 'Zeta Distribuição', document: '12.345.678/0001-95' });
    expect(a).toMatchObject({ document: '12345678000195', active: true, revision: 1 });
    await create(editor, '/suppliers', { name: 'Zeta Atacado' });
    const dup = await send(editor, 'POST', '/suppliers', { name: 'Outro', document: '12345678000195' });
    expect(dup.statusCode).toBe(409);
    expect(json<ErrorBody>(dup).error.message).toBe('Já existe um fornecedor com este CNPJ.');

    const names = async (path: string) => json<List<Item>>(await send(reader, 'GET', path)).items.map((s) => s.name);
    expect(await names('/suppliers?q=distribuicao')).toEqual(['Zeta Distribuição']);
    expect(await names(`/suppliers?q=${encodeURIComponent('12.345.678/0001')}`)).toEqual(['Zeta Distribuição']);
    const page = json<List<Item>>(await send(reader, 'GET', '/suppliers?q=zeta&limit=1'));
    expect(page.items.map((s) => s.name)).toEqual(['Zeta Atacado']);
    expect(await names(`/suppliers?q=zeta&limit=1&cursor=${page.nextCursor}`)).toEqual(['Zeta Distribuição']);

    expect(json(await send(editor, 'PATCH', `/suppliers/${a.id}`, { revision: 1, active: false }))).toMatchObject({ active: false, revision: 2 });
    expect(await names('/suppliers?q=zeta&active=true')).toEqual(['Zeta Atacado']);
    const stale = await send(editor, 'PATCH', `/suppliers/${a.id}`, { revision: 1, name: 'Velho' });
    expect([stale.statusCode, json<ErrorBody>(stale).error.code]).toEqual([409, 'REVISION_CONFLICT']);
  });

  it('categorias: slug repetido → 409; reordenar muda a ordem da lista', async () => {
    const audio = await create<Category>(editor, '/categories', { name: 'Áudio' });
    expect(audio).toMatchObject({ slug: 'audio', sortOrder: 3 });
    expect((await send(editor, 'POST', '/categories', { name: 'Audio' })).statusCode).toBe(409);
    expect((await send(editor, 'PATCH', `/categories/${audio.id}`, { revision: 1, sortOrder: 0 })).statusCode).toBe(200);
    expect((await categoriesOf(reader)).map((c) => c.slug)).toEqual(['audio', 'cftv', 'infra']);
  });

  it('produtos: busca por nome, marca, modelo, EAN e código do fornecedor; filtros; unicidade', async () => {
    const supplier = await create<Item>(editor, '/suppliers', { name: 'Fornecedor da busca' });
    const camera = await newProduct({ name: 'Câmera Bullet 4MP', brand: 'Óptica', manufacturerCode: 'BL-400', ean: '7891234567895', categoryIds: [cftv.id, infra.id] });
    const rack = await newProduct({ name: 'Rack 12U', brand: 'Metal', manufacturerCode: 'RK_12', primaryCategoryId: infra.id, categoryIds: [infra.id] });
    await create(editor, `/products/${camera.id}/offers`, { supplierId: supplier.id, supplierCode: 'COD-778', priceCents: 25990 });

    const found = async (query: string) => json<List<Product>>(await send(reader, 'GET', `/products?${query}`)).items.map((p) => p.name);
    for (const q of ['camera bul', 'optica', 'bl-400', '78912345', 'cod-778']) expect(await found(`q=${encodeURIComponent(q)}`), q).toEqual(['Câmera Bullet 4MP']);
    // `_` é literal, não curinga.
    expect(await found('q=RK_1')).toEqual(['Rack 12U']);
    expect(await found('q=BL_4')).toEqual([]);
    expect(await found(`categoryId=${infra.id}`)).toEqual(['Câmera Bullet 4MP', 'Rack 12U']);
    expect(await found(`supplierId=${supplier.id}`)).toEqual(['Câmera Bullet 4MP']);

    for (const payload of [{ ean: '7891234567895' }, { brand: 'ÓPTICA', manufacturerCode: 'bl-400' }]) {
      expect((await send(editor, 'POST', '/products', { name: 'Repetido', primaryCategoryId: cftv.id, categoryIds: [cftv.id], ...payload })).statusCode, JSON.stringify(payload)).toBe(409);
    }
    // Sem o par completo não há unicidade.
    await newProduct({ name: 'Só marca 1', brand: 'Óptica' });
    await newProduct({ name: 'Só marca 2', brand: 'Óptica' });

    const updated = json<Product>(await send(editor, 'PATCH', `/products/${rack.id}`, { revision: 1, active: false, categoryIds: [cftv.id, infra.id] }));
    expect(updated).toMatchObject({ active: false, revision: 2 });
    expect([...updated.categoryIds].sort()).toEqual([cftv.id, infra.id].sort());
    expect(await found(`categoryId=${infra.id}&active=true`)).toEqual(['Câmera Bullet 4MP']);
  });

  it('consulta um produto com as ofertas e as categorias; id inexistente → 404, inválido → 400', async () => {
    const supplier = await create<Item>(editor, '/suppliers', { name: 'Fornecedor da consulta' });
    const product = await newProduct({ name: 'Produto da consulta', categoryIds: [cftv.id, infra.id] });
    await create(editor, `/products/${product.id}/offers`, { supplierId: supplier.id, supplierCode: 'CONS', priceCents: 1999, active: false });
    const res = await send(reader, 'GET', `/products/${product.id}`);
    expect([res.statusCode, json<Product>(res)]).toMatchObject([200, { name: 'Produto da consulta', categoryIds: [cftv.id, infra.id], offers: [{ priceCents: 1999, active: false }] }]);
    expect((await send(reader, 'GET', `/products/${GHOST}`)).statusCode).toBe(404);
    expect((await send(reader, 'GET', '/products/abc')).statusCode).toBe(400);
  });

  it('nome no tamanho máximo e todo acentuado ainda pagina', async () => {
    const [a, b] = [`${'ã'.repeat(249)}1`, `${'ã'.repeat(249)}2`];
    await newProduct({ name: a });
    await newProduct({ name: b });
    const q = encodeURIComponent('ã'.repeat(20));
    const page = json<List<Product>>(await send(reader, 'GET', `/products?q=${q}&limit=1`));
    const next = await send(reader, 'GET', `/products?q=${q}&limit=1&cursor=${page.nextCursor}`);
    expect(next.statusCode).toBe(200);
    expect([...page.items, ...json<List<Product>>(next).items].map((p) => p.name)).toEqual([a, b]);
  });

  it('ofertas: vários fornecedores, unicidade e histórico paginado, na mesma transação da auditoria (RN-101, RN-102, RN-106)', async () => {
    const [s1, s2] = [await create<Item>(editor, '/suppliers', { name: 'Alfa Ofertas' }), await create<Item>(editor, '/suppliers', { name: 'Beta Ofertas' })];
    const [p1, p2] = [await newProduct({ name: 'Oferta 1' }), await newProduct({ name: 'Oferta 2' })];
    await create(editor, `/products/${p1.id}/offers`, { supplierId: s2.id, supplierCode: 'A1', priceCents: 12000 });
    const offer = await create<Offer>(editor, `/products/${p1.id}/offers`, { supplierId: s1.id, supplierCode: 'A1', priceCents: 100_000_000 });

    const sameCode = await send(editor, 'POST', `/products/${p2.id}/offers`, { supplierId: s1.id, supplierCode: 'A1', priceCents: 1 });
    expect([sameCode.statusCode, json<ErrorBody>(sameCode).error.message]).toEqual([409, 'Este fornecedor já tem uma oferta com este código.']);
    expect((await send(editor, 'POST', `/products/${p1.id}/offers`, { supplierId: s1.id, supplierCode: 'A2', priceCents: 1 })).statusCode).toBe(409);

    ctx.clock.advance(1000);
    expect(json(await send(editor, 'PATCH', `/offers/${offer.id}`, { revision: 1, priceCents: 1999 }))).toMatchObject({ priceCents: 1999, revision: 2 });
    ctx.clock.advance(1000);
    expect((await send(editor, 'PATCH', `/offers/${offer.id}`, { revision: 2, priceCents: 0, active: false })).statusCode).toBe(200);
    expect((await send(editor, 'PATCH', `/offers/${offer.id}`, { revision: 2, priceCents: 5 })).statusCode).toBe(409);

    type Change = { oldPriceCents: number | null; newPriceCents: number; source: string; changedByName: string };
    const url = `/offers/${offer.id}/price-history`;
    const page = json<List<Change>>(await send(reader, 'GET', `${url}?limit=2`));
    expect(page.items.map((h) => [h.oldPriceCents, h.newPriceCents])).toEqual([[1999, 0], [100_000_000, 1999]]);
    expect(page.items[0]).toMatchObject({ source: 'manual', changedByName: 'Pessoa edicao' });
    const rest = json<List<Change>>(await send(reader, 'GET', `${url}?limit=2&cursor=${page.nextCursor}`));
    expect([rest.items.map((h) => [h.oldPriceCents, h.newPriceCents]), rest.nextCursor]).toEqual([[[null, 100_000_000]], null]);

    const listed = json<List<Product>>(await send(reader, 'GET', '/products?q=Oferta%201')).items[0];
    expect(listed?.offers.map((o) => [o.supplierName, o.priceCents, o.active])).toEqual([['Alfa Ofertas', 0, false], ['Beta Ofertas', 12000, true]]);

    const { rows } = await ctx.db.client.query<{ action: string }>(`select action from audit_log where entity_id = $1`, [offer.id]);
    expect(rows.map((r) => r.action).sort()).toEqual(['offer.created', 'offer.price_changed', 'offer.price_changed', 'offer.updated']);
  });

  it('exclusão em lote: leva os custos, deixa quem está em uso, ignora o que não existe e não alcança outra organização (RN-104, RN-166)', async () => {
    const bulk = (session: Session, path: string, ids: string[]) => send(session, 'POST', `/${path}/delete`, { ids });
    const project = (method: 'POST' | 'PUT', path: string, payload: Record<string, unknown>) =>
      ctx.app.inject({ method, url: `/api/projects${path}`, cookies: owner.jar, headers: { origin: ORIGIN, 'x-csrf-token': owner.csrf }, payload });
    const [main, side, empty] = [await create<Category>(editor, '/categories', { name: 'Lote principal' }), await create<Category>(editor, '/categories', { name: 'Lote secundária' }), await create<Category>(editor, '/categories', { name: 'Lote vazia' })];
    const [used, free] = [await create<Item>(editor, '/suppliers', { name: 'Lote usado' }), await create<Item>(editor, '/suppliers', { name: 'Lote livre' })];
    const products: Product[] = [];
    for (const [n, supplier] of [used, free].entries()) {
      const product = await newProduct({ name: `Lote ${n}`, primaryCategoryId: main.id, categoryIds: [main.id, side.id] });
      await create(editor, `/products/${product.id}/offers`, { supplierId: supplier.id, supplierCode: `LOTE-${n}`, priceCents: 100 });
      products.push(product);
    }
    const [inProject, loose] = products as [Product, Product];
    const offer = json<Product>(await send(owner, 'GET', `/products/${inProject.id}`)).offers[0]!;
    const customer = { customer: { name: 'Cliente Fictício' } };
    const created = await project('POST', '', { name: 'Projeto do lote', ...customer });
    expect(created.statusCode, created.body).toBe(201);
    const { id, revision } = json<{ id: string; revision: number }>(created);
    const saved = await project('PUT', `/${id}`, { revision, name: 'Projeto do lote', ...customer, items: [{ productId: inProject.id, supplierOfferId: offer.id, quantity: 1, unitPriceCents: 100, includedGold: true, includedPremium: true }] });
    expect(saved.statusCode, saved.body).toBe(200);

    for (const [path, ids] of [['products', [loose.id]], ['suppliers', [free.id]], ['categories', [empty.id]]] as const) {
      expect(json(await bulk(second, path, [...ids])), path).toEqual({ deleted: 0, kept: [] });
    }
    for (const ids of [[], ['lixo'], Array.from({ length: 101 }, () => GHOST)]) expect((await bulk(editor, 'products', ids)).statusCode).toBe(400);

    expect(json(await bulk(editor, 'categories', [side.id, empty.id, GHOST]))).toEqual({ deleted: 1, kept: [{ id: side.id, name: side.name, reason: 'has_products' }] });
    expect(json(await bulk(editor, 'products', [inProject.id, loose.id, loose.id, GHOST]))).toEqual({ deleted: 1, kept: [{ id: inProject.id, name: 'Lote 0', reason: 'in_project' }] });
    expect(json(await bulk(editor, 'suppliers', [used.id, free.id]))).toEqual({ deleted: 1, kept: [{ id: used.id, name: used.name, reason: 'in_project' }] });
    expect(json<{ kept: { reason: string }[] }>(await bulk(editor, 'categories', [main.id])).kept).toMatchObject([{ reason: 'in_project' }]);
    expect((await send(editor, 'GET', `/products/${loose.id}`)).statusCode).toBe(404);

    const { rows } = await ctx.db.client.query<{ action: string }>('select action from audit_log where entity_id = any($1::text[]) and action like $2', [[loose.id, free.id, empty.id, inProject.id, used.id, side.id], '%.deleted']);
    expect(rows.map((r) => r.action).sort()).toEqual(['category.deleted', 'product.deleted', 'supplier.deleted']);
  });

  it('isolamento: a organização B não lê nem altera nada da A, nem associa categoria ou fornecedor dela', async () => {
    const supplier = await create<Item>(editor, '/suppliers', { name: 'Só da A', document: '99.999.999/0001-91' });
    const product = await newProduct({ name: 'Produto só da A', ean: '55555555' });
    const offer = await create<Offer>(editor, `/products/${product.id}/offers`, { supplierId: supplier.id, supplierCode: 'ISO', priceCents: 500 });

    expect(json<List<Item>>(await send(second, 'GET', '/suppliers')).items).toEqual([]);
    expect(json<List<Item>>(await send(second, 'GET', '/products')).items).toEqual([]);
    expect(json<List<Item>>(await send(second, 'GET', `/products?supplierId=${supplier.id}`)).items).toEqual([]);
    const attempts: ['GET' | 'POST' | 'PATCH', string, Record<string, unknown>?][] = [
      ['PATCH', `/suppliers/${supplier.id}`, { revision: 1, name: 'Invadido' }],
      ['PATCH', `/categories/${cftv.id}`, { revision: 1, name: 'Invadida' }],
      ['PATCH', `/products/${product.id}`, { revision: 1, name: 'Invadido' }],
      ['PATCH', `/offers/${offer.id}`, { revision: 1, priceCents: 1 }],
      ['GET', `/products/${product.id}`],
      ['GET', `/offers/${offer.id}/price-history`],
      ['POST', `/products/${product.id}/offers`, { supplierId: supplier.id, supplierCode: 'X', priceCents: 1 }],
    ];
    for (const [method, path, payload] of attempts) expect((await send(second, method, path, payload)).statusCode, path).toBe(404);

    // Mesmo CNPJ e mesmo EAN valem na B.
    await create(second, '/suppliers', { name: 'Da B', document: '99999999000191' });
    const [own] = (await categoriesOf(second)) as [Category];
    const mine = await create<Product>(second, '/products', { name: 'Da B', ean: '55555555', primaryCategoryId: own.id, categoryIds: [own.id] });
    // RN-109: id do corpo, inexistente ou de outra organização, tem a mesma resposta, com o campo.
    const foreign: ['POST' | 'PATCH', string, Record<string, unknown>, string, string][] = [
      ['POST', '/products', { name: 'X', primaryCategoryId: cftv.id, categoryIds: [cftv.id] }, 'categoryIds', 'Categoria não encontrada.'],
      ['POST', '/products', { name: 'X', primaryCategoryId: GHOST, categoryIds: [GHOST] }, 'categoryIds', 'Categoria não encontrada.'],
      ['PATCH', `/products/${mine.id}`, { revision: 1, categoryIds: [own.id, cftv.id] }, 'categoryIds', 'Categoria não encontrada.'],
      ['POST', `/products/${mine.id}/offers`, { supplierId: supplier.id, supplierCode: 'X', priceCents: 1 }, 'supplierId', 'Fornecedor não encontrado.'],
      ['POST', `/products/${mine.id}/offers`, { supplierId: GHOST, supplierCode: 'X', priceCents: 1 }, 'supplierId', 'Fornecedor não encontrado.'],
    ];
    for (const [method, path, payload, field, message] of foreign) {
      const res = await send(second, method, path, payload);
      expect([res.statusCode, json<ErrorBody>(res).error], path).toMatchObject([400, { code: 'VALIDATION_ERROR', details: { fields: [{ field: `body.${field}`, message }] } }]);
    }
    expect(json<List<Product>>(await send(reader, 'GET', '/products?q=55555555')).items).toMatchObject([{ name: 'Produto só da A', revision: 1, offers: [{ priceCents: 500 }] }]);
  });
});
