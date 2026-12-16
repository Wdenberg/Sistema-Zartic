import { describe, expect, it } from 'vitest';
import { PeriodMessages, isReportDay, lastAllowedDay, monthRange, periodProblem, selectionOf, wholeMonth } from './period.ts';

/** O período da tela segue as regras da API (`docs/spec/relatorios.md`, "Período"): o que ela recusaria não vira consulta. */

describe('período do relatório', () => {
  it('dia que existe no calendário, de 2000 em diante', () => {
    expect(isReportDay('2028-02-29')).toBe(true);
    for (const value of ['2026-02-29', '2026-13-01', '1999-12-31', '2026-1-01', '']) expect(isReportDay(value), value).toBe(false);
  });

  it('mês → do primeiro ao último dia, com fevereiro bissexto', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
  });

  it('no máximo 12 meses: o último dia permitido é a mesma data um ano depois, menos um dia', () => {
    expect(lastAllowedDay('2026-01-01')).toBe('2026-12-31');
    expect(lastAllowedDay('2026-03-15')).toBe('2027-03-14');
  });

  it('o problema do intervalo, com a mensagem da API', () => {
    expect(periodProblem({ from: '2026-01-01', to: '2026-12-31' })).toBeNull();
    expect(periodProblem({ from: '2026-11-10', to: '2026-11-10' })).toBeNull();
    expect(periodProblem({ from: '2026-11-10', to: '2026-11-09' })).toBe(PeriodMessages.order);
    expect(periodProblem({ from: '2026-01-01', to: '2027-01-01' })).toBe(PeriodMessages.length);
    expect(periodProblem({ from: '2026-11-01', to: '' })).toBe(PeriodMessages.invalid);
    expect(periodProblem({ from: '2026-02-30', to: '2026-03-01' })).toBe(PeriodMessages.invalid);
  });

  it('intervalo que é um mês inteiro', () => {
    expect(wholeMonth({ from: '2026-11-01', to: '2026-11-30' })).toBe('2026-11');
    expect(wholeMonth({ from: '2026-11-01', to: '2026-11-29' })).toBeNull();
    expect(wholeMonth({ from: '2026-11-02', to: '2026-11-30' })).toBeNull();
  });
});

describe('período na URL', () => {
  // 02h UTC de 1º de dezembro ainda é 30 de novembro em Recife.
  const now = new Date('2026-12-01T02:00:00Z');

  it('sem nada: o mês corrente no fuso da empresa', () => {
    expect(selectionOf(new URLSearchParams(), now)).toEqual({ mode: 'month', period: { from: '2026-11-01', to: '2026-11-30' } });
  });

  it('?month=AAAA-MM; mês inválido vale o corrente', () => {
    expect(selectionOf(new URLSearchParams('month=2026-02'), now)).toEqual({ mode: 'month', period: { from: '2026-02-01', to: '2026-02-28' } });
    expect(selectionOf(new URLSearchParams('month=2026-13'), now).period).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });

  it('?from&to: intervalo, mesmo incompleto (a tela mostra a mensagem e não consulta)', () => {
    expect(selectionOf(new URLSearchParams('from=2026-10-15&to=2026-11-14&month=2026-02'), now)).toEqual({
      mode: 'range',
      period: { from: '2026-10-15', to: '2026-11-14' },
    });
    const partial = selectionOf(new URLSearchParams('from=2026-10-15'), now);
    expect(partial).toEqual({ mode: 'range', period: { from: '2026-10-15', to: '' } });
    expect(periodProblem(partial.period)).toBe(PeriodMessages.invalid);
  });
});
