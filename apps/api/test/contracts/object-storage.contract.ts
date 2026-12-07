import { randomBytes } from 'node:crypto';
import { buffer } from 'node:stream/consumers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { InvalidObjectKeyError, OBJECT_KEY_MAX_LENGTH, type ManagedObjectStorage } from '../../src/infra/storage/object-storage.js';

/** Tentativas de sair da raiz, formatos de outros sistemas e lixo: todo driver recusa antes de tocar no armazenamento. */
export const INVALID_OBJECT_KEYS: readonly string[] = [
  '',
  '../x',
  '/etc/passwd',
  'a/../../b',
  '..',
  '.',
  './a',
  'a/./b',
  'a/..',
  'a//b',
  '/a',
  'a/',
  'a\\b',
  '..\\..\\windows',
  'C:/x',
  'a b',
  'a\0b',
  '%2e%2e/x',
  'é',
  'x'.repeat(OBJECT_KEY_MAX_LENGTH + 1),
];

export interface ContractSubject {
  storage: ManagedObjectStorage;
  /** Prefixo exclusivo desta execução: `''` numa raiz vazia, `test/<id>/` num bucket compartilhado. */
  prefix: string;
  cleanup(): Promise<void>;
}

async function read(storage: ManagedObjectStorage, key: string): Promise<Buffer | null> {
  const object = await storage.get(key);
  return object ? buffer(object.body) : null;
}

async function listAll(storage: ManagedObjectStorage, prefix: string): Promise<string[]> {
  const keys: string[] = [];
  for await (const key of storage.listKeys(prefix)) keys.push(key);
  return keys.sort();
}

/**
 * Comportamento que todo driver de `ObjectStorage` garante (ADR-015). Roda contra o disco local sempre e contra um S3
 * quando há configuração de teste. O B07 reaproveita esta suíte no teste opcional contra o R2 de homologação.
 */
export function describeObjectStorageContract(name: string, setup: () => Promise<ContractSubject>, opts: { skip?: boolean } = {}): void {
  describe.skipIf(opts.skip ?? false)(`ObjectStorage (contrato): ${name}`, () => {
    let subject: ContractSubject | undefined;
    const ctx = () => {
      if (!subject) throw new Error('setup do contrato não rodou');
      return subject;
    };
    const key = (k: string) => `${ctx().prefix}${k}`;

    beforeAll(async () => {
      subject = await setup();
    });
    afterAll(async () => {
      await subject?.cleanup();
    });

    it('ping responde', async () => {
      await expect(ctx().storage.ping()).resolves.toBeUndefined();
    });

    it('put → get devolve os mesmos bytes e o tamanho', async () => {
      const body = Buffer.concat([Buffer.from(Array.from({ length: 256 }, (_, i) => i)), randomBytes(256 * 1024)]);
      await ctx().storage.put(key('roundtrip/arquivo-1.bin'), body, 'application/pdf');

      const object = await ctx().storage.get(key('roundtrip/arquivo-1.bin'));
      expect(object).not.toBeNull();
      expect(object?.size).toBe(body.length);
      // O tipo vem do banco (process_files.mime): o driver pode devolvê-lo ou não, mas nunca outro.
      expect([undefined, 'application/pdf']).toContain(object?.contentType);
      expect((await buffer(object!.body)).equals(body)).toBe(true);
    });

    it('put substitui o conteúdo inteiro de uma chave existente', async () => {
      await ctx().storage.put(key('overwrite'), randomBytes(4096), 'application/octet-stream');
      await ctx().storage.put(key('overwrite'), Buffer.from('abc'), 'application/octet-stream');
      expect((await read(ctx().storage, key('overwrite')))?.toString()).toBe('abc');
    });

    it('get de chave inexistente → null', async () => {
      expect(await ctx().storage.get(key('nao-existe'))).toBeNull();
      expect(await ctx().storage.get(key('nao/existe/mesmo'))).toBeNull();
      await ctx().storage.put(key('arquivo'), Buffer.from('x'), 'text/plain');
      expect(await ctx().storage.get(key('arquivo/filho'))).toBeNull();
    });

    it('prefixo de outras chaves não é objeto', async () => {
      await ctx().storage.put(key('pasta/dentro'), Buffer.from('x'), 'text/plain');
      expect(await ctx().storage.get(key('pasta'))).toBeNull();
      await expect(ctx().storage.delete(key('pasta'))).resolves.toBeUndefined();
      expect((await read(ctx().storage, key('pasta/dentro')))?.toString()).toBe('x');
    });

    it('delete remove e é idempotente', async () => {
      await ctx().storage.put(key('apagar'), Buffer.from('x'), 'text/plain');
      await ctx().storage.delete(key('apagar'));
      expect(await ctx().storage.get(key('apagar'))).toBeNull();
      await expect(ctx().storage.delete(key('apagar'))).resolves.toBeUndefined();
      await expect(ctx().storage.delete(key('nunca-existiu/x'))).resolves.toBeUndefined();
    });

    it('listKeys devolve as chaves gravadas sob o prefixo', async () => {
      const keys = ['lista/a/1', 'lista/a/2', 'lista/a-b', 'lista/b/1'];
      for (const k of keys) await ctx().storage.put(key(k), Buffer.from(k), 'text/plain');

      expect(await listAll(ctx().storage, key('lista/'))).toEqual(keys.map(key).sort());
      expect(await listAll(ctx().storage, key('lista/a/'))).toEqual([key('lista/a/1'), key('lista/a/2')]);
      expect(await listAll(ctx().storage, key('lista/a'))).toEqual([key('lista/a-b'), key('lista/a/1'), key('lista/a/2')].sort());
      expect(await listAll(ctx().storage, key('lista/zzz'))).toEqual([]);
    });

    it('chave inválida (path traversal, absoluta, vazia...) → InvalidObjectKeyError', async () => {
      const { storage } = ctx();
      for (const bad of INVALID_OBJECT_KEYS) {
        const label = JSON.stringify(bad.slice(0, 40));
        await expect(storage.put(bad, Buffer.from('x'), 'text/plain'), label).rejects.toBeInstanceOf(InvalidObjectKeyError);
        await expect(storage.get(bad), label).rejects.toBeInstanceOf(InvalidObjectKeyError);
        await expect(storage.delete(bad), label).rejects.toBeInstanceOf(InvalidObjectKeyError);
      }
      await expect(listAll(storage, '../')).rejects.toBeInstanceOf(InvalidObjectKeyError);
    });
  });
}
