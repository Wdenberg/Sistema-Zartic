import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buffer } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createLocalFsStorage } from './local-fs-storage.js';
import type { ManagedObjectStorage, ObjectStorage } from './object-storage.js';
import { migrateObjects, type MigrationEntry } from './storage-migration.js';

let dir: string;
let source: ManagedObjectStorage;
let target: ManagedObjectStorage;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'zartic360-migrate-'));
  source = await createLocalFsStorage({ root: path.join(dir, 'origem') });
  target = await createLocalFsStorage({ root: path.join(dir, 'destino') });
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

const KEYS = ['processes/org-1/run-1/file-1', 'processes/org-1/run-1/file-2', 'processes/org-2/run-9/file-3'];

async function seed() {
  for (const key of KEYS) await source.put(key, Buffer.from(`conteúdo de ${key}`), 'application/pdf');
}

async function text(storage: ObjectStorage, key: string) {
  const object = await storage.get(key);
  return object ? (await buffer(object.body)).toString() : null;
}

async function keysOf(storage: ManagedObjectStorage) {
  const keys: string[] = [];
  for await (const key of storage.listKeys()) keys.push(key);
  return keys.sort();
}

describe('migrateObjects', () => {
  it('copia todas as chaves sem mudá-las e confere o conteúdo', async () => {
    await seed();
    const entries: MigrationEntry[] = [];
    const report = await migrateObjects({ source, target, dryRun: false, onEntry: (e) => entries.push(e) });

    expect(report).toMatchObject({ total: 3, ok: true, divergences: [] });
    expect(report.counts.copied).toBe(3);
    expect(entries.map((e) => e.outcome)).toEqual(['copied', 'copied', 'copied']);
    expect(await keysOf(target)).toEqual(KEYS);
    for (const key of KEYS) expect(await text(target, key)).toBe(`conteúdo de ${key}`);
    // A origem fica intacta.
    expect(await keysOf(source)).toEqual(KEYS);
  });

  it('repetir pula o que já está idêntico', async () => {
    await seed();
    await migrateObjects({ source, target, dryRun: false });
    const again = await migrateObjects({ source, target, dryRun: false });
    expect(again.counts).toMatchObject({ identical: 3, copied: 0 });
    expect(again.ok).toBe(true);
  });

  it('--dry-run não grava nada', async () => {
    await seed();
    const report = await migrateObjects({ source, target, dryRun: true });
    expect(report.counts).toMatchObject({ would_copy: 3, copied: 0 });
    expect(report.ok).toBe(true);
    expect(await keysOf(target)).toEqual([]);
  });

  it('conteúdo diferente no destino é divergência e não é sobrescrito (nem no dry-run)', async () => {
    await seed();
    await target.put(KEYS[0]!, Buffer.from('outra coisa'), 'application/pdf');

    for (const dryRun of [true, false]) {
      const report = await migrateObjects({ source, target, dryRun });
      expect(report.ok).toBe(false);
      expect(report.counts.conflict).toBe(1);
      expect(report.divergences).toEqual([expect.objectContaining({ key: KEYS[0], outcome: 'conflict' })]);
      expect(await text(target, KEYS[0]!)).toBe('outra coisa');
    }
  });

  it('releitura diferente do que foi enviado → mismatch', async () => {
    await seed();
    // Destino que corrompe o último byte ao gravar.
    const corrupting: ObjectStorage = {
      ...target,
      put: (key, body, contentType) => {
        const copy = Buffer.from(body);
        copy[copy.length - 1] = copy[copy.length - 1]! ^ 0xff;
        return target.put(key, copy, contentType);
      },
    };
    const report = await migrateObjects({ source, target: corrupting, dryRun: false });
    expect(report.ok).toBe(false);
    expect(report.counts.mismatch).toBe(3);
    expect(report.divergences[0]?.detail).toMatch(/sha256/);
  });

  it('erro numa chave vira "failed" e a cópia continua', async () => {
    await seed();
    const flaky: ObjectStorage = {
      ...target,
      put: async (key, body, contentType) => {
        if (key === KEYS[1]) throw Object.assign(new Error('disco cheio'), { code: 'ENOSPC' });
        return target.put(key, body, contentType);
      },
    };
    const report = await migrateObjects({ source, target: flaky, dryRun: false });
    expect(report.counts).toMatchObject({ copied: 2, failed: 1 });
    expect(report.divergences).toEqual([{ key: KEYS[1], outcome: 'failed', detail: 'Error: ENOSPC: disco cheio' }]);
  });

  it('chave fora do formato (bucket S3) e chave que some são divergências', async () => {
    await seed();
    const listed: ManagedObjectStorage = {
      ...source,
      async *listKeys() {
        yield 'pasta/nome com espaço.pdf';
        yield 'processes/sumiu';
        yield KEYS[0]!;
      },
    };
    const report = await migrateObjects({ source: listed, target, dryRun: false });
    expect(report.total).toBe(3);
    expect(report.counts).toMatchObject({ invalid_key: 1, missing: 1, copied: 1 });
    expect(report.ok).toBe(false);
  });
});
