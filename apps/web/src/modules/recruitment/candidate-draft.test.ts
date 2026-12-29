import { describe, expect, it } from 'vitest';
import {
  candidatePatch,
  DECISION_NOTES_MESSAGE,
  DISTANCE_MESSAGE,
  draftFromCandidate,
  draftKeyOf,
  EVIDENCE_MESSAGE,
  NOTHING_CHANGED,
  rebaseCandidate,
} from './candidate-draft.ts';
import { distanceLabel, educationLabel, interviewPoints, questionnaireHref, stabilityLabel } from './labels.ts';
import { fakeCandidate } from './test-recruitment.ts';

const opened = draftFromCandidate(fakeCandidate({ distance: { Olinda: 4.5, Paiva: null }, distanceEvidence: { Olinda: 'Rota fictícia, 01/12', Paiva: '' } }));

describe('candidatePatch (RN-51, RN-52)', () => {
  it('manda só o que mudou, com a revision; vírgula decimal vira número', () => {
    expect(candidatePatch(opened, { ...opened, distancePaiva: '12,5', evidencePaiva: 'Rota B, 02/12' }, 3)).toEqual({
      body: { revision: 3, distance: { Paiva: 12.5 }, distanceEvidence: { Paiva: 'Rota B, 02/12' } },
    });
    expect(candidatePatch(opened, { ...opened, reviewStatus: 'Entrevistar' }, 3)).toEqual({ body: { revision: 3, reviewStatus: 'Entrevistar' } });
  });

  it('apagar a distância manda null; "4,50" igual a 4.5 não conta como mudança', () => {
    expect(candidatePatch(opened, { ...opened, distanceOlinda: '' }, 1).body).toEqual({ revision: 1, distance: { Olinda: null } });
    expect(candidatePatch(opened, { ...opened, distanceOlinda: '4,50' }, 1).errors).toEqual({ form: NOTHING_CHANGED });
  });

  it('recusa distância inválida, distância sem evidência e decisão sem justificativa', () => {
    expect(candidatePatch(opened, { ...opened, distancePaiva: 'perto' }, 1).errors).toEqual({ distancePaiva: DISTANCE_MESSAGE });
    expect(candidatePatch(opened, { ...opened, distancePaiva: '-1' }, 1).errors).toEqual({ distancePaiva: DISTANCE_MESSAGE });
    expect(candidatePatch(opened, { ...opened, distancePaiva: '8' }, 1).errors).toEqual({ evidencePaiva: EVIDENCE_MESSAGE });
    expect(candidatePatch(opened, { ...opened, reviewStatus: 'Não avançar', notes: '  ' }, 1).errors).toEqual({ notes: DECISION_NOTES_MESSAGE });
    expect(candidatePatch(opened, { ...opened, reviewStatus: 'Contratado', notes: 'Aprovada na entrevista.' }, 1).body).toEqual({
      revision: 1,
      reviewStatus: 'Contratado',
      notes: 'Aprovada na entrevista.',
    });
  });

  it('sem alteração: avisa em vez de enviar', () => {
    expect(candidatePatch(opened, opened, 1).errors).toEqual({ form: NOTHING_CHANGED });
  });

  it('erros de campo da API vão para o campo do formulário', () => {
    expect(draftKeyOf('distance.Olinda')).toBe('distanceOlinda');
    expect(draftKeyOf('distanceEvidence.Paiva')).toBe('evidencePaiva');
    expect(draftKeyOf('notes')).toBe('notes');
    expect(draftKeyOf('distance.Recife')).toBe('form');
    expect(draftKeyOf('revision')).toBe('form');
  });

  it('depois do 409, reaplica o que a pessoa mudou sobre o candidato atual', () => {
    const mine = { ...opened, notes: 'Minha observação.' };
    const current = fakeCandidate({ reviewStatus: 'Entrevistar', distance: { Olinda: 4.5, Paiva: null }, distanceEvidence: { Olinda: 'Rota fictícia, 01/12', Paiva: '' }, revision: 2 });
    const result = rebaseCandidate(opened, mine, current);
    expect(result.draft.notes).toBe('Minha observação.');
    expect(result.draft.reviewStatus).toBe('Entrevistar');
    expect(result.opened.reviewStatus).toBe('Entrevistar');
  });
});

describe('rótulos da triagem', () => {
  it('vínculo, formação e distância, como na versão anterior', () => {
    expect([stabilityLabel(1), stabilityLabel(0), stabilityLabel(null)]).toEqual(['24+ meses declarados', 'Sem vínculo de 24 meses', 'Períodos a confirmar']);
    expect([educationLabel(2), educationLabel(1), educationLabel(0), educationLabel(null)]).toEqual([
      'Superior concluído',
      'Superior cursando',
      'Sem superior ativo informado',
      'Formação a confirmar',
    ]);
    expect(distanceLabel({ distance: { Olinda: 4.5, Paiva: null } }, 'Olinda')).toBe('4,5 km · Olinda');
    expect(distanceLabel({ distance: { Olinda: 4.5, Paiva: null } }, 'Paiva')).toBe('Distância pendente');
  });

  it('pontos de entrevista pedem o que falta confirmar', () => {
    const points = interviewPoints({ stability: null, education: null }, 'Paiva');
    expect(points[0]).toContain('trajeto até Paiva');
    expect(points).toContain('Solicitar mês/ano de entrada e saída de cada empresa.');
    expect(points).toContain('Confirmar nível e situação da formação.');
  });

  it('link do questionário: só as páginas internas /questionarios/', () => {
    expect(questionnaireHref('/questionarios/index.html?vaga=manutencao')).toBe('/questionarios/index.html?vaga=manutencao');
    expect(questionnaireHref('/questionarios/financeiro.html')).toBe('/questionarios/financeiro.html');
    for (const bad of ['https://exemplo.invalid/questionarios/index.html', 'javascript:alert(1)', '/questionarios/../api/x.html', '//exemplo.invalid/q.html'])
      expect(questionnaireHref(bad)).toBeNull();
  });
});
