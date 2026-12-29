import { infiniteQueryOptions, queryOptions, type InfiniteData } from '@tanstack/react-query';
import { api, unwrap } from '../../api/client.ts';
import type { components } from '../../api/schema';

/**
 * Chamadas de Recrutamento (`docs/spec/recrutamento.md`, RF-60 a RF-64) e as chaves de consulta do módulo (ADR-013
 * §2.4 e §2.5). A triagem (filtros, ordem, pontuação e contadores) vem pronta da API: a tela não baixa a base.
 */

export type TriageCandidate = components['schemas']['RecruitmentTriageCandidate'];
export type TriagePage = components['schemas']['RecruitmentTriageList'];
export type TriageSummary = components['schemas']['RecruitmentTriageSummary'];
export type Assessment = components['schemas']['RecruitmentAssessment'];
export type AssessmentPage = components['schemas']['RecruitmentAssessmentList'];
export type Selection = components['schemas']['RecruitmentSelection'];
export type ImportRun = components['schemas']['RecruitmentImportRun'];
export type Settings = components['schemas']['RecruitmentSettings'];
export type Questionnaire = components['schemas']['QuestionnaireSummary'];
export type CandidateStatus = TriageCandidate['reviewStatus'];
export type AssessmentStatus = Assessment['reviewStatus'];
export type CreateCandidateInput = components['schemas']['CreateRecruitmentCandidateRequest'];
export type UpdateCandidateInput = components['schemas']['UpdateRecruitmentCandidateRequest'];
export type ReviewAssessmentInput = components['schemas']['ReviewRecruitmentAssessmentRequest'];
export type SaveSettingsInput = components['schemas']['SaveRecruitmentSettingsRequest'];
export type ImportQuestionnairesResult = components['schemas']['ImportQuestionnairesResult'];

export const BASES = ['Olinda', 'Paiva'] as const;
export type Base = (typeof BASES)[number];

/** RN-54, os critérios da triagem, com os rótulos da versão Sites. */
export const CRITERIA = [
  ['all', 'Todos'],
  ['near', 'Até 10 km confirmados'],
  ['pending', 'Distância pendente'],
  ['far', 'Acima de 10 km'],
  ['stable', 'Com vínculo de 24+ meses'],
] as const;
export type Criterion = (typeof CRITERIA)[number][0];

/** Etapas do candidato, na ordem da versão Sites. */
export const CANDIDATE_STATUSES: readonly CandidateStatus[] = [
  'A revisar',
  'Solicitar informações',
  'Entrevistar',
  'Em entrevista',
  'Banco de talentos',
  'Não avançar',
  'Contratado',
];
/** RN-52: estas decisões exigem justificativa. */
export const DECISION_STATUSES: readonly CandidateStatus[] = ['Não avançar', 'Contratado'];
export const ASSESSMENT_STATUSES: readonly AssessmentStatus[] = ['A revisar', 'Revisado'];

/** Raio da triagem (fixo na API). */
export const RADIUS_KM = 10;

/** Limites da API (`recruitment.schemas.ts`): os campos cortam no mesmo tamanho. */
export const RECRUITMENT_LIMITS = {
  name: 200,
  email: 254,
  location: 200,
  summary: 10000,
  text: 60000,
  preference: 30,
  notes: 5000,
  evidence: 1000,
  distanceKm: 20000,
  baseAddress: 500,
  questionnaireFiles: 20,
  /** RN-50: o lote inteiro (o corpo JSON) até 4 MiB. */
  questionnaireBatchBytes: 4 * 1024 * 1024,
} as const;

/** Limite da busca na API (`q` até 120 caracteres). */
export const SEARCH_MAX = 120;
/** Candidatos por página da busca: o mesmo padrão da triagem. */
const SEARCH_PAGE = 50;

/** Os filtros da triagem, como vão para a API (ids e valores fixos: nada do candidato na URL). */
export type TriageFilters = { selection: string; reviewStatus: string; base: Base; criterion: Criterion };

/**
 * Chaves `[módulo, recurso, parâmetros]`. Revisar, cadastrar e importar invalidam o prefixo `['recruitment']`; a
 * janela do candidato e a da avaliação usam o detalhe, relido no "Recarregar" do `409`.
 */
