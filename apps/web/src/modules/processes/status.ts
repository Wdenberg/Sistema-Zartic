import type { Assignee, ProcessStep, ProcessesSummary, ProcessSummary } from './api.ts';

/**
 * Situação das etapas e dos processos, com as regras da versão Sites. Vale só para o que está na tela (as etapas de
 * um processo, os processos das páginas carregadas): os contadores da base inteira vêm prontos da API (RF-53).
 */

export type Tone = 'green' | 'yellow' | 'red';
export type Situation = { tone: Tone; label: string };

const DAY_MS = 86_400_000;

export const isDone = (step: Pick<ProcessStep, 'status'>) => step.status === 'Concluída';

/**
 * Quem pode ser responsável agora (`GET /api/processes/assignees`), por id. `null` enquanto a lista não chegou: aí
 * vale o responsável gravado, para a tela não piscar "Sem responsável".
 */
export type Eligible = ReadonlySet<string> | null;

export const eligibleIds = (assignees: readonly Assignee[] | undefined): Eligible => (assignees ? new Set(assignees.map((a) => a.id)) : null);

/** Etapa com responsável que ainda pode responder por ela (RN-48: usuário ativo ou o proprietário). */
export function isAssigned(step: Pick<ProcessStep, 'assignee'>, eligible: Eligible): boolean {
  return step.assignee !== null && (eligible === null || eligible.has(step.assignee));
}

/**
 * Situação da etapa no momento `now`: concluída; atrasada (prazo vencido); atenção (bloqueada, sem responsável, sem
 * prazo, em validação ou com prazo em menos de 24 h); ou em dia.
 */
export function stepSituation(step: ProcessStep, eligible: Eligible, now: number): Situation {
  if (isDone(step)) return { tone: 'green', label: 'Concluída' };
  const due = step.due ? Date.parse(step.due) : null;
  if (due !== null && due < now) return { tone: 'red', label: 'Atrasada' };
  const assigned = isAssigned(step, eligible);
  if (step.status === 'Bloqueada') return { tone: 'yellow', label: 'Bloqueada' };
  if (!assigned) return { tone: 'yellow', label: 'Sem responsável' };
  if (due === null) return { tone: 'yellow', label: 'Sem prazo' };
  if (step.status === 'Em validação') return { tone: 'yellow', label: 'Em validação' };
  if (due - now < DAY_MS) return { tone: 'yellow', label: 'Prazo próximo' };
  return { tone: 'green', label: 'Em dia' };
}

/** Situação do processo: concluído, atrasado (alguma etapa atrasada), atenção (alguma em atenção) ou em dia. */
export function processSituation(steps: readonly ProcessStep[], eligible: Eligible, now: number): Situation {
  const open = steps.filter((step) => !isDone(step));
  if (!open.length) return { tone: 'green', label: 'Concluído' };
  const tones = open.map((step) => stepSituation(step, eligible, now).tone);
  if (tones.includes('red')) return { tone: 'red', label: 'Atrasado' };
  if (tones.includes('yellow')) return { tone: 'yellow', label: 'Atenção' };
  return { tone: 'green', label: 'Em dia' };
}

/**
 * Nome do responsável: o atual da lista de responsáveis, o gravado na atribuição (o usuário pode ter sido suspenso)
 * ou, sem nenhum, "Usuário removido". Sem responsável: "A definir".
 */
export function assigneeLabel(id: string | null, savedName: string | null, assignees: readonly Assignee[] | undefined): string {
  if (!id) return 'A definir';
  return assignees?.find((a) => a.id === id)?.name ?? savedName ?? 'Usuário removido';
}

/** Linha da lista: responsáveis das etapas abertas, o próximo prazo e o progresso. */
export function runOverview(run: ProcessSummary, assignees: readonly Assignee[] | undefined) {
  const open = run.steps.filter((step) => !isDone(step));
  const nextDue = open
    .map((step) => step.due)
    .filter((due): due is string => due !== null)
    .sort()[0] ?? null;
  const owners = [...new Set(open.map((step) => assigneeLabel(step.assignee, step.assigneeName, assignees)))];
  return { done: run.steps.length - open.length, total: run.steps.length, nextDue, owners };
}

/** Pontualidade contra o prazo original (RN-43): `—` sem conclusão com prazo original. */
export function punctuality(summary: ProcessesSummary): string {
  const { completedWithOriginalDue: base, completedOnTime } = summary.steps;
  return base ? `${Math.round((100 * completedOnTime) / base)}%` : '—';
}

/** Concluída depois do prazo original (RN-43). */
export function completedLate(step: ProcessStep): boolean {
  return isDone(step) && step.originalDue !== null && step.completedAt !== null && Date.parse(step.completedAt) > Date.parse(step.originalDue);
}
