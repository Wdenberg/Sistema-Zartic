import { fromZonedInput, toZonedInput } from '../../lib/format.ts';
import type { NotesContent, ReportAnalysis, ReportOperation, ReviewContent, ReviewInput } from './api.ts';
import { OTHER_SYSTEM, SYSTEMS, type SystemName } from './labels.ts';

/**
 * Rascunhos dos formulários do relatório: a revisão técnica de uma OS (RF-41) e as notas do período (RF-42).
 * Datas e horas ficam no formato do `<input type="datetime-local">`, no fuso da empresa, e só viram ISO-8601 no envio.
 */

type Occurrence = ReviewContent['occurrences'][number];
type Action = ReviewContent['action'];

export type OccurrenceDraft = Occurrence;
export type ChecklistDraft = ReviewContent['checklist'][number];
export type MaterialDraft = ReviewContent['materials'][number];
export type EvidenceDraft = ReviewContent['evidence'][number];
export type ActionDraft = Omit<Action, 'dueAt'> & { dueAt: string };

export type ReviewDraft = Omit<ReviewContent, 'demandAt' | 'firstServiceAt' | 'startedAt' | 'endedAt' | 'action'> & {
  demandAt: string;
  firstServiceAt: string;
  startedAt: string;
  endedAt: string;
  action: ActionDraft;
};

export type ListGroup = 'occurrences' | 'checklist' | 'materials' | 'evidence';

/** RN-33: até 20 itens por lista. */
export const MAX_ITEMS = 20;

export const TIMING_FIELDS = ['demandAt', 'firstServiceAt', 'startedAt', 'endedAt'] as const;

export const emptyOccurrence = (system: SystemName = OTHER_SYSTEM): OccurrenceDraft => ({
  system,
  location: '',
  equipment: '',
  problem: '',
  diagnosis: '',
  service: '',
  tests: '',
  result: 'unknown',
});

export const EMPTY_ITEMS: { [G in ListGroup]: () => ReviewDraft[G][number] } = {
  occurrences: () => emptyOccurrence(),
  checklist: () => ({ item: '', condition: '', action: '', result: '' }),
  materials: () => ({ description: '', quantity: '', unit: '', equipment: '', note: '' }),
  evidence: () => ({ label: '', stage: 'other', url: '' }),
};

const EMPTY_ACTION: ActionDraft = { description: '', reason: '', owner: '', dueAt: '', status: 'open', priority: 'normal' };

const systemOf = (value: string | undefined): SystemName => SYSTEMS.find((system) => system === value) ?? OTHER_SYSTEM;

/** A revisão gravada, no formato do formulário. */
export function draftFromReview(review: ReviewContent): ReviewDraft {
  return {
    ...review,
    demandAt: toZonedInput(review.demandAt),
    firstServiceAt: toZonedInput(review.firstServiceAt),
    startedAt: toZonedInput(review.startedAt),
    endedAt: toZonedInput(review.endedAt),
    occurrences: review.occurrences.map((o) => ({ ...o })),
    checklist: review.checklist.map((c) => ({ ...c })),
    materials: review.materials.map((m) => ({ ...m })),
    evidence: review.evidence.map((e) => ({ ...e })),
    action: { ...review.action, dueAt: toZonedInput(review.action.dueAt) },
  };
}

/**
 * Sem revisão gravada, o formulário começa pela revisão sugerida da análise da API (RN-37): o tipo, as ocorrências
 * extraídas da ficha do Auvo ou sugeridas pelo texto e os horários em uso, não conferidos (RN-31). Sem ocorrência na
 * análise, uma com o sistema sugerido e a demanda da OS como problema, como na versão Sites. O plano de ação sugerido
 * (RN-39) não entra: ele nunca é gravado, e o formulário só o mostra como referência.
 */
