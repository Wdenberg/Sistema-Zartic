import type { Category, Product, Supplier } from './api.ts';

/** Regras de exibição do catálogo, sem tela. */

/** Limite de `sortOrder` na API. */
const MAX_SORT_ORDER = 10_000;

/** `00000000000191` → `00.000.000/0001-91` (também o CNPJ alfanumérico). */
export const formatCnpj = (document: string): string => document.replace(/^(.{2})(.{3})(.{3})(.{4})(.{2})$/, '$1.$2.$3/$4-$5');

/** O menor preço e quantos fornecedores, contando só oferta ativa de fornecedor ativo (o que vale para um projeto, RF-123). */
export function offerSummary({ offers }: Pick<Product, 'offers'>, suppliers: readonly Supplier[]): { lowestCents: number | null; suppliers: number } {
  const inactive = new Set(suppliers.filter((supplier) => !supplier.active).map((supplier) => supplier.id));
  const prices = offers.filter((offer) => offer.active && !inactive.has(offer.supplierId)).map((offer) => offer.priceCents);
  return { lowestCents: prices.length ? Math.min(...prices) : null, suppliers: prices.length };
}

/**
 * Sobe (`-1`) ou desce (`1`) uma categoria na lista (já na ordem da tela). Devolve só as que mudam de `sortOrder`: em geral
 * as duas que trocam de lugar. Valores repetidos são desfeitos, porque com eles a ordem seria a do nome.
 */
export function moveCategory(list: readonly Category[], id: string, delta: -1 | 1): { category: Category; sortOrder: number }[] {
  const from = list.findIndex((category) => category.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= list.length) return [];
  const next = [...list];
  [next[from], next[to]] = [next[to]!, next[from]!];
  let orders: number[] = [];
  for (const { sortOrder } of list) orders.push(Math.max(sortOrder, (orders.at(-1) ?? -1) + 1));
  if ((orders.at(-1) ?? 0) > MAX_SORT_ORDER) orders = list.map((_, i) => i + 1);
  return next.map((category, i) => ({ category, sortOrder: orders[i]! })).filter(({ category, sortOrder }) => category.sortOrder !== sortOrder);
}

/** RN-119: custo cotado há mais de 12 meses ou sem data. É só um aviso. */
export function isOldCost(offer: { priceDate: string | null }, now = new Date()): boolean {
  const limit = new Date(now);
  limit.setFullYear(limit.getFullYear() - 1);
  return offer.priceDate === null || offer.priceDate < limit.toISOString().slice(0, 10);
}
