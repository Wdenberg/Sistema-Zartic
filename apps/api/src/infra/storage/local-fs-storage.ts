import { randomBytes } from 'node:crypto';
import { constants, type Dirent } from 'node:fs';
import { access, lstat, mkdir, open, readdir, rename, rm, stat, unlink, type FileHandle } from 'node:fs/promises';
import path from 'node:path';
import {
  assertValidKeyPrefix,
  assertValidObjectKey,
  InvalidObjectKeyError,
  isValidObjectKey,
  type ManagedObjectStorage,
} from './object-storage.js';

/** Só o usuário da API lê e escreve (ADR-015). O umask só pode remover bits, nunca adicionar. */
export const LOCAL_STORAGE_DIR_MODE = 0o700;
export const LOCAL_STORAGE_FILE_MODE = 0o600;

/** `~` está fora do alfabeto das chaves: um temporário nunca colide com uma chave nem aparece na listagem. */
const TEMP_MARKER = '~';

export interface LocalFsStorageOptions {
  /** Raiz dos arquivos (`STORAGE_LOCAL_ROOT`). Relativa = ao diretório de trabalho. Criada se não existir. */
  root: string;
}

const errorCode = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;
/** O caminho não existe ou um segmento dele é arquivo; `EISDIR` é o Windows abrindo um diretório. */
const isMissing = (error: unknown) => ['ENOENT', 'ENOTDIR', 'EISDIR'].includes(errorCode(error) ?? '');

/** `fsync` do diretório torna o `rename` durável. O Windows não abre diretório para isso. */
async function syncDirectory(dir: string): Promise<void> {
  if (process.platform === 'win32') return;
  const handle = await open(dir, 'r');
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}

/**
 * Driver de disco local (padrão, ADR-015). A chave é o caminho relativo à raiz, idêntico à chave S3.
 * Não guarda `Content-Type` nem metadados: o tipo vem do banco (`process_files.mime`).
 */
export async function createLocalFsStorage(opts: LocalFsStorageOptions): Promise<ManagedObjectStorage> {
  const root = path.resolve(opts.root);
  await mkdir(root, { recursive: true, mode: LOCAL_STORAGE_DIR_MODE });

  /** Regex da chave + garantia de que o caminho final fica dentro da raiz (defesa em profundidade). */
  function resolveKey(key: unknown): string {
    assertValidObjectKey(key);
    const target = path.resolve(root, ...key.split('/'));
    const relative = path.relative(root, target);
    if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) throw new InvalidObjectKeyError();
    return target;
  }

  async function* walk(dir: string, keyPrefix: string): AsyncGenerator<string> {
    let entries: Dirent[];
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch (error) {
      if (isMissing(error)) return;
      throw error;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
    for (const entry of entries) {
      const key = keyPrefix ? `${keyPrefix}/${entry.name}` : entry.name;
      // Temporários (`~`) e nomes fora do formato não são chaves. Links simbólicos não são seguidos.
      if (!isValidObjectKey(key)) continue;
      if (entry.isDirectory()) yield* walk(path.join(dir, entry.name), key);
      else if (entry.isFile()) yield key;
    }
  }

  return {
    async put(key, body) {
      const target = resolveKey(key);
      const dir = path.dirname(target);
      await mkdir(dir, { recursive: true, mode: LOCAL_STORAGE_DIR_MODE });
      // Mesmo diretório = mesmo sistema de arquivos: o `rename` é atômico, e quem lê nunca vê o arquivo pela metade.
      const temp = path.join(dir, `.${path.basename(target)}${TEMP_MARKER}${randomBytes(8).toString('hex')}.tmp`);
      try {
        const handle = await open(temp, 'wx', LOCAL_STORAGE_FILE_MODE);
        try {
          await handle.writeFile(body);
          await handle.sync();
        } finally {
          await handle.close();
        }
        await rename(temp, target);
      } catch (error) {
        await rm(temp, { force: true });
        throw error;
      }
      await syncDirectory(dir);
    },

    async get(key) {
      const target = resolveKey(key);
      let handle: FileHandle;
      try {
        handle = await open(target, 'r');
      } catch (error) {
        if (isMissing(error)) return null;
        throw error;
      }
      try {
        // Tamanho e conteúdo do mesmo arquivo aberto: uma regravação concorrente troca o nome, não este handle.
        const info = await handle.stat();
        if (!info.isFile()) {
          await handle.close();
          return null;
        }
        return { body: handle.createReadStream(), contentType: undefined, size: info.size };
      } catch (error) {
        await handle.close();
        throw error;
      }
    },

    async delete(key) {
      const target = resolveKey(key);
      try {
        await unlink(target);
      } catch (error) {
        if (isMissing(error)) return;
        // Diretório (prefixo de outras chaves) não é objeto: nada a apagar. Linux → EISDIR; Windows/macOS → EPERM.
        if (errorCode(error) === 'EPERM' && (await lstat(target)).isDirectory()) return;
        throw error;
      }
    },

    async ping() {
      const info = await stat(root);
      if (!info.isDirectory()) throw new Error('storage root is not a directory');
      // Pega também volume desmontado e disco remontado como somente leitura (EROFS).
      await access(root, constants.R_OK | constants.W_OK | constants.X_OK);
    },

    async *listKeys(prefix = '') {
      assertValidKeyPrefix(prefix);
      const slash = prefix.lastIndexOf('/');
      const baseKey = slash === -1 ? '' : prefix.slice(0, slash);
      for await (const key of walk(baseKey ? resolveKey(baseKey) : root, baseKey)) {
        if (key.startsWith(prefix)) yield key;
      }
    },
  };
}
