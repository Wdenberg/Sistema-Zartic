import { queryOptions } from '@tanstack/react-query';
import { api, request, unwrap } from '../../api/client.ts';
import type { components } from '../../api/schema';

/** Chamadas dos Artigos 360 (`docs/spec/artigos-visao-geral.md`, RF-70, RF-72 a RF-75). A lista vem inteira (até 200). */

export type Article = components['schemas']['Article'];
export type ArticleSection = components['schemas']['ArticleSection'];
export type ArticleFile = components['schemas']['ArticleFile'];
export type NewArticle = components['schemas']['CreateArticleRequest'];
export type ArticlePatch = components['schemas']['UpdateArticleRequest'];

export const articlesKeys = {
  all: ['articles'] as const,
  list: (withInactive: boolean) => ['articles', 'list', { withInactive }] as const,
};

/** `withInactive` exige `articles:edit` (RN-81): quem edita recebe também os desativados, e a tela filtra. */
export const articlesQuery = (withInactive: boolean) =>
  queryOptions({
    queryKey: articlesKeys.list(withInactive),
    queryFn: () => unwrap(api.GET('/api/articles', { params: { query: withInactive ? { status: 'all' } : {} } })).then((body) => body.items),
  });

const byId = (id: string) => ({ params: { path: { id } } });

export const getArticle = (id: string): Promise<Article> => unwrap(api.GET('/api/articles/{id}', byId(id)));
export const createArticle = (body: NewArticle): Promise<Article> => unwrap(api.POST('/api/articles', { body }));
export const updateArticle = (id: string, body: ArticlePatch): Promise<Article> => unwrap(api.PATCH('/api/articles/{id}', { ...byId(id), body }));
export const deleteArticle = (id: string) => unwrap(api.DELETE('/api/articles/{id}', byId(id)));

/** Limites dos arquivos (RN-84). O tipo é conferido pela API, pelo conteúdo (`415`). */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES = 10;
export const FILE_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp';

/** Endereço do arquivo, para o `<img>`: mesma origem, com o cookie da sessão. */
export const fileUrl = (id: string, fileId: string) => `/api/articles/${encodeURIComponent(id)}/files/${encodeURIComponent(fileId)}`;

const byFile = (id: string, fileId: string) => ({ params: { path: { id, fileId } } });

/** Multipart, no campo `file`: o navegador põe o boundary. */
export async function uploadFile(id: string, file: File): Promise<ArticleFile> {
  const body = new FormData();
  body.set('file', file);
  return (await request('POST', `/api/articles/${encodeURIComponent(id)}/files`, body)) as ArticleFile;
}
export const downloadFile = (id: string, fileId: string) =>
  unwrap(api.GET('/api/articles/{id}/files/{fileId}', { ...byFile(id, fileId), parseAs: 'blob' })) as Promise<Blob>;
export const deleteFile = (id: string, fileId: string) => unwrap(api.DELETE('/api/articles/{id}/files/{fileId}', byFile(id, fileId)));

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
