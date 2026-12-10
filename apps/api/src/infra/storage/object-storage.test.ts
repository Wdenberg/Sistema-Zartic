import { describe, expect, it } from 'vitest';
import { INVALID_OBJECT_KEYS } from '../../../test/contracts/object-storage.contract.js';
import { assertValidKeyPrefix, assertValidObjectKey, InvalidObjectKeyError, isValidObjectKey, OBJECT_KEY_MAX_LENGTH } from './object-storage.js';

describe('isValidObjectKey', () => {
  it('aceita o formato das chaves do sistema', () => {
    for (const key of [
      'processes/6f1c2a9e-0d6b-4a7e-9a51-3c1f0b7d2e44/0b0e8f6a-5d2c-4c41-8e0f-2a9b7c3d1e55/file-1',
      'a',
      'a.b/c_d/E-1.pdf',
      '.hidden',
      'x'.repeat(OBJECT_KEY_MAX_LENGTH),
    ]) {
      expect(isValidObjectKey(key), key).toBe(true);
    }
  });

  it('recusa traversal, caminho absoluto, segmentos vazios e caracteres fora de [A-Za-z0-9._-]', () => {
    for (const key of [...INVALID_OBJECT_KEYS, 'a..b', undefined, null, 42]) {
      expect(isValidObjectKey(key), JSON.stringify(key)).toBe(false);
      expect(() => assertValidObjectKey(key)).toThrow(InvalidObjectKeyError);
    }
  });

  it('o erro não carrega a chave', () => {
    try {
      assertValidObjectKey('../segredo');
    } catch (error) {
      expect((error as Error).message).not.toContain('segredo');
    }
  });
});

describe('assertValidKeyPrefix', () => {
  it('aceita vazio, chave com "/" no fim e segmento incompleto', () => {
    for (const prefix of ['', 'processes/', 'processes/ab', 'a/b/']) {
      expect(() => assertValidKeyPrefix(prefix), prefix).not.toThrow();
    }
  });

  it('recusa prefixos que sairiam da raiz', () => {
    for (const prefix of ['/', '../', '/etc/', 'a//', 'a/../']) {
      expect(() => assertValidKeyPrefix(prefix), prefix).toThrow(InvalidObjectKeyError);
    }
  });
});
