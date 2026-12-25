import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api, unwrap, upload } from '../../api/client.ts';
import type { components } from '../../api/schema';

/** Chamadas de Projetos (`docs/spec/catalogo-projetos.md` §6.2 e §6.4) e as chaves de consulta do módulo. */

type Schemas = components['schemas'];
export type Project = Schemas['Project'];
export type ProjectSummary = Schemas['ProjectSummary'];
export type Photo = Schemas['ProjectPhoto'];
export type ProjectExport = Schemas['ProjectExport'];
export type PricesRefresh = Schemas['ProjectPricesRefresh'];
export type FoundProduct = Schemas['ProjectProductSearch']['items'][number];
export type ExportTarget = Schemas['ProjectExportRequest'];

/** O OpenAPI descreve os opcionais do corpo como `unknown` (a API os normaliza): aqui eles têm tipo. */
export type CustomerBody = {
  customerId: string | null;
  name: string;
  address: string | null;
  contact: string | null;
  attention: string | null;
  email: string | null;
  apartmentsCount: number | null;
};
export type CreateProject = { name: string; customer: CustomerBody; notes: string | null };
export type UpdateProject = CreateProject & { revision: number; items: Schemas['ProjectItemRequest'][] };
export type ProjectFilters = { q: string; status: ProjectSummary['status'] | null; archived: boolean };

export const projectsKeys = {
  all: ['projects'] as const,
  lists: ['projects', 'list'] as const,
  list: (filters: ProjectFilters) => ['projects', 'list', filters] as const,
  project: (id: string) => ['projects', 'project', id] as const,
  products: (q: string) => ['projects', 'products', q] as const,
  offers: (productIds: string) => ['projects', 'offers', productIds] as const,
  exports: (id: string) => ['projects', 'exports', id] as const,
};

const path = (id: string) => ({ params: { path: { id } } });
const nextPage = { initialPageParam: null as string | null, getNextPageParam: (page: { nextCursor: string | null }) => page.nextCursor };

/** RF-120. */
export function projectsQuery(filters: ProjectFilters) {
  const { q, status, archived } = filters;
  return infiniteQueryOptions({
    queryKey: projectsKeys.list(filters),
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/projects/', {
          params: { query: { ...(q ? { q } : {}), ...(status ? { status } : {}), ...(archived ? { archived: 'true' as const } : {}), ...(pageParam ? { cursor: pageParam } : {}) } },
        }),
      ),
    ...nextPage,
  });
}

export const getProject = (id: string): Promise<Project> => unwrap(api.GET('/api/projects/{id}', path(id)));
/** Sempre lido ao abrir: a tela edita uma cópia, e uma versão guardada daria um `409` à toa. */
export const projectQuery = (id: string) => queryOptions({ queryKey: projectsKeys.project(id), queryFn: () => getProject(id), gcTime: 0, staleTime: Infinity });

/** RF-123: por categoria principal e nome. */
export const productsQuery = (q: string) =>
  infiniteQueryOptions({
    queryKey: projectsKeys.products(q),
    queryFn: ({ pageParam }) => unwrap(api.GET('/api/projects/product-search', { params: { query: { ...(q ? { q } : {}), ...(pageParam ? { cursor: pageParam } : {}) } } })),
    ...nextPage,
  });

/** Quantos produtos cabem em `productIds`. */
export const OFFERS_BATCH = 100;
/** As ofertas de hoje de até 100 produtos (ids separados por vírgula). */
export const offersQuery = (productIds: string) =>
  queryOptions({
    queryKey: projectsKeys.offers(productIds),
    queryFn: async () => (await unwrap(api.GET('/api/projects/product-search', { params: { query: { productIds, limit: OFFERS_BATCH } } }))).items,
  });

export const exportsQuery = (id: string) =>
  infiniteQueryOptions({
    queryKey: projectsKeys.exports(id),
    queryFn: ({ pageParam }) => unwrap(api.GET('/api/projects/{id}/exports', { params: { path: { id }, query: pageParam ? { cursor: pageParam } : {} } })),
    ...nextPage,
  });

export const createProject = (body: CreateProject): Promise<Project> => unwrap(api.POST('/api/projects/', { body }));
export const updateProject = (id: string, body: UpdateProject): Promise<Project> => unwrap(api.PUT('/api/projects/{id}', { ...path(id), body }));
export const refreshPrices = (id: string, revision: number): Promise<PricesRefresh> => unwrap(api.POST('/api/projects/{id}/refresh-prices', { ...path(id), body: { revision } }));
export const finalizeProject = (id: string, revision: number): Promise<Project> => unwrap(api.POST('/api/projects/{id}/finalize', { ...path(id), body: { revision } }));
export const reopenProject = (id: string, revision: number, reason: string): Promise<Project> => unwrap(api.POST('/api/projects/{id}/reopen', { ...path(id), body: { revision, reason } }));
export const archiveProject = (id: string, revision: number): Promise<Project> => unwrap(api.POST('/api/projects/{id}/archive', { ...path(id), body: { revision } }));
export const deleteProject = (id: string) => unwrap(api.DELETE('/api/projects/{id}', path(id)));

/** O nome do arquivo é o do `Content-Disposition`, com o número do documento. */
export async function exportProject(id: string, body: ExportTarget): Promise<{ fileName: string; blob: Blob }> {
  const result = await api.POST('/api/projects/{id}/exports', { ...path(id), body, parseAs: 'blob' });
  const blob = (await unwrap(Promise.resolve(result))) as Blob;
  const header = result.response.headers.get('content-disposition') ?? '';
  return { fileName: /filename="([^"]+)"/.exec(header)?.[1] ?? `projeto-${body.tier}.${body.format}`, blob };
}

/** RF-140: uma foto por requisição. */
export const uploadPhoto = (id: string, file: File, options: Parameters<typeof upload>[2]) => upload(`/api/projects/${encodeURIComponent(id)}/photos`, file, options) as Promise<Photo>;
const photoPath = (id: string, photoId: string) => ({ params: { path: { id, photoId } } });
export const updatePhoto = (id: string, photoId: string, body: Schemas['UpdateProjectPhoto']): Promise<Photo> => unwrap(api.PATCH('/api/projects/{id}/photos/{photoId}', { ...photoPath(id, photoId), body }));
export const deletePhoto = (id: string, photoId: string) => unwrap(api.DELETE('/api/projects/{id}/photos/{photoId}', photoPath(id, photoId)));
export const downloadPhoto = (id: string, photoId: string) => unwrap(api.GET('/api/projects/{id}/photos/{photoId}', { ...photoPath(id, photoId), parseAs: 'blob' })) as Promise<Blob>;
export const thumbUrl = (id: string, photoId: string) => `/api/projects/${id}/photos/${photoId}/thumb`;
