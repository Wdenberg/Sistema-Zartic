import { describe, expect, it } from 'vitest';
import { isPeriod, periodLabel, periodOf } from './period.ts';

describe('competências', () => {
  it('formato da API: 20YY-MM, mês de 01 a 12', () => {
    for (const ok of ['2020-01', '2026-12', '2099-09']) expect(isPeriod(ok), ok).toBe(true);
    for (const bad of ['2026-13', '2026-00', '1999-12', '2026-1', '2026-11-01', '', 'nov/2026']) expect(isPeriod(bad), bad).toBe(false);
  });

  it('mês corrente no fuso da empresa, não no do computador', () => {
    // 02h UTC de 01/01/2027 = 23h de 31/12/2026 em Recife.
    expect(periodOf(new Date('2027-01-01T02:00:00Z'))).toBe('2026-12');
    expect(periodOf(new Date('2027-01-01T03:00:00Z'))).toBe('2027-01');
    expect(periodOf(new Date('2027-01-01T02:00:00Z'), 'UTC')).toBe('2027-01');
  });

  it('rótulo por extenso; valor fora do formato volta como veio', () => {
    expect(periodLabel('2026-11')).toBe('novembro de 2026');
    expect(periodLabel('2027-01')).toBe('janeiro de 2027');
    expect(periodLabel('2026-13')).toBe('2026-13');
  });
});
