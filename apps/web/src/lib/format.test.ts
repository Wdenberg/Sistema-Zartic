import { describe, expect, it } from 'vitest';
import { dayRangeIso, dayStartIso, formatDateTime } from './format.ts';

describe('formatDateTime', () => {
  it('mostra no fuso da empresa, qualquer que seja o do computador', () => {
    expect(formatDateTime('2026-12-02T20:46:00.000Z')).toBe('02/12/2026, 17:46');
  });

  it.each([null, undefined, '', 'não é data'])('vazio ou inválido (%s) → —', (value) => {
    expect(formatDateTime(value)).toBe('—');
  });
});

describe('dayStartIso e dayRangeIso', () => {
  it('meia-noite do dia no fuso da empresa (Recife, UTC−3)', () => {
    expect(dayStartIso('2026-12-02')).toBe('2026-12-02T03:00:00.000Z');
  });

  it('respeita o horário de verão de outro fuso (São Paulo em 2018, UTC−2)', () => {
    expect(dayStartIso('2018-12-02', 'America/Sao_Paulo')).toBe('2018-12-02T02:00:00.000Z');
  });

  it.each(['2026-02-30', '2026-13-01', '02/12/2026', ''])('data inválida (%s) → null', (value) => {
    expect(dayStartIso(value)).toBeNull();
  });

  it('período de dias inteiros: from inclusivo e to exclusivo (o dia seguinte ao "até")', () => {
    expect(dayRangeIso('2026-12-01', '2026-12-31')).toEqual({ from: '2026-12-01T03:00:00.000Z', to: '2027-01-01T03:00:00.000Z' });
  });

  it('lado vazio ou inválido fica de fora; a ordem é conferida pela API', () => {
    expect(dayRangeIso('', '2026-12-31')).toEqual({ to: '2027-01-01T03:00:00.000Z' });
    expect(dayRangeIso('2026-12-01', 'x')).toEqual({ from: '2026-12-01T03:00:00.000Z' });
    expect(dayRangeIso('', '')).toEqual({});
    expect(dayRangeIso('2026-12-31', '2026-12-01')).toEqual({ from: '2026-12-31T03:00:00.000Z', to: '2026-12-02T03:00:00.000Z' });
  });
});
