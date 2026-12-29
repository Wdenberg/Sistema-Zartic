import { describe, expect, it } from 'vitest';
import * as apiLabels from '../../../../api/src/modules/recruitment/recruitment.labels.ts';
import { educationLabel, questionnaireHref, stabilityLabel } from './labels.ts';

describe('rótulos da triagem', () => {
  // A API não expõe os rótulos: o CSV dela (`recruitment.labels.ts`) e a tela têm cada um a sua cópia. Este teste falha
  // se uma mudar sem a outra.
  it('vínculo e formação iguais aos do CSV da API, em todos os valores', () => {
    for (const stability of [1, 0, null] as const) expect(stabilityLabel(stability)).toBe(apiLabels.stabilityLabel(stability));
    for (const education of [2, 1, 0, null] as const) expect(educationLabel(education)).toBe(apiLabels.educationLabel(education));
  });

  it('link de questionário: só as páginas estáticas de /questionarios/', () => {
    expect(questionnaireHref('/questionarios/v7.html?vaga=tecnico')).toBe('/questionarios/v7.html?vaga=tecnico');
    expect(questionnaireHref('https://exemplo.invalid/questionarios/v7.html')).toBeNull();
    expect(questionnaireHref('/questionarios/../admin.html')).toBeNull();
    expect(questionnaireHref('javascript:alert(1)')).toBeNull();
  });
});
