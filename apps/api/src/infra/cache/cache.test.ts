import { describe, expect, it, vi } from 'vitest';
import type { Redis } from 'ioredis';
import { getOrSet, MemoryCache, RedisCache } from './cache.js';

describe('MemoryCache', () => {
  it('expira pelo TTL usando o relógio injetado', async () => {
    let now = 1_000_000;
    const cache = new MemoryCache(() => now);
    await cache.set('k', { v: 1 }, 60);
    expect(await cache.get('k')).toEqual({ v: 1 });
    now += 59_999;
    expect(await cache.get('k')).toEqual({ v: 1 });
    now += 1;
    expect(await cache.get('k')).toBeUndefined();
  });

  it('del invalida várias chaves', async () => {
    const cache = new MemoryCache(() => 0);
    await cache.set('a', 1, 60);
    await cache.set('b', 2, 60);
    await cache.del('a', 'b');
    expect(await cache.get('a')).toBeUndefined();
    expect(await cache.get('b')).toBeUndefined();
  });
});

describe('getOrSet', () => {
  it('carrega uma vez e serve do cache depois', async () => {
    const cache = new MemoryCache(() => 0);
    const load = vi.fn(async () => ({ n: 42 }));
    expect(await getOrSet(cache, 'k', 60, load)).toEqual({ n: 42 });
    expect(await getOrSet(cache, 'k', 60, load)).toEqual({ n: 42 });
    expect(load).toHaveBeenCalledTimes(1);
  });

  it('não guarda null', async () => {
    const cache = new MemoryCache(() => 0);
    const load = vi.fn(async () => null);
    await getOrSet(cache, 'k', 60, load);
    await getOrSet(cache, 'k', 60, load);
    expect(load).toHaveBeenCalledTimes(2);
  });
});

describe('RedisCache com o Redis fora do ar', () => {
  function setup() {
    const store = new Map<string, string>();
    const state = { down: false, now: 0 };
    const run = <T>(fn: () => T) => (state.down ? Promise.reject(new Error('down')) : Promise.resolve(fn()));
    const redis = {
      get: (k: string) => run(() => store.get(k) ?? null),
      set: (k: string, v: string) => run(() => void store.set(k, v)),
      del: (...keys: string[]) => run(() => keys.forEach((k) => store.delete(k))),
      ping: () => run(() => 'PONG'),
    } as unknown as Redis;
    return { store, state, cache: new RedisCache(redis, { warn: () => {} }, '', () => state.now) };
  }

  it('a revogação vale na hora e chega ao Redis quando ele volta', async () => {
    const { store, state, cache } = setup();
    state.down = true;
    await cache.set('revogada', true, 900, { retry: true });
    expect(await cache.get('revogada')).toBe(true);
    state.down = false;
    await cache.get('outra');
    await vi.waitFor(() => expect(store.get('revogada')).toBe('true'));
  });

  it('a invalidação não deixa o valor antigo voltar', async () => {
    const { store, state, cache } = setup();
    await cache.set('principal', 'antigo', 60);
    state.down = true;
    await cache.del('principal');
    state.down = false;
    expect(await cache.get('principal')).toBeUndefined();
    await cache.set('principal', 'novo', 60);
    expect(await cache.get('principal')).toBe('novo');
    expect(store.get('principal')).toBe('"novo"');
  });

  it('invalidação que falha durante uma gravação continua pendente, mesmo com outra já na fila', async () => {
    const { store, state, cache } = setup();
    state.down = true;
    await cache.del('principal');
    state.down = false;
    const saving = cache.set('principal', 'antigo', 60);
    state.down = true;
    const invalidating = cache.del('principal');
    // Fora do ar de novo só para o DEL: a gravação já tinha saído.
    await Promise.all([saving, invalidating]);
    expect(await cache.get('principal')).toBeUndefined();
    state.down = false;
    await cache.get('outra');
    await vi.waitFor(() => expect(store.has('principal')).toBe(false));
  });

  it('valor comum não é guardado, e a marca vencida não vale nem é gravada', async () => {
    const { store, state, cache } = setup();
    state.down = true;
    await cache.set('relatorio', 'x', 60);
    await cache.set('revogada', true, 900, { retry: true });
    state.now = 900_001;
    state.down = false;
    expect(await cache.get('relatorio')).toBeUndefined();
    expect(await cache.get('revogada')).toBeUndefined();
    await new Promise((resolve) => setImmediate(resolve));
    expect(store.size).toBe(0);
  });
});
