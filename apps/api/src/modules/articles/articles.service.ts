import { randomUUID } from 'node:crypto';
import { InvalidObjectKeyError, type ObjectStorage } from '../../infra/storage/object-storage.js';
import { Errors } from '../../shared/errors.js';
import { detectFileMime, MAX_FILE_BYTES, sanitizeFileName, type FileDownload, type UploadedFile } from '../../shared/files.js';
import type { UserPrincipal } from '../access/principal.js';
import { diff } from '../audit/audit.service.js';
import type { ArticleFileRecord, ArticleRecord, ArticlesUnitOfWork, ArticleValues } from './articles.repository.js';
import { MAX_ARTICLES, MAX_FILES_PER_ARTICLE, type ArticleDto, type ArticleFileDto, type ArticleList, type CreateArticleInput, type ListArticlesQuery, type UpdateArticleInput } from './articles.schemas.js';

const NOT_FOUND = 'Artigo não encontrado.';
const FILE_NOT_FOUND = 'Arquivo não encontrado.';
const FILE_SIZE = 'Envie um arquivo de até 10 MB.';
const FILE_LIMIT = `Limite de ${MAX_FILES_PER_ARTICLE} arquivos por artigo.`;

type LoggerLike = { warn: (obj: object, msg: string) => void; error: (obj: object, msg: string) => void };

/** Só IDs do servidor, nunca o nome do arquivo (ADR-010/015). */
const articleFileKey = (organizationId: string, articleId: string, fileId: string) => `articles/${organizationId}/${articleId}/${fileId}`;

const toFileDto = (f: ArticleFileRecord): ArticleFileDto => ({ id: f.id, name: f.name, mime: f.mime, sizeBytes: f.sizeBytes, createdAt: f.createdAt.toISOString() });
const SLUG_MAX = 60;

export function toArticleDto(a: ArticleRecord, files: readonly ArticleFileRecord[]): ArticleDto {
  return {
    id: a.slug,
    title: a.title,
    category: a.category,
    icon: a.icon,
    color: a.color,
    minutes: a.minutes,
    summary: a.summary,
    intro: a.intro,
    sections: a.sections,
    files: files.filter((f) => f.articleId === a.id).map(toFileDto),
    active: a.active,
    revision: a.revision,
    createdAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
  };
}

/** RN-80: endereço a partir do título ("Câmeras sem imagem" → `cameras-sem-imagem`), com `-2`, `-3`… se já existir. */
export function slugFor(title: string, taken: ReadonlySet<string>): string {
  const clean = (s: string) => s.replace(/^-+|-+$/g, '');
  const folded = title.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const base = clean(clean(folded).slice(0, SLUG_MAX)) || 'artigo';
  let slug = base;
  for (let n = 2; taken.has(slug); n++) {
    const suffix = `-${n}`;
    slug = clean(base.slice(0, SLUG_MAX - suffix.length)) + suffix;
  }
  return slug;
}

/** O que vai para a auditoria: a identificação do artigo, sem o texto (introdução e seções). */
const auditView = ({ title, category, icon, color, minutes, summary, active }: ArticleValues) => ({ title, category, icon, color, minutes, summary, active });

/** Mesmo conteúdo, qualquer que seja a ordem das chaves (o jsonb não a preserva). */
const sectionsKey = (sections: ArticleValues['sections']) => JSON.stringify(sections.map((s) => [s.title, 'items' in s ? s.items : s.text]));

