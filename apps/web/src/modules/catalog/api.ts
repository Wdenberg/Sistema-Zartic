import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';
import { api, request, unwrap } from '../../api/client.ts';
import type { components } from '../../api/schema';

/** Chamadas do Catálogo (`docs/spec/catalogo-projetos.md` §6.1, RF-101 a RF-106) e as chaves de consulta do módulo. */

type Schemas = components['schemas'];
export type Supplier = Schemas['Supplier'];
export type Category = Schemas['CatalogCategory'];
export type MarkupGroup = Schemas['MarkupGroup'];
export type Product = Schemas['Product'];
export type Offer = Schemas['Offer'];
export type ImportPreview = Schemas['CatalogImportPreview'];
export type ImportRow = Schemas['CatalogImportRow'];
export type ImportMapping = ImportPreview['mapping'];
export type ApplyImport = Schemas['ApplyCatalogImportRequest'];
export type ImportResult = Schemas['CatalogImportResult'];
export type PriceChange = Schemas['OfferPriceChange'];

/** O OpenAPI descreve o texto opcional do corpo como `unknown` (a API o normaliza): aqui ele é texto ou `null`. */
type Texts<T, K extends string> = Omit<T, K> & { [key in K]?: string | null };
type ProductText = 'description' | 'brand' | 'manufacturerCode' | 'ean';

export type ProductFilters = { q: string; categoryId: string | null; supplierId: string | null; active: boolean | null };

/** Toda gravação invalida o prefixo `['catalog']`: o nome de um fornecedor ou de uma categoria aparece nas outras telas. */
export const catalogKeys = {
  all: ['catalog'] as const,
  suppliers: ['catalog', 'suppliers'] as const,
  categories: ['catalog', 'categories'] as const,
  markups: ['catalog', 'markup-groups'] as const,
  products: (filters: ProductFilters) => ['catalog', 'products', filters] as const,
  product: (id: string) => ['catalog', 'product', id] as const,
  history: (offerId: string) => ['catalog', 'price-history', offerId] as const,
};

/** Todos os fornecedores, por nome: são poucos, e os filtros e o cadastro de oferta precisam da lista inteira. */
export async function listSuppliers(): Promise<Supplier[]> {
  const items: Supplier[] = [];
  let cursor: string | null = null;
  do {
    const page: Schemas['SupplierList'] = await unwrap(api.GET('/api/catalog/suppliers', { params: { query: { limit: 100, ...(cursor ? { cursor } : {}) } } }));
    items.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor);
  return items;
}

/** Todas as categorias (até 100, RN-108), na ordem da grade do projeto. */
export const listCategories = async (): Promise<Category[]> => (await unwrap(api.GET('/api/catalog/categories'))).items;

export const suppliersQuery = () => queryOptions({ queryKey: catalogKeys.suppliers, queryFn: listSuppliers });
export const categoriesQuery = () => queryOptions({ queryKey: catalogKeys.categories, queryFn: listCategories });

/** Todos os grupos de markup (até 100, RN-137), por nome. */
export const listMarkupGroups = async (): Promise<MarkupGroup[]> => (await unwrap(api.GET('/api/catalog/markup-groups'))).items;
export const markupGroupsQuery = () => queryOptions({ queryKey: catalogKeys.markups, queryFn: listMarkupGroups });

const productParams = ({ q, categoryId, supplierId, active }: ProductFilters, cursor: string | null) => ({
  ...(q ? { q } : {}),
  ...(categoryId ? { categoryId } : {}),
  ...(supplierId ? { supplierId } : {}),
  ...(active === null ? {} : { active: active ? ('true' as const) : ('false' as const) }),
  ...(cursor ? { cursor } : {}),
});

/** Os ids de todos os produtos da busca, para "Marcar todos". */
export async function listProductIds(filters: ProductFilters): Promise<string[]> {
  const ids: string[] = [];
  let cursor: string | null = null;
  do {
    const page: Schemas['ProductList'] = await unwrap(api.GET('/api/catalog/products', { params: { query: { limit: 100, ...productParams(filters, cursor) } } }));
    ids.push(...page.items.map((product) => product.id));
    cursor = page.nextCursor;
  } while (cursor);
  return ids;
}

