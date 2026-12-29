import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { articleFiles, articles, type ArticleSectionValue } from '../../infra/db/schema/index.js';
import type { UploadMime } from '../../shared/files.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';

export interface ArticleValues {
  title: string;
  category: string;
  icon: string;
  color: 'gold' | 'mint' | null;
  minutes: number;
  summary: string;
  intro: string;
  sections: ArticleSectionValue[];
  active: boolean;
}

export interface ArticleRecord extends ArticleValues {
  /** Chave interna, usada só pelos arquivos. Não sai na API. */
  id: string;
  organizationId: string;
  /** O `id` da API (RN-80). */
  slug: string;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ArticleFileRecord {
  id: string;
  organizationId: string;
  articleId: string;
  objectKey: string;
  name: string;
  mime: UploadMime;
  sizeBytes: number;
  uploadedBy: string | null;
  createdAt: Date;
}

export type NewArticle = ArticleValues & { organizationId: string; slug: string; at: Date };

export interface ArticlesRepository {
  /** Na ordem de criação. `active` ausente = todos. */
  list(organizationId: string, filter: { active?: boolean; take: number }): Promise<ArticleRecord[]>;
  /** `forUpdate` trava o artigo até o fim da transação. */
  findBySlug(organizationId: string, slug: string, opts?: { forUpdate?: boolean }): Promise<ArticleRecord | null>;
  /** Todos os endereços em uso, inclusive de artigos desativados. */
  listSlugs(organizationId: string): Promise<string[]>;
  insert(row: NewArticle): Promise<ArticleRecord>;
  /** `null` = a `revision` divergiu (ou o artigo não existe mais): nada foi gravado. */
  update(organizationId: string, slug: string, expectedRevision: number, patch: Partial<ArticleValues>, at: Date): Promise<ArticleRecord | null>;
  /** Devolve o artigo apagado; `null` = não existia. Os registros dos arquivos saem junto (cascade). */
  delete(organizationId: string, slug: string): Promise<ArticleRecord | null>;
  /** Arquivos dos artigos, na ordem de envio. */
  listFiles(organizationId: string, articleIds: string[]): Promise<ArticleFileRecord[]>;
  insertFile(row: ArticleFileRecord): Promise<ArticleFileRecord>;
  deleteFile(organizationId: string, articleId: string, fileId: string): Promise<ArticleFileRecord | null>;
}

export interface ArticlesTxScope {
  repo: ArticlesRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

/** Unidade de trabalho: tudo dentro de `run` é uma transação (inclusive a auditoria). */
export interface ArticlesUnitOfWork {
  repo: ArticlesRepository;
  run<T>(fn: (scope: ArticlesTxScope) => Promise<T>): Promise<T>;
}

const columns = {
  id: articles.id,
  organizationId: articles.organizationId,
  slug: articles.slug,
  title: articles.title,
  category: articles.category,
  icon: articles.icon,
  color: articles.color,
  minutes: articles.minutes,
  summary: articles.summary,
  intro: articles.intro,
  sections: articles.sections,
  active: articles.active,
  revision: articles.revision,
  createdAt: articles.createdAt,
  updatedAt: articles.updatedAt,
};

export class DrizzleArticlesRepository implements ArticlesRepository {
  constructor(private readonly db: DbOrTx) {}

  async list(organizationId: string, filter: { active?: boolean; take: number }) {
    return this.db
      .select(columns)
      .from(articles)
      .where(and(eq(articles.organizationId, organizationId), filter.active === undefined ? undefined : eq(articles.active, filter.active)))
      .orderBy(asc(articles.createdAt), asc(articles.id))
      .limit(filter.take);
  }

  async findBySlug(organizationId: string, slug: string, opts: { forUpdate?: boolean } = {}) {
    const query = this.db.select(columns).from(articles).where(this.key(organizationId, slug)).limit(1);
    const [row] = await (opts.forUpdate ? query.for('update') : query);
    return row ?? null;
  }

  async listSlugs(organizationId: string) {
    const rows = await this.db.select({ slug: articles.slug }).from(articles).where(eq(articles.organizationId, organizationId));
    return rows.map((r) => r.slug);
  }

  async insert({ at, ...row }: NewArticle) {
    const [created] = await this.db.insert(articles).values({ ...row, createdAt: at, updatedAt: at }).returning(columns);
    if (!created) throw new Error('insert_returned_no_rows');
    return created;
  }

  async update(organizationId: string, slug: string, expectedRevision: number, patch: Partial<ArticleValues>, at: Date) {
    const [row] = await this.db
      .update(articles)
      .set({ ...patch, revision: sql`${articles.revision} + 1`, updatedAt: at })
      .where(and(this.key(organizationId, slug), eq(articles.revision, expectedRevision)))
      .returning(columns);
    return row ?? null;
  }

  async delete(organizationId: string, slug: string) {
    const [row] = await this.db.delete(articles).where(this.key(organizationId, slug)).returning(columns);
    return row ?? null;
  }

  async listFiles(organizationId: string, articleIds: string[]) {
    if (!articleIds.length) return [];
    return this.db
      .select()
      .from(articleFiles)
      .where(and(eq(articleFiles.organizationId, organizationId), inArray(articleFiles.articleId, articleIds)))
      .orderBy(asc(articleFiles.createdAt), asc(articleFiles.id));
  }

  async insertFile(row: ArticleFileRecord) {
    const [created] = await this.db.insert(articleFiles).values(row).returning();
    if (!created) throw new Error('insert_returned_no_rows');
    return created;
  }

  async deleteFile(organizationId: string, articleId: string, fileId: string) {
    const [row] = await this.db
      .delete(articleFiles)
      .where(and(eq(articleFiles.organizationId, organizationId), eq(articleFiles.articleId, articleId), eq(articleFiles.id, fileId)))
      .returning();
    return row ?? null;
  }

  private key(organizationId: string, slug: string) {
    return and(eq(articles.organizationId, organizationId), eq(articles.slug, slug));
  }
}

export function createArticlesUnitOfWork(db: Database): ArticlesUnitOfWork {
  return {
    repo: new DrizzleArticlesRepository(db),
    run: (fn) =>
      db.transaction((tx) => fn({ repo: new DrizzleArticlesRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
