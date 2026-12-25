import { describe, expect, it } from 'vitest';
import { formatBrl, MAX_CENTS, parsePrice, toPriceInput } from './money.ts';

const text = (value: string) => value.replace(/\s/g, ' ');

describe('dinheiro em centavos', () => {
  it('exibe em pt-BR', () => {
    expect([0, 5, 123456, MAX_CENTS].map((cents) => text(formatBrl(cents)))).toEqual(['R$ 0,00', 'R$ 0,05', 'R$ 1.234,56', 'R$ 9.999.999.999,99']);
    expect(toPriceInput(123456)).toBe('1.234,56');
  });

  it.each([
    ['1.234,56', 123456],
    ['1234,56', 123456],
    ['1.234', 123400],
    ['0', 0],
    ['0,07', 7],
    ['1234,5', 123450],
    [' R$ 19,99 ', 1999],
    ['9.999.999.999,99', MAX_CENTS],
  ])('lê "%s"', (input, cents) => expect(parsePrice(input)).toBe(cents));

  it.each(['', 'abc', '10.50', '1.23,00', '1,234', '-1', '1,2,3', '1e3', '10.000.000.000,00'])('recusa "%s"', (input) => expect(parsePrice(input)).toBeNull());

  it('ida e volta sem perder centavo', () => {
    for (const cents of [1, 29, 1999, 100_10, 435_35, 1_000_000_07, MAX_CENTS]) expect(parsePrice(toPriceInput(cents))).toBe(cents);
  });
});
