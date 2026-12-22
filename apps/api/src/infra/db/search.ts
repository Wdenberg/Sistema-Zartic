import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

/**
 * Busca por parte de um texto no PostgreSQL, sem extensão (`unaccent`, `pg_trgm`): `translate()` tira o acento das
 * letras do português (e de outras latinas comuns) na coluna, e o termo chega sem acento, então "jose" acha "José".
 * O `ilike` ignora maiúsculas. Sem índice: a busca roda dentro do recorte da organização.
 */

/** Escapa `\`, `%` e `_` para LIKE/ILIKE (o escape padrão do PostgreSQL é `\`). */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, (c) => `\\${c}`);
}

/** Tira acentos e cedilha (decomposição NFD sem as marcas). */
export function foldAccents(text: string): string {
  return text.normalize('NFD').replace(/\p{M}+/gu, '');
}

/** Letras com acento que o `translate()` troca pela letra sem acento, na mesma posição de `PLAIN`. */
export const ACCENTED = 'ÁÀÂÃÄÅáàâãäåÉÈÊËéèêëÍÌÎÏíìîïÓÒÔÕÖóòôõöÚÙÛÜúùûüÇçÑñÝýÿ';
export const PLAIN = [...ACCENTED].map(foldAccents).join('');

/** `coluna` contém `term`, sem diferenciar maiúsculas nem acentos, com `%`, `_` e `\` literais. */
export function containsFolded(column: SQLWrapper, term: string): SQL {
  return sql`translate(${column}, ${ACCENTED}, ${PLAIN}) ilike ${`%${escapeLike(foldAccents(term))}%`}`;
}
