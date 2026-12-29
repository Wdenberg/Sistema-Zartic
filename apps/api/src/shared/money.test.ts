import { describe, expect, it } from 'vitest';
import { centsSchema, centsToDecimal, decimalToCents, MAX_CENTS } from './money.js';

describe('centavos ↔ numeric(12,2) (RN-105)', () => {
  const pairs: [number, string][] = [
    [0, '0.00'],
    [1, '0.01'],
    [10, '0.10'],
    [99, '0.99'],
    [100, '1.00'],
    [1999, '19.99'],
    // 1.15 * 100 = 114.99999999999999 em ponto flutuante.
    [115, '1.15'],
    [100_000_000, '1000000.00'],
    [MAX_CENTS, '9999999999.99'],
  ];

  it('converte nos dois sentidos, sem perda', () => {
    for (const [cents, decimal] of pairs) {
      expect(centsToDecimal(cents)).toBe(decimal);
      expect(decimalToCents(decimal)).toBe(cents);
    }
  });

  it('aceita o decimal sem casas ou com uma casa', () => {
    expect(decimalToCents('12')).toBe(1200);
    expect(decimalToCents('12.5')).toBe(1250);
  });

  it('não arredonda: mais de 2 casas ou fração de centavo é erro', () => {
    for (const bad of ['1.999', '0.001', '1.000']) expect(() => decimalToCents(bad), bad).toThrow(RangeError);
    for (const bad of [0.5, 19.99, 1e-7]) expect(() => centsToDecimal(bad), String(bad)).toThrow(RangeError);
  });

  it('recusa negativo, texto fora do formato e valor acima do que cabe na coluna', () => {
    for (const bad of ['', '-1.00', '1,50', '1.', '.5', '1e3', ' 1.00', 'NaN', '10000000000.00']) expect(() => decimalToCents(bad), bad).toThrow(RangeError);
    for (const bad of [-1, Number.NaN, Number.POSITIVE_INFINITY, MAX_CENTS + 1]) expect(() => centsToDecimal(bad), String(bad)).toThrow(RangeError);
  });

  it('o schema da API só aceita inteiro de 0 ao limite', () => {
    for (const ok of [0, 1, MAX_CENTS]) expect(centsSchema.safeParse(ok).success, String(ok)).toBe(true);
    for (const bad of [-1, 0.5, 19.99, MAX_CENTS + 1, '100', null]) expect(centsSchema.safeParse(bad).success, String(bad)).toBe(false);
  });
});
