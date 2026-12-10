import { Errors } from '../../shared/errors.js';
import type { CatalogStep } from './process-catalog.js';
import { PROCESS_LIMITS, type ProcessStep, type StepSnapshot, type StepStatus } from './processes.schemas.js';

/**
 * Regras da etapa (RN-40 a RN-45), portadas de `validateStep` da versão Sites como funções puras:
 * sem banco, sem relógio próprio e sem HTTP. O service resolve o responsável (RN-48) e conta os anexos antes.
 */

/** RN-47: processos deste setor exigem também o escopo `peopleProcesses`. */
export const PEOPLE_SECTOR = 'DP e RH';
export const isPeopleSector = (sector: string) => sector === PEOPLE_SECTOR;

export const StepRuleMessages = {
  blockReason: 'Informe o motivo do bloqueio.',
  dueReason: 'Justifique a alteração do prazo.',
  reopenReason: 'Justifique a reabertura.',
  completeWithoutFile: 'Anexe ao menos um PDF ou imagem antes de concluir esta etapa.',
  hours: 'Horas realizadas inválidas.',
} as const;

/** Etapa recém-criada a partir do modelo: responsável em aberto, sem prazo (a versão Sites fazia o mesmo). */
export function newStep(template: CatalogStep): ProcessStep {
  return {
    id: template.id,
    title: template.title,
    suggestedRole: template.suggestedRole,
    guidance: template.guidance,
    dependency: template.dependency,
    evidence: template.evidence,
    status: 'Não iniciada',
    assignee: null,
    assigneeName: null,
    due: null,
    originalDue: null,
    notes: '',
    reason: '',
    hours: 0,
    startedAt: null,
    completedAt: null,
    blockedAt: null,
    blockedMs: 0,
  };
}

export interface StepChange {
  status?: StepStatus;
  notes?: string;
  /** Justificativa desta alteração (aparada). Vazia conta como ausente. */
  reason?: string;
  /** ISO-8601 com fuso; `null` remove o prazo. */
  due?: string | null;
  hours?: number;
  /** Já validado pelo service (RN-48). `null` = ninguém. */
  assignee?: { id: string; name: string } | null;
}

export interface StepContext {
  /** Anexos da etapa no momento da alteração (RN-41). */
  fileCount: number;
  now: Date;
}

const fieldError = (field: string, message: string) => Errors.validation(message, { fields: [{ field: `body.${field}`, message }] });

/**
 * Aplica a alteração e devolve a etapa resultante. `changed = false` quando nada muda (o service não grava nem audita).
 *
 * - Faltou informação que o próprio pedido pode trazer → 400 (`body.reason`, `body.hours`).
 * - Concluir sem anexo → 422: só muda com um upload antes (RN-41).
 */
export function applyStepChange(step: ProcessStep, change: StepChange, ctx: StepContext): { step: ProcessStep; changed: boolean } {
  const now = ctx.now.toISOString();
  const status = change.status ?? step.status;
  const due = change.due === undefined ? step.due : change.due === null ? null : new Date(change.due).toISOString();
  const hours = change.hours ?? step.hours;
  const hasReason = (change.reason ?? '').trim().length > 0;

  // RN-45 (o schema já recusa; aqui protege quem chama o service por outro caminho).
  if (!Number.isFinite(hours) || hours < 0 || hours > PROCESS_LIMITS.maxHours) throw fieldError('hours', StepRuleMessages.hours);
  // RN-42: entrar em "Bloqueada" exige motivo. Etapa que já estava bloqueada não pede de novo.
  if (status === 'Bloqueada' && step.status !== 'Bloqueada' && !hasReason) throw fieldError('reason', StepRuleMessages.blockReason);
  // RN-43: só a alteração de um prazo já definido exige justificativa; definir o primeiro prazo, não.
  if (step.due !== null && due !== step.due && !hasReason) throw fieldError('reason', StepRuleMessages.dueReason);
  // RN-44
  if (step.status === 'Concluída' && status !== 'Concluída' && !hasReason) throw fieldError('reason', StepRuleMessages.reopenReason);
  // RN-41
  if (status === 'Concluída' && ctx.fileCount < 1) throw Errors.unprocessable(StepRuleMessages.completeWithoutFile);

  const next: ProcessStep = {
    ...step,
    status,
    notes: change.notes ?? step.notes,
    reason: change.reason ?? step.reason,
    due,
    // RN-43: o primeiro prazo definido fica preservado.
    originalDue: step.originalDue ?? due,
    hours,
    ...(change.assignee === undefined ? {} : { assignee: change.assignee?.id ?? null, assigneeName: change.assignee?.name ?? null }),
  };

  if (!step.startedAt && status !== 'Não iniciada') next.startedAt = now;
  // RN-42: o tempo bloqueado é acumulado a cada desbloqueio.
  if (step.status === 'Bloqueada' && status !== 'Bloqueada') {
    const since = step.blockedAt ? Date.parse(step.blockedAt) : Number.NaN;
    next.blockedMs = step.blockedMs + (Number.isFinite(since) ? Math.max(0, ctx.now.getTime() - since) : 0);
    next.blockedAt = null;
  }
  if (step.status !== 'Bloqueada' && status === 'Bloqueada') next.blockedAt = now;
  next.completedAt = status === 'Concluída' ? (step.completedAt ?? now) : null;

  return { step: next, changed: JSON.stringify(next) !== JSON.stringify(step) };
}

/** Campos da etapa que entram no histórico do processo (os mesmos da versão Sites). */
export function snapshot(step: ProcessStep): StepSnapshot {
  return { status: step.status, due: step.due, assignee: step.assignee, assigneeName: step.assigneeName, hours: step.hours };
}
