import { describe, expect, it } from 'vitest';
import { diff, redact } from './audit.service.js';

describe('redact', () => {
  it('remove segredos em qualquer nível, mesmo com nomes variados', () => {
    const out = redact({
      name: 'Ana',
      password: 'x',
      passwordHash: 'y',
      nested: { apiKey: 'k', apiToken: 't', api_key: 'k2', refreshToken: 'r', sealed: 's', list: [{ secret: 'z', ok: 1 }] },
      headers: { authorization: 'Bearer abc', cookie: 'a=b' },
    });
    expect(out).toEqual({
      name: 'Ana',
      password: '[redacted]',
      passwordHash: '[redacted]',
      nested: { apiKey: '[redacted]', apiToken: '[redacted]', api_key: '[redacted]', refreshToken: '[redacted]', sealed: '[redacted]', list: [{ secret: '[redacted]', ok: 1 }] },
      headers: { authorization: '[redacted]', cookie: '[redacted]' },
    });
  });

  it('serializa datas em ISO e preserva primitivos e null', () => {
    expect(redact({ at: new Date('2026-12-02T12:00:00.000Z'), n: 1, b: false, z: null, u: undefined })).toEqual({
      at: '2026-12-02T12:00:00.000Z', n: 1, b: false, z: null, u: null,
    });
    expect(redact('texto')).toBe('texto');
  });

  it('limita a profundidade para não recursar indefinidamente', () => {
    let deep: Record<string, unknown> = { password: 'x' };
    for (let i = 0; i < 10; i++) deep = { child: deep };
    expect(() => redact(deep)).not.toThrow();
  });
});

describe('diff', () => {
  it('devolve só os campos alterados', () => {
    expect(diff({ name: 'Ana', status: 'active', permissions: { a: 'view' } }, { name: 'Ana', status: 'suspended', permissions: { a: 'view' } })).toEqual({
      before: { status: 'active' },
      after: { status: 'suspended' },
    });
  });

  it('detecta campos adicionados, removidos e objetos aninhados', () => {
    expect(diff({ a: 1, p: { x: 'view' } }, { b: 2, p: { x: 'edit' } })).toEqual({
      before: { a: 1, b: undefined, p: { x: 'view' } },
      after: { a: undefined, b: 2, p: { x: 'edit' } },
    });
  });

  it('sem mudança → objetos vazios', () => {
    expect(diff({ a: 1 }, { a: 1 })).toEqual({ before: {}, after: {} });
  });
});
