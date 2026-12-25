import { describe, expect, it } from 'vitest';
import { slugify } from './slug.js';

describe('slugify', () => {
  it('sem acento, em minúsculas, com hífen, e sem hífen nas pontas', () => {
    expect(slugify('  Câmeras IP & Gravação! ', 60)).toBe('cameras-ip-gravacao');
    expect(slugify('???', 60)).toBe('');
  });
  it('corta no limite sem terminar em hífen', () => {
    expect(slugify('abc def', 4)).toBe('abc');
    expect(slugify('a'.repeat(80), 60)).toHaveLength(60);
  });
});
