import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { and, asc, eq, like } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditLog, processFiles, users } from '../../src/infra/db/schema/index.js';
import { createLocalFsStorage } from '../../src/infra/storage/local-fs-storage.js';
import { MAX_FILE_BYTES, MAX_UPLOAD_BODY_BYTES } from '../../src/modules/processes/process-files.js';
import { ASSIGNEES_LIMIT } from '../../src/modules/processes/processes.schemas.js';
import { SAMPLE_FILES } from '../fixtures/processes/files.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type CookieJar, type TestContext } from './helpers.js';

type ErrorBody = { error: { code: string; message: string; details: { fields?: { field: string; message: string }[] } | null } };
type Step = { id: string; title: string; status: string; assignee: string | null; assigneeName: string | null; due: string | null; notes: string; reason: string };
type FileBody = { id: string; stepId: string; name: string; mime: string; sizeBytes: number; uploadedBy: string | null; uploadedByName: string | null };
type Run = { id: string; templateId: string; templateName: string; sector: string; title: string; revision: number; steps: Step[]; history: { action: string; reason: string | null }[]; files: FileBody[] };
type RunList = { items: Omit<Run, 'history' | 'files'>[]; nextCursor: string | null };

const PASSWORD = 'frase longa e memorável';
const none = { home: 'none', customers: 'none', records: 'none', reports: 'none', articles: 'none', integrations: 'none', admin: 'none' };
const MISSING = '00000000-0000-4000-a000-0000000000ff';
const BOUNDARY = '----zartic360-teste';

interface Browser {
  jar: CookieJar;
  csrf: string;
  organizationId: string;
  userId: string;
}

