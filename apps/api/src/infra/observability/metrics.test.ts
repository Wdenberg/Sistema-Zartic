import { describe, expect, it } from 'vitest';
import { MemoryObjectStorage } from '../../../test/fakes/memory-storage.js';
import { createMetrics, instrumentStorage } from './metrics.js';

describe('instrumentStorage', () => {
  it('mede put/get/delete por resultado (ok, not_found, error) sem mudar o comportamento', async () => {
    const metrics = createMetrics({ defaultMetrics: false });
    const inner = new MemoryObjectStorage();
    const storage = instrumentStorage(inner, metrics);

    await storage.put('processes/a/b/c', new Uint8Array([1, 2, 3]), 'application/pdf');
    expect((await storage.get('processes/a/b/c'))?.size).toBe(3);
    expect(await storage.get('processes/a/b/x')).toBeNull();
    await storage.delete('processes/a/b/c');
    inner.failNext.put = new Error('disk full');
    await expect(storage.put('processes/a/b/d', new Uint8Array([1]), 'application/pdf')).rejects.toThrow('disk full');
    await expect(storage.ping()).resolves.toBeUndefined();

    const counts = (await metrics.storageDuration.get()).values
      .filter((v) => v.metricName === 'storage_operation_duration_seconds_count')
      .map((v) => `${String(v.labels.op)}:${String(v.labels.result)}=${v.value}`)
      .sort();
    expect(counts).toEqual(['delete:ok=1', 'get:not_found=1', 'get:ok=1', 'put:error=1', 'put:ok=1']);
  });
});
