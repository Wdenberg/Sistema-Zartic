import { infiniteQueryOptions, queryOptions, type InfiniteData } from '@tanstack/react-query';
import { api, unwrap } from '../../api/client.ts';
import type { components } from '../../api/schema';

/**
 * Chamadas de Atendimentos (`docs/spec/auvo-atendimentos.md`, RF-33 e RF-35) e as chaves de consulta do módulo
 * (ADR-013 §2.4 e §2.5). Os componentes usam só o que sai daqui. O diretório e as chaves usam o nome da API
 * (`operations`); a rota é a do menu (`/records`).
 */

export type Operation = components['schemas']['Operation'];
export type OperationKind = Operation['kind'];
/** Situação do chamado no filtro (RF-35): em aberto, atrasado ou concluído. Só chamados têm situação. */
export type TicketSituation = 'open' | 'late' | 'closed';
export type OperationPage = components['schemas']['OperationList'];
export type CustomerOption = Pick<components['schemas']['Customer'], 'id' | 'name' | 'document' | 'sourceId' | 'address' | 'city' | 'contact' | 'email' | 'phone'>;

/**
 * Filtros da lista, todos enviados à API: tipo, período de dias inclusivos (`YYYY-MM-DD`), cliente e a busca (`q`:
 * número exato da OS ou do chamado, ou parte do responsável ou do cliente; D10). A busca não vai para a URL da tela.
 */
export type OperationFilters = { kind: OperationKind | null; from: string; to: string; customerId: string | null; situation: TicketSituation | null; q: string };

/** Limite da busca na API (`q` até 120 caracteres). */
export const SEARCH_MAX = 120;

/** Chaves `[módulo, recurso, parâmetros]`. A ficha técnica e a sincronização invalidam o prefixo `['operations']`. */
export const operationsKeys = {
  all: ['operations'] as const,
  list: (filters: OperationFilters) => ['operations', 'list', filters] as const,
  customers: (q: string) => ['operations', 'customer-search', q] as const,
};

/**
 * `GET /api/operations` (RF-35): uma página, da data de referência mais recente para a mais antiga (agendamento da
 * tarefa, abertura do chamado), sem data por último. `from` e `to` são dias inclusivos no fuso da API.
 */
export function listOperations(filters: OperationFilters, cursor: string | null): Promise<OperationPage> {
  return unwrap(
    api.GET('/api/operations', {
      params: {
        query: {
          ...(filters.kind ? { kind: filters.kind } : {}),
          ...(filters.from ? { from: filters.from } : {}),
          ...(filters.to ? { to: filters.to } : {}),
          ...(filters.customerId ? { customerId: filters.customerId } : {}),
          ...(filters.situation ? { situation: filters.situation } : {}),
          ...(filters.q ? { q: filters.q } : {}),
          ...(cursor ? { cursor } : {}),
        },
      },
    }),
  );
}

export function operationsQuery(filters: OperationFilters) {
  return infiniteQueryOptions({
    queryKey: operationsKeys.list(filters),
    queryFn: ({ pageParam }) => listOperations(filters, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

/** Os atendimentos das páginas já carregadas, na ordem da API. */
export function loadedOperations(data: InfiniteData<OperationPage> | undefined): Operation[] {
  return data?.pages.flatMap((page) => page.items) ?? [];
}

/** "176 chamados encontrados, 50 na tela". O total vem da primeira página e vale para todas. */
export function totalLabel(total: number, shown: number, filters: Pick<OperationFilters, 'kind' | 'situation'>): string {
  const [one, many, found] =
    filters.kind === 'task' ? ['visita', 'visitas', 'encontrada'] : filters.kind === 'ticket' || filters.situation ? ['chamado', 'chamados', 'encontrado'] : ['registro', 'registros', 'encontrado'];
  const text = `${total.toLocaleString('pt-BR')} ${total === 1 ? one : many} ${found}${total === 1 ? '' : 's'}`;
  return shown < total ? `${text}, ${shown.toLocaleString('pt-BR')} na tela` : text;
}

/**
 * `POST /api/operations/{id}/technical-detail` (RF-33): lê a ficha da OS no Auvo (somente leitura) e grava no
 * atendimento, no lugar da anterior. Só para tarefa: chamado → `422`. Devolve o atendimento atualizado.
 */
export function fetchTechnicalDetail(id: string): Promise<Operation> {
  return unwrap(api.POST('/api/operations/{id}/technical-detail', { params: { path: { id } } }));
}

/** Quantos clientes a busca do filtro mostra. */
export const CUSTOMER_OPTIONS = 8;

/**
 * Busca de clientes para o filtro (`GET /api/customers`, por nome, documento, cidade ou ID de origem, RF-20): só a primeira página, curta.
 * Exige `customers:view` ou `reports:view`.
 */
export function searchCustomers(q: string): Promise<CustomerOption[]> {
  return unwrap(api.GET('/api/customers', { params: { query: { q, limit: CUSTOMER_OPTIONS } } })).then((page) =>
    page.items.map(({ id, name, document, sourceId, address, city, contact, email, phone }) => ({ id, name, document, sourceId, address, city, contact, email, phone })),
  );
}

export const customerSearchQuery = (q: string) =>
  queryOptions({ queryKey: operationsKeys.customers(q), queryFn: () => searchCustomers(q), enabled: q !== '' });