/** Corpo multipart montado à mão (o `inject` não tem FormData com arquivo). */
function multipart(parts: { name: string; filename?: string; data: Uint8Array | string }[]) {
  const chunks: Buffer[] = [];
  for (const part of parts) {
    const filename = part.filename === undefined ? '' : `; filename="${part.filename}"`;
    const type = part.filename === undefined ? '' : 'Content-Type: application/octet-stream\r\n';
    chunks.push(Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${part.name}"${filename}\r\n${type}\r\n`, 'utf8'));
    chunks.push(Buffer.from(part.data));
    chunks.push(Buffer.from('\r\n'));
  }
  chunks.push(Buffer.from(`--${BOUNDARY}--\r\n`));
  return Buffer.concat(chunks);
}

describe('processos (integração)', () => {
  let ctx: TestContext;
  let root: string;
  let owner: Browser;
  let otherOwner: Browser;
  let editor: Browser;
  let peopleViewer: Browser;
  let viewer: Browser;
  let outsider: Browser;
  let invitedId: string;
  let ipSeq = 0;
  const nextIp = () => `10.7.${Math.floor(++ipSeq / 250)}.${(ipSeq % 250) + 1}`;

  async function accept(token: string): Promise<Browser> {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', remoteAddress: nextIp(), headers: { origin: ORIGIN }, payload: { token, password: PASSWORD } });
    expect(res.statusCode).toBe(200);
    const body = json<{ user: { id: string; organizationId: string }; csrfToken: string }>(res);
    return { jar: storeCookies({}, res), csrf: body.csrfToken, organizationId: body.user.organizationId, userId: body.user.id };
  }

  type Method = 'GET' | 'POST' | 'PATCH' | 'DELETE';
  const send = (b: Browser | null, method: Method, url: string, payload?: unknown, headers: Record<string, string> = {}) =>
    ctx.app.inject({
      method,
      url,
      remoteAddress: nextIp(),
      cookies: b?.jar ?? {},
      headers: { ...(method === 'GET' ? {} : { origin: ORIGIN, ...(b ? { 'x-csrf-token': b.csrf } : {}) }), ...headers },
      ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
    });

  const ok = async <T>(b: Browser, method: Method, url: string, payload?: unknown, status = 200) => {
    const res = await send(b, method, url, payload);
    expect(res.statusCode, res.body).toBe(status);
    return status === 204 ? (undefined as T) : json<T>(res);
  };

  const uploadRaw = (b: Browser | null, runId: string, stepId: string, body: Buffer, headers: Record<string, string> = {}) =>
    send(b, 'POST', `/api/processes/${runId}/steps/${stepId}/files`, body, { 'content-type': `multipart/form-data; boundary=${BOUNDARY}`, ...headers });
  const upload = (b: Browser | null, runId: string, stepId: string, data: Uint8Array, filename = 'documento.pdf') =>
    uploadRaw(b, runId, stepId, multipart([{ name: 'file', filename, data }]));

  async function member(email: string, permissions: Record<string, string>, by = owner): Promise<{ id: string; token: string }> {
    const res = await send(by, 'POST', '/api/admin/users/invitations', { name: `Pessoa ${email.split('@')[0]}`, email, permissions: { ...none, ...permissions } });
    expect(res.statusCode, res.body).toBe(201);
    const body = json<{ user: { id: string }; invitation: { url: string } }>(res);
    return { id: body.user.id, token: body.invitation.url.split('#token=')[1] ?? '' };
  }

  const create = (b: Browser, templateId = 'P14', title = 'Compra fictícia') => ok<Run>(b, 'POST', '/api/processes', { templateId, title }, 201);
  const patchStep = (b: Browser | null, run: { id: string }, stepId: string, body: Record<string, unknown>) => send(b, 'PATCH', `/api/processes/${run.id}/steps/${stepId}`, body);
  const detail = (b: Browser, id: string) => ok<Run>(b, 'GET', `/api/processes/${id}`);
  const filesOnDisk = async () => {
    const found: string[] = [];
    const walk = async (dir: string): Promise<void> => {
      for (const entry of await readdir(dir, { withFileTypes: true })) {
        if (entry.isDirectory()) await walk(path.join(dir, entry.name));
        else found.push(path.relative(root, path.join(dir, entry.name)).split(path.sep).join('/'));
      }
    };
    await walk(root);
    return found.sort();
  };

  beforeAll(async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'zartic360-processes-'));
    root = path.join(dir, 'uploads');
    ctx = await createTestContext({ storage: await createLocalFsStorage({ root }) });
    owner = await accept((await seedOwner(ctx)).token);
    otherOwner = await accept((await seedOwner(ctx, 'dona-b@empresa.invalid')).token);
    editor = await accept((await member('editor@empresa.invalid', { processes: 'edit' })).token);
    peopleViewer = await accept((await member('dp@empresa.invalid', { processes: 'edit', peopleProcesses: 'view' })).token);
    viewer = await accept((await member('leitura@empresa.invalid', { processes: 'view' })).token);
    outsider = await accept((await member('fora@empresa.invalid', { home: 'view', reports: 'edit' })).token);
    invitedId = (await member('convidado@empresa.invalid', { processes: 'view' })).id;
  });
  afterAll(async () => {
    await ctx.close();
    await rm(path.dirname(root), { recursive: true, force: true });
  });

  describe('autenticação e autorização', () => {
    let run: Run;
    let fileId: string;
    beforeAll(async () => {
      run = await create(owner);
      fileId = json<FileBody>(await upload(owner, run.id, 'P14-1', SAMPLE_FILES.pdf)).id;
    });

    const reads = () => [`/api/processes`, `/api/processes/summary`, `/api/processes/catalog`, `/api/processes/assignees`, `/api/processes/${run.id}`, `/api/processes/files/${fileId}`];

    it('401 sem sessão em todas as rotas', async () => {
      for (const url of reads()) expect((await send(null, 'GET', url)).statusCode, url).toBe(401);
      expect((await send(null, 'POST', '/api/processes', { templateId: 'P14', title: 'x' })).statusCode).toBe(401);
      expect((await patchStep(null, run, 'P14-1', { revision: 1, notes: 'x' })).statusCode).toBe(401);
      expect((await upload(null, run.id, 'P14-1', SAMPLE_FILES.pdf)).statusCode).toBe(401);
      expect((await send(null, 'DELETE', `/api/processes/files/${fileId}`)).statusCode).toBe(401);
    });

    it('403 sem o escopo de processos', async () => {
      for (const url of reads()) expect((await send(outsider, 'GET', url)).statusCode, url).toBe(403);
      expect((await send(outsider, 'POST', '/api/processes', { templateId: 'P14', title: 'x' })).statusCode).toBe(403);
      expect((await upload(outsider, run.id, 'P14-1', SAMPLE_FILES.pdf)).statusCode).toBe(403);
    });

    it('processes:view lê tudo, mas não cria, altera, anexa nem remove (403)', async () => {
      for (const url of reads()) expect((await send(viewer, 'GET', url)).statusCode, url).toBe(200);
      expect((await send(viewer, 'POST', '/api/processes', { templateId: 'P14', title: 'x' })).statusCode).toBe(403);
      expect((await patchStep(viewer, run, 'P14-1', { revision: 1, notes: 'x' })).statusCode).toBe(403);
      expect((await upload(viewer, run.id, 'P14-1', SAMPLE_FILES.pdf)).statusCode).toBe(403);
      expect((await send(viewer, 'DELETE', `/api/processes/files/${fileId}`)).statusCode).toBe(403);
    });

    it('400 com payload inválido', async () => {
      const cases: [Method, string, unknown][] = [
        ['POST', '/api/processes', { templateId: 'P14' }],
        ['POST', '/api/processes', { templateId: 'P14', title: 'x', extra: 1 }],
        ['POST', '/api/processes', { templateId: 'P99', title: 'x' }],
        ['POST', '/api/processes', { templateId: 'P14', title: 'x'.repeat(181) }],
        ['PATCH', `/api/processes/${run.id}/steps/P14-1`, { revision: 1 }],
        ['PATCH', `/api/processes/${run.id}/steps/P14-1`, { revision: 1, status: 'Cancelada' }],
        ['PATCH', `/api/processes/${run.id}/steps/P14-1`, { revision: 1, hours: 100001 }],
        ['PATCH', `/api/processes/${run.id}/steps/P14-1`, { revision: 1, due: '2026-12-10T10:00:00' }],
        ['PATCH', `/api/processes/nao-uuid/steps/P14-1`, { revision: 1, notes: 'x' }],
        ['PATCH', `/api/processes/${run.id}/steps/${encodeURIComponent('../x')}`, { revision: 1, notes: 'x' }],
        ['GET', '/api/processes?limit=0', undefined],
        ['GET', '/api/processes?cursor=adulterado', undefined],
        ['GET', '/api/processes/files/nao-uuid', undefined],
      ];
      for (const [method, url, body] of cases) {
        const res = await send(owner, method, url, body);
        expect(res.statusCode, `${method} ${url} ${JSON.stringify(body)}`).toBe(400);
        expect(json<ErrorBody>(res).error.code).toBe('VALIDATION_ERROR');
      }
    });
  });

  it('fluxo completo: criar, atribuir, anexar, concluir, baixar, reabrir e remover, com auditoria', async () => {
    const run = await create(owner, 'P14', 'Compra de câmeras fictícias');
    expect(run).toMatchObject({ templateId: 'P14', sector: 'Compras', revision: 1, files: [] });
    expect(run.steps.map((s) => s.status)).toEqual(Array(6).fill('Não iniciada'));
    const list = await ok<RunList>(owner, 'GET', '/api/processes');
    expect(list.items.map((r) => r.id)).toContain(run.id);

    const started = json<Run>(await patchStep(owner, run, 'P14-1', { revision: 1, status: 'Em andamento', assignee: editor.userId, due: '2026-12-10T18:00:00-03:00' }));
    expect(started.revision).toBe(2);
    expect(started.steps[0]).toMatchObject({ status: 'Em andamento', assignee: editor.userId, assigneeName: 'Pessoa editor', due: '2026-12-10T21:00:00.000Z' });

    // RN-41: concluir sem anexo → 422.
    const noFile = await patchStep(owner, run, 'P14-1', { revision: 2, status: 'Concluída' });
    expect(noFile.statusCode).toBe(422);
    expect(json<ErrorBody>(noFile).error).toMatchObject({ code: 'UNPROCESSABLE', message: 'Anexe ao menos um PDF ou imagem antes de concluir esta etapa.' });

    // RN-46: PDF com extensão .png é aceito como PDF; o nome UTF-8 é preservado.
    const up = await upload(editor, run.id, 'P14-1', SAMPLE_FILES.pdf, 'Relatório técnico.png');
    expect(up.statusCode, up.body).toBe(201);
    const file = json<FileBody>(up);
    expect(file).toMatchObject({ stepId: 'P14-1', name: 'Relatório técnico.png', mime: 'application/pdf', sizeBytes: SAMPLE_FILES.pdf.length, uploadedBy: editor.userId, uploadedByName: 'Pessoa editor' });
    expect(await filesOnDisk()).toContain(`processes/${owner.organizationId}/${run.id}/${file.id}`);

    const download = await send(viewer, 'GET', `/api/processes/files/${file.id}`);
    expect(download.statusCode).toBe(200);
    expect(download.headers['content-type']).toBe('application/pdf');
    expect(download.headers['content-disposition']).toBe(`attachment; filename="Relat_rio t_cnico.png"; filename*=UTF-8''Relat%C3%B3rio%20t%C3%A9cnico.png`);
    expect(download.headers['cache-control']).toBe('private, no-store');
    expect(download.headers['x-content-type-options']).toBe('nosniff');
    expect(Number(download.headers['content-length'])).toBe(SAMPLE_FILES.pdf.length);
    expect(new Uint8Array(download.rawPayload)).toEqual(SAMPLE_FILES.pdf);

    const done = json<Run>(await patchStep(owner, run, 'P14-1', { revision: 2, status: 'Concluída' }));
    expect(done.steps[0]?.status).toBe('Concluída');
    expect(done.files.map((f) => f.id)).toEqual([file.id]);

    // O último anexo de etapa concluída fica (RN-41).
    const keep = await send(owner, 'DELETE', `/api/processes/files/${file.id}`);
    expect(keep.statusCode).toBe(422);

    // RN-44: reabrir exige justificativa.
    expect((await patchStep(owner, run, 'P14-1', { revision: 3, status: 'Em andamento' })).statusCode).toBe(400);
    const reopened = json<Run>(await patchStep(owner, run, 'P14-1', { revision: 3, status: 'Em andamento', reason: 'Nota fiscal ilegível' }));
    expect(reopened.steps[0]).toMatchObject({ status: 'Em andamento', reason: 'Nota fiscal ilegível' });
    expect(reopened.history.at(-1)).toMatchObject({ reason: 'Nota fiscal ilegível' });

    await ok(owner, 'DELETE', `/api/processes/files/${file.id}`, undefined, 204);
    expect(await filesOnDisk()).not.toContain(`processes/${owner.organizationId}/${run.id}/${file.id}`);
    expect((await send(owner, 'GET', `/api/processes/files/${file.id}`)).statusCode).toBe(404);

    const audit = await ctx.db.db
      .select({ action: auditLog.action, entityType: auditLog.entityType, entityId: auditLog.entityId, actorId: auditLog.actorId, before: auditLog.before, after: auditLog.after })
      .from(auditLog)
      .where(and(eq(auditLog.organizationId, owner.organizationId), like(auditLog.action, 'process.%')))
      .orderBy(asc(auditLog.createdAt));
    const mine = audit.filter((a) => a.entityId === run.id || a.entityId === file.id);
    expect(mine.map((a) => a.action)).toEqual(['process.created', 'process.step_updated', 'process.file_uploaded', 'process.step_updated', 'process.step_updated', 'process.file_deleted']);
    expect(mine[1]).toMatchObject({ entityType: 'process', actorId: owner.userId, before: { stepId: 'P14-1', status: 'Não iniciada' }, after: { stepId: 'P14-1', status: 'Em andamento', assignee: editor.userId } });
    expect(mine[2]).toMatchObject({ entityType: 'process_file', actorId: editor.userId, after: { runId: run.id, stepId: 'P14-1', mime: 'application/pdf' } });
    expect(JSON.stringify(mine)).not.toContain('Nota fiscal ilegível');
  });

  describe('anexos: tipo, tamanho e formato do envio (RN-46)', () => {
    let run: Run;
    beforeAll(async () => {
      run = await create(owner);
    });

    it('executável renomeado para .pdf → 415, sem arquivo no disco nem registro', async () => {
      const before = await filesOnDisk();
      const res = await upload(owner, run.id, 'P14-2', SAMPLE_FILES.exe, 'nota-fiscal.pdf');
      expect(res.statusCode).toBe(415);
      expect(json<ErrorBody>(res).error).toMatchObject({ code: 'UNSUPPORTED_MEDIA_TYPE', message: 'Formato não aceito. Use PDF, JPG, PNG ou WebP.' });
      expect(await filesOnDisk()).toEqual(before);
      expect(await ctx.db.db.select().from(processFiles).where(eq(processFiles.runId, run.id))).toEqual([]);
    });

    it('PNG, JPEG e WebP aceitos pelo conteúdo', async () => {
      for (const [sample, mime] of [[SAMPLE_FILES.png, 'image/png'], [SAMPLE_FILES.jpeg, 'image/jpeg'], [SAMPLE_FILES.webp, 'image/webp']] as const) {
        const res = await upload(owner, run.id, 'P14-2', sample, 'arquivo.bin');
        expect(res.statusCode, res.body).toBe(201);
        expect(json<FileBody>(res).mime).toBe(mime);
      }
    });

    it('acima de 10 MB → 413; corpo declarado acima de 11 MB → 413 antes de ler', async () => {
      const big = new Uint8Array(MAX_FILE_BYTES + 1);
      big.set(SAMPLE_FILES.pdf);
      const res = await upload(owner, run.id, 'P14-3', big);
      expect(res.statusCode).toBe(413);
      expect(json<ErrorBody>(res).error).toMatchObject({ code: 'PAYLOAD_TOO_LARGE', message: 'Envie um arquivo de até 10 MB.' });
      const declared = await uploadRaw(owner, run.id, 'P14-3', multipart([{ name: 'file', filename: 'a.pdf', data: SAMPLE_FILES.pdf }]), { 'content-length': String(MAX_UPLOAD_BODY_BYTES + 1) });
      expect(declared.statusCode).toBe(413);
    });

    it('sem multipart → 415; sem arquivo, campo errado ou arquivo vazio → 400', async () => {
      const asJson = await send(owner, 'POST', `/api/processes/${run.id}/steps/P14-3/files`, { file: 'x' });
      expect(asJson.statusCode).toBe(415);
      for (const body of [
        multipart([{ name: 'stepId', data: 'P14-3' }]),
        multipart([{ name: 'anexo', filename: 'a.pdf', data: SAMPLE_FILES.pdf }]),
        multipart([{ name: 'file', filename: 'a.pdf', data: new Uint8Array() }]),
      ]) {
        const res = await uploadRaw(owner, run.id, 'P14-3', body);
        expect(res.statusCode, res.body).toBe(400);
      }
      // Campos de texto antes do arquivo são ignorados.
      const withField = await uploadRaw(owner, run.id, 'P14-3', multipart([{ name: 'stepId', data: 'P14-3' }, { name: 'file', filename: 'a.pdf', data: SAMPLE_FILES.pdf }]));
      expect(withField.statusCode, withField.body).toBe(201);
    });

    it('etapa ou processo inexistente → 404', async () => {
      expect((await upload(owner, run.id, 'P01-1', SAMPLE_FILES.pdf)).statusCode).toBe(404);
      expect((await upload(owner, MISSING, 'P14-1', SAMPLE_FILES.pdf)).statusCode).toBe(404);
    });
  });

  describe('RN-47: Processos de DP', () => {
    let dp: Run;
    let fileId: string;
    beforeAll(async () => {
      dp = await create(owner, 'P01', 'Admissão fictícia');
      fileId = json<FileBody>(await upload(owner, dp.id, 'P01-1', SAMPLE_FILES.pdf)).id;
    });

    it('sem peopleProcesses: não aparece na lista e responde 404 em tudo (não revela a existência)', async () => {
      expect((await ok<RunList>(editor, 'GET', '/api/processes?limit=100')).items.map((r) => r.id)).not.toContain(dp.id);
      expect((await ok<RunList>(editor, 'GET', `/api/processes?sector=${encodeURIComponent('DP e RH')}`)).items).toEqual([]);
      const attempts = [
        await send(editor, 'GET', `/api/processes/${dp.id}`),
        await patchStep(editor, dp, 'P01-1', { revision: 1, notes: 'x' }),
        await upload(editor, dp.id, 'P01-1', SAMPLE_FILES.pdf),
        await send(editor, 'GET', `/api/processes/files/${fileId}`),
        await send(editor, 'DELETE', `/api/processes/files/${fileId}`),
      ];
      expect(attempts.map((r) => r.statusCode)).toEqual([404, 404, 404, 404, 404]);
      expect(json<ErrorBody>(attempts[0]!).error.message).toBe(json<ErrorBody>(await send(editor, 'GET', `/api/processes/${MISSING}`)).error.message);
      expect((await send(editor, 'POST', '/api/processes', { templateId: 'P01', title: 'x' })).statusCode).toBe(403);
    });

    it('peopleProcesses:view lê e baixa, mas não altera (403)', async () => {
      expect((await ok<RunList>(peopleViewer, 'GET', '/api/processes?limit=100')).items.map((r) => r.id)).toContain(dp.id);
      expect((await detail(peopleViewer, dp.id)).files.map((f) => f.id)).toEqual([fileId]);
      expect((await send(peopleViewer, 'GET', `/api/processes/files/${fileId}`)).statusCode).toBe(200);
      expect((await patchStep(peopleViewer, dp, 'P01-1', { revision: 1, notes: 'x' })).statusCode).toBe(403);
      expect((await upload(peopleViewer, dp.id, 'P01-1', SAMPLE_FILES.pdf)).statusCode).toBe(403);
      expect((await send(peopleViewer, 'DELETE', `/api/processes/files/${fileId}`)).statusCode).toBe(403);
    });
  });

  describe('resumo (RF-53)', () => {
    type Summary = { runs: number; steps: Record<string, number>; hours: number };
    const day = 24 * 3600 * 1000;
    const at = (offsetDays: number) => new Date(ctx.clock().getTime() + offsetDays * day).toISOString();

    it('conta sobre todos os processos da organização, no banco, com RN-47, RN-48 e sem misturar organizações', async () => {
      // Organização própria: as contagens não dependem dos outros testes deste arquivo.
      const third = await accept((await seedOwner(ctx, 'dona-resumo@empresa.invalid')).token);
      const active = await member('ativa-resumo@empresa.invalid', { processes: 'edit' }, third);
      await accept(active.token);
      const reader = await accept((await member('leitura-resumo@empresa.invalid', { processes: 'view' }, third)).token);

      const run = await create(third, 'P14', 'Compra do resumo');
      const [s1, s2, s3, s4] = run.steps.map((s) => s.id) as [string, string, string, string];
      let revision = run.revision;
      const step = async (stepId: string, body: Record<string, unknown>) => {
        const res = await patchStep(third, run, stepId, { revision, ...body });
        expect(res.statusCode, res.body).toBe(200);
        revision = json<Run>(res).revision;
      };
      await step(s1, { assignee: third.userId, due: at(8), hours: 2 }); // proprietária, em dia
      await step(s2, { assignee: active.id, due: at(-1), hours: 1.25 }); // vencida
      for (const id of [s3, s4]) expect((await upload(third, run.id, id, SAMPLE_FILES.pdf)).statusCode).toBe(201);
      await step(s3, { due: at(3) });
      await step(s3, { status: 'Concluída' }); // antes do prazo original
      await step(s4, { due: at(-2) });
      await step(s4, { status: 'Concluída' }); // depois do prazo original
      await create(third, 'P01', 'Admissão do resumo'); // DP e RH: etapas abertas, sem responsável

      const dpSteps = (await detail(third, (await ok<RunList>(third, 'GET', '/api/processes?sector=DP%20e%20RH')).items[0]!.id)).steps.length;
      const expected = (dp: number): Summary => ({
        runs: dp ? 2 : 1,
        steps: { open: 4 + dp, unassigned: 2 + dp, late: 1, completed: 2, completedWithOriginalDue: 2, completedOnTime: 1 },
        hours: 3.25,
      });
      expect(await ok<Summary>(third, 'GET', '/api/processes/summary')).toEqual(expected(dpSteps));
      // RN-47: quem não tem peopleProcesses:view não conta os processos de DP.
      expect(await ok<Summary>(reader, 'GET', '/api/processes/summary')).toEqual(expected(0));

      // RN-48: responsável suspenso deixa a etapa sem responsável elegível.
      const revisionOf = async () => (await ctx.db.db.select({ revision: users.revision }).from(users).where(eq(users.id, active.id)))[0]?.revision;
      const suspend = await send(third, 'PATCH', `/api/admin/users/${active.id}`, { revision: await revisionOf(), status: 'suspended' });
      expect(suspend.statusCode, suspend.body).toBe(200);
      expect((await ok<Summary>(reader, 'GET', '/api/processes/summary')).steps.unassigned).toBe(3);

      // Isolamento: outra organização, sem processos, não conta nada disso.
      const empty = await accept((await seedOwner(ctx, 'dona-vazia@empresa.invalid')).token);
      expect(await ok<Summary>(empty, 'GET', '/api/processes/summary')).toEqual({
        runs: 0,
        steps: { open: 0, unassigned: 0, late: 0, completed: 0, completedWithOriginalDue: 0, completedOnTime: 0 },
        hours: 0,
      });
    });
  });

  describe('busca e situação na lista (RF-54)', () => {
    const hour = 3600 * 1000;
    const at = (hours: number) => new Date(ctx.clock().getTime() + hours * hour).toISOString();
    let boss: Browser;
    let reader: Browser;
    let helperId: string;

    const titles = async (b: Browser, query: Record<string, string>) =>
      (await ok<RunList>(b, 'GET', `/api/processes?${new URLSearchParams(query).toString()}`)).items.map((r) => r.title).sort();

    /** Processo com todas as etapas com responsável e prazo folgado ("em dia"); `first` muda a primeira etapa. */
    async function seeded(title: string, first: Record<string, unknown> = {}, reference = '') {
      const run = await ok<Run>(boss, 'POST', '/api/processes', { templateId: 'P14', title, reference }, 201);
      let revision = run.revision;
      for (const [i, step] of run.steps.entries()) {
        const res = await patchStep(boss, run, step.id, { revision, assignee: boss.userId, due: at(24 * 10), ...(i === 0 ? first : {}) });
        expect(res.statusCode, res.body).toBe(200);
        revision = json<Run>(res).revision;
      }
      return { run, revision };
    }

    beforeAll(async () => {
      boss = await accept((await seedOwner(ctx, 'dona-busca@empresa.invalid')).token);
      const helper = await member('ajuda-busca@empresa.invalid', { processes: 'edit' }, boss);
      helperId = helper.id;
      await accept(helper.token);
      reader = await accept((await member('leitura-busca@empresa.invalid', { processes: 'view' }, boss)).token);

      await seeded('Em dia', {}, 'Condomínio São José');
      await seeded('Atrasado 50%', { due: at(-1) });
      await seeded('Prazo próximo', { due: at(23) });
      await seeded('Bloqueado', { status: 'Bloqueada', reason: 'Aguardando fornecedor' });
      await seeded('Em validação', { status: 'Em validação' });
      await seeded('Sem dono', { assignee: null });
      await seeded('Com ajuda', { assignee: helperId });
      // Atrasado e sem responsável: conta nos dois filtros.
      await seeded('Atrasado sem dono', { assignee: null, due: at(-1) });
      const done = await seeded('Encerrado');
      let revision = done.revision;
      for (const step of done.run.steps) {
        expect((await upload(boss, done.run.id, step.id, SAMPLE_FILES.pdf)).statusCode).toBe(201);
        const res = await patchStep(boss, done.run, step.id, { revision, status: 'Concluída' });
        expect(res.statusCode, res.body).toBe(200);
        revision = json<Run>(res).revision;
      }
      await create(boss, 'P01', 'Admissão São José');
    });

    it('`q`: parte do título, da referência ou do modelo, sem acentos nem maiúsculas, com curingas literais', async () => {
      expect(await titles(boss, { q: 'SAO JOSE' })).toEqual(['Admissão São José', 'Em dia']);
      expect(await titles(boss, { q: '50%' })).toEqual(['Atrasado 50%']);
      expect(await titles(boss, { q: 'encerr' })).toEqual(['Encerrado']);
      const model = (await ok<RunList>(boss, 'GET', '/api/processes?q=encerr')).items[0]!.templateName;
      expect(await titles(boss, { q: model })).toHaveLength(9);
      expect(await titles(boss, { q: '   ' })).toHaveLength(10);
      expect(await titles(boss, { q: 'inexistente' })).toEqual([]);
    });

    it('`situation`: as mesmas regras da tela, sobre todos os processos', async () => {
      expect(await titles(boss, { situation: 'late' })).toEqual(['Atrasado 50%', 'Atrasado sem dono']);
      expect(await titles(boss, { situation: 'attention' })).toEqual(['Admissão São José', 'Bloqueado', 'Em validação', 'Prazo próximo', 'Sem dono']);
      expect(await titles(boss, { situation: 'on_track' })).toEqual(['Com ajuda', 'Em dia']);
      expect(await titles(boss, { situation: 'completed' })).toEqual(['Encerrado']);
      expect(await titles(boss, { situation: 'unassigned' })).toEqual(['Admissão São José', 'Atrasado sem dono', 'Sem dono']);
    });

    it('combina busca, situação, setor e cursor', async () => {
      expect(await titles(boss, { q: 'atrasado', situation: 'unassigned' })).toEqual(['Atrasado sem dono']);
      expect(await titles(boss, { q: 'sao jose', sector: 'DP e RH' })).toEqual(['Admissão São José']);
      const seen: string[] = [];
      let cursor: string | null = null;
      do {
        const page: RunList = await ok<RunList>(boss, 'GET', `/api/processes?situation=attention&limit=2${cursor ? `&cursor=${cursor}` : ''}`);
        seen.push(...page.items.map((r) => r.title));
        cursor = page.nextCursor;
      } while (cursor);
      expect(seen.sort()).toEqual(['Admissão São José', 'Bloqueado', 'Em validação', 'Prazo próximo', 'Sem dono']);
    });

    it('RN-47: a busca e a situação não revelam processo de DP; outra organização não acha nada', async () => {
      expect(await titles(reader, { q: 'sao jose' })).toEqual(['Em dia']);
      expect(await titles(reader, { q: 'admissao' })).toEqual([]);
      expect(await titles(reader, { situation: 'unassigned' })).toEqual(['Atrasado sem dono', 'Sem dono']);
      expect(await titles(otherOwner, { q: 'sao jose' })).toEqual([]);
      expect(await titles(otherOwner, { q: 'Encerrado', situation: 'completed' })).toEqual([]);
    });

    it('RN-48: responsável suspenso deixa o processo sem responsável e em atenção', async () => {
      const [row] = await ctx.db.db.select({ revision: users.revision }).from(users).where(eq(users.id, helperId));
      expect((await send(boss, 'PATCH', `/api/admin/users/${helperId}`, { revision: row?.revision, status: 'suspended' })).statusCode).toBe(200);
      expect(await titles(boss, { q: 'com ajuda', situation: 'unassigned' })).toEqual(['Com ajuda']);
      expect(await titles(boss, { q: 'com ajuda', situation: 'attention' })).toEqual(['Com ajuda']);
      expect(await titles(boss, { situation: 'on_track' })).toEqual(['Em dia']);
    });

    it('400: busca acima de 120 caracteres ou situação desconhecida', async () => {
      expect((await send(boss, 'GET', `/api/processes?q=${'x'.repeat(121)}`)).statusCode).toBe(400);
      expect((await send(boss, 'GET', '/api/processes?situation=qualquer')).statusCode).toBe(400);
    });
  });

  describe('isolamento entre organizações', () => {
    it('a organização B não lê, altera, baixa nem remove o que é da A', async () => {
      const run = await create(owner);
      const fileId = json<FileBody>(await upload(owner, run.id, 'P14-1', SAMPLE_FILES.pdf)).id;
      expect((await ok<RunList>(otherOwner, 'GET', '/api/processes?limit=100')).items.map((r) => r.id)).not.toContain(run.id);
      expect((await send(otherOwner, 'GET', `/api/processes/${run.id}`)).statusCode).toBe(404);
      expect((await patchStep(otherOwner, run, 'P14-1', { revision: 1, notes: 'x' })).statusCode).toBe(404);
      expect((await upload(otherOwner, run.id, 'P14-1', SAMPLE_FILES.pdf)).statusCode).toBe(404);
      expect((await send(otherOwner, 'GET', `/api/processes/files/${fileId}`)).statusCode).toBe(404);
      expect((await send(otherOwner, 'DELETE', `/api/processes/files/${fileId}`)).statusCode).toBe(404);
      expect((await detail(owner, run.id)).files.map((f) => f.id)).toEqual([fileId]);
      // RN-48: usuário de outra organização não é responsável válido.
      expect((await patchStep(owner, run, 'P14-1', { revision: 1, assignee: otherOwner.userId })).statusCode).toBe(400);
      expect((await ok<{ items: { id: string }[] }>(otherOwner, 'GET', '/api/processes/assignees')).items.map((a) => a.id)).toEqual([otherOwner.userId]);
    });
  });

  it('RN-48: responsáveis = proprietário e usuários ativos; convidado recusado', async () => {
    const { items } = await ok<{ items: { id: string; name: string; role: string }[] }>(editor, 'GET', '/api/processes/assignees');
    expect(items[0]).toMatchObject({ id: owner.userId, role: 'owner' });
    expect(items.map((a) => a.id).sort()).toEqual([owner.userId, editor.userId, peopleViewer.userId, viewer.userId, outsider.userId].sort());
    expect(items.map((a) => a.id)).not.toContain(invitedId);

    const run = await create(owner);
    const invited = await patchStep(owner, run, 'P14-1', { revision: 1, assignee: invitedId });
    expect(invited.statusCode).toBe(400);
    expect(json<ErrorBody>(invited).error.details?.fields).toEqual([{ field: 'body.assignee', message: 'Selecione um usuário ativo ou deixe em aberto.' }]);
    const toOwner = json<Run>(await patchStep(owner, run, 'P14-1', { revision: 1, assignee: owner.userId }));
    expect(toOwner.steps[0]).toMatchObject({ assignee: owner.userId, assigneeName: 'Dona Teste' });
  });

  it('§8.1: a lista de responsáveis para em 500, com o proprietário primeiro (consulta real)', async () => {
    // Organização própria, para não mudar o que os outros testes veem.
    const thirdOwner = await accept((await seedOwner(ctx, 'dona-c@empresa.invalid')).token);
    const [ownerRow] = await ctx.db.db.select({ permissions: users.permissions, passwordHash: users.passwordHash }).from(users).where(eq(users.id, thirdOwner.userId));
    await ctx.db.db.insert(users).values(
      Array.from({ length: ASSIGNEES_LIMIT }, (_, i) => ({
        organizationId: thirdOwner.organizationId,
        name: `Membro ${String(i).padStart(3, '0')}`,
        email: `membro-${i}@lote.invalid`,
        status: 'active' as const,
        permissions: ownerRow!.permissions,
        passwordHash: ownerRow!.passwordHash, // ck_users__active_has_password
      })),
    );
    const { items } = await ok<{ items: { id: string; name: string; role: string }[] }>(thirdOwner, 'GET', '/api/processes/assignees');
    expect(items).toHaveLength(ASSIGNEES_LIMIT);
    expect(items[0]).toMatchObject({ id: thirdOwner.userId, role: 'owner' });
    expect(items.at(-1)?.name).toBe('Membro 498');
  });

  it('concorrência: revision antiga → 409 REVISION_CONFLICT, sem gravar', async () => {
    const run = await create(owner);
    await ok(owner, 'PATCH', `/api/processes/${run.id}/steps/P14-1`, { revision: 1, notes: 'primeira' });
    const stale = await patchStep(editor, run, 'P14-1', { revision: 1, notes: 'segunda' });
    expect(stale.statusCode).toBe(409);
    expect(json<ErrorBody>(stale).error.code).toBe('REVISION_CONFLICT');
    const current = await detail(owner, run.id);
    expect(current.revision).toBe(2);
    expect(current.steps[0]).toMatchObject({ notes: 'primeira' });
  });

  it('listagem paginada por cursor, mais recentes primeiro', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) {
      ctx.clock.advanceSeconds(60);
      ids.push((await create(otherOwner, 'P20', `Relacionamento ${i}`)).id);
    }
    const first = await ok<RunList>(otherOwner, 'GET', '/api/processes?limit=2');
    expect(first.items.map((r) => r.id)).toEqual([ids[2], ids[1]]);
    const second = await ok<RunList>(otherOwner, 'GET', `/api/processes?limit=2&cursor=${first.nextCursor}`);
    expect(second.items.map((r) => r.id)).toEqual([ids[0]]);
    expect(second.nextCursor).toBeNull();
  });

  it('catálogo: 25 modelos e 32 indicadores', async () => {
    const catalog = await ok<{ templates: unknown[]; indicators: unknown[] }>(viewer, 'GET', '/api/processes/catalog');
    expect(catalog.templates).toHaveLength(25);
    expect(catalog.indicators).toHaveLength(32);
  });

  it('/docs/json documenta as rotas de processos com escopos e erros', async () => {
    const doc = json<{ paths: Record<string, Record<string, { description?: string; responses?: Record<string, unknown>; requestBody?: unknown }>> }>(await ctx.app.inject({ method: 'GET', url: '/docs/json' }));
    expect(Object.keys(doc.paths)).toEqual(
      expect.arrayContaining([
        '/api/processes/',
        '/api/processes/catalog',
        '/api/processes/assignees',
        '/api/processes/{id}',
        '/api/processes/{id}/steps/{stepId}',
        '/api/processes/{id}/steps/{stepId}/files',
        '/api/processes/files/{fileId}',
      ]),
    );
    const uploadDoc = doc.paths['/api/processes/{id}/steps/{stepId}/files']?.post;
    expect(uploadDoc?.description).toContain('`processes:edit`');
    expect(Object.keys(uploadDoc?.responses ?? {})).toEqual(expect.arrayContaining(['201', '413', '415', '422']));
    expect(doc.paths['/api/processes/files/{fileId}']?.get?.description).toContain('`processes:view`');
    expect(doc.paths['/api/processes/files/{fileId}']?.delete?.responses).toHaveProperty('204');
  });
});
