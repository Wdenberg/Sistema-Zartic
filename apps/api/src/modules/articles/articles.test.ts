import { beforeEach, describe, expect, it } from 'vitest';
import { FakeArticlesUnitOfWork } from '../../../test/fakes/articles-uow.js';
import { SAMPLE_FILES } from '../../../test/fixtures/processes/files.js';
import { MemoryObjectStorage } from '../../../test/fakes/memory-storage.js';
import { fakeClock, type FakeClock } from '../../../test/fakes/clock.js';
import type { AppError } from '../../shared/errors.js';
import type { Scope } from '../access/permissions.js';
import type { UserPrincipal } from '../access/principal.js';
import { initialArticles, loadArticles } from './articles.content.js';
import content from './content/articles.json' with { type: 'json' };
import { createArticleBodySchema, MAX_ARTICLES, MAX_FILES_PER_ARTICLE, updateArticleBodySchema } from './articles.schemas.js';
import { ArticlesService, slugFor } from './articles.service.js';

const ORG_A = '00000000-0000-4000-8000-00000000000a';
const ORG_B = '00000000-0000-4000-8000-00000000000b';
const principal = (organizationId: string, scopes: Scope[]): UserPrincipal => ({
  kind: 'user', userId: '00000000-0000-4000-8000-000000000001', organizationId, name: 'Pessoa', email: 'pessoa@empresa.invalid', role: 'member', scopes: new Set(scopes), sessionId: 's1',
});
const editor = principal(ORG_A, ['articles:view', 'articles:edit']);
const reader = principal(ORG_A, ['articles:view']);
const other = principal(ORG_B, ['articles:view', 'articles:edit']);

const body = (patch: Record<string, unknown> = {}) =>
  createArticleBodySchema.parse({
    title: 'Câmeras sem imagem?', category: 'CFTV', minutes: 2, summary: 'Resumo fictício.', intro: 'Introdução fictícia.',
    sections: [{ title: 'Passos', items: ['Um.', 'Dois.'] }, { title: 'Depois', text: 'Parágrafo.' }],
    ...patch,
  });
const errorOf = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e as AppError).code);