export const recruitmentKeys = {
  all: ['recruitment'] as const,
  triage: (filters: TriageFilters, q: string) => ['recruitment', 'triage', filters, q] as const,
  summary: (selection: string, base: Base) => ['recruitment', 'summary', { selection, base }] as const,
  candidate: (id: string, base: Base) => ['recruitment', 'candidate', id, base] as const,
  assessments: (role: string) => ['recruitment', 'assessments', { role }] as const,
  assessment: (id: string) => ['recruitment', 'assessment', id] as const,
  selections: ['recruitment', 'selections'] as const,
  runs: ['recruitment', 'runs'] as const,
  settings: ['recruitment', 'settings'] as const,
  questionnaires: ['recruitment', 'questionnaires'] as const,
};

/** Só os filtros escolhidos: "Todas" e "Todos" não vão na consulta. */
function triageQuery(filters: TriageFilters) {
  return {
    base: filters.base,
    ...(filters.selection ? { selection: filters.selection } : {}),
    ...(filters.reviewStatus ? { reviewStatus: filters.reviewStatus as CandidateStatus } : {}),
    ...(filters.criterion !== 'all' ? { criterion: filters.criterion } : {}),
  };
}

/**
 * Uma página da triagem, na ordem da RN-54: `GET /api/recruitment/candidates` (RF-62) ou, com texto de busca,
 * `POST /api/recruitment/candidates/search` (RF-65), que leva o texto no corpo: é dado pessoal e não vai para a URL.
 */
export function listCandidates(filters: TriageFilters, q: string, cursor: string | null): Promise<TriagePage> {
  if (q) return unwrap(api.POST('/api/recruitment/candidates/search', { body: { q, criterion: filters.criterion, limit: SEARCH_PAGE, ...triageQuery(filters), ...(cursor ? { cursor } : {}) } }));
  return unwrap(api.GET('/api/recruitment/candidates', { params: { query: { ...triageQuery(filters), ...(cursor ? { cursor } : {}) } } }));
}