export function productsQuery(filters: ProductFilters) {
  return infiniteQueryOptions({
    queryKey: catalogKeys.products(filters),
    queryFn: ({ pageParam }) =>
      unwrap(
        api.GET('/api/catalog/products', { params: { query: productParams(filters, pageParam) } }),
      ),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

export const getProduct = (id: string): Promise<Product> => unwrap(api.GET('/api/catalog/products/{id}', { params: { path: { id } } }));
export const productQuery = (id: string) => queryOptions({ queryKey: catalogKeys.product(id), queryFn: () => getProduct(id) });

/** RF-106: do mais recente para o mais antigo. */
export const historyQuery = (offerId: string) =>
  infiniteQueryOptions({
    queryKey: catalogKeys.history(offerId),
    queryFn: ({ pageParam }) => unwrap(api.GET('/api/catalog/offers/{id}/price-history', { params: { path: { id: offerId }, query: pageParam ? { cursor: pageParam } : {} } })),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });

export const createSupplier = (body: Texts<Schemas['CreateSupplierRequest'], 'document'>) => unwrap(api.POST('/api/catalog/suppliers', { body }));
export const updateSupplier = (id: string, body: Texts<Schemas['UpdateSupplierRequest'], 'document'>) => unwrap(api.PATCH('/api/catalog/suppliers/{id}', { params: { path: { id } }, body }));
export const deleteSupplier = (id: string) => unwrap(api.DELETE('/api/catalog/suppliers/{id}', { params: { path: { id } } }));
export const deleteProduct = (id: string) => unwrap(api.DELETE('/api/catalog/products/{id}', { params: { path: { id } } }));
export type BulkKind = 'products' | 'suppliers' | 'categories';
export type BulkResult = Schemas['CatalogBulkDeleteResult'];
/** RN-166: até 100 por vez. */
export const bulkDelete = (kind: BulkKind, ids: string[]): Promise<BulkResult> => unwrap(api.POST(`/api/catalog/${kind}/delete`, { body: { ids } }));
export const createCategory = (body: Schemas['CreateCatalogCategoryRequest']) => unwrap(api.POST('/api/catalog/categories', { body }));
export const updateCategory = (id: string, body: Schemas['UpdateCatalogCategoryRequest']) => unwrap(api.PATCH('/api/catalog/categories/{id}', { params: { path: { id } }, body }));
export const createMarkupGroup = (body: Schemas['CreateMarkupGroupRequest']) => unwrap(api.POST('/api/catalog/markup-groups', { body }));
export const updateMarkupGroup = (id: string, body: Schemas['UpdateMarkupGroupRequest']) => unwrap(api.PATCH('/api/catalog/markup-groups/{id}', { params: { path: { id } }, body }));
export const deleteMarkupGroup = (id: string) => unwrap(api.DELETE('/api/catalog/markup-groups/{id}', { params: { path: { id } } }));
export const createProduct = (body: Texts<Schemas['CreateProductRequest'], ProductText>) => unwrap(api.POST('/api/catalog/products', { body }));
export const updateProduct = (id: string, body: Texts<Schemas['UpdateProductRequest'], ProductText>) => unwrap(api.PATCH('/api/catalog/products/{id}', { params: { path: { id } }, body }));
export const createOffer = (productId: string, body: Texts<Schemas['CreateOfferRequest'], 'supplierCode'>) => unwrap(api.POST('/api/catalog/products/{id}/offers', { params: { path: { id: productId } }, body }));
export const updateOffer = (id: string, body: Texts<Schemas['UpdateOfferRequest'], 'supplierCode'>) => unwrap(api.PATCH('/api/catalog/offers/{id}', { params: { path: { id } }, body }));

export type TablePreview = Schemas['PriceTablePreview'];
export type TableRow = Schemas['PriceTableRow'];
export type ApplyTable = Schemas['ApplyPriceTableRequest'];
/** RF-111, etapa 1. Sem `sheet` e `mapping`, a API sugere a aba e as colunas. */
export async function previewTable(file: File, options: { sheet: string; mapping: { columns: TablePreview['mapping']; headerLine: number } | null } | null): Promise<TablePreview> {
  const body = new FormData();
  if (options) body.set('sheet', options.sheet);
  if (options?.mapping) body.set('mapping', JSON.stringify(options.mapping));
  body.set('file', file);
  return (await request('POST', '/api/catalog/price-table-imports', body)) as TablePreview;
}
/** RF-111, etapa 2: tudo ou nada (RN-158). */
export const applyTable = (importId: string, body: ApplyTable) => unwrap(api.POST('/api/catalog/price-table-imports/{importId}/apply', { params: { path: { importId } }, body }));

/** RF-107, etapa 1: multipart, com a associação de colunas em JSON. Não muda o catálogo (RN-113). */
export async function previewImport(supplierId: string, file: File, mapping: { columns: ImportMapping; headerLine: number } | null): Promise<ImportPreview> {
  const body = new FormData();
  body.set('file', file);
  if (mapping) body.set('mapping', JSON.stringify(mapping));
  return (await request('POST', `/api/catalog/suppliers/${encodeURIComponent(supplierId)}/imports`, body)) as ImportPreview;
}
/** RF-107, etapa 2: tudo ou nada (RN-116). */
export const applyImport = (importId: string, body: ApplyImport) => unwrap(api.POST('/api/catalog/imports/{importId}/apply', { params: { path: { importId } }, body }));
export const downloadTemplate = () => unwrap(api.GET('/api/catalog/imports/template', { parseAs: 'blob' })) as Promise<Blob>;
