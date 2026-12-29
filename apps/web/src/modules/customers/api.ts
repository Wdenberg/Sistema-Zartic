import { infiniteQueryOptions, type InfiniteData } from '@tanstack/react-query';
import { api, unwrap } from '../../api/client.ts';
import type { components } from '../../api/schema';

/**
 * Chamadas de Clientes (`docs/spec/clientes.md`, RF-20 a RF-23) e as chaves de consulta do módulo (ADR-013 §2.4 e
 * §2.5). Os componentes usam só o que sai daqui.
 */

export type Customer = components['schemas']['Customer'];
export type CustomerSource = Customer['source'];
export type CustomerPage = components['schemas']['CustomerList'];
export type NewCustomer = components['schemas']['CreateCustomerRequest'];
export type ImportItem = components['schemas']['ImportCustomerItem'];
export type ImportSource = components['schemas']['ImportCustomersRequest']['source'];
export type ImportResult = components['schemas']['ImportCustomersResult'];
export type AuvoPreview = components['schemas']['AuvoCustomersPreview'];

/** Filtros da lista, no formato da tela: `q` livre (nome, documento, cidade ou ID de origem) e a situação. Os dois vão para a API. */
export type CustomerFilters = { q: string; active: boolean | null };

/** Chaves `[módulo, recurso, parâmetros]`. Cadastro e importação invalidam o prefixo `['customers']`. */
export const customersKeys = {
  all: ['customers'] as const,
  list: (filters: CustomerFilters) => ['customers', 'list', filters] as const,
};

/** `GET /api/customers` (RF-20): uma página, por `(name, id)`, com a busca e a situação filtradas na API. */
export function listCustomers(filters: CustomerFilters, cursor: string | null): Promise<CustomerPage> {
  const q = filters.q.trim();
  return unwrap(
    api.GET('/api/customers', {
      params: {
        query: {
          ...(q ? { q } : {}),
          ...(filters.active === null ? {} : { active: filters.active ? 'true' : 'false' }),
          ...(cursor ? { cursor } : {}),
        },
      },
    }),
  );
}

export function customersQuery(filters: CustomerFilters) {
  return infiniteQueryOptions({
    queryKey: customersKeys.list(filters),
    queryFn: ({ pageParam }) => listCustomers(filters, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

/** Os clientes das páginas já carregadas, na ordem da API. */
export function loadedCustomers(data: InfiniteData<CustomerPage> | undefined): Customer[] {
  return data?.pages.flatMap((page) => page.items) ?? [];
}

/** `POST /api/customers` (RF-21): cadastro manual (`source = manual`). Sem `active`, a API grava como ativo. */
export function createCustomer(input: NewCustomer): Promise<Customer> {
  return unwrap(api.POST('/api/customers', { body: input }));
}

/** `POST /api/customers/import` (RF-22): de 1 a 1000 clientes, atualizados por `source` + `sourceId`, tudo ou nada. */
export function importCustomers(source: ImportSource, customers: ImportItem[]): Promise<ImportResult> {
  return unwrap(api.POST('/api/customers/import', { body: { source, customers } }));
}

/**
 * `POST /api/integrations/auvo/customers-preview` (RF-23): lê a carteira do Auvo no formato da importação, sem gravar
 * nada aqui nem no Auvo. Exige `integrations:edit` e `customers:edit`; sem credencial, `422`.
 */
export function previewAuvoCustomers(): Promise<AuvoPreview> {
  return unwrap(api.POST('/api/integrations/auvo/customers-preview'));
}
