import { applyMarkup, formatMarkup, MARKUP_ERROR, parseMarkup } from '../../lib/markup.ts';
import { formatBrl, parsePrice, toPriceInput } from '../../lib/money.ts';
import { rebaseParts, type Rebased } from '../../lib/rebase.ts';
import type { CreateProject, FoundProduct, Project, UpdateProject } from './api.ts';

/** Regras puras da tela do projeto (`docs/spec/catalogo-projetos.md` §4.3). Dinheiro sempre em centavos inteiros. */

const byName = new Intl.Collator('pt-BR');

export const MAX_ITEMS = 500;
export const MAX_QUANTITY = 100_000;

/** A oferta copiada para o item (RN-125): `priceCents` é o custo congelado. */
export type ItemOffer = { id: string | null; supplierName: string; supplierCode: string | null; priceCents: number };

export type DraftItem = {
  productId: string;
  name: string;
  code: string | null;
  brand: string | null;
  categoryId: string;
  categoryName: string;
  offer: ItemOffer;
  /** RN-121: só estado da tela. Desmarcado, o item continua na grade, com o que foi digitado, até salvar. */
  included: boolean;
  quantity: string;
  /** O digitado, e o que a API usaria sem ele: o já salvo no item ou, em item novo, o do catálogo (RN-138). */
  markup: string;
  defaultMarkup: number;
  markupGroup: string | null;
  price: string;
  /** Enquanto o markup do grupo está incompleto: o valor unitário tinha sido editado à mão. */
  keepPrice?: boolean;
  gold: boolean;
  premium: boolean;
  /** Item ainda não salvo: as ofertas que a busca mostrou, para trocar de fornecedor depois de a busca mudar. */
  product?: FoundProduct;
};

export type ProjectTexts = {
  name: string;
  customerId: string | null;
  customerName: string;
  address: string;
  contact: string;
  attention: string;
  email: string;
  apartments: string;
  notes: string;
};
export type ProjectDraft = ProjectTexts & { items: DraftItem[] };

export const EMPTY_TEXTS: ProjectTexts = { name: '', customerId: null, customerName: '', address: '', contact: '', attention: '', email: '', apartments: '', notes: '' };

const PARTS: readonly (readonly [keyof ProjectTexts, string])[] = [
  ['name', 'Nome do projeto'],
  ['customerId', 'Cliente vinculado'],
  ['customerName', 'Nome do cliente'],
  ['address', 'Endereço'],
  ['contact', 'Contato'],
  ['attention', 'Aos cuidados de'],
  ['email', 'E-mail'],
  ['apartments', 'Apartamentos'],
  ['notes', 'Observações'],
];

export function draftOf(project: Project): ProjectDraft {
  const { customer } = project;
  return {
    name: project.name,
    customerId: customer.customerId,
    customerName: customer.name,
    address: customer.address ?? '',
    contact: customer.contact ?? '',
    attention: customer.attention ?? '',
    email: customer.email ?? '',
    apartments: customer.apartmentsCount === null ? '' : String(customer.apartmentsCount),
    notes: project.notes ?? '',
    items: project.groups.flatMap((group) =>
      group.items.map((item) => ({
        productId: item.productId,
        name: item.productName,
        code: item.productCode,
        brand: item.brand,
        categoryId: group.categoryId,
        categoryName: group.categoryName,
        offer: { id: item.supplierOfferId, supplierName: item.supplierName, supplierCode: item.supplierCode, priceCents: item.unitCostCents },
        included: true,
        quantity: String(item.quantity),
        markup: formatMarkup(item.markupMillis),
        defaultMarkup: item.markupMillis,
        markupGroup: item.markupGroupName,
        price: toPriceInput(item.unitPriceCents),
        gold: item.includedGold,
        premium: item.includedPremium,
      })),
    ),
  };
}

type CatalogOffer = FoundProduct['offers'][number];
export const offerOf = (offer: CatalogOffer): ItemOffer => ({ id: offer.offerId, supplierName: offer.supplierName, supplierCode: offer.supplierCode, priceCents: offer.priceCents });

/** RN-124: o item novo entra com a oferta mais barata. Os pacotes ficam para a pessoa escolher (RN-123). */
export function newItem(product: FoundProduct): DraftItem {
  const offer = offerOf(product.offers.find((o) => o.offerId === product.cheapestOfferId) ?? product.offers[0]!);
  return {
    productId: product.productId,
    name: product.name,
    code: product.manufacturerCode,
    brand: product.brand,
    categoryId: product.categoryId,
    categoryName: product.categoryName,
    offer,
    included: true,
    quantity: '1',
    markup: formatMarkup(product.markupMillis),
    defaultMarkup: product.markupMillis,
    markupGroup: product.markupGroupName,
    price: toPriceInput(applyMarkup(offer.priceCents, product.markupMillis)),
    gold: false,
    premium: false,
    product,
  };
}

