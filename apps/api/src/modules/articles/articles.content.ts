import { z } from 'zod';
import content from './content/articles.json' with { type: 'json' };
import type { NewArticle } from './articles.repository.js';
import { articleContentSchema, type ArticleContent } from './articles.schemas.js';

/** Público: o `bootstrap` grava estas linhas ao criar a organização. */
export type InitialArticle = NewArticle;

/** Valida o conteúdo inicial. Arquivo inválido impede a criação da organização, e um teste o confere na CI. */
export function loadArticles(raw: unknown = content): readonly ArticleContent[] {
  const parsed = articleContentSchema.safeParse(raw);
  if (!parsed.success) throw new Error(`Conteúdo de artigos inválido (content/articles.json):\n${z.prettifyError(parsed.error)}`);
  return Object.freeze(parsed.data);
}

/** Artigos com que uma organização nova começa (RN-83). `createdAt` crescente mantém a ordem do arquivo na lista. */
export function initialArticles(organizationId: string, at: Date): InitialArticle[] {
  return loadArticles().map(({ id, ...values }, index) => ({
    organizationId,
    slug: id,
    ...values,
    active: true,
    at: new Date(at.getTime() + index),
  }));
}
