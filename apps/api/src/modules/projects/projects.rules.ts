import { applyMarkup } from '../../shared/markup.js';
import { MAX_CENTS, MAX_TOTAL_CENTS } from '../../shared/money.js';

/** Regras puras dos projetos (docs/spec/catalogo-projetos.md, §4.3). Dinheiro sempre em centavos inteiros. */

/** RN-120: `2026-001`; acima de 999, `2026-1000`. */
export const formatProjectNumber = (year: number, seq: number) => `${year}-${String(seq).padStart(3, '0')}`;

/** Oferta ativa, de produto e fornecedor ativos, com o que o item congela (RN-125). */
export interface OfferSource {
  offerId: string;
  productId: string;
  productName: string;
  productCode: string | null;
  brand: string | null;
  categoryId: string;
  categoryName: string;
  categorySort: number;
  supplierId: string;
  supplierName: string;
  supplierCode: string | null;
  /** O custo: a venda é ele × markup (RN-134). */
  priceCents: number;
  /** Do produto, ou do grupo dele, ou 1,0 (RN-138). */
  markupMillis: number;
  markupGroupName: string | null;
}

export interface ItemValues {
  productId: string;
  supplierOfferId: string | null;
  supplierId: string;
  productName: string;
  productCode: string | null;
  brand: string | null;
  categoryId: string;
  categoryName: string;
  categorySort: number;
  supplierName: string;
  supplierCode: string | null;
  quantity: number;
  unitCostCents: number;
  markupMillis: number;
  markupGroupName: string | null;
  /** Custo × markup. */
  catalogUnitPriceCents: number;
  unitPriceCents: number;
  includedGold: boolean;
  includedPremium: boolean;
  sortOrder: number;
}

export interface ItemInput {
  productId: string;
  supplierOfferId?: string;
  quantity: number;
  markupMillis?: number;
  unitPriceCents?: number;
  includedGold: boolean;
  includedPremium: boolean;
}

export interface FieldError {
  field: string;
  message: string;
}

/** RN-126: editado = diferente do preço de catálogo congelado. */
export const isOverridden = (item: Pick<ItemValues, 'unitPriceCents' | 'catalogUnitPriceCents'>) => item.unitPriceCents !== item.catalogUnitPriceCents;

/** RN-124: a mais barata; no empate, pelo nome do fornecedor e pelo id. */
export function cheapest<T extends { offerId: string; supplierName: string; priceCents: number }>(offers: readonly T[]): T | undefined {
  return [...offers].sort((a, b) => a.priceCents - b.priceCents || a.supplierName.localeCompare(b.supplierName, 'pt-BR') || (a.offerId < b.offerId ? -1 : 1))[0];
}

/** O item continua com a cópia congelada: mesmo produto e a mesma oferta (ou nenhuma informada). */
export const keepsSnapshot = (current: ItemValues | undefined, input: ItemInput): current is ItemValues =>
  current !== undefined && (input.supplierOfferId === undefined || input.supplierOfferId === current.supplierOfferId);

/**
 * Nova lista de itens, na ordem recebida. Item que continua preserva a cópia (RN-125), mesmo que o catálogo tenha mudado
 * ou a oferta tenha sido desativada. Item novo, ou com outro fornecedor, copia a oferta escolhida, ou a mais barata.
 * `markupMillis` ausente = o do item, ou, em item novo, o do catálogo. `unitPriceCents` ausente = custo × markup.
 */
export function planItems(current: readonly ItemValues[], inputs: readonly ItemInput[], offers: readonly OfferSource[]): { items: ItemValues[]; errors: FieldError[] } {
  const byProduct = new Map(current.map((item) => [item.productId, item]));
  const items: ItemValues[] = [];
  const errors: FieldError[] = [];
  /** RN-134: o preço de catálogo é sempre custo × markup. */
  const add = (index: number, item: Omit<ItemValues, 'catalogUnitPriceCents' | 'unitPriceCents'>, unitPriceCents: number | undefined) => {
    const catalogUnitPriceCents = applyMarkup(item.unitCostCents, item.markupMillis);
    if (catalogUnitPriceCents > MAX_CENTS) errors.push({ field: `body.items.${index}.markupMillis`, message: 'O valor unitário passa do limite de R$ 9.999.999.999,99.' });
    else items.push({ ...item, catalogUnitPriceCents, unitPriceCents: unitPriceCents ?? catalogUnitPriceCents });
  };
  inputs.forEach((input, index) => {
    const own = { quantity: input.quantity, includedGold: input.includedGold, includedPremium: input.includedPremium, sortOrder: index };
    const existing = byProduct.get(input.productId);
    if (keepsSnapshot(existing, input)) {
      add(index, { ...existing, ...own, markupMillis: input.markupMillis ?? existing.markupMillis }, input.unitPriceCents);
      return;
    }
    const available = offers.filter((o) => o.productId === input.productId);
    const offer = input.supplierOfferId === undefined ? cheapest(available) : available.find((o) => o.offerId === input.supplierOfferId);
    if (!offer) {
      errors.push(
        available.length > 0
          ? { field: `body.items.${index}.supplierOfferId`, message: 'Oferta não encontrada ou inativa.' }
          : { field: `body.items.${index}.productId`, message: 'Produto não encontrado, inativo ou sem oferta ativa.' },
      );
      return;
    }
    const { offerId, priceCents, ...snapshot } = offer;
    add(index, { ...snapshot, ...own, supplierOfferId: offerId, unitCostCents: priceCents, markupMillis: input.markupMillis ?? snapshot.markupMillis }, input.unitPriceCents);
  });
  return { items, errors };
}

