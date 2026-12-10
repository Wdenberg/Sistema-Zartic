import { chmod, mkdir, mkdtemp, readdir, rm, stat, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { buffer } from 'node:stream/consumers';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { INVALID_OBJECT_KEYS } from '../../../test/contracts/object-storage.contract.js';
import { createLocalFsStorage, LOCAL_STORAGE_DIR_MODE, LOCAL_STORAGE_FILE_MODE } from './local-fs-storage.js';
import { InvalidObjectKeyError, type ManagedObjectStorage } from './object-storage.js';

// O contrato comum (put/get/delete/list/traversal) está em test/contracts. Aqui fica o que é só do disco.
// Modos POSIX, links simbólicos e regravação com arquivo aberto não se aplicam ao Windows.
const onWindows = process.platform === 'win32';
const isRoot = typeof process.getuid === 'function' && process.getuid() === 0;

let dir: string;
let root: string;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'zartic360-local-fs-'));
  root = path.join(dir, 'uploads');
});

afterEach(async () => {
  await chmod(root, 0o700).catch(() => undefined);
  await rm(dir, { recursive: true, force: true });
});

async function listAll(storage: ManagedObjectStorage, prefix?: string) {
  const keys: string[] = [];
  for await (const key of storage.listKeys(prefix)) keys.push(key);
  return keys;
}

const mode = async (p: string) => (await stat(p)).mode & 0o777;

describe('createLocalFsStorage', () => {
  it('cria a raiz (e os pais) quando não existe', async () => {
    const nested = path.join(dir, 'a', 'b', 'uploads');
    const storage = await createLocalFsStorage({ root: nested });
    expect((await stat(nested)).isDirectory()).toBe(true);
    await expect(storage.ping()).resolves.toBeUndefined();
  });

  it('falha quando a raiz é um arquivo', async () => {
    await writeFile(root, 'não sou pasta');
    await expect(createLocalFsStorage({ root })).rejects.toThrow();
  });

  it.skipIf(onWindows)('diretórios 0700 e arquivos 0600, inclusive a raiz criada', async () => {
    const storage = await createLocalFsStorage({ root });
    await storage.put('processes/org/run/file', Buffer.from('x'), 'application/pdf');
    expect(await mode(root)).toBe(LOCAL_STORAGE_DIR_MODE);
    expect(await mode(path.join(root, 'processes'))).toBe(LOCAL_STORAGE_DIR_MODE);
    expect(await mode(path.join(root, 'processes', 'org', 'run'))).toBe(LOCAL_STORAGE_DIR_MODE);
    expect(await mode(path.join(root, 'processes', 'org', 'run', 'file'))).toBe(LOCAL_STORAGE_FILE_MODE);
  });

  it('chave inválida não cria nada dentro nem fora da raiz', async () => {
    const storage = await createLocalFsStorage({ root });
    for (const bad of INVALID_OBJECT_KEYS) {
      await expect(storage.put(bad, Buffer.from('fuga'), 'text/plain')).rejects.toBeInstanceOf(InvalidObjectKeyError);
    }
    expect(await readdir(dir)).toEqual(['uploads']);
    expect(await readdir(root)).toEqual([]);
  });

  it('gravação atômica: não deixa temporário, nem quando o rename falha', async () => {
    const storage = await createLocalFsStorage({ root });
    await storage.put('pasta/arquivo', Buffer.from('1'), 'text/plain');
    await storage.put('pasta/arquivo', Buffer.from('2'), 'text/plain');
    // `pasta` é diretório: o rename do temporário para esse nome falha.
    await expect(storage.put('pasta', Buffer.from('x'), 'text/plain')).rejects.toThrow();
    expect(await readdir(path.join(root, 'pasta'))).toEqual(['arquivo']);
    expect(await readdir(root)).toEqual(['pasta']);
  });

  it.skipIf(onWindows)('quem já abriu o arquivo continua lendo a versão anterior inteira', async () => {
    const storage = await createLocalFsStorage({ root });
    const old = Buffer.alloc(512 * 1024, 'a');
    await storage.put('k', old, 'text/plain');
    const opened = await storage.get('k');
    await storage.put('k', Buffer.from('novo'), 'text/plain');
    expect((await buffer(opened!.body)).equals(old)).toBe(true);
    expect((await buffer((await storage.get('k'))!.body)).toString()).toBe('novo');
  });

  it('ping falha sem a raiz ou quando ela vira arquivo', async () => {
    const storage = await createLocalFsStorage({ root });
    await rm(root, { recursive: true });
    await expect(storage.ping()).rejects.toThrow();
    await writeFile(root, 'x');
    await expect(storage.ping()).rejects.toThrow();
  });

  it.skipIf(onWindows || isRoot)('ping falha quando a raiz não aceita escrita', async () => {
    const storage = await createLocalFsStorage({ root });
    await chmod(root, 0o500);
    await expect(storage.ping()).rejects.toThrow();
  });

  it('listKeys ignora temporários e nomes fora do formato de chave', async () => {
    const storage = await createLocalFsStorage({ root });
    await storage.put('a/1', Buffer.from('x'), 'text/plain');
    await writeFile(path.join(root, 'a', '.1~0123456789abcdef.tmp'), 'meio arquivo');
    await writeFile(path.join(root, 'a', 'nome com espaço.pdf'), 'x');
    await mkdir(path.join(root, 'pasta inválida'));
    await writeFile(path.join(root, 'pasta inválida', 'x'), 'x');
    expect(await listAll(storage)).toEqual(['a/1']);
  });

  it.skipIf(onWindows)('listKeys não segue links simbólicos', async () => {
    const storage = await createLocalFsStorage({ root });
    const outside = path.join(dir, 'fora');
    await mkdir(outside);
    await writeFile(path.join(outside, 'segredo'), 'x');
    await symlink(outside, path.join(root, 'link'));
    await storage.put('dentro', Buffer.from('x'), 'text/plain');
    expect(await listAll(storage)).toEqual(['dentro']);
  });
});
