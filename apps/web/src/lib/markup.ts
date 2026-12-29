/** Markup na tela: milésimos inteiros no estado e na API (`1600` = 1,6); o texto existe só na borda (RN-134). */

export const MARKUP_ERROR = 'Use um número de 1 a 99,999, como 1,6.';
/** Produto sem grupo e sem valor próprio. */
export const NO_MARKUP = 1000;

const plain = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 3 });

/** `1600` → `1,6`. */
export const formatMarkup = (millis: number): string => plain.format(millis / 1000);

/** `1,6`, `1.6` ou `1,600` → `1600`; `null` fora de 1 a 99,999 ou com mais de três casas. */
export function parseMarkup(text: string): number | null {
  const match = /^(\d{1,2})(?:[.,](\d{1,3}))?$/.exec(text.trim());
  const millis = match ? Number(match[1]! + (match[2] ?? '').padEnd(3, '0')) : 0;
  return millis >= 1000 ? millis : null;
}

/** Custo × markup em centavos, com a metade para cima: a mesma conta da API. O produto passa de 2^53, daí o `BigInt`. */
export const applyMarkup = (costCents: number, millis: number): number => Number((BigInt(costCents) * BigInt(millis) + 500n) / 1000n);
