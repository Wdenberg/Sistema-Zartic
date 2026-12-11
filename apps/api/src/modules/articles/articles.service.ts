import { z } from 'zod';
import content from './content/articles.json' with { type: 'json' };
import { articleContentSchema, type Article, type ArticleList } from './articles.schemas.js';

/**
 * Valida o conteúdo no boot: arquivo inválido impede a API de subir (RNF-05), como os catálogos.
 * Fica em memória do processo e muda só com deploy (SPEC §9).
 */
export function loadArticles(raw: unknown = content): readonly Article[] {
  const parsed = articleContentSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`Conteúdo de artigos inválido (content/articles.json):\n${z.prettifyError(parsed.error)}`);
  return Object.freeze(parsed.data);
}

export class ArticlesService {
  private readonly list: ArticleList;

  constructor(articles: readonly Article[]) {
    this.list = { items: [...articles] };
  }

  /** RF-70: todos os artigos, na ordem do arquivo. Conteúdo estático, sem dado da organização. */
  all(): ArticleList {
    return this.list;
  }
}