type Priced = Pick<DraftItem, 'offer' | 'markup' | 'price'>;
/** RN-134: custo × markup; `null` enquanto o markup digitado não vale. */
export function salePrice(item: Pick<Priced, 'offer' | 'markup'>): number | null {
  const markup = parseMarkup(item.markup);
  return markup === null ? null : applyMarkup(item.offer.priceCents, markup);
}
/** RN-126: o valor unitário digitado é diferente de custo × markup. */
export const isPriceEdited = (item: Priced) => parsePrice(item.price) !== salePrice(item);

/** O item com outro custo ou markup, e a venda recalculada. Com o markup incompleto, o valor fica como estava. */
export function reprice(item: DraftItem, patch: Partial<Pick<DraftItem, 'offer' | 'markup'>>): DraftItem {
  const next = { ...item, ...patch, keepPrice: false };
  const price = salePrice(next);
  return price === null ? next : { ...next, price: toPriceInput(price) };
}

/** Os grupos de markup dos itens incluídos (`null` = sem grupo), com o valor comum a todos, ou `null` se diferem. */
export function markupGroups(items: readonly DraftItem[]): { name: string | null; count: number; markup: string | null }[] {
  const groups = new Map<string | null, DraftItem[]>();
  for (const item of items) if (item.included) groups.set(item.markupGroup, [...(groups.get(item.markupGroup) ?? []), item]);
  return [...groups]
    .map(([name, own]) => ({ name, count: own.length, markup: own.every((item) => parseMarkup(item.markup) === parseMarkup(own[0]!.markup)) ? own[0]!.markup : null }))
    .sort((a, b) => (a.name === null ? 1 : b.name === null ? -1 : byName.compare(a.name, b.name)));
}
/** RN-135: aplica um markup a todos os incluídos de um grupo. O valor unitário editado à mão fica. */
export const applyGroupMarkup = (items: readonly DraftItem[], group: string | null, markup: string): DraftItem[] =>
  items.map((item) => {
    if (!item.included || item.markupGroup !== group) return item;
    const keepPrice = parseMarkup(item.markup) === null ? (item.keepPrice ?? false) : isPriceEdited(item);
    return keepPrice ? { ...item, markup, keepPrice } : reprice(item, { markup });
  });

function wholeNumber(text: string, min: number, max: number): number | null {
  if (!/^\d{1,6}$/.test(text.trim())) return null;
  const value = Number(text);
  return value >= min && value <= max ? value : null;
}
export const parseQuantity = (text: string) => wholeNumber(text, 1, MAX_QUANTITY);

export type ItemErrors = { quantity?: string; markup?: string; price?: string; packages?: string };
export function itemErrors(item: DraftItem): ItemErrors {
  if (!item.included) return {};
  return {
    ...(parseQuantity(item.quantity) === null ? { quantity: 'Use um número inteiro de 1 a 100.000.' } : {}),
    ...(parseMarkup(item.markup) === null ? { markup: MARKUP_ERROR } : {}),
    ...(parsePrice(item.price) === null ? { price: 'Use um valor como 1.234,56.' } : {}),
    ...(item.gold || item.premium ? {} : { packages: 'Escolha Gold, Premium ou os dois.' }),
  };
}

/** O que a tela confere nos dados; o formato do e-mail e os tamanhos são da API. As chaves são as do corpo. */
export function textErrors(draft: ProjectTexts): Record<string, string> {
  return {
    ...(draft.name.trim() ? {} : { name: 'Preencha este campo.' }),
    ...(draft.customerName.trim() ? {} : { 'customer.name': 'Preencha este campo.' }),
    ...(draft.apartments.trim() && wholeNumber(draft.apartments, 0, 100_000) === null ? { 'customer.apartmentsCount': 'Use um número inteiro de 0 a 100.000.' } : {}),
  };
}

export const includedItems = (draft: Pick<ProjectDraft, 'items'>) => draft.items.filter((item) => item.included);

