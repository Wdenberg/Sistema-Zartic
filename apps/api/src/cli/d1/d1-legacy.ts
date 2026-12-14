/**
 * Tabelas do D1 da versão Sites (`apps/web/db/schema.ts` e `apps/web/drizzle/*.sql`), na ordem das colunas,
 * e o registro do que a conversão recusou ou descartou (relatório da migração, B10).
 */
import { maskEmail } from '../../infra/mail/mailer.js';
import type { D1Row } from './d1-export.js';

export const LEGACY_COLUMNS = {
  system_workspaces: ['owner_id', 'name', 'email', 'created_at'],
  system_members: ['owner_id', 'id', 'name', 'email', 'subject_id', 'status', 'permissions', 'revision', 'created_at', 'updated_at', 'last_access_at'],
  system_access_audit: ['owner_id', 'id', 'actor_id', 'actor_name', 'action', 'target_name', 'details', 'created_at'],
  customers: ['owner_id', 'id', 'name', 'source', 'source_id', 'document', 'active', 'payload', 'updated_at'],
  integration_records: ['owner_id', 'kind', 'id', 'customer_id', 'payload', 'updated_at'],
  import_history: ['owner_id', 'id', 'kind', 'count', 'created_at'],
  connection_secrets: ['owner_id', 'provider', 'sealed', 'updated_at'],
  sync_state: ['owner_id', 'resource', 'period', 'status', 'count', 'upstream_status', 'error_message', 'updated_at'],
  record_reviews: ['owner_id', 'kind', 'record_id', 'customer_id', 'payload', 'updated_at'],
  report_notes: ['owner_id', 'customer_id', 'start_date', 'end_date', 'payload', 'updated_at'],
  process_runs: ['owner_id', 'id', 'sector', 'payload', 'revision', 'created_at', 'updated_at'],
  process_files: ['owner_id', 'id', 'run_id', 'step_id', 'object_key', 'name', 'mime', 'size', 'actor', 'created_at'],
  recruitment_items: ['owner_id', 'kind', 'id', 'payload', 'revision', 'updated_at'],
} as const satisfies Record<string, readonly string[]>;

export type LegacyTable = keyof typeof LEGACY_COLUMNS;
export const legacyTables = Object.keys(LEGACY_COLUMNS) as LegacyTable[];
export const isLegacyTable = (name: string): name is LegacyTable => Object.hasOwn(LEGACY_COLUMNS, name);

/** Tabelas sem destino no PostgreSQL: aparecem no relatório como não migradas. */
export const UNMIGRATED_TABLES: readonly LegacyTable[] = ['import_history'];

// ───────────────────────────── leitura das colunas ─────────────────────────────

export class InvalidValue extends Error {}

/** Texto da coluna; `null`/ausente → `null`. Número vira texto (o D1 é tipado por valor, não por coluna). */
export function text(row: D1Row, column: string): string | null {
  const v = row[column];
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'bigint') return String(v);
  if (v instanceof Uint8Array) return Buffer.from(v).toString('utf8');
  throw new InvalidValue(`coluna ${column} com tipo inesperado`);
}

export function requiredText(row: D1Row, column: string): string {
  const v = text(row, column);
  if (v === null) throw new InvalidValue(`coluna ${column} vazia`);
  return v;
}

export function integer(row: D1Row, column: string): number | null {
  const v = row[column];
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^-?\d+$/.test(v.trim()) ? Number(v) : NaN;
  if (!Number.isSafeInteger(n)) throw new InvalidValue(`coluna ${column} não é um número inteiro`);
  return n;
}

/** `payload`/`permissions`/`details`: JSON em texto (ou já objeto, no export JSON). */
export function jsonColumn(row: D1Row, column: string): unknown {
  const v = row[column];
  if (typeof v !== 'string') {
    if (v !== null && typeof v === 'object' && !(v instanceof Uint8Array)) return v;
    throw new InvalidValue(`coluna ${column} sem JSON`);
  }
  try {
    return JSON.parse(v);
  } catch {
    throw new InvalidValue(`coluna ${column} com JSON ilegível`);
  }
}

export const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** O PostgreSQL não aceita o caractere nulo (U+0000) em texto nem em jsonb. */
export function containsNul(value: unknown, depth = 0): boolean {
  if (depth > 20) return false;
  if (typeof value === 'string') return value.includes('\u0000');
  if (Array.isArray(value)) return value.some((v) => containsNul(v, depth + 1));
  if (isRecord(value)) return Object.entries(value).some(([k, v]) => k.includes('\u0000') || containsNul(v, depth + 1));
  return false;
}

// ───────────────────────────── relatório da conversão ─────────────────────────────

export interface Rejection {
  table: LegacyTable;
  key: string;
  reason: string;
}

export interface Discard {
  table: LegacyTable;
  key: string;
  field: string;
  reason: string;
}

/** Registro do que não entrou (rejeição: a linha inteira) e do que entrou sem algum campo (descarte). */
export class ConversionLog {
  readonly rejections: Rejection[] = [];
  readonly discards: Discard[] = [];

  reject(table: LegacyTable, key: string, reason: string) {
    this.rejections.push({ table, key: displayKey(key), reason });
  }

  discard(table: LegacyTable, key: string, field: string, reason: string) {
    this.discards.push({ table, key: displayKey(key), field, reason });
  }

  rejectedCount(table: LegacyTable) {
    return this.rejections.filter((r) => r.table === table).length;
  }
}

/**
 * Chave legível para o relatório, sem dado pessoal: o id externo do candidato pode conter e-mail, que sai
 * mascarado (`a***@dominio`, RNF-14). Limitada a 120 caracteres.
 */
export function displayKey(key: string): string {
  const masked = key.replace(/[^\s:;,'"<>()]+@[^\s:;,'"<>()]+/g, (email) => maskEmail(email));
  return masked.length > 120 ? `${masked.slice(0, 117)}...` : masked;
}

/**
 * Campos que o Zod descartou na conversão (chave presente na entrada e ausente na saída), com o caminho.
 * `expected` lista os caminhos que a conversão leva para outro lugar (coluna própria) e não contam como descarte.
 */
export function droppedKeys(input: unknown, output: unknown, expected: ReadonlySet<string> = new Set(), path = ''): string[] {
  if (Array.isArray(input) && Array.isArray(output)) {
    return input.flatMap((v, i) => droppedKeys(v, output[i], expected, `${path}[${i}]`));
  }
  if (!isRecord(input) || !isRecord(output)) return [];
  const out: string[] = [];
  for (const [k, v] of Object.entries(input)) {
    const p = path ? `${path}.${k}` : k;
    const generic = p.replace(/\[\d+\]/g, '[]');
    if (expected.has(generic)) continue;
    if (!Object.hasOwn(output, k)) {
      if (v !== undefined) out.push(generic);
    } else {
      out.push(...droppedKeys(v, output[k], expected, p));
    }
  }
  return [...new Set(out)];
}
