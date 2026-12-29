import { z } from 'zod';

/**
 * Markup em milésimos inteiros (`1600` = 1,6), na API, no código e no banco: a venda é custo × markup, sem ponto flutuante
 * (docs/spec/catalogo-projetos.md, RN-134).
 */
export const MIN_MARKUP = 1000;
export const MAX_MARKUP = 99_999;
/** Produto sem grupo e sem valor próprio: a venda é o próprio preço do fornecedor. */
export const NO_MARKUP = 1000;

export const markupSchema = z.number().int().min(MIN_MARKUP, 'O markup mínimo é 1.').max(MAX_MARKUP, 'O markup máximo é 99,999.');

/** Custo × markup, em centavos, com a metade para cima. O produto passa de 2^53: a conta é em `BigInt`. */
export const applyMarkup = (costCents: number, markupMillis: number): number => Number((BigInt(costCents) * BigInt(markupMillis) + 500n) / 1000n);
