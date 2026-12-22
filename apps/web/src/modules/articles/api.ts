import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from '../../api/client.ts';
import type { components } from '../../api/schema';

/**
 * Artigos 360 (`docs/spec/artigos-visao-geral.md`, RF-70): conteúdo estático, versionado com a API e igual para toda
 * a organização. Muda só com deploy, então a lista fica em cache enquanto a página estiver aberta.
 */

export type Article = components['schemas']['Article'];
export type ArticleSection = components['schemas']['ArticleSection'];

export const articlesKeys = { all: ['articles'] as const };

export const articlesQuery = () =>
  queryOptions({
    queryKey: articlesKeys.all,
    queryFn: () => unwrap(api.GET('/api/articles')).then((body) => body.items),
    staleTime: Infinity,
  });

/** Busca sobre os artigos já carregados (são poucos e fixos): título, categoria e resumo, sem acento nem caixa. */
export function matchesArticle(article: Pick<Article, 'title' | 'category' | 'summary'>, query: string): boolean {
  const needle = normalize(query.trim());
  return !needle || normalize(`${article.title} ${article.category} ${article.summary}`).includes(needle);
}

const normalize = (text: string) =>
  text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
