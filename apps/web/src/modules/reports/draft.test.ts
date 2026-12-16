import { describe, expect, it } from 'vitest';
import { DATE_MESSAGE, MAX_ITEMS, fillFromSuggestion, initialDraft, rebaseParts, reloadedMessage, reviewInput, suggestedDraft } from './draft.ts';
import { CORRECTIVE_ID, PREVENTIVE_ID, fakeReport } from './test-report.ts';

const report = fakeReport();
const operationOf = (id: string) => {
  const operation = report.operations.find((o) => o.id === id);
  if (!operation) throw new Error(id);
  return operation;
};

describe('rascunho da ficha conferida', () => {
  it('sem revisão gravada: a sugerida da análise, com as horas de Recife e sem o plano de ação sugerido (RN-37, RN-39)', () => {
    const draft = initialDraft(operationOf(PREVENTIVE_ID), report.analysis);
    expect(draft).toMatchObject({
      reviewedBy: '',
      type: 'preventive',
      priority: 'unknown',
      demandAt: '2026-11-05T09:00',
      firstServiceAt: '2026-11-05T10:00',
      startedAt: '',
      endedAt: '',
      timingVerified: false,
      occurrences: [
        {
          system: 'Câmeras / CFTV',
          location: 'Guarita',
          equipment: 'Gravador 1',
          problem: 'Imagem da câmera 3 falhando',
          diagnosis: 'Conector oxidado',
          service: 'Conector refeito',
          tests: 'Imagem conferida',
          result: 'normalized',
        },
      ],
      checklist: [],
      materials: [],
      evidence: [],
    });
    expect(draft.action).toEqual({ description: '', reason: '', owner: '', dueAt: '', status: 'open', priority: 'normal' });
  });

  it('sem ocorrência na análise: uma, com o sistema sugerido (ou "a classificar") e a demanda como problema', () => {
    const analysis = { ...report.analysis, occurrences: [] };
    expect(suggestedDraft(operationOf(PREVENTIVE_ID), analysis).occurrences).toEqual([
      { system: 'Câmeras / CFTV', location: '', equipment: '', problem: 'Preventiva mensal de CFTV', diagnosis: '', service: '', tests: '', result: 'unknown' },
    ]);
    const unknownSystem = { ...analysis, tasks: analysis.tasks.map((task) => ({ ...task, systems: ['Sistema fora da lista'] })) };
    expect(suggestedDraft(operationOf(PREVENTIVE_ID), unknownSystem).occurrences[0]?.system).toBe('Outros / a classificar');
  });

  it('no máximo 20 ocorrências sugeridas', () => {
    const many = Array.from({ length: MAX_ITEMS + 5 }, () => ({ ...report.analysis.occurrences[0]! }));
    expect(suggestedDraft(operationOf(PREVENTIVE_ID), { ...report.analysis, occurrences: many }).occurrences).toHaveLength(MAX_ITEMS);
  });

  it('com revisão gravada: ela, com as horas de Recife', () => {
    const draft = initialDraft(operationOf(CORRECTIVE_ID), report.analysis);
    expect(draft).toMatchObject({
      reviewedBy: 'Analista Fictícia',
      type: 'corrective',
      demandAt: '2026-11-20T09:00',
      endedAt: '2026-11-20T13:30',
      timingVerified: true,
      action: { description: 'Trocar o motor do portão', dueAt: '2026-12-10T12:00', priority: 'high' },
    });
  });

  it('preencher com as sugestões: só o que está vazio (RN-34); ocorrência nova entra no fim; conta os campos', () => {
    const suggestion = suggestedDraft(operationOf(PREVENTIVE_ID), report.analysis);
    const draft = structuredClone(suggestion);
    draft.type = 'unknown';
    draft.demandAt = '';
    draft.firstServiceAt = '2026-11-05T11:00';
    draft.occurrences[0]!.problem = 'Escrito pela pessoa';
    draft.occurrences[0]!.location = '  ';
    const extra = { system: 'Alarme' as const, location: 'Hall', equipment: '', problem: 'Sirene muda', diagnosis: '', service: '', tests: '', result: 'pending' as const };

    const { draft: filled, filled: count } = fillFromSuggestion(draft, { ...suggestion, occurrences: [...suggestion.occurrences, extra] });

    expect(filled.type).toBe('preventive');
    expect(filled.demandAt).toBe('2026-11-05T09:00');
    expect(filled.firstServiceAt).toBe('2026-11-05T11:00');
    expect(filled.occurrences[0]).toMatchObject({ problem: 'Escrito pela pessoa', location: 'Guarita' });
    expect(filled.occurrences[1]).toEqual(extra);
    // tipo + demanda + local da primeira + (local, problema e resultado da nova)
    expect(count).toBe(6);
    // O rascunho de entrada não muda.
    expect(draft.occurrences).toHaveLength(1);
    expect(draft.occurrences[0]?.location).toBe('  ');
  });

  it('nada a preencher: zero', () => {
    const suggestion = suggestedDraft(operationOf(PREVENTIVE_ID), report.analysis);
    expect(fillFromSuggestion(structuredClone(suggestion), suggestion).filled).toBe(0);
  });
});