export function suggestedDraft(operation: ReportOperation, analysis: ReportAnalysis): ReviewDraft {
  const task = analysis.tasks.find((t) => t.operationId === operation.id);
  const occurrences = analysis.occurrences
    .filter((o) => o.operationId === operation.id)
    .slice(0, MAX_ITEMS)
    .map((o) => ({
      system: systemOf(o.system),
      location: o.location,
      equipment: o.equipment,
      problem: o.problem,
      diagnosis: o.diagnosis,
      service: o.service,
      tests: o.tests,
      result: o.result,
    }));
  return {
    reviewedBy: '',
    type: task?.type ?? 'unknown',
    priority: 'unknown',
    demandAt: toZonedInput(task?.demandAt),
    firstServiceAt: toZonedInput(task?.firstServiceAt),
    startedAt: toZonedInput(task?.startedAt),
    endedAt: toZonedInput(task?.endedAt),
    timingVerified: false,
    occurrences: occurrences.length ? occurrences : [{ ...emptyOccurrence(systemOf(task?.systems[0])), problem: operation.title }],
    checklist: [],
    materials: [],
    evidence: [],
    action: { ...EMPTY_ACTION },
  };
}

/** O rascunho com que o formulário abre: a revisão gravada ou, sem ela, a sugerida. */
export function initialDraft(operation: ReportOperation, analysis: ReportAnalysis): ReviewDraft {
  return operation.review ? draftFromReview(operation.review.review) : suggestedDraft(operation, analysis);
}

const OCCURRENCE_TEXT = ['location', 'equipment', 'problem', 'diagnosis', 'service', 'tests'] as const;

/**
 * "Preencher campos vazios com as sugestões": completa o rascunho com a revisão sugerida da análise (depois de
 * consultar a ficha no Auvo, por exemplo), sem trocar nada que a pessoa já preencheu (RN-34). Ocorrência sugerida
 * sem par no rascunho entra no fim, até o limite. Devolve quantos campos mudaram.
 */
export function fillFromSuggestion(draft: ReviewDraft, suggestion: ReviewDraft): { draft: ReviewDraft; filled: number } {
  let filled = 0;
  const next: ReviewDraft = { ...draft, occurrences: draft.occurrences.map((o) => ({ ...o })) };
  if (next.type === 'unknown' && suggestion.type !== 'unknown') {
    next.type = suggestion.type;
    filled++;
  }
  for (const field of TIMING_FIELDS) {
    if (!next[field] && suggestion[field]) {
      next[field] = suggestion[field];
      filled++;
    }
  }
  suggestion.occurrences.forEach((suggested, index) => {
    const current = next.occurrences[index];
    if (!current) {
      if (next.occurrences.length < MAX_ITEMS) {
        next.occurrences.push({ ...suggested });
        filled += OCCURRENCE_TEXT.filter((field) => suggested[field]).length + (suggested.result === 'unknown' ? 0 : 1);
      }
      return;
    }
    for (const field of OCCURRENCE_TEXT) {
      if (!current[field].trim() && suggested[field]) {
        current[field] = suggested[field];
        filled++;
      }
    }
    if (current.result === 'unknown' && suggested.result !== 'unknown') {
      current.result = suggested.result;
      filled++;
    }
  });
  return { draft: next, filled };
}

/** Mensagem da API para data e hora inválidas, usada também na conferência do navegador. */
export const DATE_MESSAGE = 'Informe uma data e horário válidos.';

/**
 * O rascunho → corpo da revisão. As horas do formulário (fuso da empresa) viram ISO-8601 UTC. Hora que não existe
 * não vai para a API: volta como erro no campo, com a mensagem dela. O resto a API valida (`400` por campo).
 */
export function reviewInput(draft: ReviewDraft): { review: ReviewInput; errors: null } | { review: null; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const instant = (path: string, value: string): string | null => {
    const iso = fromZonedInput(value);
    if (iso === undefined) {
      errors[path] = DATE_MESSAGE;
      return null;
    }
    return iso;
  };
  const review: ReviewInput = {
    reviewedBy: draft.reviewedBy,
    type: draft.type,
    priority: draft.priority,
    demandAt: instant('review.demandAt', draft.demandAt),
    firstServiceAt: instant('review.firstServiceAt', draft.firstServiceAt),
    startedAt: instant('review.startedAt', draft.startedAt),
    endedAt: instant('review.endedAt', draft.endedAt),
    timingVerified: draft.timingVerified,
    occurrences: draft.occurrences,
    checklist: draft.checklist,
    materials: draft.materials,
    evidence: draft.evidence,
    action: { ...draft.action, dueAt: instant('review.action.dueAt', draft.action.dueAt) },
  };
  return Object.keys(errors).length ? { review: null, errors } : { review, errors: null };
}