/** Quantidade × valor unitário; `null` enquanto um dos dois não vale. */
export function itemTotal(item: Pick<DraftItem, 'quantity' | 'price'>): number | null {
  const quantity = parseQuantity(item.quantity);
  const price = parsePrice(item.price);
  return quantity === null || price === null ? null : quantity * price;
}

/** RN-128, enquanto a pessoa edita; depois de salvar, valem os da API. Item com erro não entra. */
export function subtotals(items: readonly DraftItem[]) {
  const sum = (tier: 'gold' | 'premium') => items.reduce((total, item) => total + (item.included && item[tier] ? (itemTotal(item) ?? 0) : 0), 0);
  return { gold: sum('gold'), premium: sum('premium') };
}

const comparable = (item: DraftItem | undefined) =>
  item?.included ? JSON.stringify([item.offer.id, parseQuantity(item.quantity) ?? item.quantity, parseMarkup(item.markup) ?? item.markup, parsePrice(item.price) ?? item.price, item.gold, item.premium]) : null;

/** Há alteração por salvar? `1000` e `1.000,00` são o mesmo preço; item marcado e desmarcado não conta. */
export function isDirty(draft: ProjectDraft, saved: ProjectDraft): boolean {
  if (PARTS.some(([key]) => (draft[key] ?? '').trim() !== (saved[key] ?? '').trim())) return true;
  const mine = includedItems(draft);
  const theirs = new Map(includedItems(saved).map((item) => [item.productId, item]));
  return mine.length !== theirs.size || mine.some((item) => comparable(item) !== comparable(theirs.get(item.productId)));
}

export function textsBody(draft: ProjectTexts): CreateProject {
  const optional = (text: string) => text.trim() || null;
  return {
    name: draft.name,
    customer: {
      customerId: draft.customerId,
      name: draft.customerName,
      address: optional(draft.address),
      contact: optional(draft.contact),
      attention: optional(draft.attention),
      email: optional(draft.email),
      apartmentsCount: wholeNumber(draft.apartments, 0, 100_000),
    },
    notes: optional(draft.notes),
  };
}

/** Chame só sem erros. O markup vai só quando não é o que a API já usaria, e o preço, só quando foi editado: assim, um item novo congela o preço do momento de salvar. */
export function toBody(draft: ProjectDraft, revision: number): UpdateProject {
  return {
    ...textsBody(draft),
    revision,
    items: includedItems(draft).map((item) => {
      const markup = parseMarkup(item.markup)!;
      return {
        productId: item.productId,
        ...(item.offer.id ? { supplierOfferId: item.offer.id } : {}),
        quantity: parseQuantity(item.quantity)!,
        ...(markup === item.defaultMarkup ? {} : { markupMillis: markup }),
        ...(isPriceEdited(item) ? { unitPriceCents: parsePrice(item.price)! } : {}),
        includedGold: item.gold,
        includedPremium: item.premium,
      };
    }),
  };
}

/** Itens que foram com o preço da tela e voltaram com outro: alguém mudou o catálogo entre a busca e o salvar. */
export function repricedMessage(sent: ProjectDraft, saved: ProjectDraft): string {
  const before = new Map(includedItems(sent).map((item) => [item.productId, item]));
  const changed = saved.items.flatMap((item) => {
    const old = before.get(item.productId);
    if (!old || isPriceEdited(old)) return [];
    const [from, to] = [salePrice(old), salePrice(item)];
    return from === null || to === null || from === to ? [] : [`${item.name} (${formatBrl(from)} → ${formatBrl(to)})`];
  });
  return changed.length ? ` O preço mudou no catálogo e foi salvo o atual: ${labelsOf(changed).join(', ')}. Confira os subtotais.` : '';
}

/** O item que as duas versões têm, campo a campo: o que a pessoa não mexeu passa a ser o atual. */
function mergeItem(was: DraftItem | undefined, mine: DraftItem, current: DraftItem): DraftItem {
  const pick = <K extends 'quantity' | 'markup' | 'gold' | 'premium'>(key: K) => (was && mine[key] === was[key] ? current[key] : mine[key]);
  const ownOffer = mine.offer.id !== current.offer.id && mine.offer.id !== was?.offer.id;
  const edited = isPriceEdited(mine);
  const ownPrice = ownOffer || (was ? mine.price !== was.price : edited);
  const next = { ...current, offer: ownOffer ? mine.offer : current.offer, markup: ownOffer ? mine.markup : pick('markup') };
  // Valor meu, mas calculado: refaz a conta com o custo e o markup que ficaram.
  const price = !ownPrice ? current.price : edited ? mine.price : reprice(next, {}).price;
  return { ...next, price, quantity: pick('quantity'), gold: pick('gold'), premium: pick('premium') };
}

