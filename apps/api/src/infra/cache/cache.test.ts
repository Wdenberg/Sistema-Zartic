import { describe, expect, it, vi } from 'vitest';
import { getOrSet, MemoryCache } from './cache.js';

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
