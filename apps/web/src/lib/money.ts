/** Dinheiro na tela: sempre centavos inteiros no estado e na API (RN-105); o texto existe só na borda. */

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const plain = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** O maior valor da API (`numeric(12,2)`). */
export const MAX_CENTS = 999_999_999_999;

/** `123456` → `R$ 1.234,56`. */
export const formatBrl = (cents: number): string => brl.format(cents / 100);

/** `123456` → `1.234,56`, para o campo de preço. */
export const toPriceInput = (cents: number): string => plain.format(cents / 100);

/** Milhar com ponto (em grupos certos) ou sem separador, e até duas casas depois da vírgula. */
const PRICE = /^(\d{1,3}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/;

/**
 * Preço digitado (`1.234,56`, `1234,5`, `R$ 10`) → centavos, sem passar por número com casas decimais. `null` se não for
 * um preço: `10.50` é recusado, em vez de virar R$ 1.050,00 ou R$ 10,50 por adivinhação.
 */
export function parsePrice(text: string): number | null {
  const match = PRICE.exec(text.replace(/^\s*R\$/i, '').trim());
  if (!match) return null;
  const cents = Number(match[1]!.replaceAll('.', '') + (match[2] ?? '').padEnd(2, '0'));
  return cents <= MAX_CENTS ? cents : null;
}
