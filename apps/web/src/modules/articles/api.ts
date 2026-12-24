import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from '../../api/client.ts';
import type { components } from '../../api/schema';

/**
 * Artigos 360 (`docs/spec/artigos-visao-geral.md`, RF-70): os artigos ativos da organização, até 200, numa lista só.
 */

export type Article = components['schemas']['Article'];
export type ArticleSection = components['schemas']['ArticleSection'];

export const articlesKeys = { all: ['articles'] as const };

export const articlesQuery = () =>
  queryOptions({
    queryKey: articlesKeys.all,
    queryFn: () => unwrap(api.GET('/api/articles')).then((body) => body.items),
  });

/** Busca sobre os artigos já carregados (até 200): título, categoria e resumo, sem acento nem caixa. */
export function matchesArticle(article: Pick<Article, 'title' | 'category' | 'summary'>, query: string): boolean {
  const needle = normalize(query.trim());
  return !needle || normalize(`${article.title} ${article.category} ${article.summary}`).includes(needle);
}

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
