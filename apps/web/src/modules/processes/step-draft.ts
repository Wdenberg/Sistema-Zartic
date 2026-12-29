import { fromZonedInput, toZonedInput } from '../../lib/format.ts';
import { rebaseParts, type Rebased } from '../../lib/rebase.ts';
import { PROCESS_LIMITS, type ProcessStep, type StepStatus, type UpdateStepInput } from './api.ts';

/**
 * Formulário de uma etapa (RF-51). O prazo fica no formato do `<input type="datetime-local">`, no fuso da empresa, e
 * as horas como o texto digitado: os dois só viram o valor da API no envio.
 */
export type StepDraft = {
  /** `''` = "A definir". */
  assignee: string;
  status: StepStatus;
  due: string;
  hours: string;
  notes: string;
  /** Justificativa desta alteração (RN-42 a RN-44). Começa vazia: a última fica à vista, fora do campo. */
  reason: string;
};

export const DUE_MESSAGE = 'Informe uma data e hora válidas.';
export const HOURS_MESSAGE = `Informe um número de 0 a ${PROCESS_LIMITS.maxHours.toLocaleString('pt-BR')}.`;
export const REASON_MESSAGE = 'Informe o motivo desta alteração.';
export const NOTHING_CHANGED = 'Nenhuma alteração para salvar.';

/** A etapa gravada, no formato do formulário. */
export function draftFromStep(step: ProcessStep): StepDraft {
  return {
    assignee: step.assignee ?? '',
    status: step.status,
    due: toZonedInput(step.due),
    hours: String(step.hours),
    notes: step.notes,
    reason: '',
  };
}

/**
 * Por que a alteração pede justificativa, como a API confere: bloquear (RN-42), mudar ou tirar um prazo já definido
 * (RN-43) e reabrir uma etapa concluída (RN-44). Vazio = não pede.
 */
export function reasonsRequired(step: ProcessStep, opened: StepDraft, draft: StepDraft): string[] {
  const reasons: string[] = [];
  if (draft.status === 'Bloqueada' && step.status !== 'Bloqueada') reasons.push('bloqueio');
  if (step.due !== null && draft.due !== opened.due) reasons.push('alteração de prazo');
  if (step.status === 'Concluída' && draft.status !== 'Concluída') reasons.push('reabertura');
  return reasons;
}

function parseHours(text: string): number | undefined {
  const value = Number(text.trim().replace(',', '.'));
  return text.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= PROCESS_LIMITS.maxHours ? value : undefined;
}

export type StepPatch = { body: UpdateStepInput; errors?: undefined } | { body?: undefined; errors: Partial<Record<keyof StepDraft | 'form', string>> };

/**
 * O corpo do `PATCH`: só os campos que mudaram desde que a etapa foi aberta (a API trata o ausente como "fica como
 * está"). Assim, um responsável que foi suspenso e que a pessoa não mexeu não é recusado de novo (RN-48). A
 * justificativa vai quando escrita. Data, horas e justificativa que faltam viram erro de campo antes do envio.
 */
export function stepPatch(step: ProcessStep, opened: StepDraft, draft: StepDraft, revision: number): StepPatch {
  const body: UpdateStepInput = { revision };
  const errors: Partial<Record<keyof StepDraft | 'form', string>> = {};
  if (draft.assignee !== opened.assignee) body.assignee = draft.assignee || null;
  if (draft.status !== opened.status) body.status = draft.status;
  if (draft.due !== opened.due) {
    const due = fromZonedInput(draft.due);
    if (due === undefined) errors.due = DUE_MESSAGE;
    else body.due = due;
  }
  if (draft.hours !== opened.hours) {
    const hours = parseHours(draft.hours);
    if (hours === undefined) errors.hours = HOURS_MESSAGE;
    else if (hours !== step.hours) body.hours = hours;
  }
  if (draft.notes !== opened.notes) body.notes = draft.notes;
  const reason = draft.reason.trim();
  if (reason) body.reason = reason;
  else if (reasonsRequired(step, opened, draft).length) errors.reason = REASON_MESSAGE;
  if (Object.keys(errors).length) return { errors };
  if (Object.keys(body).length === 1) return { errors: { form: NOTHING_CHANGED } };
  return { body };
}

/** Partes do formulário para o `409`, com os rótulos da tela. A justificativa é desta alteração: fica a digitada. */
export const STEP_PARTS: readonly (readonly [keyof StepDraft, string])[] = [
  ['assignee', 'Responsável'],
  ['status', 'Status'],
  ['due', 'Prazo'],
  ['hours', 'Horas realizadas'],
  ['notes', 'Registro da execução'],
];

/** Depois de "Recarregar": o rascunho reaplicado sobre a etapa atual, campo a campo (`rebaseParts`). */
export function rebaseStep(opened: StepDraft, mine: StepDraft, current: ProcessStep): Rebased<StepDraft> & { opened: StepDraft } {
  const fresh = draftFromStep(current);
  const result = rebaseParts(opened, mine, fresh, STEP_PARTS);
  return { ...result, draft: { ...result.draft, reason: mine.reason }, opened: fresh };
}