describe('conteúdo inicial (RN-83)', () => {
  const clone = () => structuredClone(content) as unknown as Record<string, unknown>[];

  it('o arquivo é válido e vira os 8 artigos da organização nova, em ordem crescente de criação', () => {
    const at = new Date('2026-12-24T12:00:00.000Z');
    const rows = initialArticles(ORG_A, at);
    expect(rows.map((a) => a.slug)).toEqual(['acesso', 'cameras', 'chamado', 'portao', 'pendencias', 'rede', 'cadastro', 'privacidade']);
    expect(rows.every((a) => a.organizationId === ORG_A && a.active)).toBe(true);
    expect(rows.map((a) => a.at.getTime() - at.getTime())).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('conteúdo inválido ou com id repetido é recusado, com o caminho do erro', () => {
    const missingTitle = clone();
    delete missingTitle[1]?.title;
    expect(() => loadArticles(missingTitle)).toThrow(/content\/articles\.json[\s\S]*title/);
    const repeated = clone();
    if (repeated[1]) repeated[1].id = 'acesso';
    expect(() => loadArticles(repeated)).toThrow(/Id de artigo repetido: acesso/);
  });
});

describe('slugFor (RN-80)', () => {
  it('sem acento, em minúsculas, com hífen; repetido ganha sufixo; sem letra vira "artigo"', () => {
    expect(slugFor('  Câmeras sem imagem: e agora? ', new Set())).toBe('cameras-sem-imagem-e-agora');
    expect(slugFor('Rede', new Set(['rede', 'rede-2']))).toBe('rede-3');
    expect(slugFor('???', new Set())).toBe('artigo');
  });

  it('nunca passa de 60 caracteres, nem com sufixo', () => {
    const base = slugFor('a'.repeat(200), new Set());
    expect(base).toHaveLength(60);
    const second = slugFor('a'.repeat(200), new Set([base]));
    expect(second).toHaveLength(60);
    expect(second.endsWith('a-2')).toBe(true);
  });
});

describe('ArticlesService', () => {
  let uow: FakeArticlesUnitOfWork;
  let clock: FakeClock;
  let service: ArticlesService;
  let storage: MemoryObjectStorage;
  let logged: string[];
  beforeEach(() => {
    uow = new FakeArticlesUnitOfWork();
    clock = fakeClock();
    storage = new MemoryObjectStorage();
    logged = [];
    const log = (_: object, msg: string) => void logged.push(msg);
    service = new ArticlesService(uow, storage, { warn: log, error: log }, clock);
  });
  const actions = () => uow.audit.map((a) => a.entry.action);

  it('cria com o endereço do título, os padrões e a auditoria sem o texto', async () => {
    const created = await service.create(editor, body());
    expect(created).toMatchObject({ id: 'cameras-sem-imagem', icon: 'book', color: null, active: true, revision: 1, createdAt: clock().toISOString() });
    expect((await service.create(editor, body())).id).toBe('cameras-sem-imagem-2');
    expect(actions()).toEqual(['article.created', 'article.created']);
    expect(uow.audit[0]?.entry).toMatchObject({ entityId: 'cameras-sem-imagem', after: { title: 'Câmeras sem imagem?' } });
    expect(JSON.stringify(uow.audit)).not.toContain('Introdução fictícia');
  });

  it('RN-82: no teto de artigos, criar → 422', async () => {
    for (let i = 0; i < MAX_ARTICLES; i++) await uow.repo.insert({ ...body(), organizationId: ORG_A, slug: `a-${i}`, at: clock() });
    expect(await errorOf(service.create(editor, body()))).toBe('UNPROCESSABLE');
    // O teto é por organização.
    expect((await service.create(other, body())).id).toBe('cameras-sem-imagem');
  });

  it('RN-81: o desativado some para quem só lê; quem edita o vê e o filtra', async () => {
    const { id } = await service.create(editor, body({ active: false }));
    await service.create(editor, body({ title: 'Rede' }));
    const ids = async (actor: UserPrincipal, status: 'active' | 'inactive' | 'all') => (await service.list(actor, { status })).items.map((a) => a.id);
    expect(await ids(reader, 'active')).toEqual(['rede']);
    expect(await ids(editor, 'active')).toEqual(['rede']);
    expect(await ids(editor, 'inactive')).toEqual([id]);
    expect(await ids(editor, 'all')).toEqual([id, 'rede']);
    expect(await errorOf(service.list(reader, { status: 'inactive' }))).toBe('FORBIDDEN');
    expect(await errorOf(service.list(reader, { status: 'all' }))).toBe('FORBIDDEN');
    expect(await errorOf(service.get(reader, id))).toBe('NOT_FOUND');
    expect((await service.get(editor, id)).active).toBe(false);
  });

  it('altera só o que veio, mantém o endereço e audita a diferença', async () => {
    const { id } = await service.create(editor, body());
    const updated = await service.update(editor, id, updateArticleBodySchema.parse({ revision: 1, title: 'Outro título', intro: 'Texto novo.' }));
    expect(updated).toMatchObject({ id, title: 'Outro título', intro: 'Texto novo.', category: 'CFTV', revision: 2 });
    expect(uow.audit[1]?.entry).toEqual({
      action: 'article.updated', entityType: 'article', entityId: id,
      before: { title: 'Câmeras sem imagem?' }, after: { title: 'Outro título', textChanged: true },
    });
  });

  it('desativar e reativar têm ações próprias; junto com conteúdo, saem as duas', async () => {
    const { id } = await service.create(editor, body());
    await service.update(editor, id, { revision: 1, active: false });
    await service.update(editor, id, { revision: 2, active: true, minutes: 5 });
    expect(actions().slice(1)).toEqual(['article.deactivated', 'article.updated', 'article.activated']);
  });

  it('sem mudança real não grava, não versiona e não audita', async () => {
    const { id } = await service.create(editor, body());
    const same = await service.update(editor, id, { revision: 1, title: 'Câmeras sem imagem?', active: true, sections: body().sections });
    expect(same.revision).toBe(1);
    expect(actions()).toEqual(['article.created']);
  });

  it('revision divergente → REVISION_CONFLICT; inexistente → NOT_FOUND', async () => {
    const { id } = await service.create(editor, body());
    await service.update(editor, id, { revision: 1, minutes: 9 });
    expect(await errorOf(service.update(editor, id, { revision: 1, minutes: 10 }))).toBe('REVISION_CONFLICT');
    expect(await errorOf(service.update(editor, 'nao-existe', { revision: 1, minutes: 10 }))).toBe('NOT_FOUND');
  });

  it('exclui de vez e audita; excluir de novo → NOT_FOUND', async () => {
    const { id } = await service.create(editor, body());
    await service.delete(editor, id);
    expect(uow.rows).toHaveLength(0);
    expect(uow.audit[1]?.entry).toMatchObject({ action: 'article.deleted', entityId: id, before: { title: 'Câmeras sem imagem?' } });
    expect(await errorOf(service.delete(editor, id))).toBe('NOT_FOUND');
  });

  describe('imagens e PDF (RF-75, RN-84)', () => {
    const pdf = { filename: 'Manual.pdf', bytes: SAMPLE_FILES.pdf };
    const setup = async () => (await service.create(editor, body())).id;

    it('anexa: guarda o arquivo com chave do servidor, aparece no artigo sem mudar a revision, e audita', async () => {
      const id = await setup();
      const file = await service.uploadFile(editor, id, { filename: '../../foto.pdf', bytes: SAMPLE_FILES.png });
      expect(file).toMatchObject({ name: 'foto.pdf', mime: 'image/png', sizeBytes: SAMPLE_FILES.png.length });
      expect([...storage.objects.keys()]).toEqual([`articles/${ORG_A}/${uow.rows[0]?.id}/${file.id}`]);
      expect(await service.get(reader, id)).toMatchObject({ revision: 1, files: [file] });
      expect((await service.list(reader, { status: 'active' })).items[0]?.files).toEqual([file]);
      expect(uow.audit.at(-1)?.entry).toEqual({
        action: 'article.file_uploaded', entityType: 'article_file', entityId: file.id,
        after: { articleId: id, name: 'foto.pdf', mime: 'image/png', sizeBytes: SAMPLE_FILES.png.length },
      });
    });

    it('recusa vazio, grande demais, tipo não aceito, acima do limite e artigo inexistente, sem guardar nada', async () => {
      const id = await setup();
      expect(await errorOf(service.uploadFile(editor, id, { filename: 'a', bytes: new Uint8Array() }))).toBe('VALIDATION_ERROR');
      expect(await errorOf(service.uploadFile(editor, id, { filename: 'a', bytes: new Uint8Array(10 * 1024 * 1024 + 1) }))).toBe('PAYLOAD_TOO_LARGE');
      expect(await errorOf(service.uploadFile(editor, id, { filename: 'a.pdf', bytes: SAMPLE_FILES.exe }))).toBe('UNSUPPORTED_MEDIA_TYPE');
      expect(await errorOf(service.uploadFile(editor, 'nao-existe', pdf))).toBe('NOT_FOUND');
      expect(await errorOf(service.uploadFile(other, id, pdf))).toBe('NOT_FOUND');
      expect(storage.objects.size).toBe(0);
      for (let i = 0; i < MAX_FILES_PER_ARTICLE; i++) await service.uploadFile(editor, id, pdf);
      expect(await errorOf(service.uploadFile(editor, id, pdf))).toBe('UNPROCESSABLE');
      expect(storage.objects.size).toBe(MAX_FILES_PER_ARTICLE);
    });

    it('armazenamento fora do ar → SERVICE_UNAVAILABLE; falha ao gravar no banco apaga o arquivo', async () => {
      const id = await setup();
      storage.failNext.put = new Error('disco cheio');
      expect(await errorOf(service.uploadFile(editor, id, pdf))).toBe('SERVICE_UNAVAILABLE');
      expect(logged).toEqual(['article_storage_failed']);
      uow.repo.insertFile = () => Promise.reject(new Error('banco'));
      await expect(service.uploadFile(editor, id, pdf)).rejects.toThrow('banco');
      expect(storage.objects.size).toBe(0);
    });

    it('abre para quem lê; de artigo desativado, só para quem edita; sem o objeto → NOT_FOUND com log', async () => {
      const id = await setup();
      const { id: fileId } = await service.uploadFile(editor, id, pdf);
      expect(await service.openFile(reader, id, fileId)).toMatchObject({ mime: 'application/pdf', name: 'Manual.pdf', size: SAMPLE_FILES.pdf.length });
      expect(await errorOf(service.openFile(other, id, fileId))).toBe('NOT_FOUND');
      await service.update(editor, id, { revision: 1, active: false });
      expect(await errorOf(service.openFile(reader, id, fileId))).toBe('NOT_FOUND');
      expect((await service.openFile(editor, id, fileId)).name).toBe('Manual.pdf');
      storage.objects.clear();
      expect(await errorOf(service.openFile(editor, id, fileId))).toBe('NOT_FOUND');
      expect(logged).toEqual(['article_file_object_missing']);
    });

    it('remover o arquivo ou excluir o artigo apaga os objetos; falha ao apagar não desfaz e fica no log', async () => {
      const id = await setup();
      const first = await service.uploadFile(editor, id, pdf);
      await service.uploadFile(editor, id, pdf);
      expect(await errorOf(service.deleteFile(other, id, first.id))).toBe('NOT_FOUND');
      await service.deleteFile(editor, id, first.id);
      expect(storage.objects.size).toBe(1);
      expect(uow.audit.at(-1)?.entry).toMatchObject({ action: 'article.file_deleted', entityId: first.id });
      expect(await errorOf(service.deleteFile(editor, id, first.id))).toBe('NOT_FOUND');
      storage.failNext.delete = new Error('disco');
      await service.delete(editor, id);
      expect(logged).toEqual(['article_file_object_delete_failed']);
      expect(uow.audit.at(-1)?.entry).toMatchObject({ action: 'article.deleted', before: { files: 1 } });
    });
  });
});
