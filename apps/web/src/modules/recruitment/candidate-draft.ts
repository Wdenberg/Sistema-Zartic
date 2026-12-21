import { rebaseParts, type Rebased } from '../../lib/rebase.ts';
import { BASES, DECISION_STATUSES, RECRUITMENT_LIMITS, type Base, type CandidateStatus, type TriageCandidate, type UpdateCandidateInput } from './api.ts';

/**
 * Revisão humana do candidato (RN-51, RN-52): etapa, observações e, para cada base, a distância (o texto digitado,
 * vira número no envio) e a evidência (fonte, trajeto e data).
 */
export type CandidateDraft = {
  reviewStatus: CandidateStatus;
  notes: string;
  distanceOlinda: string;
  distancePaiva: string;
  evidenceOlinda: string;
  evidencePaiva: string;
};
export type DraftKey = keyof CandidateDraft;

export const DISTANCE_MESSAGE = `Informe a distância em km, de 0 a ${RECRUITMENT_LIMITS.distanceKm.toLocaleString('pt-BR')}, ou deixe em branco.`;
/** As mensagens da API (`RecruitmentMessages`), conferidas antes do envio. */
export const DECISION_NOTES_MESSAGE = 'Registre a justificativa da decisão humana.';
export const EVIDENCE_MESSAGE = 'Informe a fonte/rota e a data da distância.';
export const NOTHING_CHANGED = 'Nenhuma alteração para salvar.';

const distanceKey = (base: Base) => `distance${base}` as const;
const evidenceKey = (base: Base) => `evidence${base}` as const;

export function draftFromCandidate(candidate: Pick<TriageCandidate, 'reviewStatus' | 'notes' | 'distance' | 'distanceEvidence'>): CandidateDraft {
  return {
    reviewStatus: candidate.reviewStatus,
    notes: candidate.notes,
    distanceOlinda: candidate.distance.Olinda === null ? '' : String(candidate.distance.Olinda),
    distancePaiva: candidate.distance.Paiva === null ? '' : String(candidate.distance.Paiva),
    evidenceOlinda: candidate.distanceEvidence.Olinda,
    evidencePaiva: candidate.distanceEvidence.Paiva,
  };
}

/** `''` = sem medição (`null`); vírgula decimal aceita. `undefined` = texto inválido. */
function parseDistance(text: string): number | null | undefined {
  const trimmed = text.trim();
  if (!trimmed) return null;
  const value = Number(trimmed.replace(',', '.'));
  return Number.isFinite(value) && value >= 0 && value <= RECRUITMENT_LIMITS.distanceKm ? value : undefined;
}

/** O campo do formulário de um erro da API (`distance.Olinda`, `distanceEvidence.Paiva`, `notes`). */
export function draftKeyOf(apiField: string): DraftKey | 'form' {
  const [head, base] = apiField.split('.') as [string, Base | undefined];
  if (head === 'distance' && base && BASES.includes(base)) return distanceKey(base);
  if (head === 'distanceEvidence' && base && BASES.includes(base)) return evidenceKey(base);
  if (head === 'reviewStatus' || head === 'notes') return head;
  return 'form';
}

export type CandidatePatch = { body: UpdateCandidateInput; errors?: undefined } | { body?: undefined; errors: Partial<Record<DraftKey | 'form', string>> };

/**
 * O corpo do `PATCH`: só o que mudou desde que a janela abriu. As regras da RN-52 valem para o resultado (o que vai
 * mais o que já estava), como a API confere: decisão sem justificativa e distância sem evidência viram erro de campo.
 */
export function candidatePatch(opened: CandidateDraft, draft: CandidateDraft, revision: number): CandidatePatch {
  const body: UpdateCandidateInput = { revision };
  const errors: Partial<Record<DraftKey | 'form', string>> = {};
  if (draft.reviewStatus !== opened.reviewStatus) body.reviewStatus = draft.reviewStatus;
  if (draft.notes !== opened.notes) body.notes = draft.notes;
  for (const base of BASES) {
    const dKey = distanceKey(base);
    const eKey = evidenceKey(base);
    const distance = parseDistance(draft[dKey]);
    if (distance === undefined) errors[dKey] = DISTANCE_MESSAGE;
    else if (draft[dKey].trim() !== opened[dKey].trim() && distance !== parseDistance(opened[dKey])) body.distance = { ...body.distance, [base]: distance };
    if (draft[eKey] !== opened[eKey]) body.distanceEvidence = { ...body.distanceEvidence, [base]: draft[eKey] };
    if (distance !== null && distance !== undefined && !draft[eKey].trim()) errors[eKey] = EVIDENCE_MESSAGE;
  }
  if (DECISION_STATUSES.includes(draft.reviewStatus) && !draft.notes.trim()) errors.notes = DECISION_NOTES_MESSAGE;
  if (Object.keys(errors).length) return { errors };
  if (Object.keys(body).length === 1) return { errors: { form: NOTHING_CHANGED } };
  return { body };
}

/** Partes do formulário para o `409`, com os rótulos da tela. */
export const CANDIDATE_PARTS: readonly (readonly [DraftKey, string])[] = [
  ['reviewStatus', 'Etapa da seleção'],
  ['notes', 'Observações'],
  ['distanceOlinda', 'Distância até Olinda'],
  ['evidenceOlinda', 'Fonte da distância até Olinda'],
  ['distancePaiva', 'Distância até Paiva'],
  ['evidencePaiva', 'Fonte da distância até Paiva'],
];

/** Depois de "Recarregar": o rascunho reaplicado sobre o candidato atual, campo a campo. */
export function rebaseCandidate(opened: CandidateDraft, mine: CandidateDraft, current: TriageCandidate): Rebased<CandidateDraft> & { opened: CandidateDraft } {
  const fresh = draftFromCandidate(current);
  return { ...rebaseParts(opened, mine, fresh, CANDIDATE_PARTS), opened: fresh };
}
