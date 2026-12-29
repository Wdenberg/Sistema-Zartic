import { rename } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { decryptXlsx } from '../../src/infra/spreadsheet/encrypted-xlsx.js';
import { extractWorkbook } from '../../src/infra/spreadsheet/safe-zip.js';
import { MemoryObjectStorage } from '../fakes/memory-storage.js';
import { pdfImageCount, pdfPages } from '../fixtures/pdf-text.js';
import { makePhoto } from '../fixtures/photo.js';
import { writeQuoteTemplate } from '../fixtures/quote-template.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type Session = { jar: CookieJar; csrf: string };
type Row = { id: string; revision: number };
type Export = { id: string; tier: string; format: string; documentNumber: string; projectRevision: number; createdByName: string | null; createdAt: string };
type Project = Row & { number: string; exports: Export[]; photos: { id: string }[] };
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const PASSWORD = 'frase longa e memorável';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
const GOLD = { tier: 'gold', format: 'pdf' };
const PREMIUM = { tier: 'premium', format: 'pdf' };
const GOLD_XLSX = { tier: 'gold', format: 'xlsx' };
const PREMIUM_XLSX = { tier: 'premium', format: 'xlsx' };
const QUOTE_PASSWORD = 'senha-ficticia-1';
const customer = { name: 'Condomínio Fictício', address: 'Rua Exemplo, 10', contact: '+55 81 0000-0000', attention: 'Síndico Fictício', email: 'sindico@exemplo.invalid', apartmentsCount: 48 };

