import { beforeEach, describe, expect, it } from 'vitest';
import { FakeArticlesUnitOfWork } from '../../../test/fakes/articles-uow.js';
import { fakeClock, type FakeClock } from '../../../test/fakes/clock.js';
import type { AppError } from '../../shared/errors.js';
import type { Scope } from '../access/permissions.js';
import type { UserPrincipal } from '../access/principal.js';
import { initialArticles, loadArticles } from './articles.content.js';
import content from './content/articles.json' with { type: 'json' };
import { createArticleBodySchema, MAX_ARTICLES, updateArticleBodySchema } from './articles.schemas.js';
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
  beforeEach(() => {
    uow = new FakeArticlesUnitOfWork();
    clock = fakeClock();
    service = new ArticlesService(uow, clock);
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
});
