import { isApiError } from '../../api/errors.ts';
import type { SyncResource, SyncState } from './api.ts';

/** Cor dos selos (`.chip` do legado). */
export type ChipColor = 'green' | 'yellow' | 'red' | 'blue';
export type Chip = { color: ChipColor; label: string };

/** Nomes da origem de cada recurso, os mesmos do legado: o chamado vem do AuvoDesk, a tarefa do Auvo. */
export const RESOURCE_LABELS: Record<SyncResource, string> = {
  tickets: 'Chamados AuvoDesk',
  tasks: 'Visitas / tarefas Auvo',
};

/** Ordem de consulta do legado: chamados primeiro, depois visitas. */
export const SYNC_ORDER: readonly SyncResource[] = ['tickets', 'tasks'];

const count = (n: number) => `${n.toLocaleString('pt-BR')} ${n === 1 ? 'recebido' : 'recebidos'}`;

/**
 * Selo do estado gravado de uma sincronização (RF-32). Falha ou pendência não é zero registros (RN-25): o selo diz o
 * que houve, e a contagem só aparece no sucesso.
 */
export function syncStateChip(state: Pick<SyncState, 'status' | 'count' | 'upstreamStatus'>): Chip {
  switch (state.status) {
    case 'succeeded':
      return { color: 'green', label: count(state.count ?? 0) };
    case 'failed':
      return { color: 'red', label: state.upstreamStatus ? `HTTP ${state.upstreamStatus}` : 'Falha na consulta' };
    case 'running':
      return { color: 'yellow', label: 'Em andamento' };
    default:
      return { color: 'yellow', label: 'Pendente' };
  }
}

/** Uma linha da conferência: a competência e o estado de cada recurso (ausente = nunca sincronizado). */
export type PeriodCoverage = { period: string } & Partial<Record<SyncResource, SyncState>>;

/**
 * Agrupa os estados por competência, na ordem da API (mais recente primeiro). Estados de outros recursos (a carteira
 * de clientes, que a versão Sites também registrava) ficam de fora: a conferência é dos atendimentos.
 */
export function coverageByPeriod(states: readonly SyncState[]): PeriodCoverage[] {
  const rows = new Map<string, PeriodCoverage>();
  for (const state of states) {
    if (state.resource !== 'tasks' && state.resource !== 'tickets') continue;
    const row = rows.get(state.period) ?? { period: state.period };
    row[state.resource] = state;
    rows.set(state.period, row);
  }
  return [...rows.values()];
}

/** Resultado de uma etapa da sincronização pedida na tela: o estado gravado ou o erro da API. */
export type SyncOutcome = { resource: SyncResource } & ({ ok: true; state: SyncState } | { ok: false; error: unknown });

/** Selo do resultado de uma etapa, como no legado: "Recebido", o HTTP do Auvo ou "Não concluído". */
export function outcomeChip(outcome: SyncOutcome): Chip {
  if (outcome.ok) return { color: 'green', label: 'Recebido' };
  const upstream = isApiError(outcome.error) ? (outcome.error.details as { upstreamStatus?: unknown } | null)?.upstreamStatus : null;
  return { color: 'red', label: typeof upstream === 'number' ? `HTTP ${upstream}` : 'Não concluído' };
}
