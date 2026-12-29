import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { ApplyTableInput, TablePreviewDto } from '../../src/modules/catalog/import/price-table.schemas.js';
import { priceTable, type TableLine } from '../fixtures/price-table.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type Session = { jar: CookieJar; csrf: string };
type Row = { id: string; revision: number };
type Offer = Row & { supplierId: string; supplierName: string; supplierCode: string | null; priceCents: number; priceDate: string | null; active: boolean };
type Product = Row & { name: string; primaryCategoryId: string; markupGroupId: string | null; markupMillis: number | null; offers: Offer[] };
type ErrorBody = { error: { code: string; message: string; details?: { fields?: { field: string }[] } } };

const BOUNDARY = 'limite-do-teste';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
const GHOST = '00000000-0000-4000-a000-0000000000ff';

describe('tabela de preços geral (integração, RF-111)', () => {
  let ctx: TestContext;
  let owner: Session;
  let second: Session;
  let editor: Session;
  let categoryId: string;
  let seq = 0;

  async function accept(token: string): Promise<Session> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: `10.41.0.${++seq}`, headers: { origin: ORIGIN }, payload: { token, password: 'frase longa e memorável' } });
    expect(res.statusCode).toBe(200);
    return { jar: storeCookies({}, res), csrf: json<{ csrfToken: string }>(res).csrfToken };
  }
  const headers = (s: Session | null) => ({ origin: ORIGIN, ...(s ? { 'x-csrf-token': s.csrf } : {}) });
  const call = (s: Session | null, method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, payload?: object) =>
    ctx.app.inject({ method, url: `/api/catalog${path}`, cookies: s?.jar ?? {}, headers: headers(s), ...(payload ? { payload } : {}) });
  function upload(s: Session | null, file: Uint8Array | string, fields: Record<string, string> = {}) {
    const text = Object.entries(fields).map(([name, value]) => `--${BOUNDARY}\r\nContent-Disposition: form-data; name="${name}"\r\n\r\n${value}\r\n`).join('');
    const payload = Buffer.concat([
      Buffer.from(`${text}--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="tabela.xlsx"\r\nContent-Type: application/octet-stream\r\n\r\n`),
      Buffer.from(file),
      Buffer.from(`\r\n--${BOUNDARY}--\r\n`),
    ]);
    return ctx.app.inject({ method: 'POST', url: '/api/catalog/price-table-imports', cookies: s?.jar ?? {}, headers: { ...headers(s), 'content-type': `multipart/form-data; boundary=${BOUNDARY}` }, payload });
  }
  async function ok<T>(res: ReturnType<typeof call>, status = 200): Promise<T> {
    const done = await res;
    expect(done.statusCode, done.body.slice(0, 500)).toBe(status);
    return json<T>(done);
  }
  const errorOf = async (res: ReturnType<typeof call>) => {
    const done = await res;
    return [done.statusCode, ...(json<ErrorBody>(done).error.details?.fields ?? []).map((f) => f.field)];
  };
  async function member(catalog: string) {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/admin/users/invitations', cookies: owner.jar, headers: headers(owner), payload: { name: 'Pessoa', email: `p${++seq}@empresa.invalid`, permissions: { ...none, catalog } } });
    return accept(json<{ invitation: { url: string } }>(res).invitation.url.split('#token=')[1] ?? '');
  }
  const preview = (lines: TableLine[], fields?: Record<string, string>) => ok<TablePreviewDto>(upload(editor, priceTable(lines, { markup: 1.6 }), fields));
  const apply = (importId: string | null, body: Partial<ApplyTableInput> = {}, s: Session | null = editor) =>
    call(s, 'POST', `/price-table-imports/${importId}/apply`, { suppliers: [], sections: [], types: [], markups: [], rows: [], ...body });
  const product = async (q: string) => (await ok<{ items: Product[] }>(call(owner, 'GET', `/products?q=${encodeURIComponent(q)}`))).items;
  const count = async (table: string) => Number((await ctx.db.client.query<{ n: string }>(`select count(*) as n from ${table}`)).rows[0]?.n);

  beforeAll(async () => {
    ctx = await createTestContext();
    owner = await accept((await seedOwner(ctx)).token);
    second = await accept((await seedOwner(ctx, 'dono.b@empresa.invalid')).token);
    categoryId = (await ok<{ items: Row[] }>(call(owner, 'GET', '/categories'))).items[0]!.id;
  });
  // O limite é de 10 por minuto por usuário: cada teste importa com um usuário novo.
  beforeEach(async () => void (editor = await member('edit')));
  afterAll(async () => ctx.close());

  it('confere, aplica com fornecedores, categorias e markup novos, e reimporta sem repetir', async () => {
    const group = await ok<Row>(call(owner, 'POST', '/markup-groups', { name: 'Geral', markupMillis: 1600 }), 201);
    const lines: TableLine[] = [
      { name: 'ALARMES' },
      { name: 'T1 Sensor', cost: 10.5, supplier: 'Alfa Tab', date: '01/11/2026', formula: 'J#*$J$7' },
      { name: 't1 sensor', cost: 9, supplier: 'Beta Tab', formula: 'J#*$J$7' },
      { name: 'T1 Cabo', cost: 2, supplier: 'ALFA  TAB', date: '01/11/2026', type: 'INFRA', formula: 'J#*1.5' },
      { name: 'T1 Fora', cost: 3, supplier: 'Alfa Tab', note: 'NÃO COTAR' },
      { name: 'T1 Ignorado', cost: 3, supplier: 'Gama Tab' },
    ];
    const products = await count('products');
    const p = await preview(lines);
    expect(p).toMatchObject({ sheets: ['A'], sheet: 'A', headerLine: 14, missingFields: [], types: [{ type: 'INFRA', rows: 1 }], sections: [{ line: 15, title: 'ALARMES', rows: 4 }] });
    expect(p.summary).toEqual({ total: 5, newProducts: 3, newOffers: 4, priceChanged: 0, unchanged: 0, olderQuotes: 0, duplicates: 0, excluded: 1, errors: 0 });
    expect(p.markups).toEqual([{ key: 'J7', rows: 2, markupMillis: 1600, examples: ['T1 Sensor', 't1 sensor'] }, { key: 'none', rows: 1, markupMillis: null, examples: ['T1 Ignorado'] }]);
    expect(p.suppliers.map((s) => [s.key, s.rows, s.supplierId])).toEqual([['alfa tab', 2, null], ['beta tab', 1, null], ['gama tab', 1, null]]);
    expect(await count('products')).toBe(products);

    const decisions: Partial<ApplyTableInput> = {
      suppliers: [{ key: 'alfa tab', action: 'create' }, { key: 'beta tab', action: 'create', name: 'Beta Tabela' }, { key: 'gama tab', action: 'skip' }],
      sections: [{ line: 15, category: { name: 'Alarmes T1' } }],
      types: [{ type: 'INFRA', category: { categoryId } }],
      markups: [{ key: 'J7', markupGroupId: group.id }],
    };
    expect(await ok(apply(p.importId, decisions))).toEqual({ suppliersCreated: 2, categoriesCreated: 1, productsCreated: 2, offersCreated: 3, pricesChanged: 0, unchanged: 0, skipped: 2, errors: 0 });
    const [cable, sensor] = await product('T1');
    expect(cable).toMatchObject({ name: 'T1 Cabo', primaryCategoryId: categoryId, markupGroupId: null, markupMillis: 1500 });
    expect(sensor).toMatchObject({ name: 'T1 Sensor', markupGroupId: group.id, markupMillis: null });
    expect(sensor?.primaryCategoryId).not.toBe(categoryId);
    expect(sensor?.offers.map((o) => [o.supplierName, o.supplierCode, o.priceCents, o.priceDate])).toEqual([['Alfa Tab', null, 1050, '2026-11-01'], ['Beta Tabela', null, 900, null]]);
    const history = await ok<{ items: { source: string; newPriceCents: number }[] }>(call(owner, 'GET', `/offers/${sensor!.offers[0]!.id}/price-history`));
    expect(history.items).toMatchObject([{ source: 'import', newPriceCents: 1050 }]);
    const trail = (await ctx.db.client.query<{ action: string; after: unknown }>(`select action, after from audit_log where entity_id = $1 order by created_at`, [p.importId])).rows;
    expect(trail).toEqual([
      { action: 'catalog.import_previewed', after: { total: 5, discarded: 0 } },
      { action: 'catalog.import_applied', after: { productsCreated: 2, offersCreated: 3, updated: 0, discarded: 0 } },
    ]);

    // De novo: os fornecedores são lembrados, inclusive o ignorado, e só o custo novo muda.
    const again = await preview([{ ...lines[1], cost: 11, date: '05/11/2026' }, { ...lines[2], cost: 9 }, { ...lines[3], date: '06/11/2026' }, lines[5]!]);
    expect(again.suppliers.map((s) => [s.key, s.supplierId !== null, s.ignored])).toEqual([['alfa tab', true, false], ['beta tab', true, false], ['gama tab', false, true]]);
    const links: ApplyTableInput['suppliers'] = again.suppliers.map((s) => (s.supplierId ? { key: s.key, action: 'link', supplierId: s.supplierId } : { key: s.key, action: 'skip' }));
    expect(await ok(apply(again.importId, { suppliers: links }))).toMatchObject({ suppliersCreated: 0, productsCreated: 0, offersCreated: 0, pricesChanged: 1, unchanged: 2, skipped: 1 });
    const [cable2, sensor2] = await product('T1');
    expect([cable2?.offers[0]?.priceDate, sensor2?.offers[0]?.priceCents, sensor2?.offers[0]?.priceDate]).toEqual(['2026-11-06', 1100, '2026-11-05']);
  });

  it('decisões que faltam ou não cabem: 400 no campo, e nada é gravado', async () => {
    const p = await preview([{ name: 'T2 Item', cost: 5, supplier: 'Delta Tab', formula: 'J#*$J$7' }, { name: 'T2 Outro', cost: 6, supplier: 'Delta Tab', formula: 'J#*$J$7' }]);
    const existing = await ok<Row>(call(owner, 'POST', '/products', { name: 'T2 Existente', primaryCategoryId: categoryId, categoryIds: [categoryId] }), 201);
    const fresh = await preview([{ name: 'T2 Item', cost: 5, supplier: 'Delta Tab', formula: 'J#*$J$7' }, { name: 'T2 Outro', cost: 6, supplier: 'Delta Tab', formula: 'J#*$J$7' }]);
    const suppliers: ApplyTableInput['suppliers'] = [{ key: 'delta tab', action: 'create' }];
    const sections: ApplyTableInput['sections'] = [{ line: 1, category: { categoryId } }];
    const markups: ApplyTableInput['markups'] = [{ key: 'J7' }];
    const before = await count('suppliers');
    const cases: [Partial<ApplyTableInput>, string][] = [
      [{ sections, markups }, 'body.suppliers'],
      [{ suppliers: [{ key: 'delta tab', action: 'link', supplierId: GHOST }], sections, markups }, 'body.suppliers.0.supplierId'],
      [{ suppliers: [{ key: 'x', action: 'skip' }] }, 'body.suppliers.0.key'],
      [{ suppliers, markups }, 'body.sections'],
      [{ suppliers, sections }, 'body.markups'],
      [{ suppliers, sections: [{ line: 1, category: { categoryId: GHOST } }], markups }, 'body.sections.0.category'],
      [{ suppliers, sections, markups: [{ key: 'J7', markupGroupId: GHOST }] }, 'body.markups.0.markupGroupId'],
      [{ suppliers, sections, markups: [{ key: 'J7', markupGroupId: GHOST, markupMillis: 1500 }] }, 'body.markups.0.markupMillis'],
      [{ suppliers, sections, markups, rows: [{ line: 15, action: 'link', productId: GHOST }] }, 'body.rows.0.productId'],
      [{ suppliers, sections, markups, rows: [{ line: 99, action: 'skip' }] }, 'body.rows.0.line'],
      [{ suppliers, sections, markups, rows: [15, 16].map((line) => ({ line, action: 'link', productId: existing.id })) }, 'body.rows.1.productId'],
    ];
    // A primeira ficou velha com o produto novo; o limite por minuto pede um usuário a cada poucas tentativas.
    expect((await apply(p.importId, { suppliers, sections, markups })).statusCode).toBe(409);
    for (const [i, [body, field]] of cases.entries()) {
      if (i % 6 === 0) editor = await member('edit');
      expect(await errorOf(apply(fresh.importId, body)), field).toEqual([400, field]);
    }
    expect(await count('suppliers')).toBe(before);
    editor = await member('edit');
    expect(await ok(apply(fresh.importId, { suppliers, sections, markups, rows: [{ line: 15, action: 'link', productId: existing.id }, { line: 16, action: 'skip' }] }))).toMatchObject({ productsCreated: 0, offersCreated: 1, skipped: 1 });
  });

  it('409: aplicada duas vezes ao mesmo tempo ou expirada; a importação por fornecedor não a aplica', async () => {
    const p = await preview([{ name: 'T3 Item', cost: 5, supplier: 'Épsilon Tab' }]);
    const body: Partial<ApplyTableInput> = { suppliers: [{ key: 'epsilon tab', action: 'create' }], sections: [{ line: 15, category: { categoryId } }], markups: [{ key: 'none' }] };
    expect((await call(editor, 'POST', `/imports/${p.importId}/apply`, { decisions: [], missingOffers: 'keep' })).statusCode).toBe(404);
    const both = await Promise.all([apply(p.importId, body), apply(p.importId, body)]);
    expect(both.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect(await product('T3')).toHaveLength(1);
    const old = await preview([{ name: 'T3 Item', cost: 6, supplier: 'Épsilon Tab' }]);
    // Avançar o relógio também venceria as sessões.
    await ctx.db.client.query(`update catalog_imports set expires_at = $1 where id = $2`, [ctx.clock().toISOString(), old.importId]);
    expect((await apply(old.importId, body)).statusCode).toBe(409);
  });

  it('colunas: associa as que não reconhece; aba inexistente e arquivo que não é .xlsx são recusados', async () => {
    const file = priceTable([{ name: 'T4', cost: 5, supplier: 'Alfa Tab' }]);
    const mapping = JSON.stringify({ columns: { name: 'Descrição dos itens', cost: 'CUSTO', supplier: 'EMPRESAS' } });
    expect((await ok<TablePreviewDto>(upload(editor, file, { sheet: 'A', mapping }))).summary.total).toBe(1);
    expect(await errorOf(upload(editor, file, { sheet: 'B' }))).toEqual([400, 'body.sheet']);
    expect(await errorOf(upload(editor, file, { mapping: '{' }))).toEqual([400, 'body.mapping']);
    expect(await errorOf(upload(editor, file, { mapping: mapping.replace('CUSTO', 'Preço') }))).toEqual([400, 'body.mapping.columns']);
    expect((await upload(editor, 'a;b;c')).statusCode).toBe(415);
  });

  it('401, 403, CSRF, 404 e isolamento entre organizações', async () => {
    const file = priceTable([{ name: 'T5 Item', cost: 5, supplier: 'Alfa Tab' }]);
    const viewer = await member('view');
    expect((await upload(null, file)).statusCode).toBe(401);
    expect((await upload(viewer, file)).statusCode).toBe(403);
    expect((await upload({ ...editor, csrf: 'x' }, file)).statusCode).toBe(403);
    expect((await apply(GHOST, {}, null)).statusCode).toBe(401);
    expect((await apply(GHOST, {}, viewer)).statusCode).toBe(403);
    expect((await apply(GHOST)).statusCode).toBe(404);
    const p = await ok<TablePreviewDto>(upload(editor, file));
    expect((await apply(p.importId, {}, second)).statusCode).toBe(404);
    // Fornecedores, produtos e nomes lembrados da outra organização não aparecem.
    const other = await ok<TablePreviewDto>(upload(second, file));
    expect(other.suppliers).toMatchObject([{ key: 'alfa tab', supplierId: null, similar: [] }]);
    const mine = (await ok<{ items: Row[] }>(call(owner, 'GET', '/suppliers'))).items[0]!.id;
    expect(await errorOf(apply(other.importId, { suppliers: [{ key: 'alfa tab', action: 'link', supplierId: mine }] }, second))).toEqual([400, 'body.suppliers.0.supplierId']);
  });

  it('excluir (RN-104): some com custos, histórico e importações; em projeto ou de outra organização, não', async () => {
    const lines = [{ name: 'T9 A', cost: 5, supplier: 'T9 Um' }, { name: 'T9 A', cost: 6, supplier: 'T9 Dois' }, { name: 'T9 B', cost: 7, supplier: 'T9 Um' }];
    const body = { suppliers: ['t9 um', 't9 dois'].map((key) => ({ key, action: 'create' as const })), sections: [{ line: 15, category: { categoryId } }], markups: [{ key: 'none' }] };
    await ok(apply((await preview(lines)).importId, body));
    const supplier = async (name: string) => (await ok<{ items: (Row & { name: string; offersCount: number })[] }>(call(owner, 'GET', `/suppliers?q=${encodeURIComponent(name)}`))).items[0];
    const product = async (name: string) => (await ok<{ items: Product[] }>(call(owner, 'GET', `/products?q=${encodeURIComponent(name)}`))).items[0];
    const one = (await supplier('T9 Um'))!;
    const a = (await product('T9 A'))!;
    expect(one.offersCount).toBe(2);

    // Uma conferência aberta antes da exclusão não pode mais ser aplicada.
    const open = await preview([{ name: 'T9 A', cost: 8, supplier: 'T9 Dois' }]);
    for (const path of [`/suppliers/${one.id}`, `/products/${a.id}`, `/suppliers/${GHOST}`]) expect((await call(second, 'DELETE', path)).statusCode).toBe(404);

    const project = await ctx.app.inject({ method: 'POST', url: '/api/projects', cookies: owner.jar, headers: headers(owner), payload: { name: 'Projeto T9', customer: { name: 'Cliente fictício' } } });
    expect(project.statusCode, project.body).toBe(201);
    const { id: projectId, revision } = json<Row>(project);
    const offer = a.offers.find((o) => o.supplierId === one.id)!;
    const items = await ctx.app.inject({
      method: 'PUT', url: `/api/projects/${projectId}`, cookies: owner.jar, headers: headers(owner),
      payload: { revision, name: 'Projeto T9', customer: { name: 'Cliente fictício' }, items: [{ productId: a.id, supplierOfferId: offer.id, quantity: 1, includedGold: true, includedPremium: false }] },
    });
    expect(items.statusCode, items.body).toBe(200);
    for (const path of [`/suppliers/${one.id}`, `/products/${a.id}`]) {
      const refused = await call(owner, 'DELETE', path);
      expect(refused.statusCode).toBe(422);
      expect(json<ErrorBody>(refused).error.message).toContain('está em 1 projeto');
    }
    expect((await ctx.app.inject({ method: 'DELETE', url: `/api/projects/${projectId}`, cookies: owner.jar, headers: headers(owner) })).statusCode).toBe(204);

    expect((await call(owner, 'DELETE', `/suppliers/${one.id}`)).statusCode).toBe(204);
    expect(await supplier('T9 Um')).toBeUndefined();
    expect((await product('T9 A'))!.offers.map((o) => o.supplierName)).toEqual(['T9 Dois']);
    expect((await product('T9 B'))!.offers).toEqual([]);
    expect((await apply(open.importId, { suppliers: [{ key: 't9 dois', action: 'link', supplierId: (await supplier('T9 Dois'))!.id }] })).statusCode).toBe(409);
    expect((await call(owner, 'DELETE', `/products/${a.id}`)).statusCode).toBe(204);
    expect((await call(owner, 'GET', `/products/${a.id}`)).statusCode).toBe(404);
    const { rows } = await ctx.db.client.query<{ action: string; after: unknown }>("select action, after from audit_log where action in ('supplier.deleted', 'product.deleted') order by created_at");
    expect(rows).toEqual([{ action: 'supplier.deleted', after: { offersDeleted: 2 } }, { action: 'product.deleted', after: { offersDeleted: 1 } }]);
  });

  it('colunas sem título vêm com exemplos do conteúdo (RN-150)', async () => {
    const p = (await preview([{ name: 'T8 Item', cost: 1234.500001, supplier: 'T8 Forn', date: '03/11/2026' }])) as unknown as { detectedColumns: string[]; columnSamples: string[][]; mapping: { date: string } };
    expect(p.columnSamples).toHaveLength(p.detectedColumns.length);
    expect(p.columnSamples[p.detectedColumns.indexOf(p.mapping.date)]).toEqual(['03/11/2026']);
    expect(p.columnSamples[p.detectedColumns.indexOf('CUSTO')]).toEqual(['1.234,5']);
  });

  it('código do fornecedor: em sequência no ano, por organização, também na importação e ao mesmo tempo (RN-139)', async () => {
    type Supplier = Row & { code: string; name: string };
    const year = String(ctx.clock().getUTCFullYear() % 100);
    const all = async (s = owner) => (await ok<{ items: Supplier[] }>(call(s, 'GET', '/suppliers?limit=100'))).items;
    // O maior já dado, e não a contagem: um fornecedor excluído não devolve o número.
    const before = Math.max(...(await all()).map((s) => Number(s.code.split('/')[0])));
    const created = await Promise.all(['Cód A', 'Cód B', 'Cód C'].map((name) => ok<Supplier>(call(owner, 'POST', '/suppliers', { name }), 201)));
    const code = (n: number) => `${String(n).padStart(3, '0')}/${year}`;
    expect(created.map((s) => s.code).sort()).toEqual([1, 2, 3].map((n) => code(before + n)));
    const p = await preview([{ name: 'T7 Item', cost: 5, supplier: 'Cód D' }, { name: 'T7 Item', cost: 5, supplier: 'Cód E' }]);
    await ok(apply(p.importId, { suppliers: ['cod d', 'cod e'].map((key) => ({ key, action: 'create' })), sections: [{ line: 15, category: { categoryId } }], markups: [{ key: 'none' }] }));
    expect((await all()).filter((s) => /^Cód [DE]$/.test(s.name)).map((s) => s.code)).toEqual([code(before + 4), code(before + 5)]);
    expect((await ok<Supplier>(call(second, 'POST', '/suppliers', { name: 'Outra' }), 201)).code).toBe(code(1));
    // O código não se edita.
    expect((await call(owner, 'PATCH', `/suppliers/${created[0]!.id}`, { revision: 1, code: '999/99' })).statusCode).toBe(400);
  });

  it('oferta manual sem código e com data; mudar o custo sem data nova apaga a antiga (RN-119, RN-151)', async () => {
    const item = await ok<Product>(call(owner, 'POST', '/products', { name: 'T6', primaryCategoryId: categoryId, categoryIds: [categoryId] }), 201);
    const [a, b] = [await ok<Row>(call(owner, 'POST', '/suppliers', { name: 'Zeta' }), 201), await ok<Row>(call(owner, 'POST', '/suppliers', { name: 'Zeta 2' }), 201)];
    const offer = await ok<Offer>(call(owner, 'POST', `/products/${item.id}/offers`, { supplierId: a.id, priceCents: 100, priceDate: '2026-12-01' }), 201);
    await ok(call(owner, 'POST', `/products/${item.id}/offers`, { supplierId: b.id, supplierCode: '', priceCents: 100 }), 201);
    expect(offer).toMatchObject({ supplierCode: null, priceDate: '2026-12-01' });
    expect(await ok<Offer>(call(owner, 'PATCH', `/offers/${offer.id}`, { revision: 1, priceCents: 200 }))).toMatchObject({ priceCents: 200, priceDate: null });
    expect(await ok<Offer>(call(owner, 'PATCH', `/offers/${offer.id}`, { revision: 2, priceCents: 300, priceDate: '2026-12-20' }))).toMatchObject({ priceCents: 300, priceDate: '2026-12-20' });
  });
});
