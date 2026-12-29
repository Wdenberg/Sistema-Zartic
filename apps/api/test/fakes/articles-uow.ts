import { randomUUID } from 'node:crypto';
import type { ArticleFileRecord, ArticleRecord, ArticlesRepository, ArticlesTxScope, ArticlesUnitOfWork, ArticleValues, NewArticle } from '../../src/modules/articles/articles.repository.js';
import type { AuditActor, AuditEntry } from '../../src/modules/audit/audit.service.js';

class FakeArticlesRepository implements ArticlesRepository {
  constructor(
    private readonly rows: ArticleRecord[],
    private readonly files: ArticleFileRecord[],
  ) {}

  private index(organizationId: string, slug: string) {
    return this.rows.findIndex((r) => r.organizationId === organizationId && r.slug === slug);
  }

  async list(organizationId: string, filter: { active?: boolean; take: number }) {
    return this.rows.filter((r) => r.organizationId === organizationId && (filter.active === undefined || r.active === filter.active)).slice(0, filter.take);
  }
  async findBySlug(organizationId: string, slug: string) {
    return this.rows[this.index(organizationId, slug)] ?? null;
  }
  async listSlugs(organizationId: string) {
    return this.rows.filter((r) => r.organizationId === organizationId).map((r) => r.slug);
  }
  async insert({ at, ...row }: NewArticle) {
    const created: ArticleRecord = { ...row, id: randomUUID(), revision: 1, createdAt: at, updatedAt: at };
    this.rows.push(created);
    return created;
  }
  async update(organizationId: string, slug: string, expectedRevision: number, patch: Partial<ArticleValues>, at: Date) {
    const i = this.index(organizationId, slug);
    const current = this.rows[i];
    if (!current || current.revision !== expectedRevision) return null;
    const next = { ...current, ...patch, revision: current.revision + 1, updatedAt: at };
    this.rows[i] = next;
    return next;
  }
  async delete(organizationId: string, slug: string) {
    const i = this.index(organizationId, slug);
    return i < 0 ? null : (this.rows.splice(i, 1)[0] ?? null);
  }
  async listFiles(organizationId: string, articleIds: string[]) {
    return this.files.filter((f) => f.organizationId === organizationId && articleIds.includes(f.articleId));
  }
  async insertFile(row: ArticleFileRecord) {
    this.files.push(row);
    return row;
  }
  async deleteFile(organizationId: string, articleId: string, fileId: string) {
    const i = this.files.findIndex((f) => f.organizationId === organizationId && f.articleId === articleId && f.id === fileId);
    return i < 0 ? null : (this.files.splice(i, 1)[0] ?? null);
  }
}

export class FakeArticlesUnitOfWork implements ArticlesUnitOfWork {
  readonly rows: ArticleRecord[] = [];
  readonly files: ArticleFileRecord[] = [];
  readonly audit: { actor: AuditActor; entry: AuditEntry }[] = [];
  readonly repo: ArticlesRepository = new FakeArticlesRepository(this.rows, this.files);

  run<T>(fn: (scope: ArticlesTxScope) => Promise<T>): Promise<T> {
    return fn({ repo: this.repo, audit: async (actor, entry) => void this.audit.push({ actor, entry }) });
  }
}
