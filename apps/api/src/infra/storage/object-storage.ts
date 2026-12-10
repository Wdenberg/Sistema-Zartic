import type { Readable } from 'node:stream';

/**
 * Porta de armazenamento de arquivos (substitui `env.BUCKET` do Cloudflare). Os módulos só conhecem esta interface:
 * onde o arquivo mora é decidido pelo `STORAGE_DRIVER` (ADR-015). Disco local por padrão (`local-fs-storage.ts`);
 * S3 compatível (`s3-storage.ts`) para a nuvem.
 *
 * - `contentType` e `metadata` do `put` são dicas que só o driver S3 guarda. A fonte da verdade do tipo é o banco
 *   (`process_files.mime`), então `get` pode devolver `contentType: undefined`.
 * - `get` de chave inexistente → `null`. Quem recebe o stream precisa consumi-lo ou destruí-lo.
 * - `delete` é idempotente.
 * - `ping()` falha quando o armazenamento não está utilizável: o `/health/ready` responde 503 (`storage`).
 * - Chave fora do formato (`assertValidObjectKey`) → `InvalidObjectKeyError`, sem tocar no armazenamento.
 */
export interface ObjectStorage {
  put(key: string, body: Uint8Array, contentType: string, metadata?: Record<string, string>): Promise<void>;
  get(key: string): Promise<{ body: Readable; contentType: string | undefined; size: number | undefined } | null>;
  delete(key: string): Promise<void>;
  ping(): Promise<void>;
}

/** Listagem para manutenção (CLI `storage:migrate`). Fora da porta usada pelos módulos. */
export interface ObjectStorageInventory {
  /**
   * Chaves que começam com `prefix`, em ordem não garantida. O driver local só enxerga nomes no formato de chave
   * (ignora temporários); o S3 devolve tudo o que está no bucket, e quem consome valida.
   */
  listKeys(prefix?: string): AsyncIterable<string>;
}

export type ManagedObjectStorage = ObjectStorage & ObjectStorageInventory;

/** Limite de chave do S3 (1024 bytes); como o alfabeto é ASCII, caracteres = bytes. */
export const OBJECT_KEY_MAX_LENGTH = 1024;

const KEY_SEGMENT = /^[A-Za-z0-9._-]+$/;

/**
 * Erro de programação: as chaves são geradas pelo servidor (ex.: `processes/<org>/<run>/<fileId>`), nunca vêm do
 * cliente. Vira 500 no error handler. A mensagem não inclui a chave.
 */
export class InvalidObjectKeyError extends Error {
  constructor() {
    super('invalid object key');
    this.name = 'InvalidObjectKeyError';
  }
}

/**
 * Formato único de chave para todos os drivers (a mesma chave vale no disco e no S3, ADR-015):
 * segmentos de `[A-Za-z0-9._-]` separados por `/`, sem `..`, sem segmento `.`, sem barra no início ou no fim,
 * sem segmento vazio e com até 1024 caracteres.
 */
export function isValidObjectKey(key: unknown): key is string {
  if (typeof key !== 'string' || key.length === 0 || key.length > OBJECT_KEY_MAX_LENGTH) return false;
  if (key.includes('..')) return false;
  return key.split('/').every((segment) => segment !== '.' && KEY_SEGMENT.test(segment));
}

export function assertValidObjectKey(key: unknown): asserts key is string {
  if (!isValidObjectKey(key)) throw new InvalidObjectKeyError();
}

/**
 * Prefixo de listagem: vazio, uma chave válida seguida de `/`, ou uma chave válida incompleta (`processes/ab`).
 * Mesmo alfabeto das chaves, para nunca sair da raiz.
 */
export function assertValidKeyPrefix(prefix: string): void {
  if (prefix === '') return;
  const withoutSlash = prefix.endsWith('/') ? prefix.slice(0, -1) : prefix;
  if (!isValidObjectKey(withoutSlash)) throw new InvalidObjectKeyError();
}
