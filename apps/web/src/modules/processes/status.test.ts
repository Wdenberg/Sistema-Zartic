import { describe, expect, it } from 'vitest';
import { assigneeLabel, completedLate, eligibleIds, processSituation, punctuality, runOverview, stepSituation } from './status.ts';
import { ANA, ASSIGNEES, fakeProcess, fakeStep, SUMMARY, SUSPENDED } from './test-process.ts';

const NOW = Date.parse('2026-12-02T12:00:00.000Z');
const eligible = eligibleIds(ASSIGNEES);
const later = (hours: number) => new Date(NOW + hours * 3_600_000).toISOString();

describe('situação da etapa (regras da versão Sites)', () => {
  it('concluída, atrasada, atenção e em dia', () => {
    const assigned = { assignee: ANA, assigneeName: 'Ana Fictícia' };
    expect(stepSituation(fakeStep({ status: 'Concluída', due: later(-5) }), eligible, NOW)).toEqual({ tone: 'green', label: 'Concluída' });
    expect(stepSituation(fakeStep({ ...assigned, due: later(-1) }), eligible, NOW)).toEqual({ tone: 'red', label: 'Atrasada' });
    expect(stepSituation(fakeStep({ ...assigned, status: 'Bloqueada', due: later(48) }), eligible, NOW).label).toBe('Bloqueada');
    expect(stepSituation(fakeStep({ due: later(48) }), eligible, NOW).label).toBe('Sem responsável');
    expect(stepSituation(fakeStep(assigned), eligible, NOW).label).toBe('Sem prazo');
    expect(stepSituation(fakeStep({ ...assigned, status: 'Em validação', due: later(48) }), eligible, NOW).label).toBe('Em validação');
    expect(stepSituation(fakeStep({ ...assigned, due: later(5) }), eligible, NOW)).toEqual({ tone: 'yellow', label: 'Prazo próximo' });
    expect(stepSituation(fakeStep({ ...assigned, due: later(48) }), eligible, NOW)).toEqual({ tone: 'green', label: 'Em dia' });
  });

  it('RN-48: responsável que saiu da lista conta como sem responsável; sem a lista, vale o gravado', () => {
    const step = fakeStep({ assignee: SUSPENDED, assigneeName: 'Carla Suspensa', due: later(48) });
    expect(stepSituation(step, eligible, NOW).label).toBe('Sem responsável');
    expect(stepSituation(step, null, NOW).label).toBe('Em dia');
  });

  it('nome do responsável: o atual, o gravado ou "Usuário removido"; sem responsável, "A definir"', () => {
    expect(assigneeLabel(ANA, 'Nome antigo', ASSIGNEES)).toBe('Ana Fictícia');
    expect(assigneeLabel(SUSPENDED, 'Carla Suspensa', ASSIGNEES)).toBe('Carla Suspensa');
    expect(assigneeLabel(SUSPENDED, null, ASSIGNEES)).toBe('Usuário removido');
    expect(assigneeLabel(null, null, ASSIGNEES)).toBe('A definir');
  });

  it('concluída depois do prazo original (RN-43)', () => {
    expect(completedLate(fakeStep({ status: 'Concluída', originalDue: later(-2), completedAt: later(-1) }))).toBe(true);
    expect(completedLate(fakeStep({ status: 'Concluída', originalDue: later(2), completedAt: later(-1) }))).toBe(false);
    expect(completedLate(fakeStep({ status: 'Em andamento', originalDue: later(-2), completedAt: later(-1) }))).toBe(false);
  });
});

describe('situação do processo e linha da lista', () => {
  it('concluído, atrasado, atenção e em dia', () => {
    const ok = fakeStep({ assignee: ANA, due: later(48) });
    expect(processSituation([fakeStep({ status: 'Concluída' })], eligible, NOW)).toEqual({ tone: 'green', label: 'Concluído' });
    expect(processSituation([ok, fakeStep({ assignee: ANA, due: later(-1) })], eligible, NOW).label).toBe('Atrasado');
    expect(processSituation([ok, fakeStep()], eligible, NOW).label).toBe('Atenção');
    expect(processSituation([ok, fakeStep({ status: 'Concluída' })], eligible, NOW).label).toBe('Em dia');
  });

  it('responsáveis das etapas abertas, próximo prazo e progresso', () => {
    const run = fakeProcess({
      steps: [
        fakeStep({ id: 'P14-1', status: 'Concluída', assignee: SUSPENDED, assigneeName: 'Carla Suspensa' }),
        fakeStep({ id: 'P14-2', assignee: ANA, due: later(48) }),
        fakeStep({ id: 'P14-3', due: later(24) }),
      ],
    });
    expect(runOverview(run, ASSIGNEES)).toEqual({ done: 1, total: 3, nextDue: later(24), owners: ['Ana Fictícia', 'A definir'] });
  });

  it('pontualidade do resumo', () => {
    expect(punctuality(SUMMARY)).toBe('75%');
    expect(punctuality({ ...SUMMARY, steps: { ...SUMMARY.steps, completedWithOriginalDue: 0, completedOnTime: 0 } })).toBe('—');
  });
});
