import { createHash } from 'node:crypto';
import { Errors } from '../../shared/errors.js';
import { BASES, DECISION_STATUSES, RecruitmentMessages, type Base, type CandidatePayload, type UpdateCandidateInput } from './recruitment.schemas.js';

/** Namespace fixo dos ids de candidato importado. Trocar muda todos os ids: nunca altere. */
const CANDIDATE_NAMESPACE = 'zartic360:recruitment:candidate:v1';

/**
 * RN-53: id do candidato importado = UUID derivado de (organização, seleção, id externo), com SHA-256 no formato
 * UUIDv8 (RFC 9562, B.2). A mesma importação gera o mesmo id, e o id externo (que pode conter e-mail) nunca vai à URL.
 */
export function importedCandidateId(organizationId: string, selectionId: string, externalId: string): string {
  const bytes = createHash('sha256').update(`${CANDIDATE_NAMESPACE}\n${organizationId}\n${selectionId}\n${externalId}`, 'utf8').digest().subarray(0, 16);
  bytes.writeUInt8((bytes.readUInt8(6) & 0x0f) | 0x80, 6); // versão 8
  bytes.writeUInt8((bytes.readUInt8(8) & 0x3f) | 0x80, 8); // variante RFC 9562
  const hex = bytes.toString('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Campos da revisão humana do candidato. */
export type CandidateReview = Pick<CandidatePayload, 'reviewStatus' | 'notes' | 'distance' | 'distanceEvidence'>;

/**
 * Aplica o `PATCH` à revisão atual e confere as regras sobre o resultado (RN-52):
 * - "Não avançar" e "Contratado" exigem justificativa em `notes`;
 * - distância informada exige a fonte/rota e a data (`distanceEvidence`) da mesma base.
 * Falha → 400 com o campo em `details.fields`.
 */
export function applyCandidateReview(current: CandidateReview, patch: UpdateCandidateInput): CandidateReview {
  const next: CandidateReview = {
    reviewStatus: patch.reviewStatus ?? current.reviewStatus,
    notes: patch.notes ?? current.notes,
    distance: { ...current.distance },
    distanceEvidence: { ...current.distanceEvidence },
  };
  for (const base of BASES) {
    const distance = patch.distance?.[base];
    if (distance !== undefined) next.distance[base] = distance;
    const evidence = patch.distanceEvidence?.[base];
    if (evidence !== undefined) next.distanceEvidence[base] = evidence;
  }

  const fields: { field: string; message: string }[] = [];
  if (DECISION_STATUSES.includes(next.reviewStatus) && !next.notes) fields.push({ field: 'body.notes', message: RecruitmentMessages.decisionNotes });
  for (const base of BASES) {
    if (next.distance[base] !== null && !next.distanceEvidence[base]) {
      fields.push({ field: `body.distanceEvidence.${base}`, message: RecruitmentMessages.distanceEvidence });
    }
  }
  const first = fields[0];
  if (first) throw Errors.validation(first.message, { fields });
  return next;
}

/** O que mudou entre duas revisões (para não gravar nem auditar alteração vazia). */
export function changedReviewFields(before: CandidateReview, after: CandidateReview) {
  const distanceChanged = BASES.some((b: Base) => before.distance[b] !== after.distance[b]);
  const evidenceChanged = BASES.some((b: Base) => before.distanceEvidence[b] !== after.distanceEvidence[b]);
  return {
    statusChanged: before.reviewStatus !== after.reviewStatus,
    notesChanged: before.notes !== after.notes,
    distanceChanged,
    distanceEvidenceChanged: evidenceChanged,
    any: before.reviewStatus !== after.reviewStatus || before.notes !== after.notes || distanceChanged || evidenceChanged,
  };
}
