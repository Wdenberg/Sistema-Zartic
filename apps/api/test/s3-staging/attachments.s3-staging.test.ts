import { randomUUID } from 'node:crypto';
import { buffer } from 'node:stream/consumers';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ManagedObjectStorage } from '../../src/infra/storage/object-storage.js';
import { createS3Storage } from '../../src/infra/storage/s3-storage.js';
import { describeObjectStorageContract } from '../contracts/object-storage.contract.js';
import { SAMPLE_FILES } from '../fixtures/processes/files.js';

/**
 * Teste OPCIONAL dos anexos contra o Cloudflare R2 de homologação (DEVELOPER.md §6.1). Fora do `pnpm test` e da CI
 * padrão: roda só com `pnpm --filter @zartic360/api test:s3-staging` e as variáveis `S3_STAGING_*` definidas.
 * Grava apenas objetos fictícios sob `test/<id-aleatório>/` e apaga tudo no `afterAll`, mesmo com falha.
 */
const staging = (() => {
  const env = process.env;
  if (!env.S3_STAGING_ENDPOINT || !env.S3_STAGING_BUCKET || !env.S3_STAGING_ACCESS_KEY_ID || !env.S3_STAGING_SECRET_ACCESS_KEY) return null;
  // Proteção extra: nunca o bucket configurado para a API (o de produção, num servidor com `.env` carregado).
  if (env.S3_BUCKET && env.S3_BUCKET === env.S3_STAGING_BUCKET) throw new Error('S3_STAGING_BUCKET não pode ser o bucket configurado em S3_BUCKET.');
  return {
    S3_ENDPOINT: env.S3_STAGING_ENDPOINT,
    S3_REGION: env.S3_STAGING_REGION || 'auto',
    S3_BUCKET: env.S3_STAGING_BUCKET,
    S3_ACCESS_KEY_ID: env.S3_STAGING_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: env.S3_STAGING_SECRET_ACCESS_KEY,
    // R2 usa endereçamento virtual-hosted; `true` só se a homologação exigir.
    S3_FORCE_PATH_STYLE: env.S3_STAGING_FORCE_PATH_STYLE === 'true',
  };
})();

async function removeAll(storage: ManagedObjectStorage, prefix: string) {
  for await (const key of storage.listKeys(prefix)) await storage.delete(key);
}

describeObjectStorageContract(
  'R2 de homologação (S3_STAGING_*)',
  async () => {
    const storage = createS3Storage(staging!);
    const prefix = `test/${randomUUID()}/`;
    return { storage, prefix, cleanup: () => removeAll(storage, prefix) };
  },
  { skip: staging === null },
);

describe.skipIf(staging === null)('anexos no R2 de homologação: o que é próprio do S3', () => {
  let storage: ManagedObjectStorage;
  const prefix = `test/${randomUUID()}/`;

  beforeAll(() => {
    storage = createS3Storage(staging!);
  });
  afterAll(async () => {
    if (storage) await removeAll(storage, prefix);
  });

  it('Content-Type gravado volta igual no get, na chave no formato dos anexos', async () => {
    const key = `${prefix}processes/${randomUUID()}/${randomUUID()}/${randomUUID()}`;
    for (const [bytes, mime] of [[SAMPLE_FILES.pdf, 'application/pdf'], [SAMPLE_FILES.png, 'image/png'], [SAMPLE_FILES.jpeg, 'image/jpeg'], [SAMPLE_FILES.webp, 'image/webp']] as const) {
      await storage.put(key, bytes, mime);
      const object = await storage.get(key);
      expect(object?.contentType, mime).toBe(mime);
      expect(object?.size).toBe(bytes.length);
      expect(new Uint8Array(await buffer(object!.body))).toEqual(bytes);
    }
    await storage.delete(key);
    expect(await storage.get(key)).toBeNull();
  });
});
