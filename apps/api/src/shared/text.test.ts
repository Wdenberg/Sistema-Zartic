import { expect, it } from 'vitest';
import { cut } from './text.js';

it('corta sem deixar meio emoji', () => {
  expect(cut('abc', 5)).toBe('abc');
  expect(cut('ab😀c', 3)).toBe('ab');
  expect(cut('ab😀c', 4)).toBe('ab😀');
  expect(cut('a\ud83dbc', 3)).toBe('ab');
});