describe('corpo da revisão', () => {
  it('horas de Recife → ISO-8601 UTC; vazio → null', () => {
    const draft = initialDraft(operationOf(CORRECTIVE_ID), report.analysis);
    draft.startedAt = '';
    const result = reviewInput(draft);
    expect(result.errors).toBeNull();
    expect(result.review).toMatchObject({
      demandAt: '2026-11-20T12:00:00.000Z',
      firstServiceAt: '2026-11-20T14:00:00.000Z',
      startedAt: null,
      endedAt: '2026-11-20T16:30:00.000Z',
      action: { dueAt: '2026-12-10T15:00:00.000Z' },
    });
  });

  it('data que não existe não vai para a API: erro no campo, com a chave do 400 da API', () => {
    const draft = initialDraft(operationOf(CORRECTIVE_ID), report.analysis);
    draft.demandAt = '2026-02-30T10:00';
    draft.action.dueAt = '2026-12-10T25:00';
    expect(reviewInput(draft)).toEqual({ review: null, errors: { 'review.demandAt': DATE_MESSAGE, 'review.action.dueAt': DATE_MESSAGE } });
  });
});

describe('409: reaplicar o rascunho sobre a versão atual', () => {
  type Form = { a: number; list: number[]; text: string; nested: { p: number; q: number } };
  const parts = [
    ['a', 'Campo A'],
    ['list', 'Lista'],
    ['text', 'Texto'],
    ['nested', 'Grupo'],
  ] as const;

  it('o que a pessoa não mexeu vira o atual; o que ela mexeu fica; mudança nas duas sessões é avisada', () => {
    const opened: Form = { a: 1, list: [1], text: 'x', nested: { p: 1, q: 2 } };
    const mine: Form = { a: 2, list: [1], text: 'minha', nested: { p: 1, q: 2 } };
    const current: Form = { a: 1, list: [1, 2], text: 'deles', nested: { q: 2, p: 1 } };

    const result = rebaseParts(opened, mine, current, parts);

    expect(result.draft).toEqual({ a: 2, list: [1, 2], text: 'minha', nested: { p: 1, q: 2 } });
    // A ordem das chaves não conta como mudança.
    expect(result.changedElsewhere).toEqual(['Lista', 'Texto']);
    expect(result.keptMine).toEqual(['Texto']);
  });

  it('as duas sessões com o mesmo valor: não é conflito', () => {
    const opened: Form = { a: 1, list: [], text: 'x', nested: { p: 1, q: 1 } };
    const same: Form = { ...opened, text: 'igual' };
    expect(rebaseParts(opened, same, same, parts)).toMatchObject({ changedElsewhere: ['Texto'], keptMine: [] });
  });

  it('o aviso depois de "Recarregar"', () => {
    expect(reloadedMessage({ changedElsewhere: [], keptMine: [] })).toBe(
      'Versão atual carregada. Nada do que o formulário mostra mudou na outra sessão. Revise e salve de novo.',
    );
    expect(reloadedMessage({ changedElsewhere: ['Lista', 'Texto'], keptMine: ['Texto'] })).toBe(
      'Versão atual carregada. Mudou na outra sessão: Lista e Texto. O que você não alterou mostra a versão atual. ' +
        'Texto: mudou nas duas sessões; ficou o que você escreveu. Revise e salve de novo.',
    );
  });
});
