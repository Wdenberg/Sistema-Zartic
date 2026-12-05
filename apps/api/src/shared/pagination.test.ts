import { describe, expect, it } from 'vitest';
import { AppError } from './errors.js';
import { decodeCursor, encodeCursor, limitSchema, toPage } from './pagination.js';

describe('paginação por cursor', () => {
  it('codifica e decodifica a chave (opaco, seguro para URL)', () => {
    const cursor = encodeCursor(['Ana Maria', '00000000-0000-4000-8000-000000000001']);
    expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
    expect(decodeCursor(cursor, 2)).toEqual(['Ana Maria', '00000000-0000-4000-8000-000000000001']);
  });

  it('cursor adulterado vira 400 VALIDATION_ERROR', () => {
    for (const bad of ['%%%', encodeCursor(['a']), Buffer.from('{"a":1}').toString('base64url'), Buffer.from('[1,2]').toString('base64url')]) {
      expect(() => decodeCursor(bad, 2)).toThrow(AppError);
    }
  });

  it('toPage usa a linha extra só para saber se há próxima página', () => {
    const rows = [{ k: 'a' }, { k: 'b' }, { k: 'c' }];
    expect(toPage(rows, 2, (r) => [r.k])).toEqual({ items: [{ k: 'a' }, { k: 'b' }], nextCursor: encodeCursor(['b']) });
    expect(toPage(rows.slice(0, 2), 2, (r) => [r.k]).nextCursor).toBeNull();
  });

  it('limit: padrão 50, entre 1 e 100', () => {
    expect(limitSchema.parse(undefined)).toBe(50);
    expect(limitSchema.parse('10')).toBe(10);
    expect(limitSchema.safeParse(0).success).toBe(false);
    expect(limitSchema.safeParse(101).success).toBe(false);
  });
});