describe('exportação de projetos (integração)', () => {
  let ctx: TestContext;
  const storage = new MemoryObjectStorage();
  let owner: Session;
  let editor: Session;
  let reader: Session;
  let outsider: Session;
  let second: Session;
  let camera: Row;
  let cable: Row;
  let categories: [Row, Row];
  let template: Awaited<ReturnType<typeof writeQuoteTemplate>>;
  let seq = 0;

  async function accept(token: string): Promise<Session> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: `10.50.0.${++seq}`, headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    return { jar: storeCookies({}, res), csrf: json<{ csrfToken: string }>(res).csrfToken };
  }
  const call = (session: Session | null, method: Method, url: string, payload?: Record<string, unknown>) =>
    ctx.app.inject({ method, url, cookies: session?.jar ?? {}, headers: { origin: ORIGIN, ...(session ? { 'x-csrf-token': session.csrf } : {}) }, ...(payload ? { payload } : {}) });
  async function ok<T>(res: ReturnType<typeof call>, status = 200): Promise<T> {
    const done = await res;
    expect(done.statusCode, done.body).toBe(status);
    return json<T>(done);
  }
  async function member(permissions: Record<string, string>) {
    const res = await ok<{ invitation: { url: string } }>(call(owner, 'POST', '/api/admin/users/invitations', { name: 'Pessoa Editora', email: `p${++seq}@empresa.invalid`, permissions: { ...none, ...permissions } }), 201);
    return accept(res.invitation.url.split('#token=')[1] ?? '');
  }
  const catalog = (path: string, payload: Record<string, unknown>) => ok<Row>(call(owner, 'POST', `/api/catalog${path}`, payload), 201);
  const create = (name = 'Projeto fictício') => ok<Project>(call(editor, 'POST', '/api/projects', { name, customer }), 201);
  const save = (p: Row, items: Record<string, unknown>[], name = 'Projeto fictício') => ok<Project>(call(editor, 'PUT', `/api/projects/${p.id}`, { revision: p.revision, name, customer, items }));
  /** Câmera só no Gold, com o preço editado; cabo nos dois. */
  const both = () => [
    { productId: camera.id, quantity: 3, unitPriceCents: 98_765, includedGold: true, includedPremium: false },
    { productId: cable.id, quantity: 200, includedGold: true, includedPremium: true },
  ];
  const exporting = (id: string, body: Record<string, unknown>, session: Session | null = editor) => call(session, 'POST', `/api/projects/${id}/exports`, body);
  async function file(id: string, body: Record<string, unknown>) {
    const res = await exporting(id, body);
    expect(res.statusCode, res.statusCode === 200 ? '' : res.body).toBe(200);
    return res;
  }
  const message = async (res: ReturnType<typeof call>) => {
    const done = await res;
    return [done.statusCode, json<{ error: { message: string } }>(done).error.message];
  };
  async function addPhoto(projectId: string, bytes: Buffer) {
    const res = await ctx.app.inject({
      method: 'POST', url: `/api/projects/${projectId}/photos`, cookies: editor.jar, headers: { origin: ORIGIN, 'x-csrf-token': editor.csrf, 'content-type': 'multipart/form-data; boundary=b' },
      payload: Buffer.concat([Buffer.from('--b\r\nContent-Disposition: form-data; name="file"; filename="sala.jpg"\r\n\r\n'), bytes, Buffer.from('\r\n--b--\r\n')]),
    });
    expect(res.statusCode, res.body).toBe(201);
    return json<{ id: string }>(res).id;
  }
  const mark = (projectId: string, photoId: string) => ok(call(editor, 'PATCH', `/api/projects/${projectId}/photos/${photoId}`, { includeInProposal: true }));

  async function setBlock(index: 0 | 1, quoteBlock: string | null) {
    const { id, revision } = categories[index];
    categories[index] = await ok<Row>(call(owner, 'PATCH', `/api/catalog/categories/${id}`, { revision, quoteBlock }));
  }

  beforeAll(async () => {
    template = await writeQuoteTemplate(QUOTE_PASSWORD);
    ctx = await createTestContext({ storage, env: { QUOTE_TEMPLATE_PATH: template.path, QUOTE_PASSWORD } });
    owner = await accept((await seedOwner(ctx)).token);
    editor = await member({ projects: 'edit' });
    reader = await member({ projects: 'view' });
    outsider = await member({ catalog: 'edit' });
    second = await accept((await seedOwner(ctx, 'dono.b@empresa.invalid')).token);
    const [cftv, infra] = (categories = (await ok<{ items: Row[] }>(call(owner, 'GET', '/api/catalog/categories'))).items as [Row, Row]);
    await setBlock(0, 'cctv');
    await setBlock(1, 'alarm');
    const supplier = await catalog('/suppliers', { name: 'Distribuidora Sigilosa' });
    camera = await catalog('/products', { name: 'Câmera Óptica', brand: '@Marca', primaryCategoryId: cftv.id, categoryIds: [cftv.id] });
    cable = await catalog('/products', { name: '=Cabo UTP', primaryCategoryId: infra.id, categoryIds: [infra.id] });
    await catalog(`/products/${camera.id}/offers`, { supplierId: supplier.id, supplierCode: 'SIG-77', priceCents: 123_456 });
    await catalog(`/products/${cable.id}/offers`, { supplierId: supplier.id, supplierCode: '-SIG-88', priceCents: 199 });
  });
  afterAll(async () => {
    await ctx.close();
    await template.remove();
  });

  it('401 sem sessão, 403 sem escopo ou CSRF, 400 com combinação inválida, 404 para outra organização', async () => {
    const p = await save(await create(), both());
    const status = async (res: ReturnType<typeof call>) => (await res).statusCode;
    expect(await status(exporting(p.id, GOLD, null))).toBe(401);
    expect(await status(exporting(p.id, GOLD, reader))).toBe(403);
    expect(await status(exporting(p.id, GOLD, { ...editor, csrf: 'x' }))).toBe(403);
    expect(await status(exporting(p.id, GOLD, second))).toBe(404);
    for (const body of [{}, { tier: 'internal', format: 'xlsx' }, { tier: 'gold', format: 'docx' }, { ...GOLD, supplier: true }]) expect(await status(exporting(p.id, body))).toBe(400);
    const history = `/api/projects/${p.id}/exports`;
    expect(await status(call(null, 'GET', history))).toBe(401);
    expect(await status(call(outsider, 'GET', history))).toBe(403);
    expect(await status(call(second, 'GET', history))).toBe(404);
    expect(await ok(call(reader, 'GET', history))).toEqual({ items: [], nextCursor: null });
    expect(await status(call(reader, 'GET', `${history}?cursor=xx`))).toBe(400);
  });

  it('RN-160, RN-161, RN-163: o PDF traz só o pacote pedido, com o total certo, sem fornecedor nem preço de catálogo', async () => {
    editor = await member({ projects: 'edit' });
    const p = await save(await create(), both());
    const res = await file(p.id, GOLD);
    expect(res.headers).toMatchObject({ 'content-type': 'application/pdf', 'cache-control': 'private, no-store' });
    expect(res.headers['content-disposition']).toContain(`filename="${p.number}-G.pdf"`);
    const gold = pdfPages(res.rawPayload).join('');
    for (const text of ['GOLD', `Nº${p.number}-G`, 'CondomínioFictício', 'RuaExemplo,10', 'SíndicoFictício', 'sindico@exemplo.invalid', 'CâmeraÓptica3R$987,65R$2.962,95', '=CaboUTP200R$1,99R$398,00', 'TotalGOLDR$3.360,95']) expect(gold).toContain(text);
    expect(gold.indexOf('CFTV')).toBeLessThan(gold.indexOf('INFRA'));

    const premiumFile = (await file(p.id, PREMIUM)).rawPayload;
    const premium = pdfPages(premiumFile).join('');
    for (const text of ['PREMIUM', `Nº${p.number}-P`, 'TotalPREMIUMR$398,00']) expect(premium).toContain(text);
    expect(premium).not.toContain('Câmera');
    for (const [text, bytes] of [[gold, res.rawPayload], [premium, premiumFile]] as const) {
      expect(text).not.toMatch(/Sigilosa|Distribuidora|SIG-|1\.234,56|Fornecedor/i);
      expect(bytes.toString('latin1')).not.toMatch(/Sigilosa|SIG-/);
    }
  });

  it('RN-162, RN-163, RN-167: o Excel segue o modelo, só com o pacote pedido, e abre com a senha do servidor', async () => {
    editor = await member({ projects: 'edit' });
    const p = await save(await create(), both());
    const res = await file(p.id, GOLD_XLSX);
    expect(res.headers).toMatchObject({ 'content-type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'cache-control': 'private, no-store' });
    expect(decodeURIComponent(res.headers['content-disposition']!.split("UTF-8''")[1]!)).toBe(`_AaCota.${p.number}.Condomínio Fictício.Gold.PA02.xlsx`);
    const sheetOf = async (bytes: Buffer) => (await extractWorkbook(await decryptXlsx(bytes, QUOTE_PASSWORD))).find((f) => f.name === 'xl/worksheets/sheet1.xml')!.data.toString();
    const cell = (sheet: string, ref: string) => new RegExp(`<c r="${ref}"[^>]*?(?:/>|>(.*?)</c>)`).exec(sheet)?.[1]?.replace(/<[^>]+>/g, '') ?? '';
    const gold = await sheetOf(res.rawPayload);
    const read = (sheet: string, refs: string[]) => refs.map((ref) => cell(sheet, ref));
    expect(read(gold, ['C4', 'C7', 'C8', 'A10', 'A11', 'A12', 'I451'])).toEqual([`${p.number}-G`, 'Pessoa Editora', 'Gold', 'Condomínio Fictício', 'Rua Exemplo, 10', 'Att. Sr. Síndico Fictício', '48']);
    expect(read(gold, ['A16', 'F16', 'G16', 'H16', 'J16', 'L16'])).toEqual(['Câmera Óptica', '3', '987.65', 'G16*F16', '1234.56', 'Distribuidora Sigilosa (SIG-77)']);
    expect(read(gold, ['A122', 'F122', 'G122'])).toEqual(['=Cabo UTP', '200', '1.99']);
    // Texto, nunca fórmula.
    expect(gold).toMatch(/<c r="A122"[^>]* t="inlineStr">/);

    const premium = await sheetOf((await file(p.id, PREMIUM_XLSX)).rawPayload);
    expect(read(premium, ['C4', 'C8', 'A16', 'A122'])).toEqual([`${p.number}-P`, 'Premium', '', '=Cabo UTP']);
  });

  it('RN-168: categoria sem bloco → 422, com o nome dela; sem registro', async () => {
    editor = await member({ projects: 'edit' });
    const p = await save(await create(), both());
    await setBlock(1, null);
    expect(await message(exporting(p.id, GOLD_XLSX))).toEqual([422, 'Escolha o "Bloco na cotação" destas categorias, em Catálogo › Categorias: INFRA.']);
    await setBlock(1, 'alarm');
    expect(await ok(call(editor, 'GET', `/api/projects/${p.id}/exports`))).toEqual({ items: [], nextCursor: null });
    expect((await call(owner, 'PATCH', `/api/catalog/categories/${categories[1].id}`, { revision: categories[1].revision, quoteBlock: 'outro' })).statusCode).toBe(400);
  });

  it('RN-167: servidor sem o modelo → 503 só no Excel, sem registro', async () => {
    editor = await member({ projects: 'edit' });
    const p = await save(await create(), both());
    await rename(template.path, `${template.path}.fora`);
    try {
      expect(await message(exporting(p.id, GOLD_XLSX))).toEqual([503, 'O modelo do Excel ainda não foi configurado no servidor. Fale com o administrador.']);
    } finally {
      await rename(`${template.path}.fora`, template.path);
    }
    await file(p.id, GOLD);
    expect((await ok<{ items: Export[] }>(call(editor, 'GET', `/api/projects/${p.id}/exports`))).items).toHaveLength(1);
  });

  it('RN-164: pacote vazio → 422, sem registro', async () => {
    editor = await member({ projects: 'edit' });
    const empty = await create();
    expect(await message(exporting(empty.id, GOLD))).toEqual([422, 'O pacote Gold não tem nenhum item.']);
    expect(await message(exporting(empty.id, GOLD_XLSX))).toEqual([422, 'O pacote Gold não tem nenhum item.']);
    const p = await save(empty, both().slice(0, 1));
    expect(await message(exporting(p.id, PREMIUM))).toEqual([422, 'O pacote Premium não tem nenhum item.']);
    expect(await ok(call(editor, 'GET', `/api/projects/${p.id}/exports`))).toEqual({ items: [], nextCursor: null });
  });

  it('RN-142 e P1: só as fotos marcadas, duas por página; 25 marcadas ou foto sem arquivo → 422', async () => {
    editor = await member({ projects: 'edit' });
    const p = await save(await create(), both());
    const ids = [await addPhoto(p.id, await makePhoto()), await addPhoto(p.id, await makePhoto({ format: 'webp', width: 80 })), await addPhoto(p.id, await makePhoto({ format: 'png', width: 100 })), await addPhoto(p.id, await makePhoto({ width: 120 }))];
    for (const id of ids.slice(0, 3)) await mark(p.id, id);
    const pdf = (await file(p.id, GOLD)).rawPayload;
    // As três fotos e a logo.
    expect(pdfImageCount(pdf)).toBe(4);
    const pages = pdfPages(pdf);
    expect(pages).toHaveLength(3);
    expect([pages[1], pages[2]]).toEqual([expect.stringMatching(/Fotos.*Foto1.*Foto2/), expect.stringContaining('Foto3')]);

    storage.objects.delete([...storage.objects.keys()].find((key) => key.endsWith(ids[0]!))!);
    expect(await message(exporting(p.id, GOLD))).toEqual([422, 'A foto "sala.jpg" não está disponível. Desmarque-a ou envie de novo.']);
    await ctx.db.client.query(
      `insert into project_photos (organization_id, project_id, object_key, thumb_key, file_name, mime, size_bytes, width, height, include_in_proposal, sort_order)
       select organization_id, id, 'projects/x/' || n, 'projects/x/' || n || '.thumb.webp', 'f.jpg', 'image/jpeg', 1, 1, 1, true, n + 10 from projects, generate_series(1, 22) n where id = $1`,
      [p.id],
    );
    expect(await message(exporting(p.id, GOLD))).toEqual([422, 'A proposta aceita até 24 fotos, e há 25 marcadas. Desmarque algumas antes de exportar.']);
    // O Excel não leva fotos.
    await file(p.id, GOLD_XLSX);
  });

  it('RN-165: registra e audita com a revision exportada, também em projeto finalizado; o histórico é paginado', async () => {
    editor = await member({ projects: 'edit' });
    const p = await save(await create(), both());
    await file(p.id, GOLD);
    ctx.clock.advance(1000);
    const done = await ok<Project>(call(editor, 'POST', `/api/projects/${p.id}/finalize`, { revision: p.revision }));
    await file(p.id, GOLD_XLSX);
    const history = await ok<{ items: Export[]; nextCursor: string | null }>(call(reader, 'GET', `/api/projects/${p.id}/exports`));
    expect(history.items).toEqual([
      expect.objectContaining({ tier: 'gold', format: 'xlsx', documentNumber: `${p.number}-G`, projectRevision: done.revision, createdByName: 'Pessoa Editora' }),
      expect.objectContaining({ tier: 'gold', format: 'pdf', documentNumber: `${p.number}-G`, projectRevision: p.revision, createdByName: 'Pessoa Editora' }),
    ]);
    const first = await ok<{ items: Export[]; nextCursor: string }>(call(reader, 'GET', `/api/projects/${p.id}/exports?limit=1`));
    const rest = await ok<{ items: Export[]; nextCursor: string | null }>(call(reader, 'GET', `/api/projects/${p.id}/exports?limit=1&cursor=${first.nextCursor}`));
    expect([...first.items, ...rest.items]).toEqual(history.items);
    expect(rest.nextCursor).toBeNull();
    expect(await ok<Project>(call(reader, 'GET', `/api/projects/${p.id}`))).toMatchObject({ revision: done.revision, exports: history.items });
    const { rows } = await ctx.db.client.query<{ after: unknown }>(`select after from audit_log where entity_id = $1 and action = 'project.exported' order by created_at`, [p.id]);
    expect(rows.map((r) => r.after)).toEqual([{ number: p.number, document: `${p.number}-G`, format: 'pdf', revision: p.revision }, { number: p.number, document: `${p.number}-G`, format: 'xlsx', revision: done.revision }]);
  });

  it('apagar o rascunho apaga o histórico', async () => {
    editor = await member({ projects: 'edit' });
    const p = await save(await create(), both());
    await file(p.id, GOLD_XLSX);
    expect((await call(editor, 'DELETE', `/api/projects/${p.id}`)).statusCode).toBe(204);
    expect((await ctx.db.client.query(`select 1 from project_exports where project_id = $1`, [p.id])).rows).toEqual([]);
  });
});
