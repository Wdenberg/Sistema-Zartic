import { createHash } from 'node:crypto';
import { buffer } from 'node:stream/consumers';
import { isValidObjectKey, type ManagedObjectStorage, type ObjectStorage } from './object-storage.js';

/**
 * Resultado por chave da cópia entre drivers (CLI `storage:migrate`, ADR-015):
 * - `copied`: gravada no destino e conferida (tamanho + SHA-256);
 * - `would_copy`: `--dry-run`, seria copiada;
 * - `identical`: o destino já tem o mesmo conteúdo (execução repetida);
 * - `conflict`: o destino tem conteúdo diferente e NÃO foi sobrescrito;
 * - `mismatch`: copiada, mas a releitura do destino não confere;
 * - `invalid_key`: chave fora do formato (só um bucket S3 pode ter);
 * - `missing`: sumiu da origem entre a listagem e a leitura;
 * - `failed`: erro de leitura ou escrita.
 */
export const migrationOutcomes = ['copied', 'would_copy', 'identical', 'conflict', 'mismatch', 'invalid_key', 'missing', 'failed'] as const;
export type MigrationOutcome = (typeof migrationOutcomes)[number];

const divergentOutcomes: ReadonlySet<MigrationOutcome> = new Set(['conflict', 'mismatch', 'invalid_key', 'missing', 'failed']);

export interface MigrationEntry {
  key: string;
  outcome: MigrationOutcome;
  /** Explicação curta para o operador, sem segredos. */
  detail?: string;
}

export interface MigrationReport {
  total: number;
  counts: Record<MigrationOutcome, number>;
  divergences: MigrationEntry[];
  /** `true` quando nenhuma chave divergiu. */
  ok: boolean;
}

export interface MigrateObjectsOptions {
  source: ManagedObjectStorage;
  target: ObjectStorage;
  /** Lê e compara, sem gravar nada. */
  dryRun: boolean;
  onEntry?: (entry: MigrationEntry) => void;
}

interface Digest {
  size: number;
  sha256: string;
}

const digestOf = (bytes: Uint8Array): Digest => ({ size: bytes.byteLength, sha256: createHash('sha256').update(bytes).digest('hex') });
const sameDigest = (a: Digest, b: Digest) => a.size === b.size && a.sha256 === b.sha256;
const describeDigest = (d: Digest) => `${d.size} B, sha256 ${d.sha256.slice(0, 12)}…`;

/** Lê o objeto inteiro (anexos têm até 10 MB). `null` se não existir. */
async function readDigest(storage: ObjectStorage, key: string): Promise<(Digest & { bytes: Buffer; contentType: string | undefined }) | null> {
  const object = await storage.get(key);
  if (!object) return null;
  const bytes = await buffer(object.body);
  return { ...digestOf(bytes), bytes, contentType: object.contentType };
}

function describeError(error: unknown): string {
  const e = error as { name?: unknown; code?: unknown; message?: unknown } | null;
  const parts = [e?.name, e?.code, e?.message].filter((p): p is string => typeof p === 'string' && p.length > 0);
  return (parts.join(': ') || 'erro desconhecido').slice(0, 200);
}

async function migrateKey(opts: MigrateObjectsOptions, key: string): Promise<MigrationEntry> {
  // A chave segue idêntica no destino, então precisa valer nos dois drivers.
  if (!isValidObjectKey(key)) return { key, outcome: 'invalid_key', detail: 'chave fora do formato [A-Za-z0-9._-]/…' };
  try {
    const source = await readDigest(opts.source, key);
    if (!source) return { key, outcome: 'missing', detail: 'sumiu da origem durante a cópia' };

    const existing = await readDigest(opts.target, key);
    if (existing) {
      if (sameDigest(existing, source)) return { key, outcome: 'identical' };
      return { key, outcome: 'conflict', detail: `destino diferente (origem ${describeDigest(source)}; destino ${describeDigest(existing)}), não sobrescrito` };
    }
    if (opts.dryRun) return { key, outcome: 'would_copy' };

    await opts.target.put(key, source.bytes, source.contentType ?? 'application/octet-stream');
    const written = await readDigest(opts.target, key);
    if (!written) return { key, outcome: 'mismatch', detail: 'ausente no destino depois da cópia' };
    if (!sameDigest(written, source)) {
      return { key, outcome: 'mismatch', detail: `origem ${describeDigest(source)}; destino ${describeDigest(written)}` };
    }
    return { key, outcome: 'copied' };
  } catch (error) {
    return { key, outcome: 'failed', detail: describeError(error) };
  }
}

/**
 * Copia todas as chaves da origem para o destino, uma por vez, sem mudar a chave. Nunca apaga na origem nem
 * sobrescreve no destino um conteúdo diferente. Pode ser repetida: o que já está idêntico é pulado.
 * Falha de listagem na origem propaga; falha numa chave vira `failed` e a cópia segue.
 */
export async function migrateObjects(opts: MigrateObjectsOptions): Promise<MigrationReport> {
  const counts = Object.fromEntries(migrationOutcomes.map((o) => [o, 0])) as Record<MigrationOutcome, number>;
  const divergences: MigrationEntry[] = [];
  let total = 0;
  for await (const key of opts.source.listKeys()) {
    total += 1;
    const entry = await migrateKey(opts, key);
    counts[entry.outcome] += 1;
    if (divergentOutcomes.has(entry.outcome)) divergences.push(entry);
    opts.onEntry?.(entry);
  }
  return { total, counts, divergences, ok: divergences.length === 0 };
}
