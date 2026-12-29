import { queryOptions } from '@tanstack/react-query';
import { api, unwrap } from '../../api/client.ts';
import type { components, paths } from '../../api/schema';

/**
 * Chamadas de Relatórios (`docs/spec/relatorios.md`, RF-40 a RF-43) e as chaves de consulta do módulo (ADR-013 §2.4 e
 * §2.5). Os componentes usam só o que sai daqui. A análise vem pronta da API (B06): o front não calcula indicador,
 * caso, SLA nem sugestão.
 */

export type Report = components['schemas']['Report'];
export type ReportOperation = components['schemas']['ReportOperation'];
export type ReportAnalysis = components['schemas']['ReportAnalysis'];
export type AnalysisTask = ReportAnalysis['tasks'][number];
export type AnalysisOccurrence = ReportAnalysis['occurrences'][number];
export type AnalysisAction = ReportAnalysis['actions'][number];
export type ReportCoverage = components['schemas']['ReportCoverage'];
export type ReportReview = components['schemas']['ReportReview'];
export type ReviewContent = components['schemas']['ReportReviewContent'];
export type ReportNotes = components['schemas']['ReportNotes'];
export type NotesContent = ReportNotes['notes'];

type ReviewBody = paths['/api/reports/reviews/{operationId}']['put']['requestBody']['content']['application/json'];
/** O que a tela envia como revisão: datas já em ISO-8601 com fuso, listas sem linhas vazias (a API também descarta). */
export type ReviewInput = ReviewBody['review'];

/** Período do relatório: dias `YYYY-MM-DD`, os dois inclusivos, no fuso da empresa (a API confere de novo). */
export type ReportPeriod = { from: string; to: string };

/**
 * Chaves `[módulo, recurso, parâmetros]`. Salvar revisão ou notas e consultar fichas invalidam o prefixo
 * `['reports']`: a API troca a versão do cache dela e devolve o relatório recalculado.
 */
export const reportsKeys = {
  all: ['reports'] as const,
  report: (customerId: string, period: ReportPeriod) => ['reports', 'report', customerId, period.from, period.to] as const,
};

/** `GET /api/reports/{customerId}` (RF-40): o relatório do cliente no período, com a análise e a cobertura. */
export function getReport(customerId: string, period: ReportPeriod): Promise<Report> {
  return unwrap(api.GET('/api/reports/{customerId}', { params: { path: { customerId }, query: period } }));
}

export const reportQuery = (customerId: string, period: ReportPeriod) =>
  queryOptions({ queryKey: reportsKeys.report(customerId, period), queryFn: () => getReport(customerId, period) });

/**
 * `PUT /api/reports/reviews/{operationId}` (RF-41). Sem `revision` cria; com ela atualiza. Revisão que já existe sem
 * `revision`, ou `revision` que não é mais a atual → `409 REVISION_CONFLICT`.
 */
export function saveReview(operationId: string, body: { revision?: number; review: ReviewInput }): Promise<ReportReview> {
  return unwrap(api.PUT('/api/reports/reviews/{operationId}', { params: { path: { operationId } }, body }));
}

/**
 * A revisão que a API acabou de gravar, posta no relatório em cache antes de ele ser relido. Sem isso, a ficha reaberta
 * logo depois de salvar ainda lia a `revision` anterior, e salvar de novo dava `409`. A releitura continua (os
 * indicadores mudam com a revisão), e substitui este valor quando chegar.
 */
export function withSavedReview(report: Report | undefined, saved: ReportReview): Report | undefined {
  if (!report?.operations.some((operation) => operation.id === saved.operationId)) return report;
  return { ...report, operations: report.operations.map((operation) => (operation.id === saved.operationId ? { ...operation, review: saved } : operation)) };
}

/** `PUT /api/reports/{customerId}/notes` (RF-42): notas do período exato, com a mesma regra de `revision`. */
export function saveNotes(
  customerId: string,
  body: { startDate: string; endDate: string; revision?: number; notes: NotesContent },
): Promise<ReportNotes> {
  return unwrap(api.PUT('/api/reports/{customerId}/notes', { params: { path: { customerId } }, body }));
}

/**
 * `GET /api/reports/{customerId}/export.csv` (RF-43): o CSV de conferência gerado pela API, como arquivo (os bytes
 * como vieram, com o BOM do UTF-8 que o Excel usa). O nome é o do `Content-Disposition`.
 */
export async function exportReportCsv(customerId: string, period: ReportPeriod): Promise<{ fileName: string; blob: Blob }> {
  const result = await api.GET('/api/reports/{customerId}/export.csv', {
    params: { path: { customerId }, query: period },
    parseAs: 'blob',
  });
  const blob = await unwrap(Promise.resolve(result));
  const header = result.response.headers.get('content-disposition') ?? '';
  const fileName = /filename="([^"]+)"/.exec(header)?.[1] ?? `relatorio-${period.from}-${period.to}.csv`;
  return { fileName, blob };
}
