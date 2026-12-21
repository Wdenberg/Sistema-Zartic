import { describe, expect, it } from 'vitest';
import { draftFromStep, DUE_MESSAGE, HOURS_MESSAGE, NOTHING_CHANGED, REASON_MESSAGE, rebaseStep, reasonsRequired, stepPatch } from './step-draft.ts';
import { ANA, fakeStep, SUSPENDED } from './test-process.ts';

describe('formulário da etapa', () => {
  it('abre com a etapa gravada, prazo no fuso da empresa e justificativa vazia', () => {
    const step = fakeStep({ assignee: ANA, due: '2026-12-10T21:00:00.000Z', hours: 1.5, notes: 'Anotado', reason: 'Motivo antigo' });
    expect(draftFromStep(step)).toEqual({ assignee: ANA, status: 'Não iniciada', due: '2026-12-10T18:00', hours: '1.5', notes: 'Anotado', reason: '' });
  });

  it('PATCH só com o que mudou; o responsável suspenso que ninguém mexeu não vai', () => {
    const step = fakeStep({ assignee: SUSPENDED, assigneeName: 'Carla Suspensa', hours: 2 });
    const opened = draftFromStep(step);
    expect(stepPatch(step, opened, { ...opened, notes: 'Cotação enviada', hours: '2,0' }, 4)).toEqual({ body: { revision: 4, notes: 'Cotação enviada' } });
    expect(stepPatch(step, opened, { ...opened, assignee: '', status: 'Em andamento', due: '2026-12-10T18:00', hours: '3,5' }, 4)).toEqual({
      body: { revision: 4, assignee: null, status: 'Em andamento', due: '2026-12-10T21:00:00.000Z', hours: 3.5 },
    });
  });

  it('data e horas inválidas e nada mudado viram erro antes do envio', () => {
    const step = fakeStep();
    const opened = draftFromStep(step);
    expect(stepPatch(step, opened, { ...opened, due: '2026-02-30T10:00', hours: '-1' }, 1)).toEqual({ errors: { due: DUE_MESSAGE, hours: HOURS_MESSAGE } });
    expect(stepPatch(step, opened, { ...opened, hours: '100001' }, 1)).toEqual({ errors: { hours: HOURS_MESSAGE } });
    expect(stepPatch(step, opened, opened, 1)).toEqual({ errors: { form: NOTHING_CHANGED } });
  });

  it('justificativa: bloquear, mudar ou tirar um prazo definido e reabrir (RN-42 a RN-44)', () => {
    const blocked = fakeStep({ status: 'Bloqueada', due: '2026-12-10T21:00:00.000Z' });
    const open = draftFromStep(fakeStep());
    expect(reasonsRequired(fakeStep(), open, { ...open, status: 'Bloqueada' })).toEqual(['bloqueio']);
    expect(reasonsRequired(fakeStep(), open, { ...open, due: '2026-12-10T18:00' })).toEqual([]); // primeiro prazo não pede
    const withDue = draftFromStep(blocked);
    expect(reasonsRequired(blocked, withDue, { ...withDue, notes: 'x' })).toEqual([]); // já bloqueada não pede de novo
    expect(reasonsRequired(blocked, withDue, { ...withDue, due: '' })).toEqual(['alteração de prazo']);
    const done = fakeStep({ status: 'Concluída' });
    expect(reasonsRequired(done, draftFromStep(done), { ...draftFromStep(done), status: 'Em andamento' })).toEqual(['reabertura']);

    expect(stepPatch(fakeStep(), open, { ...open, status: 'Bloqueada' }, 1)).toEqual({ errors: { reason: REASON_MESSAGE } });
    expect(stepPatch(fakeStep(), open, { ...open, status: 'Bloqueada', reason: '  Aguardando fornecedor ' }, 1)).toEqual({
      body: { revision: 1, status: 'Bloqueada', reason: 'Aguardando fornecedor' },
    });
  });

  it('409: reaplica o que a pessoa mudou sobre a etapa atual e mantém a justificativa digitada', () => {
    const opened = draftFromStep(fakeStep({ notes: 'antes' }));
    const mine = { ...opened, notes: 'minha nota', reason: 'Meu motivo' };
    const current = fakeStep({ notes: 'antes', assignee: ANA, assigneeName: 'Ana Fictícia' });
    const result = rebaseStep(opened, mine, current);
    expect(result.draft).toEqual({ ...draftFromStep(current), notes: 'minha nota', reason: 'Meu motivo' });
    expect(result.changedElsewhere).toEqual(['Responsável']);
    expect(result.keptMine).toEqual([]);
    expect(result.opened).toEqual(draftFromStep(current));
  });
});