/** Casos de uso dos Artigos 360 (docs/spec/artigos-visao-geral.md, RF-70 e RF-72 a RF-75). */
export class ArticlesService {
  constructor(
    private readonly uow: ArticlesUnitOfWork,
    private readonly storage: ObjectStorage,
    private readonly log: LoggerLike,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** RF-70. RN-81: só quem edita vê os desativados. */
  async list(actor: UserPrincipal, { status }: ListArticlesQuery): Promise<ArticleList> {
    if (status !== 'active' && !canEdit(actor)) throw Errors.forbidden();
    const rows = await this.uow.repo.list(actor.organizationId, { active: status === 'all' ? undefined : status === 'active', take: MAX_ARTICLES });
    const files = await this.uow.repo.listFiles(actor.organizationId, rows.map((r) => r.id));
    return { items: rows.map((row) => toArticleDto(row, files)) };
  }

  /** RF-70. RN-81: para quem só lê, artigo desativado é como inexistente. */
  async get(actor: UserPrincipal, id: string): Promise<ArticleDto> {
    return this.withFiles(await this.findVisible(actor, id));
  }

  /** RF-72: criar, com o endereço tirado do título (RN-80) e o teto da RN-82. */
  async create(actor: UserPrincipal, input: CreateArticleInput): Promise<ArticleDto> {
    const now = this.clock();
    const created = await this.uow.run(async ({ repo, audit }) => {
      const taken = await repo.listSlugs(actor.organizationId);
      if (taken.length >= MAX_ARTICLES) throw Errors.unprocessable(`O limite é de ${MAX_ARTICLES} artigos. Exclua um artigo antes de criar outro.`);
      const row = await repo.insert({ ...input, organizationId: actor.organizationId, slug: slugFor(input.title, new Set(taken)), at: now });
      await audit(actor, { action: 'article.created', entityType: 'article', entityId: row.slug, after: auditView(row) });
      return row;
    });
    return toArticleDto(created, []);
  }

  /** RF-73: altera o conteúdo e ativa ou desativa. Sem mudança real, nada é gravado e a `revision` fica igual. */
  async update(actor: UserPrincipal, id: string, { revision, ...fields }: UpdateArticleInput): Promise<ArticleDto> {
    const now = this.clock();
    const updated = await this.uow.run(async ({ repo, audit }) => {
      const current = await repo.findBySlug(actor.organizationId, id);
      if (!current) throw Errors.notFound(NOT_FOUND);
      if (current.revision !== revision) throw Errors.revision();

      const patch = Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as Partial<ArticleValues>;
      const next: ArticleValues = { ...current, ...patch };
      const textChanged = next.intro !== current.intro || sectionsKey(next.sections) !== sectionsKey(current.sections);
      const { active: wasActive, ...before } = auditView(current);
      const { active: isActive, ...after } = auditView(next);
      const changes = diff(before, after);
      const contentChanged = textChanged || Object.keys(changes.after).length > 0;
      if (!contentChanged && wasActive === isActive) return current;

      const row = await repo.update(actor.organizationId, id, revision, patch, now);
      if (!row) throw Errors.revision();
      if (contentChanged) {
        await audit(actor, {
          action: 'article.updated',
          entityType: 'article',
          entityId: id,
          before: changes.before,
          after: { ...changes.after, ...(textChanged ? { textChanged: true } : {}) },
        });
      }
      if (wasActive !== isActive) {
        await audit(actor, {
          action: isActive ? 'article.activated' : 'article.deactivated',
          entityType: 'article',
          entityId: id,
          before: { title: row.title, active: wasActive },
          after: { title: row.title, active: isActive },
        });
      }
      return row;
    });
    return this.withFiles(updated);
  }

  /** RF-74: exclusão definitiva. Para tirar do ar sem perder o texto, desative (RF-73). */
  async delete(actor: UserPrincipal, id: string): Promise<void> {
    const files = await this.uow.run(async ({ repo, audit }) => {
      // Travado: um envio simultâneo espera e, sem o artigo, apaga o próprio arquivo.
      const article = await repo.findBySlug(actor.organizationId, id, { forUpdate: true });
      if (!article) throw Errors.notFound(NOT_FOUND);
      const attached = await repo.listFiles(actor.organizationId, [article.id]);
      await repo.delete(actor.organizationId, id);
      await audit(actor, { action: 'article.deleted', entityType: 'article', entityId: id, before: { ...auditView(article), files: attached.length } });
      return attached;
    });
    for (const file of files) await this.deleteObject(file);
  }

  /** RF-75: anexa imagem ou PDF (RN-84). Não muda a `revision` do artigo. */
  async uploadFile(actor: UserPrincipal, id: string, file: UploadedFile): Promise<ArticleFileDto> {
    const org = actor.organizationId;
    const article = await this.uow.repo.findBySlug(org, id);
    if (!article) throw Errors.notFound(NOT_FOUND);
    if (file.bytes.length === 0) throw Errors.validation(FILE_SIZE, { fields: [{ field: 'body.file', message: FILE_SIZE }] });
    if (file.bytes.length > MAX_FILE_BYTES) throw Errors.payloadTooLarge(FILE_SIZE);
    const mime = detectFileMime(file.bytes);
    if (!mime) throw Errors.unsupportedMediaType('Formato não aceito. Use PDF, JPG, PNG ou WebP.');
    if ((await this.uow.repo.listFiles(org, [article.id])).length >= MAX_FILES_PER_ARTICLE) throw Errors.unprocessable(FILE_LIMIT);

    const fileId = randomUUID();
    const row: ArticleFileRecord = {
      id: fileId,
      organizationId: org,
      articleId: article.id,
      objectKey: articleFileKey(org, article.id, fileId),
      name: sanitizeFileName(file.filename),
      mime,
      sizeBytes: file.bytes.length,
      uploadedBy: actor.userId,
      createdAt: this.clock(),
    };
    await this.storageCall('put', fileId, () => this.storage.put(row.objectKey, file.bytes, mime));
    try {
      const saved = await this.uow.run(async ({ repo, audit }) => {
        // Trava o artigo e reconta: dois envios simultâneos não passam do limite.
        if (!(await repo.findBySlug(org, id, { forUpdate: true }))) throw Errors.notFound(NOT_FOUND);
        if ((await repo.listFiles(org, [article.id])).length >= MAX_FILES_PER_ARTICLE) throw Errors.unprocessable(FILE_LIMIT);
        const inserted = await repo.insertFile(row);
        await audit(actor, { action: 'article.file_uploaded', entityType: 'article_file', entityId: fileId, after: fileAudit(id, row) });
        return inserted;
      });
      return toFileDto(saved);
    } catch (error) {
      await this.deleteObject(row);
      throw error;
    }
  }

  /** RF-75: o arquivo, para quem pode ler o artigo (RN-81). */
  async openFile(actor: UserPrincipal, id: string, fileId: string): Promise<FileDownload> {
    const article = await this.findVisible(actor, id);
    const file = (await this.uow.repo.listFiles(actor.organizationId, [article.id])).find((f) => f.id === fileId);
    if (!file) throw Errors.notFound(FILE_NOT_FOUND);
    const object = await this.storageCall('get', fileId, () => this.storage.get(file.objectKey));
    if (!object) {
      this.log.warn({ fileId }, 'article_file_object_missing');
      throw Errors.notFound('Arquivo não disponível.');
    }
    return { body: object.body, mime: file.mime, name: file.name, size: object.size };
  }

  /** RF-75: remove o registro e, depois do commit, o arquivo. */
  async deleteFile(actor: UserPrincipal, id: string, fileId: string): Promise<void> {
    const org = actor.organizationId;
    const removed = await this.uow.run(async ({ repo, audit }) => {
      const article = await repo.findBySlug(org, id);
      const file = article && (await repo.deleteFile(org, article.id, fileId));
      if (!file) throw Errors.notFound(FILE_NOT_FOUND);
      await audit(actor, { action: 'article.file_deleted', entityType: 'article_file', entityId: fileId, before: fileAudit(id, file) });
      return file;
    });
    await this.deleteObject(removed);
  }

  // ───────────────────────────── apoio ─────────────────────────────

  private async findVisible(actor: UserPrincipal, id: string): Promise<ArticleRecord> {
    const row = await this.uow.repo.findBySlug(actor.organizationId, id);
    if (!row || (!row.active && !canEdit(actor))) throw Errors.notFound(NOT_FOUND);
    return row;
  }

  private async withFiles(row: ArticleRecord): Promise<ArticleDto> {
    return toArticleDto(row, await this.uow.repo.listFiles(row.organizationId, [row.id]));
  }

  /** O registro já saiu do banco (ou nem entrou): falhar aqui deixa só um órfão, que fica no log. */
  private async deleteObject(file: ArticleFileRecord): Promise<void> {
    await this.storage.delete(file.objectKey).catch((err: unknown) => this.log.error({ err, fileId: file.id }, 'article_file_object_delete_failed'));
  }

  /** Falha do armazenamento → 503. Chave inválida é erro de programação e continua 500. */
  private async storageCall<T>(op: 'put' | 'get', fileId: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof InvalidObjectKeyError) throw err;
      this.log.error({ err, op, fileId }, 'article_storage_failed');
      throw Errors.unavailable('Armazenamento de arquivos indisponível. Tente novamente.');
    }
  }
}

const fileAudit = (articleId: string, f: ArticleFileRecord) => ({ articleId, name: f.name, mime: f.mime, sizeBytes: f.sizeBytes });

const canEdit = (actor: UserPrincipal) => actor.scopes.has('articles:edit');
