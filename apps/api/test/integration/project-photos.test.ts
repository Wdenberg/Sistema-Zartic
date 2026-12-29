import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { MemoryObjectStorage } from '../fakes/memory-storage.js';
import { makePhoto, metadataIn } from '../fixtures/photo.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type Session = { jar: CookieJar; csrf: string };
type Photo = { id: string; fileName: string; mime: string; sizeBytes: number; width: number; height: number; includeInProposal: boolean; sortOrder: number };
type Project = { id: string; revision: number; status: string; updatedAt: string; photos: Photo[] };
type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';

const PASSWORD = 'frase longa e memorável';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
const GHOST = '00000000-0000-4000-a000-0000000000ff';

describe('fotos do projeto (integração)', () => {
  let ctx: TestContext;
  const storage = new MemoryObjectStorage();
  let owner: Session;
  let editor: Session;
  let reader: Session;
  let outsider: Session;
  let second: Session;
  let photo: Buffer;
  let seq = 0;

  async function accept(token: string): Promise<Session> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: `10.40.0.${++seq}`, headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    return { jar: storeCookies({}, res), csrf: json<{ csrfToken: string }>(res).csrfToken };
  }
  const headers = (session: Session | null) => ({ origin: ORIGIN, ...(session ? { 'x-csrf-token': session.csrf } : {}) });
  const call = (session: Session | null, method: Method, url: string, payload?: Record<string, unknown>) =>
    ctx.app.inject({ method, url, cookies: session?.jar ?? {}, headers: headers(session), ...(payload ? { payload } : {}) });
  function upload(session: Session | null, projectId: string, bytes: Uint8Array = photo, filename = 'sala.jpg') {
    const boundary = '----zartic-teste';
    const payload = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
      bytes,
      Buffer.from(`\r\n--${boundary}--\r\n`),
    ]);
    return ctx.app.inject({ method: 'POST', url: `/api/projects/${projectId}/photos`, cookies: session?.jar ?? {}, headers: { ...headers(session), 'content-type': `multipart/form-data; boundary=${boundary}` }, payload });
  }
  async function ok<T>(res: ReturnType<typeof call>, status = 200): Promise<T> {
    const done = await res;
    expect(done.statusCode, done.body).toBe(status);
    return status === 204 ? (undefined as T) : json<T>(done);
  }
  const status = async (res: ReturnType<typeof call>) => (await res).statusCode;
  async function member(email: string, permissions: Record<string, string>) {
    const res = await ok<{ invitation: { url: string } }>(call(owner, 'POST', '/api/admin/users/invitations', { name: 'Pessoa', email, permissions: { ...none, ...permissions } }), 201);
    return accept(res.invitation.url.split('#token=')[1] ?? '');
  }
  /** Cada editor tem o próprio limite de envios por minuto. */
  const newEditor = () => member(`editor${++seq}@empresa.invalid`, { projects: 'edit' });
  const create = (session = editor) => ok<Project>(call(session, 'POST', '/api/projects', { name: 'Projeto fictício', customer: { name: 'Condomínio Fictício' } }), 201);
  const get = (id: string, session = editor) => ok<Project>(call(session, 'GET', `/api/projects/${id}`));
  const send = (id: string, filename?: string) => ok<Photo>(upload(editor, id, photo, filename), 201);
  const keysOf = (id: string) => [...storage.objects.keys()].filter((key) => key.includes(id));
  const auditOf = async (id: string) => (await ctx.db.client.query<{ action: string; before: Record<string, unknown> | null; after: Record<string, unknown> | null }>(`select action, before, after from audit_log where entity_id = $1 order by created_at, id`, [id])).rows;
  /** Registros sem arquivo, para chegar perto dos limites. */
  const fill = (projectId: string, count: number, sizeBytes: number) =>
    ctx.db.client.query(
      `insert into project_photos (organization_id, project_id, object_key, thumb_key, file_name, mime, size_bytes, width, height, sort_order)
       select organization_id, id, 'projects/x/' || n, 'projects/x/' || n || '.thumb.webp', 'f.jpg', 'image/jpeg', $3, 1, 1, n - 1 from projects, generate_series(1, $2::int) n where id = $1`,
      [projectId, count, sizeBytes],
    );

  beforeAll(async () => {
    ctx = await createTestContext({ storage });
    owner = await accept((await seedOwner(ctx)).token);
    reader = await member('leitura@empresa.invalid', { projects: 'view' });
    outsider = await member('catalogo@empresa.invalid', { catalog: 'edit' });
    second = await accept((await seedOwner(ctx, 'dono.b@empresa.invalid')).token);
    editor = await newEditor();
    photo = await makePhoto({ width: 900, height: 600, gps: true, orientation: 6 });
  });
  afterEach(() => {
    delete storage.failNext.put;
  });
  afterAll(async () => ctx.close());

  it('401 sem sessão, 403 sem escopo, 403 sem CSRF, 400 com corpo inválido', async () => {
    const p = await create();
    const { id } = await send(p.id);
    const base = `/api/projects/${p.id}/photos`;
    const writes: [Method, string, Record<string, unknown>?][] = [['PATCH', `${base}/${id}`, { includeInProposal: true }], ['PUT', `${base}/order`, { photoIds: [id] }], ['DELETE', `${base}/${id}`]];
    const reads = [`${base}/${id}`, `${base}/${id}/thumb`];
    expect(await status(upload(null, p.id))).toBe(401);
    expect(await status(upload(reader, p.id))).toBe(403);
    expect(await status(upload({ ...editor, csrf: 'x' }, p.id))).toBe(403);
    for (const [method, url, body] of writes) {
      expect(await status(call(null, method, url, body))).toBe(401);
      expect(await status(call(reader, method, url, body))).toBe(403);
      expect(await status(call({ ...editor, csrf: 'x' }, method, url, body))).toBe(403);
    }
    for (const url of reads) {
      expect(await status(call(null, 'GET', url))).toBe(401);
      expect(await status(call(outsider, 'GET', url))).toBe(403);
      expect(await status(call(reader, 'GET', url))).toBe(200);
    }
    for (const body of [{}, { sortOrder: -1 }, { sortOrder: 200 }, { mime: 'image/png' }]) expect(await status(call(editor, 'PATCH', `${base}/${id}`, body))).toBe(400);
    expect(await status(call(editor, 'PUT', `${base}/order`, { photoIds: [id, id] }))).toBe(400);
    expect(await status(upload(editor, 'nao-uuid'))).toBe(400);
  });

  it('RN-141: grava a foto girada e sem GPS, com a miniatura; o download traz os mesmos bytes', async () => {
    const p = await create();
    expect(await metadataIn(photo)).toContain('exif');
    const saved = await send(p.id, 'C:\\fotos\\portaria.jpeg');
    expect(saved).toMatchObject({ fileName: 'portaria.jpg', mime: 'image/jpeg', width: 600, height: 900, includeInProposal: false, sortOrder: 0 });
    const keys = keysOf(p.id);
    expect(keys.map((k) => k.split(p.id)[1])).toEqual([`/${saved.id}`, `/${saved.id}.thumb.webp`]);
    for (const key of keys) expect(await metadataIn(storage.objects.get(key)!)).toEqual([]);

    const full = await call(reader, 'GET', `/api/projects/${p.id}/photos/${saved.id}`);
    expect(full.headers).toMatchObject({ 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=3600', 'content-length': String(saved.sizeBytes), 'x-content-type-options': 'nosniff' });
    expect(String(full.headers.vary)).toContain('Cookie');
    expect(full.headers['content-disposition']).toContain('filename="portaria.jpg"');
    expect(full.rawPayload.equals(Buffer.from(storage.objects.get(keys[0]!)!))).toBe(true);
    const thumb = await call(reader, 'GET', `/api/projects/${p.id}/photos/${saved.id}/thumb`);
    expect(thumb.headers).toMatchObject({ 'content-type': 'image/webp', 'cache-control': 'private, max-age=3600' });
    expect(thumb.rawPayload.equals(Buffer.from(storage.objects.get(keys[1]!)!))).toBe(true);

    expect(await auditOf(saved.id)).toEqual([{ action: 'project.photo_uploaded', before: null, after: expect.objectContaining({ projectId: p.id, name: 'portaria.jpg', mime: 'image/jpeg', sizeBytes: saved.sizeBytes }) as unknown }]);
    expect(await get(p.id)).toMatchObject({ revision: p.revision, updatedAt: p.updatedAt, photos: [saved] });
  });

  it('o tipo vem dos bytes: PNG chamado .jpg entra como PNG; executável, PDF, vazio, corrompido e grande demais, não', async () => {
    const p = await create();
    expect(await ok<Photo>(upload(editor, p.id, await makePhoto({ format: 'png' }), 'planta.jpg'), 201)).toMatchObject({ mime: 'image/png', fileName: 'planta.png' });
    expect(await status(upload(editor, p.id, Buffer.from('MZ\x90\x00 executavel'), 'foto.jpg'))).toBe(415);
    expect(await status(upload(editor, p.id, Buffer.from('%PDF-1.7'), 'foto.jpg'))).toBe(415);
    expect(await status(upload(editor, p.id, Buffer.alloc(0)))).toBe(400);
    expect(await status(upload(editor, p.id, photo.subarray(0, 300)))).toBe(422);
    expect(await status(upload(editor, p.id, Buffer.alloc(10 * 1024 * 1024 + 1, 0xff)))).toBe(413);
    expect(keysOf(p.id)).toHaveLength(2);
  });

  it('RN-140: a 201ª foto e o que passa de 1 GB são recusados, sem deixar arquivo', async () => {
    editor = await newEditor();
    const many = await create();
    await fill(many.id, 199, 1000);
    // Dois envios disputam a última vaga: a conferência que vale é a da transação.
    const race = await Promise.all([status(upload(editor, many.id)), status(upload(editor, many.id))]);
    expect(race.sort()).toEqual([201, 422]);
    expect(await status(upload(editor, many.id))).toBe(422);
    expect((await get(many.id)).photos).toHaveLength(200);
    expect(keysOf(many.id)).toHaveLength(2);

    const heavy = await create();
    await fill(heavy.id, 102, 10 * 1024 * 1024);
    await fill(heavy.id, 1, 4 * 1024 * 1024 - 100);
    const res = await upload(editor, heavy.id);
    expect([res.statusCode, res.json<{ error: { message: string } }>().error.message]).toEqual([422, expect.stringContaining('1 GB')]);
    expect(keysOf(heavy.id)).toEqual([]);
  });

  it('falha no armazenamento ou no banco: 5xx, sem registro e sem arquivo', async () => {
    const p = await create();
    storage.failNext.put = new Error('disco cheio');
    expect(await status(upload(editor, p.id))).toBe(503);
    await ctx.db.client.exec(`alter table project_photos add constraint tmp_block check (file_name <> 'recusada.jpg') not valid`);
    expect(await status(upload(editor, p.id, photo, 'recusada.jpg'))).toBeGreaterThanOrEqual(400);
    await ctx.db.client.exec('alter table project_photos drop constraint tmp_block');
    expect(keysOf(p.id)).toEqual([]);
    expect((await get(p.id)).photos).toEqual([]);
  });

  it('RF-141: marcar, mover, reordenar e remover; as posições ficam seguidas', async () => {
    editor = await newEditor();
    const p = await create();
    const [a, b, c] = [await send(p.id, 'a.jpg'), await send(p.id, 'b.jpg'), await send(p.id, 'c.jpg')];
    const base = `/api/projects/${p.id}/photos`;
    const order = async () => (await get(p.id)).photos.map((x) => `${x.fileName[0]}${x.sortOrder}`);
    expect(await order()).toEqual(['a0', 'b1', 'c2']);
    expect(await ok<Photo>(call(editor, 'PATCH', `${base}/${c.id}`, { sortOrder: 0, includeInProposal: true }))).toMatchObject({ sortOrder: 0, includeInProposal: true });
    expect(await order()).toEqual(['c0', 'a1', 'b2']);
    await ok(call(editor, 'PATCH', `${base}/${c.id}`, { sortOrder: 150 }));
    expect(await order()).toEqual(['a0', 'b1', 'c2']);
    expect((await ok<{ items: Photo[] }>(call(editor, 'PUT', `${base}/order`, { photoIds: [b.id, c.id, a.id] }))).items.map((x) => x.id)).toEqual([b.id, c.id, a.id]);
    for (const photoIds of [[], [a.id, b.id], [a.id, b.id, GHOST], [a.id, b.id, c.id, GHOST]]) expect(await status(call(editor, 'PUT', `${base}/order`, { photoIds }))).toBe(422);

    await ok(call(editor, 'DELETE', `${base}/${c.id}`), 204);
    expect(await order()).toEqual(['b0', 'a1']);
    expect(keysOf(c.id)).toEqual([]);
    expect(keysOf(p.id)).toHaveLength(4);
    expect((await auditOf(c.id)).map((e) => e.action)).toEqual(['project.photo_uploaded', 'project.photo_deleted']);
    expect(await status(call(editor, 'DELETE', `${base}/${c.id}`))).toBe(404);
    expect(await status(call(editor, 'GET', `${base}/${c.id}`))).toBe(404);
  });

  it('RN-129 e RN-130: fotos mudam em projeto finalizado; apagar o rascunho apaga todos os arquivos', async () => {
    const p = await create();
    const first = await send(p.id);
    const done = await ok<Project>(call(editor, 'POST', `/api/projects/${p.id}/finalize`, { revision: p.revision }));
    const extra = await send(p.id);
    await ok(call(editor, 'PATCH', `/api/projects/${p.id}/photos/${first.id}`, { includeInProposal: true }));
    await ok(call(editor, 'DELETE', `/api/projects/${p.id}/photos/${extra.id}`), 204);
    expect(await status(call(editor, 'DELETE', `/api/projects/${p.id}`))).toBe(422);
    expect(keysOf(p.id)).toHaveLength(2);
    await ok(call(editor, 'POST', `/api/projects/${p.id}/reopen`, { revision: done.revision, reason: 'Ajuste de quantidade' }));
    await send(p.id);
    await ok(call(editor, 'DELETE', `/api/projects/${p.id}`), 204);
    expect(keysOf(p.id)).toEqual([]);
    expect((await auditOf(p.id)).at(-1)).toMatchObject({ action: 'project.deleted', before: { photos: 2 } });
  });

  it('isolamento: outra organização, ou outro projeto, não vê nem muda a foto', async () => {
    const p = await create();
    const other = await create();
    const saved = await send(p.id);
    const attempts = (session: Session, projectId: string) => {
      const base = `/api/projects/${projectId}/photos`;
      return Promise.all([
        status(call(session, 'GET', `${base}/${saved.id}`)),
        status(call(session, 'GET', `${base}/${saved.id}/thumb`)),
        status(call(session, 'PATCH', `${base}/${saved.id}`, { includeInProposal: true })),
        status(call(session, 'DELETE', `${base}/${saved.id}`)),
      ]);
    };
    expect(await attempts(second, p.id)).toEqual([404, 404, 404, 404]);
    expect(await attempts(editor, other.id)).toEqual([404, 404, 404, 404]);
    expect(await status(upload(second, p.id))).toBe(404);
    expect(await status(call(second, 'PUT', `/api/projects/${p.id}/photos/order`, { photoIds: [saved.id] }))).toBe(404);
    expect((await get(p.id)).photos).toEqual([saved]);
    expect(keysOf(p.id)).toHaveLength(2);
  });
});
