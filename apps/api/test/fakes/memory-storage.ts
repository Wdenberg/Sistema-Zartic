import { Readable } from 'node:stream';
import { assertValidObjectKey, type ObjectStorage } from '../../src/infra/storage/object-storage.js';

type Op = 'put' | 'get' | 'delete';

/**
 * Porta `ObjectStorage` em memória para testes unitários. Valida a chave como os drivers reais e, como o driver local
 * (ADR-015), não devolve o `Content-Type`: quem lê precisa usar o tipo gravado no banco.
 */
export class MemoryObjectStorage implements ObjectStorage {
  readonly objects = new Map<string, Uint8Array>();
  readonly calls: { op: Op; key: string }[] = [];
  /** Próxima chamada da operação falha com este erro (uma vez). */
  readonly failNext: Partial<Record<Op, Error>> = {};

  private check(op: Op, key: string) {
    assertValidObjectKey(key);
    this.calls.push({ op, key });
    const error = this.failNext[op];
    if (error) {
      delete this.failNext[op];
      throw error;
    }
  }

  async put(key: string, body: Uint8Array) {
    this.check('put', key);
    this.objects.set(key, new Uint8Array(body));
  }

  async get(key: string) {
    this.check('get', key);
    const body = this.objects.get(key);
    return body ? { body: Readable.from([Buffer.from(body)]), contentType: undefined, size: body.length } : null;
  }

  async delete(key: string) {
    this.check('delete', key);
    this.objects.delete(key);
  }

  async ping() {}
}
