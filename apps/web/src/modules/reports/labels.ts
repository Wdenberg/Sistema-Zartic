import { formatDateTime } from '../../lib/format.ts';
import type { AnalysisTask, Report, ReportAnalysis, ReportOperation, ReviewContent } from './api.ts';

/**
 * Textos e rótulos do relatório, os mesmos da versão Sites (`report360-ui.js`), sobre a análise pronta da API. Nada
 * aqui calcula indicador: só escolhe o rótulo, junta o que a API já mandou e escreve as frases do texto automático.
 */

type Occurrence = ReviewContent['occurrences'][number];
export type ReviewType = ReviewContent['type'];
export type ReviewPriority = ReviewContent['priority'];
export type OccurrenceResult = Occurrence['result'];
export type SystemName = Occurrence['system'];
export type EvidenceStage = ReviewContent['evidence'][number]['stage'];
export type ActionStatus = ReviewContent['action']['status'];
export type ActionPriority = ReviewContent['action']['priority'];
export type ChipColor = 'green' | 'yellow' | 'red' | 'blue';

/** Sistemas da revisão (`SYSTEMS` da API), na ordem dela. O último é o "a classificar". */
export const SYSTEMS = [
  'Câmeras / CFTV',
  'Alarme',
  'Portão',
  'Porta',
  'Cancela',
  'Facial / controle de acesso',
  'LPR',
  'Interfonia',
  'Cerca elétrica',
  'Rede / infraestrutura',
  'Energia',
  'Outros / a classificar',
] as const satisfies readonly SystemName[];
export const OTHER_SYSTEM: SystemName = 'Outros / a classificar';

// Conferência na compilação: a lista tem exatamente os sistemas do OpenAPI. Um sistema novo na API quebra o typecheck.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export const SYSTEMS_MATCH_API: Same<(typeof SYSTEMS)[number], SystemName> = true;

export const TYPE_LABELS: Record<ReviewType, string> = {
  preventive: 'Preventiva',
  corrective: 'Corretiva',
  other: 'Outro serviço',
  unknown: 'Tipo a confirmar',
};

export const PRIORITY_LABELS: Record<ReviewPriority, string> = {
  unknown: 'Não confirmada',
  normal: 'Normal · 48 horas corridas',
  emergency: 'Emergencial · 4 horas úteis',
};

export const RESULT_LABELS: Record<OccurrenceResult, string> = {
  normalized: 'Normalizado',
  partial: 'Parcialmente normalizado',
  pending: 'Pendente',
  unknown: 'Não documentado',
};

export const RESULT_COLORS: Record<OccurrenceResult, ChipColor> = { normalized: 'green', partial: 'yellow', pending: 'red', unknown: 'blue' };

export const STAGE_LABELS: Record<EvidenceStage, string> = {
  before: 'Antes / condição encontrada',
  after: 'Depois / serviço executado',
  other: 'Evidência complementar',
};

export const ACTION_STATUS_LABELS: Record<ActionStatus, string> = { open: 'Aberta', doing: 'Em andamento', done: 'Concluída' };
export const ACTION_PRIORITY_LABELS: Record<ActionPriority, string> = { normal: 'Normal', high: 'Alta' };

/** Data e hora no fuso da empresa; sem data, "Não documentado" (a ausência fica visível no relatório). */
export function reportDateTime(iso: string | null | undefined): string {
  const text = formatDateTime(iso);
  return text === '—' ? 'Não documentado' : text;
}

/** `2026-11-01` → `01/11/2026`. */
export function dayLabel(day: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day.split('-').reverse().join('/') : 'Não informado';
}