/** RN-128. O banco calcula os mesmos valores nas colunas geradas. */
export function subtotals(items: readonly Pick<ItemValues, 'quantity' | 'unitPriceCents' | 'includedGold' | 'includedPremium'>[]) {
  const sum = (included: 'includedGold' | 'includedPremium') => items.reduce((total, i) => total + (i[included] ? i.quantity * i.unitPriceCents : 0), 0);
  return { subtotalGoldCents: sum('includedGold'), subtotalPremiumCents: sum('includedPremium') };
}

/** Valor unitário e total de um pacote cabem no banco? Acima disso, a gravação é recusada. */
export function fitsTotals(items: readonly ItemValues[]): boolean {
  if (items.some((i) => i.catalogUnitPriceCents > MAX_CENTS)) return false;
  const { subtotalGoldCents, subtotalPremiumCents } = subtotals(items);
  return Math.max(subtotalGoldCents, subtotalPremiumCents) <= MAX_TOTAL_CENTS;
}

export interface RefreshedItem {
  productId: string;
  productName: string;
  oldCatalogUnitPriceCents: number;
  catalogUnitPriceCents: number;
  oldUnitPriceCents: number;
  unitPriceCents: number;
}

/** RN-127: só os preços mudam: relê o custo e aplica o markup do item. O editado fica; item sem oferta ativa não muda e volta em `unavailable`. */
export function refreshPrices(current: readonly ItemValues[], offers: readonly OfferSource[]) {
  const byId = new Map(offers.map((o) => [o.offerId, o]));
  const changed: RefreshedItem[] = [];
  const unavailable: { productId: string; productName: string; supplierName: string }[] = [];
  const items = current.map((item) => {
    const offer = item.supplierOfferId === null ? undefined : byId.get(item.supplierOfferId);
    if (!offer) {
      unavailable.push({ productId: item.productId, productName: item.productName, supplierName: item.supplierName });
      return item;
    }
    if (offer.priceCents === item.unitCostCents) return item;
    const catalogUnitPriceCents = applyMarkup(offer.priceCents, item.markupMillis);
    const next = { ...item, unitCostCents: offer.priceCents, catalogUnitPriceCents, unitPriceCents: isOverridden(item) ? item.unitPriceCents : catalogUnitPriceCents };
    changed.push({
      productId: item.productId,
      productName: item.productName,
      oldCatalogUnitPriceCents: item.catalogUnitPriceCents,
      catalogUnitPriceCents: next.catalogUnitPriceCents,
      oldUnitPriceCents: item.unitPriceCents,
      unitPriceCents: next.unitPriceCents,
    });
    return next;
  });
  return { items, changed, unavailable };
}

/**
 * Itens agrupados pela categoria principal: categorias por `categorySort`, itens por `sortOrder`. Itens da mesma categoria
 * congelados em datas diferentes podem ter nome ou ordem diferentes: vale a cópia do primeiro item do grupo.
 */
export function groupByCategory<T extends Pick<ItemValues, 'categoryId' | 'categoryName' | 'categorySort' | 'sortOrder'>>(items: readonly T[]) {
  const groups = new Map<string, { categoryId: string; categoryName: string; categorySort: number; items: T[] }>();
  for (const item of [...items].sort((a, b) => a.sortOrder - b.sortOrder)) {
    const group = groups.get(item.categoryId);
    if (group) group.items.push(item);
    else groups.set(item.categoryId, { categoryId: item.categoryId, categoryName: item.categoryName, categorySort: item.categorySort, items: [item] });
  }
  return [...groups.values()].sort((a, b) => a.categorySort - b.categorySort || a.categoryName.localeCompare(b.categoryName, 'pt-BR') || (a.categoryId < b.categoryId ? -1 : 1));
}
