import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FileSpreadsheets } from '../../src/infra/spreadsheet/spreadsheet.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type Session = { jar: CookieJar; csrf: string };
type Row = { id: string; revision: number };
type ErrorBody = { error: { code: string; message: string; details?: { fields?: { field: string }[] } } };
type PreviewRow = { line: number; status: string; supplierCode: string; productId: string | null; priceCents: number | null; oldPriceCents: number | null; suggestions: { productId: string }[]; error: string | null };
type Preview = { importId: string; expiresAt: string; headerLine: number; detectedColumns: string[]; mapping: Record<string, string>; missingFields: string[]; summary: Record<string, number>; rows: PreviewRow[]; missingOffers: { offerId: string }[] };
type Product = Row & { name: string; brand: string | null; offers: { id: string; supplierId: string; supplierCode: string; priceCents: number; active: boolean }[] };

const PASSWORD = 'frase longa e memorável';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
const GHOST = '00000000-0000-4000-a000-0000000000ff';
const BOUNDARY = 'limite-do-teste';
const sheets = new FileSpreadsheets();

describe('importação de planilha (integração)', () => {
  let ctx: TestContext;
  let owner: Session;
  let importer: Session;
  let second: Session;
  let categoryId: string;
  let ipSeq = 0;

  async function accept(token: string): Promise<Session> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: `10.40.0.${++ipSeq}`, headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    return { jar: storeCookies({}, res), csrf: json<{ csrfToken: string }>(res).csrfToken };
  }
  const headers = (session: Session | null) => ({ origin: ORIGIN, ...(session ? { 'x-csrf-token': session.csrf } : {}) });
  const call = (session: Session | null, method: 'GET' | 'POST' | 'PATCH', path: string, payload?: Record<string, unknown>) =>
    ctx.app.inject({ method, url: `/api/catalog${path}`, cookies: session?.jar ?? {}, headers: headers(session), ...(payload ? { payload } : {}) });
  function upload(session: Session | null, supplierId: string, file: Uint8Array | string, mapping?: unknown, filename = 'precos.csv') {
    const field = mapping === undefined ? '' : `--${BOUNDARY}\r\nContent-Disposition: form-data; name="mapping"\r\n\r\n${typeof mapping === 'string' ? mapping : JSON.stringify(mapping)}\r\n`;
    const payload = Buffer.concat([
      Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
      Buffer.from(file),
      Buffer.from(`\r\n${field}--${BOUNDARY}--\r\n`),
    ]);
    return ctx.app.inject({ method: 'POST', url: `/api/catalog/suppliers/${supplierId}/imports`, cookies: session?.jar ?? {}, headers: { ...headers(session), 'content-type': `multipart/form-data; boundary=${BOUNDARY}` }, payload });
  }
  async function ok<T>(res: ReturnType<typeof call>, status = 200): Promise<T> {
    const done = await res;
    expect(done.statusCode, done.body.slice(0, 500)).toBe(status);
    return json<T>(done);
  }
  const errorOf = async (res: ReturnType<typeof call>) => {
    const done = await res;
    return [done.statusCode, json<ErrorBody>(done).error.code, ...(json<ErrorBody>(done).error.details?.fields ?? []).map((f) => f.field)];
  };
  async function member(email: string, catalog: string) {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/admin/users/invitations', cookies: owner.jar, headers: headers(owner), payload: { name: 'Pessoa', email, permissions: { ...none, catalog } } });
    return accept(json<{ invitation: { url: string } }>(res).invitation.url.split('#token=')[1] ?? '');
  }
  const supplier = (name: string, session = owner) => ok<Row>(call(session, 'POST', '/suppliers', { name }), 201);
  const createProduct = (patch: Record<string, unknown>) => ok<Product>(call(owner, 'POST', '/products', { primaryCategoryId: categoryId, categoryIds: [categoryId], ...patch }), 201);
  const createOffer = (product: Row, supplierId: string, supplierCode: string, priceCents: number) => ok<Row>(call(owner, 'POST', `/products/${product.id}/offers`, { supplierId, supplierCode, priceCents }), 201);
  const offersOf = async (supplierId: string) =>
    (await ok<{ items: Product[] }>(call(owner, 'GET', `/products?supplierId=${supplierId}&limit=100`))).items
      .flatMap((p) => p.offers.filter((o) => o.supplierId === supplierId).map((o) => [o.supplierCode, p.name, o.priceCents, o.active] as const))
      .sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const apply = (importId: string, body: Record<string, unknown> = {}, session = importer) => call(session, 'POST', `/imports/${importId}/apply`, { decisions: [], missingOffers: 'keep', ...body });
  const preview = (supplierId: string, file: Uint8Array | string, mapping?: unknown) => ok<Preview>(upload(importer, supplierId, file, mapping));
  /** O limite é de 10 por minuto por usuário: cada teste importa com um usuário novo. */
  const newImporter = async () => {
    importer = await member(`importa${++ipSeq}@empresa.invalid`, 'edit');
  };

  beforeAll(async () => {
    ctx = await createTestContext();
    owner = await accept((await seedOwner(ctx)).token);
    second = await accept((await seedOwner(ctx, 'dono.b@empresa.invalid')).token);
    categoryId = (await ok<{ items: Row[] }>(call(owner, 'GET', '/categories'))).items[0]?.id ?? '';
  });
  afterAll(async () => ctx.close());

  it('Excel com cabeçalho em outra linha: classifica, não grava nada, aplica e reimporta sem mudar (RN-113 a RN-116)', async () => {
    await newImporter();
    const s = await supplier('Importador A');
    await createProduct({ name: 'Câmera Dome VIP', ean: '7891234567895' });
    const cable = await createProduct({ name: 'Cabo UTP' });
    const gone = await createProduct({ name: 'Fora de linha' });
    const similar = await createProduct({ name: 'Cabo UTP externo' });
    const cableOffer = await createOffer(cable, s.id, 'CB-1', 1000);
    await createOffer(gone, s.id, 'FL-1', 500);
    const file = await sheets.write('Tabela', [['Tabela de preços'], ['Emitida em dezembro'], ['Cód. Fornecedor', 'Descrição', 'Preço', 'EAN', 'Categoria'], ['CB-1', 'Cabo', 12.5, '', ''], ['CM-1', 'Câmera', 'R$ 1.234,56', '7891234567895', ''], ['NV-1', 'Cabo UTP novo', 1.005, '', 'cftv'], ['XX-1', 'Ruim', 'a consultar', '', '']], [10]);
    const before = await offersOf(s.id);
    const p = await preview(s.id, file);
    expect(p).toMatchObject({ headerLine: 3, mapping: { supplierCode: 'Cód. Fornecedor', name: 'Descrição', price: 'Preço', ean: 'EAN', category: 'Categoria' }, missingFields: [] });
    expect(p.summary).toEqual({ total: 4, newOffers: 1, newProducts: 1, priceChanged: 1, unchanged: 0, errors: 1, reactivated: 0, missingOffers: 1 });
    expect(p.rows.map((r) => [r.line, r.status, r.priceCents, r.oldPriceCents])).toEqual([[4, 'price_changed', 1250, 1000], [5, 'new_offer', 123_456, null], [6, 'new_product', 101, null], [7, 'error', null, null]]);
    // O mais parecido é o "Cabo UTP", mas ele já tem oferta deste fornecedor: vincular seria recusado.
    expect(p.rows[2]?.suggestions.map((s) => s.productId)).toEqual([similar.id]);
    expect(new Date(p.expiresAt).getTime() - ctx.clock().getTime()).toBe(3_600_000);
    expect(await offersOf(s.id)).toEqual(before);

    expect(await errorOf(apply(p.importId))).toEqual([400, 'VALIDATION_ERROR', 'body.decisions']);
    // O histórico é ordenado pela hora: a importação vem depois do cadastro.
    ctx.clock.advance(1000);
    expect(await ok(apply(p.importId, { decisions: [{ row: 6, action: 'create' }], missingOffers: 'deactivate' }))).toEqual({
      productsCreated: 1, offersCreated: 2, pricesChanged: 1, offersReactivated: 0, offersDeactivated: 1, unchanged: 0, skipped: 0, errors: 1,
    });
    const after = [['CB-1', 'Cabo UTP', 1250, true], ['CM-1', 'Câmera Dome VIP', 123_456, true], ['FL-1', 'Fora de linha', 500, false], ['NV-1', 'Cabo UTP novo', 101, true]];
    expect(await offersOf(s.id)).toEqual(after);
    const history = await ok<{ items: { source: string; oldPriceCents: number | null; newPriceCents: number }[] }>(call(owner, 'GET', `/offers/${cableOffer.id}/price-history`));
    expect(history.items.map((h) => [h.source, h.oldPriceCents, h.newPriceCents])).toEqual([['import', 1000, 1250], ['manual', null, 1000]]);
    const [stored] = (await ctx.db.client.query<{ status: string; preview: unknown }>(`select status, preview from catalog_imports where id = $1`, [p.importId])).rows;
    expect(stored).toEqual({ status: 'applied', preview: null });
    const trail = (await ctx.db.client.query<{ action: string; after: Record<string, unknown> }>(`select action, after from audit_log where entity_id = $1 order by created_at`, [p.importId])).rows;
    expect(trail.map((t) => t.action)).toEqual(['catalog.import_previewed', 'catalog.import_applied']);
    expect(trail[1]?.after).toMatchObject({ productsCreated: 1, offersDeactivated: 1 });
    expect(JSON.stringify(trail)).not.toMatch(/Câmera|CB-1/);

    // Reimportar a mesma planilha não muda nada.
    const again = await preview(s.id, file);
    expect(again.summary).toMatchObject({ unchanged: 3, newOffers: 0, newProducts: 0, priceChanged: 0, missingOffers: 0 });
    expect(await ok(apply(again.importId))).toMatchObject({ offersCreated: 0, pricesChanged: 0, unchanged: 3 });
    expect(await offersOf(s.id)).toEqual(after);
  });

  it('CSV ; em Windows-1252 com colunas próprias: associa, salva e reaproveita (RF-108, RN-117)', async () => {
    await newImporter();
    const s = await supplier('Importador B');
    const file = Buffer.from('Id;Descrição;Tabela;Promoção\r\nP-1;Câmera Óptica;10,00;1.234,56\r\n', 'latin1');
    expect(await ok(call(owner, 'GET', `/suppliers/${s.id}/import-mapping`))).toEqual({ columns: null, updatedAt: null });
    expect(await preview(s.id, file)).toMatchObject({ importId: null, expiresAt: null, detectedColumns: ['Id', 'Descrição', 'Tabela', 'Promoção'], mapping: { name: 'Descrição' }, missingFields: ['supplierCode', 'price'], rows: [] });
    const columns = { supplierCode: 'Id', name: 'Descrição', price: 'Promoção' };
    const p = await preview(s.id, file, { columns });
    expect(p.rows).toMatchObject([{ status: 'new_product', supplierCode: 'P-1', name: 'Câmera Óptica', priceCents: 123_456 }]);
    await ok(apply(p.importId, { decisions: [{ row: 2, action: 'create' }], defaultCategoryId: categoryId }));
    expect(await ok(call(owner, 'GET', `/suppliers/${s.id}/import-mapping`))).toMatchObject({ columns });
    // Sem enviar a associação, a salva é usada.
    expect(await preview(s.id, file)).toMatchObject({ mapping: columns, summary: { unchanged: 1 } });
    expect(await errorOf(upload(importer, s.id, file, { columns: { ...columns, price: 'Não existe' } }))).toEqual([400, 'VALIDATION_ERROR', 'body.mapping.columns']);
    expect(await errorOf(upload(importer, s.id, file, { columns: { supplierCode: 'Id', name: 'Descrição' } }))).toEqual([400, 'VALIDATION_ERROR', 'body.mapping.columns.price']);
    expect(await errorOf(upload(importer, s.id, file, { columns: { ...columns, price: 'Id' } }))).toEqual([400, 'VALIDATION_ERROR', 'body.mapping.columns']);
    expect(await errorOf(upload(importer, s.id, file, '{'))).toEqual([400, 'VALIDATION_ERROR', 'body.mapping']);
  });

  it('recusa por tamanho, linhas, tipo e conteúdo (RN-110)', async () => {
    await newImporter();
    const s = await supplier('Importador C');
    const lines = (n: number) => `Código,Nome,Preço\n${Array.from({ length: n }, (_, i) => `C${i},Produto ${i},10`).join('\n')}`;
    expect((await preview(s.id, lines(5000))).summary).toMatchObject({ total: 5000, newProducts: 5000 });
    expect(await errorOf(upload(importer, s.id, lines(5001)))).toEqual([422, 'UNPROCESSABLE']);
    expect(await errorOf(upload(importer, s.id, Buffer.alloc(5 * 1024 * 1024 + 1, 'a')))).toEqual([413, 'PAYLOAD_TOO_LARGE']);
    expect(await errorOf(upload(importer, s.id, '%PDF-1.7 falso', undefined, 'precos.xlsx'))).toEqual([415, 'UNSUPPORTED_MEDIA_TYPE']);
    expect(await errorOf(upload(importer, s.id, ''))).toEqual([400, 'VALIDATION_ERROR', 'body.file']);
    expect(await errorOf(upload(importer, s.id, 'Código,Nome,Preço\n'))).toEqual([422, 'UNPROCESSABLE']);
    expect(await errorOf(call(owner, 'POST', `/suppliers/${s.id}/imports`, {}))).toEqual([415, 'UNSUPPORTED_MEDIA_TYPE']);
  });

  it('409: aplicada duas vezes (inclusive ao mesmo tempo), expirada ou com o catálogo mudado (RN-116)', async () => {
    await newImporter();
    const s = await supplier('Importador D');
    const product = await createProduct({ name: 'Item D' });
    const offer = await createOffer(product, s.id, 'D-1', 100);
    const csv = (price: string) => `Código,Nome,Preço\nD-1,Item,"${price}"`;
    const p = await preview(s.id, csv('2,00'));
    const results = await Promise.all([apply(p.importId), apply(p.importId)]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([200, 409]);
    expect((await ctx.db.client.query(`select 1 from offer_price_history where offer_id = $1`, [offer.id])).rows).toHaveLength(2);

    const stale = await preview(s.id, csv('3,00'));
    await ok(call(owner, 'PATCH', `/offers/${offer.id}`, { revision: 2, priceCents: 150 }));
    expect(await errorOf(apply(stale.importId))).toEqual([409, 'CONFLICT']);
    expect(await offersOf(s.id)).toEqual([['D-1', 'Item D', 150, true]]);

    const expired = await preview(s.id, csv('4,00'));
    ctx.clock.advance(3_600_000);
    owner = await login();
    importer = await login(`importa${ipSeq - 1}@empresa.invalid`);
    expect(await errorOf(apply(expired.importId))).toEqual([409, 'CONFLICT']);
    // O próximo envio limpa o conteúdo das vencidas.
    await preview(s.id, csv('4,00'));
    expect((await ctx.db.client.query(`select status, preview from catalog_imports where id = $1`, [expired.importId])).rows).toEqual([{ status: 'expired', preview: null }]);
  });

  async function login(email = 'dona@empresa.invalid'): Promise<Session> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN }, payload: { email, password: PASSWORD } });
    expect(res.statusCode, res.body).toBe(200);
    return { jar: storeCookies({}, res), csrf: json<{ csrfToken: string }>(res).csrfToken };
  }

  it('falha no meio não grava nada: produto criado e associação são desfeitos (RN-116)', async () => {
    await newImporter();
    const s = await supplier('Importador E');
    const p = await preview(s.id, 'Código,Nome,Preço,EAN\nE-1,Item E,10,11112222\nE-2,Outro E,10,');
    // Depois da pré-visualização, outro cadastro usa o mesmo EAN: o catálogo do fornecedor não mudou, mas o banco recusa.
    await createProduct({ name: 'Chegou antes', ean: '11112222' });
    expect(await errorOf(apply(p.importId, { decisions: [{ row: 2, action: 'create' }, { row: 3, action: 'create' }], defaultCategoryId: categoryId }))).toEqual([409, 'CONFLICT']);
    expect(await offersOf(s.id)).toEqual([]);
    expect((await ctx.db.client.query(`select 1 from products where name = 'Outro E'`)).rows).toEqual([]);
    expect(await ok(call(owner, 'GET', `/suppliers/${s.id}/import-mapping`))).toMatchObject({ columns: null });
  });

  it('modelo: baixa, e a própria API o lê', async () => {
    await newImporter();
    const res = await call(owner, 'GET', '/imports/template');
    expect([res.statusCode, res.headers['content-disposition']]).toEqual([200, expect.stringContaining('modelo-importacao-precos.xlsx')]);
    const s = await supplier('Importador F');
    expect(await preview(s.id, res.rawPayload)).toMatchObject({ missingFields: [], summary: { total: 1, newProducts: 1, errors: 0 }, rows: [{ priceCents: 123_456, categoryId }] });
  });

  it('401, 403, CSRF, 404 e isolamento entre organizações', async () => {
    await newImporter();
    const s = await supplier('Importador G');
    const csv = 'Código,Nome,Preço\nG-1,Item G,10';
    const p = await preview(s.id, csv);
    const reader = await member('leitor@empresa.invalid', 'view');
    const outsider = await member('fora@empresa.invalid', 'none');
    expect((await upload(null, s.id, csv)).statusCode).toBe(401);
    expect((await apply(p.importId, {}, null as never)).statusCode).toBe(401);
    expect((await upload(reader, s.id, csv)).statusCode).toBe(403);
    expect((await apply(p.importId, {}, reader)).statusCode).toBe(403);
    expect((await call(reader, 'GET', `/suppliers/${s.id}/import-mapping`)).statusCode).toBe(403);
    expect([(await call(reader, 'GET', '/imports/template')).statusCode, (await call(outsider, 'GET', '/imports/template')).statusCode, (await call(null, 'GET', '/imports/template')).statusCode]).toEqual([200, 403, 401]);
    expect(await errorOf(upload({ jar: owner.jar, csrf: '' }, s.id, csv))).toEqual([403, 'CSRF_INVALID']);

    expect(await errorOf(upload(importer, GHOST, csv))).toEqual([404, 'NOT_FOUND']);
    expect(await errorOf(apply(GHOST))).toEqual([404, 'NOT_FOUND']);
    expect(await errorOf(apply('x'))).toEqual([400, 'VALIDATION_ERROR', 'params.importId']);
    second = await login('dono.b@empresa.invalid');
    expect(await errorOf(upload(second, s.id, csv))).toEqual([404, 'NOT_FOUND']);
    expect(await errorOf(apply(p.importId, { decisions: [{ row: 2, action: 'skip' }] }, second))).toEqual([404, 'NOT_FOUND']);
    expect(await errorOf(call(second, 'GET', `/suppliers/${s.id}/import-mapping`))).toEqual([404, 'NOT_FOUND']);

    // Na B, nada da A é reconhecido, sugerido ou aceito.
    const own = await supplier('Fornecedor da B', second);
    const foreign = await createProduct({ name: 'Item G', ean: '99998888' });
    const other = await ok<Preview>(upload(second, own.id, 'Código,Nome,Preço,EAN\nG-1,Item G,10,99998888'));
    expect(other.rows).toMatchObject([{ status: 'new_product', productId: null, suggestions: [] }]);
    expect(await errorOf(apply(other.importId, { decisions: [{ row: 2, action: 'link', productId: foreign.id }] }, second))).toEqual([400, 'VALIDATION_ERROR', 'body.decisions.0.productId']);
    expect(await errorOf(apply(other.importId, { decisions: [{ row: 2, action: 'create', categoryId }] }, second))).toEqual([400, 'VALIDATION_ERROR', 'body.decisions.0.categoryId']);
  });

  it('limite de 10 por minuto por usuário', async () => {
    await newImporter();
    const statuses: number[] = [];
    for (let i = 0; i < 11; i++) statuses.push((await apply(GHOST)).statusCode);
    expect(statuses).toEqual([...Array<number>(10).fill(404), 429]);
  });
});