/** Horas → `45 min` ou `2h 5min`; sem amostra, "Não calculável". */
export function formatHours(hours: number | null): string {
  if (hours === null) return 'Não calculável';
  const minutes = Math.round(hours * 60);
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)}h ${minutes % 60}min`;
}

/** Situação da OS na última extração do Auvo, no instante do corte da análise. */
export function operationStatus(operation: Pick<ReportOperation, 'finished' | 'scheduledAt'>, cutoff: string): { label: string; color: ChipColor } {
  if (operation.finished === true) return { label: 'Finalizada no Auvo', color: 'green' };
  if (operation.finished === false) {
    const scheduled = operation.scheduledAt ? Date.parse(operation.scheduledAt) : Number.NaN;
    return scheduled > Date.parse(cutoff) ? { label: 'Programada', color: 'blue' } : { label: 'Aberta no Auvo', color: 'yellow' };
  }
  return { label: 'Situação a conferir', color: 'blue' };
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Os três sistemas com mais OS, sem o "a classificar" (a API já manda em ordem). */
export function topSystems(analysis: ReportAnalysis): ReportAnalysis['systems'] {
  return analysis.systems.filter((row) => row.system !== OTHER_SYSTEM).slice(0, 3);
}

/** Ações de continuidade ainda não concluídas. */
export const openActions = (analysis: ReportAnalysis) => analysis.actions.filter((action) => action.status !== 'done');

/**
 * Resumo e conclusão automáticos, quando o analista não escreveu os dele: o texto da versão Sites, com os números da
 * análise da API.
 */
export function autoConclusion(analysis: ReportAnalysis): string {
  const { totals: t, typeCounts: types } = analysis;
  const top = topSystems(analysis);
  return [
    `O período reúne ${t.count} OS / tarefas.`,
    `Distribuição por tipo: ${plural(types.preventive, 'preventiva', 'preventivas')}, ${plural(types.corrective, 'corretiva', 'corretivas')} e ${types.other + types.unknown} de outros tipos ou a confirmar.`,
    `Situação na extração do Auvo: ${plural(t.finished, 'OS finalizada', 'OS finalizadas')}.`,
    `Condição técnica documentada: ${t.normal} OS com todos os itens normalizados; ${t.partial} com normalização parcial; ${t.pendingResult} com item pendente; ${t.unknownResult} sem condição final comprovada.`,
    `Ações de continuidade em aberto: ${openActions(analysis).length}.`,
    ...(top.length ? [`Os sistemas com maior presença no histórico são ${top.map((row) => row.system).join(', ')}.`] : []),
  ].join(' ');
}

/** OS com pendência identificada: resultado pendente ou parcial, ou com ação (inclusive sugerida e anterior). */
export function pendingOperationCount(analysis: ReportAnalysis): number {
  return new Set([
    ...analysis.occurrences.filter((o) => o.result === 'pending' || o.result === 'partial').map((o) => o.operationId),
    ...analysis.actions.map((action) => action.operationId),
  ]).size;
}

/** Texto para a busca do registro consolidado: sem acento e sem diferença de maiúsculas. */
export function searchable(text: string): string {
  return text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
}

export type LedgerStatus = 'all' | 'open' | 'finished' | 'attention';
export type LedgerFilters = { system: string; status: LedgerStatus; query: string };
export const NO_LEDGER_FILTERS: LedgerFilters = { system: '', status: 'all', query: '' };

export const LEDGER_STATUSES: readonly (readonly [LedgerStatus, string])[] = [
  ['all', 'Todas'],
  ['open', 'OS abertas'],
  ['finished', 'OS finalizadas'],
  ['attention', 'Com ponto de atenção'],
];

/**
 * Linhas do registro consolidado (seção 4) com os filtros da tela. Eles valem só dentro do relatório já carregado,
 * como na versão Sites: o relatório é um documento fechado do período, e os indicadores continuam sendo do período
 * inteiro. A busca olha número, demanda, responsável e as ocorrências da OS (local, equipamento, problema, serviço).
 */
export function ledgerRows(report: Report, operations: ReadonlyMap<string, ReportOperation>, filters: LedgerFilters): AnalysisTask[] {
  const { analysis } = report;
  const query = searchable(filters.query.trim());
  const attention = new Set(analysis.issues.map((issue) => issue.operationId));
  return analysis.tasks.filter((task) => {
    const operation = operations.get(task.operationId);
    if (filters.system && !task.systems.includes(filters.system)) return false;
    if (filters.status === 'open' && operation?.finished !== false) return false;
    if (filters.status === 'finished' && operation?.finished !== true) return false;
    if (filters.status === 'attention' && !attention.has(task.operationId)) return false;
    if (!query) return true;
    const occurrences = analysis.occurrences.filter((o) => o.operationId === task.operationId);
    const text = [
      operation?.title,
      operation?.owner,
      operation?.sourceId,
      ...occurrences.flatMap((o) => [o.location, o.equipment, o.problem, o.service]),
    ].join(' ');
    return searchable(text).includes(query);
  });
}

/** O número da OS ou do chamado no Auvo, para o texto do relatório. */
export function operationNumber(operations: ReadonlyMap<string, ReportOperation>, operationId: string): string {
  return operations.get(operationId)?.sourceId ?? 'não localizada';
}

/** Início do motivo do plano sugerido, como a API o escreve (RN-39); depois dele vem o texto da ficha. */
export const SUGGESTED_PLAN_PREFIX = 'Plano sugerido. Evidência: ';
