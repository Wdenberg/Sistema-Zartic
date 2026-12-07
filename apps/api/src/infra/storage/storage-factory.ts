import type { StorageEnv } from '../../config/env.js';
import { createLocalFsStorage } from './local-fs-storage.js';
import type { ManagedObjectStorage } from './object-storage.js';
import { createS3Storage } from './s3-storage.js';

/**
 * Escolhe o driver pelo `STORAGE_DRIVER` (ADR-015). O resto do sistema recebe só a porta `ObjectStorage`.
 * Com `local`, cria a raiz se faltar; se não conseguir (permissão, disco somente leitura), rejeita e a API não sobe.
 */
export async function createObjectStorage(env: StorageEnv): Promise<ManagedObjectStorage> {
  switch (env.STORAGE_DRIVER) {
    case 'local':
      return createLocalFsStorage({ root: env.STORAGE_LOCAL_ROOT });
    case 's3':
      return createS3Storage(env);
  }
}
