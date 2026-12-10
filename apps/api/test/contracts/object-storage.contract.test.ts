import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createLocalFsStorage } from '../../src/infra/storage/local-fs-storage.js';
import { createS3Storage } from '../../src/infra/storage/s3-storage.js';
import { describeObjectStorageContract } from './object-storage.contract.js';

describeObjectStorageContract('local (pasta temporária)', async () => {
  const dir = await mkdtemp(path.join(tmpdir(), 'zartic360-storage-'));
  return {
    storage: await createLocalFsStorage({ root: path.join(dir, 'uploads') }),
    prefix: '',
    cleanup: () => rm(dir, { recursive: true, force: true }),
  };
});

/**
 * S3 opcional (DEVELOPER.md §6.2): roda só com `S3_TEST_BUCKET`, `S3_TEST_ACCESS_KEY_ID` e `S3_TEST_SECRET_ACCESS_KEY`
 * definidas, por exemplo contra o SeaweedFS do profile `s3`. Grava sob `test/<id>/` e apaga tudo no final.
 */
const s3 = (() => {
  const env = process.env;
  if (!env.S3_TEST_BUCKET || !env.S3_TEST_ACCESS_KEY_ID || !env.S3_TEST_SECRET_ACCESS_KEY) return null;
  return {
    S3_ENDPOINT: env.S3_TEST_ENDPOINT || undefined,
    S3_REGION: env.S3_TEST_REGION || 'us-east-1',
    S3_BUCKET: env.S3_TEST_BUCKET,
    S3_ACCESS_KEY_ID: env.S3_TEST_ACCESS_KEY_ID,
    S3_SECRET_ACCESS_KEY: env.S3_TEST_SECRET_ACCESS_KEY,
    S3_FORCE_PATH_STYLE: (env.S3_TEST_FORCE_PATH_STYLE ?? 'true') === 'true',
  };
})();

describeObjectStorageContract(
  's3 (S3_TEST_*)',
  async () => {
    const storage = createS3Storage(s3!);
    const prefix = `test/${randomUUID()}/`;
    return {
      storage,
      prefix,
      async cleanup() {
        for await (const key of storage.listKeys(prefix)) await storage.delete(key);
      },
    };
  },
  { skip: s3 === null },
);
