import { expect, it } from 'vitest';
import { applyMarkup, formatMarkup, parseMarkup } from './markup.ts';

it('lê vírgula ou ponto, até três casas, de 1 a 99,999', () => {
  expect(['1', '1,6', '1.6', ' 1,600 ', '1,673', '99,999'].map(parseMarkup)).toEqual([1000, 1600, 1600, 1600, 1673, 99_999]);
  for (const text of ['', '0', '0,9', '-2', '100', '1,6734', '1,', 'x', '1,6,0']) expect(parseMarkup(text), text).toBeNull();
  expect([1000, 1600, 1673].map(formatMarkup)).toEqual(['1', '1,6', '1,673']);
});

it('custo × markup, com a metade do centavo para cima, sem perder precisão', () => {
  expect([applyMarkup(199, 1500), applyMarkup(5, 1500), applyMarkup(1, 1449), applyMarkup(999_999_999_999, 1000)]).toEqual([299, 8, 1, 999_999_999_999]);
});
