import { infiniteQueryOptions, queryOptions, type InfiniteData } from '@tanstack/react-query';
import { api, request, unwrap } from '../../api/client.ts';
import type { components, paths } from '../../api/schema';

/**
 * Chamadas de Processos e prazos (`docs/spec/processos.md`, RF-50 a RF-53) e as chaves de consulta do módulo
 * (ADR-013 §2.4 e §2.5). Os componentes usam só o que sai daqui.
 */

export type ProcessSummary = components['schemas']['ProcessSummary'];
export type Process = components['schemas']['Process'];
export type ProcessStep = components['schemas']['ProcessStep'];
export type ProcessFile = components['schemas']['ProcessFile'];
export type ProcessHistoryEntry = components['schemas']['ProcessHistoryEntry'];
export type ProcessTemplate = components['schemas']['ProcessTemplate'];
export type ProcessIndicator = components['schemas']['ProcessIndicator'];
export type ProcessCatalog = components['schemas']['ProcessCatalogResponse'];
export type ProcessesSummary = components['schemas']['ProcessesSummary'];
export type Assignee = components['schemas']['ProcessAssignee'];
export type ProcessPage = components['schemas']['ProcessList'];
export type StepStatus = ProcessStep['status'];
export type CreateProcessInput = components['schemas']['CreateProcessRequest'];
export type UpdateStepInput = components['schemas']['UpdateProcessStepRequest'];

/** RN-40, na ordem da tela. */
export const STEP_STATUSES: readonly StepStatus[] = ['Não iniciada', 'Em andamento', 'Bloqueada', 'Em validação', 'Concluída'];

/** RF-54: filtro de situação, com os nomes da tela. O valor vai para a API e para a URL. */
export type ProcessSituation = NonNullable<NonNullable<paths['/api/processes/']['get']['parameters']['query']>['situation']>;
export const SITUATION_FILTERS: readonly (readonly [ProcessSituation, string])[] = [
  ['late', 'Atrasado'],
  ['attention', 'Atenção'],
  ['on_track', 'Em dia'],
  ['completed', 'Concluído'],
  ['unassigned', 'Sem responsável'],
];
export const parseSituation = (value: string | null): ProcessSituation | '' => SITUATION_FILTERS.find(([id]) => id === value)?.[0] ?? '';

/** Filtros da lista; vazio = sem filtro. */
export type ProcessFilters = { q: string; sector: string; situation: ProcessSituation | '' };

/** Setor dos Processos de DP (RN-47): exige também `peopleProcesses`. */
export const PEOPLE_SECTOR = 'DP e RH';

/** Limites da API (`processes.schemas.ts`): o formulário corta no mesmo tamanho. */
export const PROCESS_LIMITS = { title: 180, reference: 200, notes: 3000, reason: 1000, maxHours: 100_000 } as const;

/** RN-46: até 10 MB por anexo, PDF ou imagem (a API confere o tipo pelo conteúdo). */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const FILE_ACCEPT = 'application/pdf,image/jpeg,image/png,image/webp';

/**
 * Chaves `[módulo, recurso, parâmetros]`. Criar processo e alterar etapa invalidam o prefixo `['processes']` (lista,
 * resumo e detalhe); anexar e remover invalidam o detalhe do processo.
 */
export const processesKeys = {
  all: ['processes'] as const,
  list: (filters: ProcessFilters) => ['processes', 'list', filters] as const,
  summary: ['processes', 'summary'] as const,
  catalog: ['processes', 'catalog'] as const,
  assignees: ['processes', 'assignees'] as const,
  detail: (id: string) => ['processes', 'detail', id] as const,
};

/** `GET /api/processes`: uma página, dos processos alterados mais recentemente para os mais antigos. */
export function listProcesses({ q, sector, situation }: ProcessFilters, cursor: string | null): Promise<ProcessPage> {
  const query = { ...(q ? { q } : {}), ...(sector ? { sector } : {}), ...(situation ? { situation } : {}), ...(cursor ? { cursor } : {}) };
  return unwrap(api.GET('/api/processes/', { params: { query } }));
}

export function processesQuery(filters: ProcessFilters) {
  return infiniteQueryOptions({
    queryKey: processesKeys.list(filters),
    queryFn: ({ pageParam }) => listProcesses(filters, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

/** Os processos das páginas já carregadas, na ordem da API. */
export function loadedProcesses(data: InfiniteData<ProcessPage> | undefined): ProcessSummary[] {
  return data?.pages.flatMap((page) => page.items) ?? [];
}

/** `GET /api/processes/summary` (RF-53): contadores calculados na API sobre todos os processos que a pessoa vê. */
export const summaryQuery = () =>
  queryOptions({ queryKey: processesKeys.summary, queryFn: () => unwrap(api.GET('/api/processes/summary')) });

/** `GET /api/processes/catalog`: modelos e indicadores. Conteúdo estático, muda só com deploy. */
export const catalogQuery = () =>
  queryOptions({ queryKey: processesKeys.catalog, queryFn: () => unwrap(api.GET('/api/processes/catalog')), staleTime: Infinity });

/**
 * `GET /api/processes/assignees` (RN-48): quem pode ser responsável. Relida ao voltar para a janela e ao abrir uma
 * etapa: um usuário suspenso em outra aba sai da lista (o legado consultava a cada 15 s).
 */
export const assigneesQuery = () =>
  queryOptions({
    queryKey: processesKeys.assignees,
    queryFn: () => unwrap(api.GET('/api/processes/assignees')).then((body) => body.items),
    refetchOnWindowFocus: 'always',
  });

/** `GET /api/processes/{id}`: etapas, histórico e anexos. */
export const processQuery = (id: string) =>
  queryOptions({ queryKey: processesKeys.detail(id), queryFn: () => unwrap(api.GET('/api/processes/{id}', { params: { path: { id } } })) });

/** `POST /api/processes` (RF-50): copia as etapas do modelo, em aberto. */
export function createProcess(input: CreateProcessInput): Promise<Process> {
  return unwrap(api.POST('/api/processes/', { body: input }));
}

/** `PATCH /api/processes/{id}/steps/{stepId}` (RF-51): alteração parcial, com a `revision` do processo. */
export function updateStep(id: string, stepId: string, input: UpdateStepInput): Promise<Process> {
  return unwrap(api.PATCH('/api/processes/{id}/steps/{stepId}', { params: { path: { id, stepId } }, body: input }));
}

/**
 * `POST /api/processes/{id}/steps/{stepId}/files` (RF-52): multipart, no campo `file`. O cliente manda o `FormData`
 * sem `Content-Type`, e o navegador põe o boundary.
 */
export async function uploadFile(id: string, stepId: string, file: File): Promise<ProcessFile> {
  const body = new FormData();
  body.set('file', file);
  const path = `/api/processes/${encodeURIComponent(id)}/steps/${encodeURIComponent(stepId)}/files`;
  return (await request('POST', path, body)) as ProcessFile;
}

/** `GET /api/processes/files/{fileId}`: o arquivo, pela sessão (renova o acesso se preciso), para baixar com o nome gravado. */
export async function downloadFile(fileId: string): Promise<Blob> {
  return unwrap(api.GET('/api/processes/files/{fileId}', { params: { path: { fileId } }, parseAs: 'blob' })) as Promise<Blob>;
}

/** `DELETE /api/processes/files/{fileId}`: o último anexo de etapa concluída → `422` (RN-41). */
export async function deleteFile(fileId: string): Promise<void> {
  await unwrap(api.DELETE('/api/processes/files/{fileId}', { params: { path: { fileId } } }));
}