export type NotesDraft = NotesContent;
export const EMPTY_NOTES: NotesDraft = { responsible: '', reviewedBy: '', scope: '', summary: '', conclusion: '' };

/** Rótulos das partes de cada formulário, para o aviso depois de "Recarregar". */
export const REVIEW_PARTS: readonly (readonly [keyof ReviewDraft, string])[] = [
  ['reviewedBy', 'Conferido por'],
  ['type', 'Tipo de atendimento'],
  ['priority', 'Prioridade contratual'],
  ['demandAt', 'Demanda recebida em'],
  ['firstServiceAt', 'Primeiro atendimento'],
  ['startedAt', 'Início efetivo'],
  ['endedAt', 'Término efetivo'],
  ['timingVerified', 'Conferência dos horários'],
  ['occurrences', 'Equipamentos / locais'],
  ['checklist', 'Checklist preventivo'],
  ['materials', 'Materiais e componentes'],
  ['evidence', 'Evidências'],
  ['action', 'Pendência / próxima ação'],
];

export const NOTES_PARTS: readonly (readonly [keyof NotesDraft, string])[] = [
  ['responsible', 'Responsável técnico'],
  ['reviewedBy', 'Revisão do relatório por'],
  ['scope', 'Escopo contratado'],
  ['summary', 'Resumo gerencial'],
  ['conclusion', 'Conclusão técnica'],
];

/** Valor com as chaves dos objetos em ordem, para comparar sem depender da ordem em que foram montados. */
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, inner]) => [key, stable(inner)]),
  );
}

const same = (a: unknown, b: unknown) => JSON.stringify(stable(a)) === JSON.stringify(stable(b));

export type Rebased<T> = {
  draft: T;
  /** Partes (rótulos da tela) que a outra sessão mudou. */
  changedElsewhere: string[];
  /** Partes que as duas sessões mudaram para valores diferentes: fica a do rascunho. */
  keptMine: string[];
};

/**
 * Depois de um `409 REVISION_CONFLICT`, reaplica o rascunho sobre a versão atual (ADR-013 §2.5), parte a parte (cada
 * lista inteira é uma parte): o que a pessoa não mexeu desde que abriu passa a ser o atual, e salvar não desfaz a
 * outra sessão; o que ela mexeu fica como ela deixou. É o `rebaseDraft` da Administração, para formulários longos.
 */
export function rebaseParts<T extends object>(opened: T, mine: T, current: T, parts: readonly (readonly [keyof T, string])[]): Rebased<T> {
  const draft = { ...current };
  const changedElsewhere: string[] = [];
  const keptMine: string[] = [];
  for (const [key, label] of parts) {
    const was = opened[key];
    const theirs = current[key];
    const ours = mine[key];
    if (!same(theirs, was)) {
      changedElsewhere.push(label);
      if (!same(ours, was) && !same(ours, theirs)) keptMine.push(label);
    }
    draft[key] = same(ours, was) ? theirs : ours;
  }
  return { draft, changedElsewhere, keptMine };
}

const listFormat = new Intl.ListFormat('pt-BR', { style: 'long', type: 'conjunction' });

/** O aviso depois de "Recarregar": o que mudou na outra sessão e o que ficou como a pessoa deixou. */
export function reloadedMessage({ changedElsewhere, keptMine }: Omit<Rebased<unknown>, 'draft'>): string {
  const parts = ['Versão atual carregada.'];
  if (changedElsewhere.length) {
    parts.push(`Mudou na outra sessão: ${listFormat.format(changedElsewhere)}. O que você não alterou mostra a versão atual.`);
  } else {
    parts.push('Nada do que o formulário mostra mudou na outra sessão.');
  }
  if (keptMine.length) parts.push(`${listFormat.format(keptMine)}: ${keptMine.length > 1 ? 'mudaram' : 'mudou'} nas duas sessões; ficou o que você escreveu.`);
  parts.push('Revise e salve de novo.');
  return parts.join(' ');
}