export function candidatesQuery(filters: TriageFilters, q: string) {
  return infiniteQueryOptions({
    queryKey: recruitmentKeys.triage(filters, q),
    queryFn: ({ pageParam }) => listCandidates(filters, q, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

/**
 * Os itens das páginas carregadas, sem repetidos: o cursor é por posição, e um candidato revisado entre uma página e
 * outra pode mudar de lugar (fica a primeira vez que apareceu).
 */
export function loadedItems<T extends { id: string }>(data: InfiniteData<{ items: T[] }> | undefined): T[] {
  const seen = new Set<string>();
  const items: T[] = [];
  for (const page of data?.pages ?? []) {
    for (const item of page.items) {
      if (seen.has(item.id)) continue;
      seen.add(item.id);
      items.push(item);
    }
  }
  return items;
}

/** `GET /api/recruitment/candidates/summary` (RF-63): contadores da seleção (ou de todas). */
export const summaryQuery = (selection: string, base: Base) =>
  queryOptions({
    queryKey: recruitmentKeys.summary(selection, base),
    queryFn: () => unwrap(api.GET('/api/recruitment/candidates/summary', { params: { query: { base, ...(selection ? { selection } : {}) } } })),
  });

/** `GET /api/recruitment/candidates/{id}`: o candidato atual, com a pontuação e o grupo até a base. */
export const candidateQuery = (id: string, base: Base) =>
  queryOptions({
    queryKey: recruitmentKeys.candidate(id, base),
    queryFn: () => unwrap(api.GET('/api/recruitment/candidates/{id}', { params: { path: { id }, query: { base } } })),
  });

/** `GET /api/recruitment/assessments` (RF-64): resultados de questionário, por vaga. */
export function assessmentsQuery(role: string) {
  return infiniteQueryOptions({
    queryKey: recruitmentKeys.assessments(role),
    queryFn: ({ pageParam }) =>
      unwrap(api.GET('/api/recruitment/assessments', { params: { query: { ...(role ? { role } : {}), ...(pageParam ? { cursor: pageParam } : {}) } } })),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

export const assessmentQuery = (id: string) =>
  queryOptions({ queryKey: recruitmentKeys.assessment(id), queryFn: () => unwrap(api.GET('/api/recruitment/assessments/{id}', { params: { path: { id } } })) });

/**
 * As seleções, para o filtro (`GET /api/recruitment?kind=selection`, até 100). Cada uma é um recorte de e-mails do
 * robô: poucas por ano.
 */
export const selectionsQuery = () =>
  queryOptions({
    queryKey: recruitmentKeys.selections,
    queryFn: async () => {
      const page = await unwrap(api.GET('/api/recruitment', { params: { query: { kind: 'selection', limit: 100 } } }));
      return page.items.filter((item): item is Selection => item.kind === 'selection');
    },
  });

/** O histórico das importações do robô, do mais recente para o mais antigo. */
export function runsQuery() {
  return infiniteQueryOptions({
    queryKey: recruitmentKeys.runs,
    queryFn: async ({ pageParam }) => {
      const page = await unwrap(api.GET('/api/recruitment', { params: { query: { kind: 'run', limit: 20, ...(pageParam ? { cursor: pageParam } : {}) } } }));
      return { items: page.items.filter((item): item is ImportRun => item.kind === 'run'), nextCursor: page.nextCursor };
    },
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

export const settingsQuery = () => queryOptions({ queryKey: recruitmentKeys.settings, queryFn: () => unwrap(api.GET('/api/recruitment/settings')) });

/** Catálogo dos questionários: muda só com deploy. */
export const questionnairesQuery = () =>
  queryOptions({
    queryKey: recruitmentKeys.questionnaires,
    queryFn: () => unwrap(api.GET('/api/recruitment/questionnaires')).then((body) => body.items),
    staleTime: Infinity,
  });

/** `POST /api/recruitment/candidates`: cadastro manual, na etapa "A revisar". */
export function createCandidate(input: CreateCandidateInput) {
  return unwrap(api.POST('/api/recruitment/candidates', { body: input }));
}

/** `PATCH /api/recruitment/candidates/{id}` (RN-51/52): só o que mudou, com a `revision` lida ao abrir. */
export function updateCandidate(id: string, input: UpdateCandidateInput) {
  return unwrap(api.PATCH('/api/recruitment/candidates/{id}', { params: { path: { id } }, body: input }));
}

/** `POST /api/recruitment/assessments/{id}/review`: "Revisado" exige as evidências (RN-52). */
export function reviewAssessment(id: string, input: ReviewAssessmentInput) {
  return unwrap(api.POST('/api/recruitment/assessments/{id}/review', { params: { path: { id } }, body: input }));
}

/** `PUT /api/recruitment/settings`: sem `revision` cria; com ela, atualiza (409 se mudou). */
export function saveSettings(input: SaveSettingsInput) {
  return unwrap(api.PUT('/api/recruitment/settings', { body: input }));
}

/** `POST /api/recruitment/questionnaires/import` (RN-50): de 1 a 20 arquivos de respostas, já lidos como JSON. */
export function importQuestionnaires(responses: unknown[]): Promise<ImportQuestionnairesResult> {
  return unwrap(api.POST('/api/recruitment/questionnaires/import', { body: { responses } }));
}

/**
 * `GET /api/recruitment/candidates/export.csv` (RF-63): o CSV da triagem gerado pela API, com os filtros da tela (os
 * bytes como vieram, com o BOM do UTF-8). O nome é o do `Content-Disposition`.
 */
export async function exportCandidates(filters: TriageFilters): Promise<{ fileName: string; blob: Blob }> {
  const result = await api.GET('/api/recruitment/candidates/export.csv', { params: { query: triageQuery(filters) }, parseAs: 'blob' });
  const blob = (await unwrap(Promise.resolve(result))) as Blob;
  const header = result.response.headers.get('content-disposition') ?? '';
  const fileName = /filename="([^"]+)"/.exec(header)?.[1] ?? `zartic-recrutamento-${filters.base.toLowerCase()}.csv`;
  return { fileName, blob };
}
