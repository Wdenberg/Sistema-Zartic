import { z } from 'zod';

/**
 * Dinheiro (RN-105): centavos inteiros na API e no código, `numeric(12,2)` no banco. A conversão é feita só com texto e
 * inteiros, sem conta em ponto flutuante, e nunca arredonda: valor com mais de 2 casas é erro.
 */

/** O maior valor de `numeric(12,2)`: 9.999.999.999,99. Bem abaixo de `Number.MAX_SAFE_INTEGER`. */
export const MAX_CENTS = 999_999_999_999;

/** O maior valor de `numeric(14,2)`, usado nos totais: 999.999.999.999,99. */
export const MAX_TOTAL_CENTS = 99_999_999_999_999;

const isCents = (value: number, max = MAX_CENTS) => Number.isInteger(value) && value >= 0 && value <= max;

/** Valor monetário na API: inteiro em centavos, maior ou igual a zero. */
export const centsSchema = z.number().int().min(0).max(MAX_CENTS);
/** Total na API: quantidade × preço, ou a soma deles. */
export const totalCentsSchema = z.number().int().min(0).max(MAX_TOTAL_CENTS);

/** Centavos → texto decimal do `numeric` (`1999` → `"19.99"`). */
export function centsToDecimal(cents: number): string {
  if (!isCents(cents)) throw new RangeError(`Valor em centavos inválido: ${cents}`);
  const digits = String(cents).padStart(3, '0');
  return `${digits.slice(0, -2)}.${digits.slice(-2)}`;
}

/** Texto decimal do `numeric` → centavos (`"19.99"` → `1999`). */
export function decimalToCents(decimal: string, max = MAX_CENTS): number {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(decimal);
  const cents = match ? Number(`${match[1]}${(match[2] ?? '').padEnd(2, '0')}`) : Number.NaN;
  if (!isCents(cents, max)) throw new RangeError(`Valor decimal inválido: ${decimal}`);
  return cents;
}

const BRL = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
/** `123456` → `R$ 1.234,56`. Só para exibir. */
export const formatBrl = (cents: number) => BRL.format(cents / 100);