const labelsOf = (names: string[]) => (names.length > 3 ? [`${names.length} itens`] : names);

/**
 * Reaplica o rascunho sobre a versão atual (ADR-013 §2.5): depois de um `409`, sem perder a grade, e depois de salvar,
 * para guardar o que foi digitado enquanto a gravação corria.
 */
export function rebaseProject(opened: ProjectDraft, mine: ProjectDraft, current: ProjectDraft): Rebased<ProjectDraft> {
  const texts = rebaseParts<ProjectTexts>(opened, mine, current, PARTS);
  const openedById = new Map(opened.items.map((item) => [item.productId, item]));
  const mineById = new Map(mine.items.map((item) => [item.productId, item]));
  const currentById = new Map(current.items.map((item) => [item.productId, item]));
  const changed: string[] = [];
  const kept: string[] = [];
  const items: DraftItem[] = [];
  for (const id of new Set([...currentById.keys(), ...mineById.keys()])) {
    const was = openedById.get(id);
    const ours = mineById.get(id);
    const theirs = currentById.get(id);
    const name = (theirs ?? ours)!.name;
    const oursChanged = comparable(ours) !== comparable(was);
    if (comparable(theirs) !== comparable(was)) {
      changed.push(name);
      if (oursChanged && comparable(ours) !== comparable(theirs)) kept.push(name);
    }
    if (!oursChanged) {
      if (theirs) items.push(theirs);
      else if (ours && !ours.included) items.push(ours);
    } else if (!theirs) items.push(ours!);
    else if (!ours?.included) items.push({ ...theirs, included: false });
    else items.push(mergeItem(was?.included ? was : undefined, ours, theirs));
  }
  return { draft: { ...texts.draft, items }, changedElsewhere: [...texts.changedElsewhere, ...labelsOf(changed)], keptMine: [...texts.keptMine, ...labelsOf(kept)] };
}

// ───────────────────────────── grade ─────────────────────────────

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

/** Uma linha da grade: um item do projeto ou um produto do catálogo que ainda não está nele. */
export type GridRow = { productId: string; name: string; item: DraftItem | null; product: FoundProduct | null };
export type GridGroup = { categoryId: string; categoryName: string; included: number; rows: GridRow[] };

/** Junta duas listas ordenadas de categorias sem trocar a ordem de nenhuma. */
function mergeOrder(found: readonly string[], own: readonly string[]): string[] {
  const order: string[] = [];
  const add = (id: string) => {
    if (!order.includes(id)) order.push(id);
  };
  for (const id of own) {
    const at = found.indexOf(id);
    if (at >= 0) found.slice(0, at).forEach(add);
    add(id);
  }
  found.forEach(add);
  return order;
}

/**
 * A grade por categoria principal. Com o catálogo à vista, as linhas seguem o nome: marcar um produto não o tira do lugar.
 * Só com os itens do projeto, seguem a ordem do documento.
 */
export function gridGroups(items: readonly DraftItem[], found: readonly FoundProduct[] | null, q: string): GridGroup[] {
  const own = new Set(items.map((item) => item.productId));
  const foundIds = new Set(found?.map((product) => product.productId));
  const text = fold(q.trim());
  const matches = (item: DraftItem) => foundIds.has(item.productId) || [item.name, item.brand, item.code, item.offer.supplierCode].some((value) => value !== null && fold(value).includes(text));
  const rows = [
    ...items.filter(matches).map((item) => ({ categoryId: item.categoryId, categoryName: item.categoryName, row: { productId: item.productId, name: item.name, item, product: null } })),
    ...(found ?? [])
      .filter((product) => !own.has(product.productId))
      .map((product) => ({ categoryId: product.categoryId, categoryName: product.categoryName, row: { productId: product.productId, name: product.name, item: null, product } })),
  ];
  const order = mergeOrder([...new Set(found?.map((product) => product.categoryId))], [...new Set(items.map((item) => item.categoryId))]);
  return order.flatMap((categoryId) => {
    const inside = rows.filter((entry) => entry.categoryId === categoryId);
    if (!inside.length) return [];
    const sorted = inside.map((entry): GridRow => entry.row);
    if (found) sorted.sort((a, b) => byName.compare(a.name, b.name));
    return [{ categoryId, categoryName: inside[0]!.categoryName, included: sorted.filter((row) => row.item?.included).length, rows: sorted }];
  });
}
