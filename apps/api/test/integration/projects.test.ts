import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type Session = { jar: CookieJar; csrf: string };
type ErrorBody = { error: { code: string; message: string; details?: { fields?: { field: string }[] } } };
type Row = { id: string; revision: number };
type Item = { productId: string; productName: string; supplierOfferId: string; supplierName: string; quantity: number; catalogUnitPriceCents: number; unitPriceCents: number; priceOverridden: boolean; totalGoldCents: number; totalPremiumCents: number };
type Project = Row & { number: string; name: string; status: string; archivedAt: string | null; subtotalGoldCents: number; subtotalPremiumCents: number; groups: { categoryName: string; items: Item[] }[] };
type List<T> = { items: T[]; nextCursor: string | null };

const PASSWORD = 'frase longa e memorável';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
const GHOST = '00000000-0000-4000-a000-0000000000ff';
const customer = { name: 'Condomínio Fictício' };

describe('projetos (integração)', () => {
  let ctx: TestContext;
  let owner: Session;
  let editor: Session;
  let reader: Session;
  let outsider: Session;
  let second: Session;
  let ipSeq = 0;
  /** Catálogo: câmera (CFTV) com duas ofertas e cabo (INFRA) com uma. */
  let camera: Row;
  let cable: Row;
  let cameraA: Row;
  let cameraB: Row;
  let cableA: Row;

  async function accept(token: string): Promise<Session> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: `10.30.0.${++ipSeq}`, headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    return { jar: storeCookies({}, res), csrf: json<{ csrfToken: string }>(res).csrfToken };
  }
  const call = (session: Session | null, method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: Record<string, unknown>) =>
    ctx.app.inject({ method, url, cookies: session?.jar ?? {}, headers: { origin: ORIGIN, ...(session ? { 'x-csrf-token': session.csrf } : {}) }, ...(payload ? { payload } : {}) });
  const send = (session: Session | null, method: 'GET' | 'POST' | 'PUT' | 'DELETE', path: string, payload?: Record<string, unknown>) => call(session, method, `/api/projects${path}`, payload);
  async function ok<T>(res: ReturnType<typeof call>, status = 200): Promise<T> {
    const done = await res;
    expect(done.statusCode, done.body).toBe(status);
    return json<T>(done);
  }
  async function member(email: string, permissions: Record<string, string>) {
    const res = await ok<{ invitation: { url: string } }>(call(owner, 'POST', '/api/admin/users/invitations', { name: 'Pessoa', email, permissions: { ...none, ...permissions } }), 201);
    return accept(res.invitation.url.split('#token=')[1] ?? '');
  }
  const catalog = <T = Row>(session: Session, path: string, payload: Record<string, unknown>) => ok<T>(call(session, 'POST', `/api/catalog${path}`, payload), 201);
  const patchCatalog = (path: string, payload: Record<string, unknown>) => ok<Row>(call(owner, 'PATCH', `/api/catalog${path}`, payload));
  const create = (patch: Record<string, unknown> = {}, session = editor) => ok<Project>(send(session, 'POST', '', { name: 'Projeto fictício', customer, ...patch }), 201);
  const put = (p: Row, items: Record<string, unknown>[], patch: Record<string, unknown> = {}) => send(editor, 'PUT', `/${p.id}`, { revision: p.revision, name: 'Projeto fictício', customer, items, ...patch });
  const line = (product: Row, patch: Record<string, unknown> = {}) => ({ productId: product.id, quantity: 1, includedGold: true, includedPremium: false, ...patch });
  const itemsOf = (p: Project) => p.groups.flatMap((g) => g.items);
  const errorOf = async (res: ReturnType<typeof call>) => {
    const done = await res;
    return [done.statusCode, json<ErrorBody>(done).error.code, ...(json<ErrorBody>(done).error.details?.fields ?? []).map((f) => f.field)];
  };
  const auditOf = async (id: string) =>
    (await ctx.db.client.query<{ action: string; before: Record<string, unknown>; after: Record<string, unknown> }>(`select action, before, after from audit_log where entity_id = $1 order by created_at, id`, [id])).rows;

  beforeAll(async () => {
    ctx = await createTestContext();
    owner = await accept((await seedOwner(ctx)).token);
    editor = await member('edicao@empresa.invalid', { projects: 'edit' });
    reader = await member('leitura@empresa.invalid', { projects: 'view' });
    outsider = await member('catalogo@empresa.invalid', { catalog: 'edit' });
    second = await accept((await seedOwner(ctx, 'dono.b@empresa.invalid')).token);

    const [cftv, infra] = (await ok<List<Row>>(call(owner, 'GET', '/api/catalog/categories'))).items as [Row, Row];
    const [alfa, beta] = [await catalog(owner, '/suppliers', { name: 'Alfa' }), await catalog(owner, '/suppliers', { name: 'Beta' })];
    camera = await catalog(owner, '/products', { name: 'Câmera Óptica', manufacturerCode: 'CAM-1', primaryCategoryId: cftv.id, categoryIds: [cftv.id] });
    cable = await catalog(owner, '/products', { name: 'Cabo', primaryCategoryId: infra.id, categoryIds: [infra.id, cftv.id] });
    cameraA = await catalog(owner, `/products/${camera.id}/offers`, { supplierId: alfa.id, supplierCode: 'A-1', priceCents: 10_000 });
    cameraB = await catalog(owner, `/products/${camera.id}/offers`, { supplierId: beta.id, supplierCode: 'B-1', priceCents: 9_000 });
    cableA = await catalog(owner, `/products/${cable.id}/offers`, { supplierId: alfa.id, supplierCode: 'A-2', priceCents: 199 });
  });
  afterAll(async () => ctx.close());

  it('401 sem sessão, 403 sem escopo, 403 sem CSRF', async () => {
    const p = await create();
    const reads = ['', `/${p.id}`];
    const body = { revision: 1 };
    const writes: ['GET' | 'POST' | 'PUT' | 'DELETE', string, Record<string, unknown>?][] = [
      ['POST', '', { name: 'X', customer }],
      ['PUT', `/${p.id}`, { ...body, name: 'X', customer, items: [] }],
      ['POST', `/${p.id}/refresh-prices`, body],
      ['POST', `/${p.id}/finalize`, body],
      ['POST', `/${p.id}/reopen`, { ...body, reason: 'Motivo com tamanho' }],
      ['POST', `/${p.id}/archive`, body],
      ['DELETE', `/${p.id}`],
      ['GET', '/product-search'],
    ];
    for (const path of reads) {
      expect((await send(null, 'GET', path)).statusCode).toBe(401);
      expect((await send(outsider, 'GET', path)).statusCode).toBe(403);
      expect((await send(reader, 'GET', path)).statusCode).toBe(200);
    }
    for (const [method, path, payload] of writes) {
      expect((await send(null, method, path, payload)).statusCode, path).toBe(401);
      expect(await errorOf(send(reader, method, path, payload)), path).toEqual([403, 'FORBIDDEN']);
      expect((await send(outsider, method, path, payload)).statusCode, path).toBe(403);
      if (method !== 'GET') expect(await errorOf(send({ jar: editor.jar, csrf: '' }, method, path, payload)), path).toEqual([403, 'CSRF_INVALID']);
    }
  });

  it('400 com entrada inválida', async () => {
    const p = await create();
    expect(await errorOf(send(editor, 'POST', '', { name: 'X', customer: { name: ' ' } }))).toEqual([400, 'VALIDATION_ERROR', 'body.customer.name']);
    expect(await errorOf(send(editor, 'POST', '', { name: 'X', customer: { ...customer, email: 'sem-arroba' } }))).toEqual([400, 'VALIDATION_ERROR', 'body.customer.email']);
    expect(await errorOf(send(editor, 'POST', '', { name: 'X', customer: { ...customer, apartmentsCount: 100_001 } }))).toEqual([400, 'VALIDATION_ERROR', 'body.customer.apartmentsCount']);
    expect(await errorOf(send(editor, 'POST', '', { name: 'X', customer: { ...customer, customerId: GHOST } }))).toEqual([400, 'VALIDATION_ERROR', 'body.customer.customerId']);
    for (const quantity of [0, -1, 1.5, 100_001, null]) expect(await errorOf(put(p, [line(camera, { quantity })])), String(quantity)).toEqual([400, 'VALIDATION_ERROR', 'body.items.0.quantity']);
    expect(await errorOf(put(p, [line(camera, { includedGold: false })]))).toEqual([400, 'VALIDATION_ERROR', 'body.items.0.includedGold']);
    expect(await errorOf(put(p, [line(cable), line(camera), line(camera)]))).toEqual([400, 'VALIDATION_ERROR', 'body.items.2.productId']);
    expect((await put(p, [line(camera, { totalGoldCents: 1 })])).statusCode).toBe(400);
    expect(await errorOf(put(p, [line(camera, { quantity: 100_000, unitPriceCents: 999_999_999_999 })]))).toEqual([400, 'VALIDATION_ERROR', 'body.items']);
    expect((await put(p, Array.from({ length: 501 }, () => line(camera)))).statusCode).toBe(400);
    for (const path of ['?archived=sim', '?status=x', '?cursor=%25', '/product-search?cursor=%25', '/nao-uuid']) expect((await send(editor, 'GET', path)).statusCode, path).toBe(400);
  });

  it('numeração por organização e ano, sem reutilizar número apagado (RN-120)', async () => {
    const [a, b] = [await create({}, second), await create({}, second)];
    expect([a.number, b.number]).toEqual(['2026-001', '2026-002']);
    expect((await send(second, 'DELETE', `/${b.id}`)).statusCode).toBe(204);
    const many = await Promise.all(Array.from({ length: 20 }, () => create({}, second)));
    expect(many.map((p) => p.number).sort()).toEqual(Array.from({ length: 20 }, (_, i) => `2026-${String(i + 3).padStart(3, '0')}`));
  });

  it('grava dados e itens juntos, agrupa pela categoria principal e calcula os totais (RF-122, RF-127, RN-128)', async () => {
    const p = await create({ customer: { ...customer, address: 'Rua Fictícia, 1', email: 'sindico@empresa.invalid', apartmentsCount: 40 } });
    expect(p).toMatchObject({ status: 'draft', revision: 1, groups: [], subtotalGoldCents: 0 });
    const saved = await ok<Project>(put(p, [line(cable, { quantity: 100, includedPremium: true }), line(camera, { quantity: 3 })], { name: 'Projeto Renomeado' }));
    expect(saved).toMatchObject({ name: 'Projeto Renomeado', revision: 2, subtotalGoldCents: 19_900 + 27_000, subtotalPremiumCents: 19_900 });
    expect(saved.groups.map((g) => [g.categoryName, g.items.map((i) => [i.productName, i.supplierName, i.unitPriceCents, i.totalGoldCents, i.totalPremiumCents])])).toEqual([
      ['CFTV', [['Câmera Óptica', 'Beta', 9_000, 27_000, 0]]],
      ['INFRA', [['Cabo', 'Alfa', 199, 19_900, 19_900]]],
    ]);
    expect(await ok(send(reader, 'GET', `/${p.id}`))).toEqual(saved);

    // Sem mudança real, nada é gravado.
    const same = await ok<Project>(put(saved, [line(cable, { quantity: 100, includedPremium: true }), line(camera, { quantity: 3 })], { name: 'Projeto Renomeado' }));
    expect(same.revision).toBe(2);
    const trail = await auditOf(p.id);
    expect(trail.map((e) => e.action)).toEqual(['project.created', 'project.updated']);
    expect(trail[1]?.after).toMatchObject({ number: p.number, itemsAdded: 2, changedFields: ['customerAddress', 'customerEmail'] });
    // Contato e endereço não vão para a trilha.
    expect(JSON.stringify(trail)).not.toMatch(/sindico@|Rua Fictícia/);

    const emptied = await ok<Project>(put(saved, []));
    expect([emptied.groups, emptied.subtotalGoldCents]).toEqual([[], 0]);
    expect(await errorOf(put(saved, []))).toEqual([409, 'REVISION_CONFLICT']);
  });

  it('o item entra com o markup do produto, e a pessoa pode digitar outro (RN-134, RN-135, RN-138)', async () => {
    const group = await catalog(owner, '/markup-groups', { name: 'Câmeras', markupMillis: 1600 });
    camera = await patchCatalog(`/products/${camera.id}`, { revision: camera.revision, markupGroupId: group.id });
    const found = await ok<List<{ productId: string; markupMillis: number; markupGroupName: string | null }>>(send(editor, 'GET', `/product-search?productIds=${camera.id},${cable.id}`));
    expect(found.items.map((i) => [i.productId, i.markupMillis, i.markupGroupName])).toEqual([[camera.id, 1600, 'Câmeras'], [cable.id, 1000, null]]);

    let p = await ok<Project>(put(await create(), [line(camera), line(cable, { quantity: 10, markupMillis: 1500 })]));
    // 1,99 × 1,5 = 2,985 → 2,99.
    expect(itemsOf(p)).toMatchObject([
      { unitCostCents: 9_000, markupMillis: 1600, markupGroupName: 'Câmeras', catalogUnitPriceCents: 14_400, unitPriceCents: 14_400, priceOverridden: false },
      { unitCostCents: 199, markupMillis: 1500, markupGroupName: null, unitPriceCents: 299, totalGoldCents: 2_990 },
    ]);
    // Mudar o grupo não mexe no projeto; digitar outro markup, sim.
    await patchCatalog(`/markup-groups/${group.id}`, { revision: 1, markupMillis: 3000 });
    p = await ok<Project>(put(p, [line(camera), line(cable, { quantity: 10, markupMillis: 2000 })]));
    expect(itemsOf(p).map((i) => i.unitPriceCents)).toEqual([14_400, 398]);
    expect(await errorOf(put(p, [line(camera, { markupMillis: 999 })]))).toEqual([400, 'VALIDATION_ERROR', 'body.items.0.markupMillis']);
    camera = await patchCatalog(`/products/${camera.id}`, { revision: camera.revision, markupGroupId: null });
  });

  it('reajuste e desativação no catálogo não alteram o projeto; o refresh é explícito e respeita o preço editado (RN-107, RN-125 a RN-127)', async () => {
    let p = await ok<Project>(put(await create(), [line(camera, { supplierOfferId: cameraA.id, unitPriceCents: 9_500 }), line(cable)]));
    expect(itemsOf(p)).toMatchObject([{ catalogUnitPriceCents: 10_000, unitPriceCents: 9_500, priceOverridden: true }, { unitPriceCents: 199, priceOverridden: false }]);

    cameraA = await patchCatalog(`/offers/${cameraA.id}`, { revision: cameraA.revision, priceCents: 12_000 });
    cableA = await patchCatalog(`/offers/${cableA.id}`, { revision: cableA.revision, priceCents: 250 });
    camera = await patchCatalog(`/products/${camera.id}`, { revision: camera.revision, name: 'Câmera Rebatizada' });
    expect(await ok(send(editor, 'GET', `/${p.id}`))).toEqual(p);
    // Salvar de novo também não traz o reajuste.
    p = await ok<Project>(put(p, [line(camera, { supplierOfferId: cameraA.id, unitPriceCents: 9_500, quantity: 2 }), line(cable)]));
    expect(itemsOf(p)).toMatchObject([{ productName: 'Câmera Óptica', catalogUnitPriceCents: 10_000, unitPriceCents: 9_500 }, { catalogUnitPriceCents: 199 }]);

    const refreshed = await ok<{ project: Project; changed: unknown[]; unavailable: unknown[] }>(send(editor, 'POST', `/${p.id}/refresh-prices`, { revision: p.revision }));
    expect(itemsOf(refreshed.project)).toMatchObject([{ productName: 'Câmera Óptica', catalogUnitPriceCents: 12_000, unitPriceCents: 9_500 }, { catalogUnitPriceCents: 250, unitPriceCents: 250 }]);
    expect([refreshed.changed.length, refreshed.unavailable]).toEqual([2, []]);
    p = refreshed.project;

    // Oferta desativada: o item continua, o refresh avisa, e uma inclusão nova é recusada.
    cableA = await patchCatalog(`/offers/${cableA.id}`, { revision: cableA.revision, active: false });
    p = await ok<Project>(put(p, [line(camera, { supplierOfferId: cameraA.id, unitPriceCents: 9_500 }), line(cable, { supplierOfferId: cableA.id, quantity: 5 })]));
    const again = await ok<{ project: Project; changed: unknown[]; unavailable: unknown[] }>(send(editor, 'POST', `/${p.id}/refresh-prices`, { revision: p.revision }));
    expect(again).toMatchObject({ project: { revision: p.revision }, changed: [], unavailable: [{ productId: cable.id, productName: 'Cabo', supplierName: 'Alfa' }] });
    expect(await errorOf(put(await create(), [line(cable)]))).toEqual([400, 'VALIDATION_ERROR', 'body.items.0.productId']);
    cableA = await patchCatalog(`/offers/${cableA.id}`, { revision: cableA.revision, active: true, priceCents: 199 });

    // Trocar o fornecedor é nova inclusão: cópia nova.
    p = await ok<Project>(put(p, [line(camera, { supplierOfferId: cameraB.id })]));
    expect(itemsOf(p)).toMatchObject([{ productName: 'Câmera Rebatizada', supplierName: 'Beta', catalogUnitPriceCents: 9_000, priceOverridden: false }]);

    const trail = (await auditOf(p.id)).map((e) => e.action);
    expect(trail.filter((a) => a === 'project.item_price_overridden')).toHaveLength(1);
    expect(trail.filter((a) => a === 'project.prices_refreshed')).toHaveLength(1);
    camera = await patchCatalog(`/products/${camera.id}`, { revision: camera.revision, name: 'Câmera Óptica' });
  });

  it('oferta de outro produto, inexistente ou de produto inativo → 400 no campo do item', async () => {
    const p = await create();
    expect(await errorOf(put(p, [line(camera, { supplierOfferId: cableA.id })]))).toEqual([400, 'VALIDATION_ERROR', 'body.items.0.supplierOfferId']);
    expect(await errorOf(put(p, [line(cable), line({ id: GHOST, revision: 1 })]))).toEqual([400, 'VALIDATION_ERROR', 'body.items.1.productId']);
    cable = await patchCatalog(`/products/${cable.id}`, { revision: cable.revision, active: false });
    expect(await errorOf(put(p, [line(cable, { supplierOfferId: cableA.id })]))).toEqual([400, 'VALIDATION_ERROR', 'body.items.0.productId']);
    cable = await patchCatalog(`/products/${cable.id}`, { revision: cable.revision, active: true });
  });

  it('finalizar, reabrir com justificativa, arquivar e apagar (RN-129, RN-130)', async () => {
    let p = await ok<Project>(put(await create({ name: 'Ciclo' }), [line(camera)]));
    const act = (action: string, body: Record<string, unknown> = {}) => send(editor, 'POST', `/${p.id}/${action}`, { revision: p.revision, ...body });
    const reason = 'Cliente pediu mudança';

    expect(await errorOf(act('archive'))).toEqual([422, 'UNPROCESSABLE']);
    expect(await errorOf(act('reopen', { reason }))).toEqual([422, 'UNPROCESSABLE']);
    p = await ok<Project>(act('finalize'));
    expect(p.status).toBe('finalized');
    for (const res of [put(p, []), act('refresh-prices'), act('finalize'), send(editor, 'DELETE', `/${p.id}`)]) expect(await errorOf(res)).toEqual([422, 'UNPROCESSABLE']);

    p = await ok<Project>(act('archive'));
    expect(p.archivedAt).not.toBeNull();
    expect(await errorOf(act('archive'))).toEqual([422, 'UNPROCESSABLE']);
    const ids = async (query: string) => (await ok<List<Row>>(send(reader, 'GET', `?limit=100${query}`))).items.map((i) => i.id);
    expect([(await ids('')).includes(p.id), await ids('&archived=true')]).toEqual([false, [p.id]]);

    expect(await errorOf(act('reopen'))).toEqual([400, 'VALIDATION_ERROR', 'body.reason']);
    expect(await errorOf(act('reopen', { reason: '  curto  ' }))).toEqual([400, 'VALIDATION_ERROR', 'body.reason']);
    expect(await errorOf(act('reopen', { reason, revision: 1 }))).toEqual([409, 'REVISION_CONFLICT']);
    p = await ok<Project>(act('reopen', { reason }));
    expect(p).toMatchObject({ status: 'draft', archivedAt: null });

    expect((await send(editor, 'DELETE', `/${p.id}`)).statusCode).toBe(204);
    expect(await errorOf(send(editor, 'GET', `/${p.id}`))).toEqual([404, 'NOT_FOUND']);
    expect((await ctx.db.client.query(`select 1 from project_items where project_id = $1`, [p.id])).rows).toEqual([]);
    const trail = await auditOf(p.id);
    expect(trail.map((e) => e.action)).toEqual(['project.created', 'project.updated', 'project.finalized', 'project.archived', 'project.reopened', 'project.deleted']);
    expect(trail[4]?.after).toMatchObject({ status: 'draft', reason });
  });

  it('lista: do atualizado por último, com busca por nome, cliente e número, filtro e cursor (RF-120)', async () => {
    ctx.clock.advance(1000);
    const a = await create({ name: 'Lista Ação', customer: { name: 'Residencial Zênite' } });
    ctx.clock.advance(1000);
    const b = await create({ name: 'Lista Outra' });
    ctx.clock.advance(1000);
    await ok(put(a, [line(camera, { quantity: 2 })], { name: 'Lista Ação', customer: { name: 'Residencial Zênite' } }));
    const names = async (query: string) => (await ok<List<Project>>(send(reader, 'GET', `?${query}`))).items.map((p) => p.name);
    expect(await names('q=lista')).toEqual(['Lista Ação', 'Lista Outra']);
    expect(await names('q=acao')).toEqual(['Lista Ação']);
    expect(await names('q=zenite')).toEqual(['Lista Ação']);
    expect(await names(`q=${b.number}`)).toEqual(['Lista Outra']);
    expect(await names('q=lista&status=finalized')).toEqual([]);
    const page = await ok<List<Project & { customerName: string }>>(send(reader, 'GET', '?q=lista&limit=1'));
    expect(page.items).toMatchObject([{ customerName: 'Residencial Zênite', subtotalGoldCents: 18_000, subtotalPremiumCents: 0 }]);
    expect(await names(`q=lista&limit=1&cursor=${page.nextCursor}`)).toEqual(['Lista Outra']);
  });

  it('busca de produtos: só o que está ativo, por categoria principal, com a oferta mais barata (RF-123)', async () => {
    type Found = { productId: string; name: string; categoryName: string; cheapestOfferId: string; offers: { offerId: string }[] };
    const search = (query = '') => ok<List<Found>>(send(editor, 'GET', `/product-search?${query}`));
    const all = await search();
    expect(all.items.map((p) => [p.categoryName, p.name, p.cheapestOfferId, p.offers.map((o) => o.offerId)])).toEqual([
      ['CFTV', 'Câmera Óptica', cameraB.id, [cameraB.id, cameraA.id]],
      ['INFRA', 'Cabo', cableA.id, [cableA.id]],
    ]);
    const first = await search('limit=1');
    expect((await search(`limit=1&cursor=${first.nextCursor}`)).items.map((p) => p.name)).toEqual(['Cabo']);
    for (const q of ['optica', 'cam-1', 'B-1']) expect((await search(`q=${q}`)).items.map((p) => p.name), q).toEqual(['Câmera Óptica']);

    // Só os produtos pedidos: as ofertas de hoje dos itens de um projeto.
    const cable = all.items[1]!.productId;
    expect((await search(`productIds=${cable}`)).items.map((p) => p.name)).toEqual(['Cabo']);
    expect((await search(`productIds=${cable},${all.items[0]!.productId}`)).items).toHaveLength(2);
    expect((await ok<List<Found>>(send(second, 'GET', `/product-search?productIds=${cable}`))).items).toEqual([]);
    for (const ids of ['x', `${cable},`, Array(101).fill(cable).join(',')]) expect((await send(editor, 'GET', `/product-search?productIds=${ids}`)).statusCode, ids.slice(0, 40)).toBe(400);

    cameraB = await patchCatalog(`/offers/${cameraB.id}`, { revision: cameraB.revision, active: false });
    expect((await search('q=optica')).items).toMatchObject([{ cheapestOfferId: cameraA.id, offers: [{ offerId: cameraA.id }] }]);
    // Código de oferta desativada não acha o produto.
    expect((await search('q=B-1')).items).toEqual([]);
    cameraB = await patchCatalog(`/offers/${cameraB.id}`, { revision: cameraB.revision, active: true });
  });

  it('isolamento: a organização B não lê, não altera nem usa nada da A', async () => {
    const p = await create({ name: 'Só da A' });
    const linked = await ok<Row>(call(owner, 'POST', '/api/customers', { name: 'Cliente da A' }), 201);
    expect((await create({ customer: { ...customer, customerId: linked.id } })).id).toBeTruthy();
    const body = { revision: 1 };
    const attempts: ['GET' | 'POST' | 'PUT' | 'DELETE', string, Record<string, unknown>?][] = [
      ['GET', `/${p.id}`],
      ['PUT', `/${p.id}`, { ...body, name: 'Invadido', customer, items: [] }],
      ['POST', `/${p.id}/refresh-prices`, body],
      ['POST', `/${p.id}/finalize`, body],
      ['POST', `/${p.id}/reopen`, { ...body, reason: 'Motivo com tamanho' }],
      ['POST', `/${p.id}/archive`, body],
      ['DELETE', `/${p.id}`],
    ];
    for (const [method, path, payload] of attempts) expect(await errorOf(send(second, method, path, payload)), path).toEqual([404, 'NOT_FOUND']);
    expect((await ok<List<Project>>(send(second, 'GET', '?limit=100&q=Só da A'))).items).toEqual([]);
    expect((await ok<List<unknown>>(send(second, 'GET', '/product-search'))).items).toEqual([]);

    const mine = await create({}, second);
    const use = (items: unknown[], who: Record<string, unknown> = customer) => send(second, 'PUT', `/${mine.id}`, { revision: 1, name: 'B', customer: who, items });
    expect(await errorOf(use([line(camera, { supplierOfferId: cameraA.id })]))).toEqual([400, 'VALIDATION_ERROR', 'body.items.0.productId']);
    expect(await errorOf(use([], { ...customer, customerId: linked.id }))).toEqual([400, 'VALIDATION_ERROR', 'body.customer.customerId']);
    expect(await ok(send(editor, 'GET', `/${p.id}`))).toMatchObject({ name: 'Só da A', revision: 1 });
  });
});
