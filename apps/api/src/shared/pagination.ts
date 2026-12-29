import { z } from 'zod';
import { Errors } from './errors.js';

/** `?limit=1..100` (padrão 50) e `&cursor=<opaco>` — SPEC §8.1. */
export const limitSchema = z.coerce.number().int().min(1).max(100).default(50);
/** O cursor leva a chave de ordenação inteira: cabe um nome de 250 caracteres fora do ASCII (3 bytes cada, em base64). */
export const cursorSchema = z.string().min(1).max(2048);

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** Cursor opaco: os valores da chave de ordenação da última linha, em JSON base64url. */
export function encodeCursor(values: readonly string[]): string {
  return Buffer.from(JSON.stringify(values), 'utf8').toString('base64url');
}

/** Decodifica e valida o cursor. Qualquer adulteração vira 400, nunca 500. */
export function decodeCursor(cursor: string, size: number): string[] {
  try {
    const parsed: unknown = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(parsed) && parsed.length === size && parsed.every((v) => typeof v === 'string')) return parsed as string[];
  } catch {
    // cai no erro abaixo
  }
  throw Errors.validation('Cursor de paginação inválido. Recomece a listagem.', { fields: [{ field: 'querystring.cursor', message: 'Cursor inválido.' }] });
}

/**
 * Monta a página a partir de `limit + 1` linhas lidas: a linha extra só indica que há próxima página.
 */
export function toPage<T>(rows: T[], limit: number, keyOf: (row: T) => readonly string[]): Page<T> {
  const items = rows.slice(0, limit);
  const last = items.at(-1);
  return { items, nextCursor: rows.length > limit && last ? encodeCursor(keyOf(last)) : null };
}
