import { Errors } from '../../shared/errors.js';
import type { UserPrincipal } from '../access/principal.js';
import { diff } from '../audit/audit.service.js';
import type { ArticleRecord, ArticlesUnitOfWork, ArticleValues } from './articles.repository.js';
import { MAX_ARTICLES, type ArticleDto, type ArticleList, type CreateArticleInput, type ListArticlesQuery, type UpdateArticleInput } from './articles.schemas.js';

const NOT_FOUND = 'Artigo não encontrado.';
const SLUG_MAX = 60;

export function toArticleDto(a: ArticleRecord): ArticleDto {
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

/** Casos de uso dos Artigos 360 (docs/spec/artigos-visao-geral.md, RF-70 a RF-74). */
export class ArticlesService {
  constructor(
    private readonly uow: ArticlesUnitOfWork,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** RF-70. RN-81: só quem edita vê os desativados. */
  async list(actor: UserPrincipal, { status }: ListArticlesQuery): Promise<ArticleList> {
    if (status !== 'active' && !canEdit(actor)) throw Errors.forbidden();
    const rows = await this.uow.repo.list(actor.organizationId, { active: status === 'all' ? undefined : status === 'active', take: MAX_ARTICLES });
    return { items: rows.map(toArticleDto) };
  }

  /** RF-70. RN-81: para quem só lê, artigo desativado é como inexistente. */
  async get(actor: UserPrincipal, id: string): Promise<ArticleDto> {
    const row = await this.uow.repo.findBySlug(actor.organizationId, id);
    if (!row || (!row.active && !canEdit(actor))) throw Errors.notFound(NOT_FOUND);
    return toArticleDto(row);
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
    return toArticleDto(created);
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
    return toArticleDto(updated);
  }

  /** RF-74: exclusão definitiva. Para tirar do ar sem perder o texto, desative (RF-73). */
  async delete(actor: UserPrincipal, id: string): Promise<void> {
    await this.uow.run(async ({ repo, audit }) => {
      const removed = await repo.delete(actor.organizationId, id);
      if (!removed) throw Errors.notFound(NOT_FOUND);
      await audit(actor, { action: 'article.deleted', entityType: 'article', entityId: id, before: auditView(removed) });
    });
  }
}

const canEdit = (actor: UserPrincipal) => actor.scopes.has('articles:edit');
