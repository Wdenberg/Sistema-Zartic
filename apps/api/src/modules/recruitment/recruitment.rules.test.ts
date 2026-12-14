import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError } from '../../shared/errors.js';
import { applyCandidateReview, changedReviewFields, importedCandidateId, type CandidateReview } from './recruitment.rules.js';
import { RecruitmentMessages } from './recruitment.schemas.js';

const ORG_A = '00000000-0000-4000-8000-00000000000a';
const ORG_B = '00000000-0000-4000-8000-00000000000b';

const base: CandidateReview = {
  reviewStatus: 'A revisar',
  notes: '',
  distance: { Olinda: null, Paiva: null },
  distanceEvidence: { Olinda: '', Paiva: '' },
};

function rejection(fn: () => unknown): AppError {
  try {
    fn();
  } catch (error) {
    expect(error).toBeInstanceOf(AppError);
    return error as AppError;
  }
  throw new Error('esperava rejeição');
}

describe('importedCandidateId (RN-53)', () => {
  it('UUID determinístico por organização, seleção e id externo', () => {
    const id = importedCandidateId(ORG_A, 'selecao-2026-11', 'cand-1@mail');
    expect(z.uuid().safeParse(id).success).toBe(true);
    expect(id[14]).toBe('8');
    expect(importedCandidateId(ORG_A, 'selecao-2026-11', 'cand-1@mail')).toBe(id);
    expect(importedCandidateId(ORG_A, 'selecao-2026-12', 'cand-1@mail')).not.toBe(id);
    expect(importedCandidateId(ORG_A, 'selecao-2026-11', 'cand-2@mail')).not.toBe(id);
    expect(importedCandidateId(ORG_B, 'selecao-2026-11', 'cand-1@mail')).not.toBe(id);
    // O id externo (que pode ser um e-mail) não aparece no id público.
    expect(id).not.toContain('cand');
  });
});

describe('applyCandidateReview (RN-52)', () => {
  it('campo ausente fica como está; distância e evidência por base', () => {
    const current: CandidateReview = { ...base, notes: 'Anotação anterior', distance: { Olinda: 4.2, Paiva: null }, distanceEvidence: { Olinda: 'Rota em 01/12', Paiva: '' } };
    const next = applyCandidateReview(current, { revision: 1, reviewStatus: 'Entrevistar' });
    expect(next).toEqual({ ...current, reviewStatus: 'Entrevistar' });

    const withPaiva = applyCandidateReview(current, { revision: 1, distance: { Paiva: 12 }, distanceEvidence: { Paiva: 'Rota em 02/12' } });
    expect(withPaiva.distance).toEqual({ Olinda: 4.2, Paiva: 12 });
    expect(withPaiva.distanceEvidence).toEqual({ Olinda: 'Rota em 01/12', Paiva: 'Rota em 02/12' });

    // `null` remove a distância (e aí a evidência deixa de ser exigida).
    expect(applyCandidateReview(current, { revision: 1, distance: { Olinda: null }, distanceEvidence: { Olinda: '' } }).distance.Olinda).toBeNull();
  });

  it('"Não avançar" e "Contratado" exigem justificativa, inclusive a já gravada', () => {
    for (const reviewStatus of ['Não avançar', 'Contratado'] as const) {
      const error = rejection(() => applyCandidateReview(base, { revision: 1, reviewStatus }));
      expect(error.message).toBe(RecruitmentMessages.decisionNotes);
      expect(error.details).toEqual({ fields: [{ field: 'body.notes', message: RecruitmentMessages.decisionNotes }] });
    }
    expect(applyCandidateReview({ ...base, notes: 'Perfil aderente.' }, { revision: 1, reviewStatus: 'Contratado' }).reviewStatus).toBe('Contratado');
    // Apagar a justificativa de uma decisão também é recusado.
    expect(rejection(() => applyCandidateReview({ ...base, reviewStatus: 'Contratado', notes: 'ok' }, { revision: 1, notes: '' })).message).toBe(
      RecruitmentMessages.decisionNotes,
    );
  });

  it('distância informada exige a fonte/rota e a data da mesma base', () => {
    const error = rejection(() => applyCandidateReview(base, { revision: 1, distance: { Olinda: 3, Paiva: 0 } }));
    expect(error.message).toBe(RecruitmentMessages.distanceEvidence);
    expect(error.details).toEqual({
      fields: [
        { field: 'body.distanceEvidence.Olinda', message: RecruitmentMessages.distanceEvidence },
        { field: 'body.distanceEvidence.Paiva', message: RecruitmentMessages.distanceEvidence },
      ],
    });
  });

  it('changedReviewFields aponta só o que mudou', () => {
    const next = { ...base, notes: 'nova', distance: { Olinda: 1, Paiva: null } };
    expect(changedReviewFields(base, next)).toEqual({ statusChanged: false, notesChanged: true, distanceChanged: true, distanceEvidenceChanged: false, any: true });
    expect(changedReviewFields(base, structuredClone(base)).any).toBe(false);
  });
});
