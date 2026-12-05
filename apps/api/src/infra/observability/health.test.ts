import { describe, expect, it, vi } from 'vitest';
import { runHealthChecks } from './health.js';

describe('runHealthChecks', () => {
  it('ok quando todas respondem', async () => {
    const result = await runHealthChecks([
      { name: 'database', check: async () => {} },
      { name: 'cache', check: async () => {} },
      { name: 'storage', check: async () => {} },
    ]);
    expect(result).toEqual({ status: 'ok', checks: { database: 'ok', cache: 'ok', storage: 'ok' } });
  });

  it('marca erro quando uma falha (inclusive lançando de forma síncrona)', async () => {
    const failures: string[] = [];
    const result = await runHealthChecks(
      [
        { name: 'database', check: async () => {} },
        { name: 'cache', check: () => { throw new Error('down'); } },
        { name: 'storage', check: async () => { throw new Error('no bucket'); } },
      ],
      2000,
      (name) => failures.push(name),
    );
    expect(result).toEqual({ status: 'error', checks: { database: 'ok', cache: 'error', storage: 'error' } });
    expect(failures.sort()).toEqual(['cache', 'storage']);
  });

  it('estoura o timeout de 2 s por dependência', async () => {
    vi.useFakeTimers();
    try {
      const promise = runHealthChecks([
        { name: 'database', check: () => new Promise(() => {}) },
        { name: 'cache', check: async () => {} },
        { name: 'storage', check: async () => {} },
      ]);
      await vi.advanceTimersByTimeAsync(2000);
      await expect(promise).resolves.toMatchObject({ status: 'error', checks: { database: 'error', cache: 'ok' } });
    } finally {
      vi.useRealTimers();
    }
  });
});
