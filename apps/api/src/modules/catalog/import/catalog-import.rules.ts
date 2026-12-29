import type { SheetCell, SheetRow } from '../../../infra/spreadsheet/spreadsheet.js';
import { MAX_CENTS } from '../../../shared/money.js';
import { slugify } from '../../../shared/slug.js';
import { cut, wholeCharacters } from '../../../shared/text.js';

/** Regras puras da importação de planilha (docs/spec/catalogo-projetos.md, RN-110 a RN-117). */

export const FIELDS = ['supplierCode', 'name', 'price', 'brand', 'manufacturerCode', 'ean', 'category'] as const;
export type Field = (typeof FIELDS)[number];
export const REQUIRED_FIELDS = ['supplierCode', 'name', 'price'] as const satisfies readonly Field[];
/** Campo → título da coluna, como em `Header.columns`. */
export type Mapping = Partial<Record<Field, string>>;

/** O cabeçalho é procurado nas primeiras linhas com conteúdo: planilhas costumam trazer título e data antes dele. */
export const HEADER_SEARCH_ROWS = 30;

// ───────────────────────────── preço (RN-112) ─────────────────────────────

export type PriceProblem = 'empty' | 'negative' | 'ambiguous' | 'too_large' | 'unreadable';
export type PriceResult = { cents: number } | { problem: PriceProblem };

/** Parte inteira e casas decimais → centavos, com a metade para cima. Só texto e inteiros, sem conta em `float`. */
function toCents(integer: string, decimals: string): PriceResult {
  const digits = integer.replace(/^0+(?=\d)/, '');
  if (digits.length > 12) return { problem: 'too_large' };
  const cents = Number(digits) * 100 + Number(decimals.slice(0, 2).padEnd(2, '0')) + (Number(decimals[2] ?? 0) >= 5 ? 1 : 0);
  return cents > MAX_CENTS ? { problem: 'too_large' } : { cents };
}

/** Célula numérica: o Excel guarda até 17 dígitos e mostra 15 (`1.0049999999999999` é 1,005). */
function parseNumberPrice(raw: string): PriceResult {
  const value = Number(raw);
  if (!Number.isFinite(value)) return { problem: 'unreadable' };
  if (value < 0) return { problem: 'negative' };
  if (value >= 1e12) return { problem: 'too_large' };
  if (value < 0.001) return { cents: 0 };
  const [integer = '0', decimals = ''] = value.toPrecision(15).split('.');
  return toCents(integer, decimals);
}

/**
 * Texto brasileiro (`1.234,56`, `R$ 1.234,56`) ou internacional (`1234.56`, `1,234.56`). Com os dois separadores, o último
 * é o decimal. Com um só, repetido, é milhar. Um ponto seguido de três dígitos é milhar (`1.234` = 1234, o uso no Brasil);
 * uma vírgula seguida de três é recusada como ambígua (1,234 ou 1.234?).
 */
export function parsePrice(cell: SheetCell): PriceResult {
  if (cell === null) return { problem: 'empty' };
  if (typeof cell === 'object') return parseNumberPrice(cell.number);
  let text = cell.replace(/[\s\u00a0\u202f]/g, '').replace(/^(-?)(?:R\$|BRL)/i, '$1');
  if (!text) return { problem: 'empty' };
  const negative = /^-|-$|^\(.*\)$/.test(text);
  text = text.replace(/^-|-$|^\(|\)$/g, '').replace(/^R\$/i, '');
  if (!/^\d[\d.,]*$/.test(text)) return { problem: 'unreadable' };

  const lastDot = text.lastIndexOf('.');
  const lastComma = text.lastIndexOf(',');
  let decimalAt = Math.max(lastDot, lastComma);
  if (decimalAt >= 0) {
    const separator = text.charAt(decimalAt);
    const both = lastDot >= 0 && lastComma >= 0;
    const repeated = text.indexOf(separator) !== decimalAt;
    if (both && repeated) return { problem: 'unreadable' };
    const looksLikeThousands = /^[1-9]\d{0,2}[.,]\d{3}$/.test(text);
    if (looksLikeThousands && separator === ',') return { problem: 'ambiguous' };
    if (repeated || looksLikeThousands) decimalAt = -1;
  }
  const integer = decimalAt < 0 ? text : text.slice(0, decimalAt);
  const decimals = decimalAt < 0 ? '' : text.slice(decimalAt + 1);
  if (/[.,]/.test(integer) && !/^\d{1,3}(?:\.\d{3})+$|^\d{1,3}(?:,\d{3})+$/.test(integer)) return { problem: 'unreadable' };
  const result = toCents(integer.replace(/[.,]/g, ''), decimals);
  return negative && 'cents' in result && result.cents > 0 ? { problem: 'negative' } : result;
}

export const PRICE_MESSAGES: Record<PriceProblem, string> = {
  empty: 'Preço vazio.',
  negative: 'Preço negativo.',
  ambiguous: 'Preço ambíguo: não dá para saber se a vírgula separa milhar ou centavos. Use duas casas decimais.',
  too_large: 'Preço acima do limite de R$ 9.999.999.999,99.',
  unreadable: 'Preço ilegível.',
};

// ───────────────────────────── colunas (RN-111, RN-117) ─────────────────────────────

/** Só letras e números, sem acento: "Cód. Fornecedor" = "cod fornecedor". */
const normalize = (text: string) => slugify(text, 200);

/** Títulos reconhecidos, do mais específico para o mais genérico. */
const SYNONYMS: Record<Field, string[]> = {
  supplierCode: ['codigo-do-fornecedor', 'codigo-fornecedor', 'cod-fornecedor', 'codigo-do-produto', 'codigo-produto', 'cod-produto', 'codigo', 'cod', 'sku', 'referencia', 'ref', 'item'],
  name: ['nome-do-produto', 'descricao-do-produto', 'nome', 'descricao', 'produto', 'description', 'name'],
  price: ['preco-unitario', 'valor-unitario', 'preco-de-venda', 'preco-liquido', 'preco', 'preco-r', 'valor', 'valor-r', 'vl-unitario', 'price'],
  brand: ['marca', 'fabricante', 'brand'],
  manufacturerCode: ['codigo-do-fabricante', 'codigo-fabricante', 'cod-fabricante', 'modelo', 'part-number', 'partnumber', 'pn', 'model'],
  ean: ['ean', 'ean-13', 'ean13', 'gtin', 'codigo-de-barras', 'cod-barras', 'codigo-barras'],
  category: ['categoria', 'grupo', 'linha', 'category'],
};

export const cellText = (cell: SheetCell | undefined): string => {
  if (cell === null || cell === undefined) return '';
  if (typeof cell === 'string') return cell;
  // Código ou EAN digitado como número: `7.891234567895E12` → `7891234567895`.
  const value = Number(cell.number);
  return Number.isSafeInteger(value) ? String(value) : cell.number;
};

/** Um título por coluna, sem repetir: coluna sem título vira "Coluna 4", e o segundo "Preço", "Preço (2)". */
export function columnTitles(row: SheetRow): string[] {
  const used = new Set<string>();
  return row.cells.map((cell, i) => {
    const base = cut(cellText(cell).replace(/\s+/g, ' ').trim(), 100) || `Coluna ${i + 1}`;
    let title = base;
    for (let n = 2; used.has(title); n++) title = `${base} (${n})`;
    used.add(title);
    return title;
  });
}

export function detectMapping(titles: readonly string[]): Mapping {
  const normalized = titles.map(normalize);
  const taken = new Set<number>();
  const mapping: Mapping = {};
  for (const field of FIELDS) {
    const index = SYNONYMS[field].map((s) => normalized.findIndex((n, i) => n === s && !taken.has(i))).find((i) => i >= 0);
    if (index === undefined) continue;
    taken.add(index);
    mapping[field] = titles[index];
  }
  return mapping;
}

export const missingFields = (mapping: Mapping): Field[] => REQUIRED_FIELDS.filter((f) => !mapping[f]);
const fits = (mapping: Mapping, titles: readonly string[]) => Object.values(mapping).every((title) => titles.includes(title));

export interface Header {
  /** Posição em `rows`. */
  index: number;
  columns: string[];
  mapping: Mapping;
}

/**
 * Cabeçalho e associação: a `preferred` (enviada ou salva), se alguma linha tiver todas as colunas dela; senão, a linha
 * com mais títulos reconhecidos; senão, a primeira com três colunas ou mais.
 */
export function findHeader(rows: readonly SheetRow[], preferred?: Mapping | null, line?: number): Header | null {
  const candidates = rows
    .slice(0, HEADER_SEARCH_ROWS)
    .map((row, index) => ({ index, row, columns: columnTitles(row) }))
    .filter(({ row }) => line === undefined || row.line === line);
  if (preferred && Object.keys(preferred).length) {
    const match = candidates.find(({ columns }) => fits(preferred, columns));
    if (match) return { index: match.index, columns: match.columns, mapping: preferred };
  }
  const scored = candidates.map((c) => ({ ...c, mapping: detectMapping(c.columns), filled: c.row.cells.filter((v) => v !== null).length }));
  const score = (mapping: Mapping) => Object.keys(mapping).length;
  const best = scored.reduce<(typeof scored)[number] | undefined>((a, b) => (!a || score(b.mapping) > score(a.mapping) ? b : a), undefined);
  const chosen = best && score(best.mapping) >= 2 ? best : (scored.find((c) => c.filled >= 3) ?? best);
  return chosen ? { index: chosen.index, columns: chosen.columns, mapping: chosen.mapping } : null;
}

// ───────────────────────────── linhas (RN-113, RN-114) ─────────────────────────────

export interface CatalogProduct {
  id: string;
  name: string;
  brand: string | null;
  manufacturerCode: string | null;
  ean: string | null;
  active: boolean;
}
export interface SupplierOffer {
  id: string;
  productId: string;
  supplierCode: string | null;
  priceCents: number;
  active: boolean;
  revision: number;
}
export interface CatalogSnapshot {
  products: readonly CatalogProduct[];
  offers: readonly SupplierOffer[];
  categories: readonly { id: string; name: string; slug: string }[];
}

export type RowStatus = 'new_offer' | 'new_product' | 'price_changed' | 'unchanged' | 'error';
export interface Suggestion {
  productId: string;
  name: string;
  brand: string | null;
}
export interface PreviewRow {
  line: number;
  status: RowStatus;
  supplierCode: string;
  name: string;
  brand: string | null;
  manufacturerCode: string | null;
  ean: string | null;
  category: string | null;
  categoryId: string | null;
  priceCents: number | null;
  oldPriceCents: number | null;
  offerId: string | null;
  productId: string | null;
  productName: string | null;
  matchedBy: 'supplierCode' | 'ean' | 'manufacturerCode' | null;
  /** A oferta estava desativada e volta a ficar ativa. */
  reactivates: boolean;
  suggestions: Suggestion[];
  error: string | null;
  warnings: string[];
}
export interface MissingOffer {
  offerId: string;
  productId: string;
  productName: string;
  supplierCode: string | null;
  priceCents: number;
}

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f-\u009f]+/g;
export const clean = (cell: SheetCell | undefined) => wholeCharacters(cellText(cell)).replace(CONTROL, ' ').replace(/\s+/g, ' ').trim();
/** Preenchimentos comuns de "não tem". */
const optional = (text: string) => (/^(?:-+|n\/?a|n[aã]o tem|sem gtin|sem ean|0+)$/i.test(text) ? null : text || null);
const pairKey = (brand: string | null, code: string | null) => (brand && code ? `${brand.toLowerCase()}\u0000${code.toLowerCase()}` : null);

/** As sugestões das linhas `new_product` entram depois, em `addSuggestions`. */
export function classifyRows(rows: readonly SheetRow[], header: Header, catalog: CatalogSnapshot): { rows: PreviewRow[]; missing: MissingOffer[] } {
  const column = (field: Field) => {
    const title = header.mapping[field];
    return title === undefined ? -1 : header.columns.indexOf(title);
  };
  const at = Object.fromEntries(FIELDS.map((f) => [f, column(f)])) as Record<Field, number>;
  const products = new Map(catalog.products.map((p) => [p.id, p]));
  const byEan = new Map(catalog.products.flatMap((p) => (p.ean ? [[p.ean, p] as const] : [])));
  const byPair = new Map(catalog.products.flatMap((p) => { const key = pairKey(p.brand, p.manufacturerCode); return key ? [[key, p] as const] : []; }));
  const offerByCode = new Map(catalog.offers.flatMap((o) => (o.supplierCode === null ? [] : [[o.supplierCode, o] as const])));
  const offerByProduct = new Map(catalog.offers.map((o) => [o.productId, o]));
  const categories = new Map(catalog.categories.flatMap((c) => [[normalize(c.name), c.id], [c.slug, c.id]] as const));

  /** Primeira linha de cada código, produto, EAN e marca + código: a planilha não pode repetir. */
  const firstLine = new Map<string, number>();
  /** Ofertas citadas na planilha, inclusive em linha com erro: não contam como ausentes. */
  const seen = new Set<string>();

  const result = rows.slice(header.index + 1).map((source): PreviewRow => {
    const text = (field: Field) => clean(source.cells[at[field]]);
    const row: PreviewRow = {
      line: source.line,
      status: 'error',
      supplierCode: cut(text('supplierCode'), 80),
      name: cut(text('name'), 250),
      brand: optional(cut(text('brand'), 80)),
      manufacturerCode: optional(cut(text('manufacturerCode'), 80)),
      ean: optional(text('ean')),
      category: optional(cut(text('category'), 80)),
      categoryId: null, priceCents: null, oldPriceCents: null, offerId: null, productId: null, productName: null, matchedBy: null,
      reactivates: false, suggestions: [], error: null, warnings: [],
    };
    const fail = (error: string): PreviewRow => ({ ...row, status: 'error', error });
    if (row.ean && !/^(\d{8}|\d{12,14})$/.test(row.ean)) {
      row.warnings.push('EAN inválido: foi ignorado.');
      row.ean = null;
    }
    if (row.category) {
      row.categoryId = categories.get(normalize(row.category)) ?? null;
      if (!row.categoryId) row.warnings.push('Categoria não encontrada no catálogo.');
    }

    const offer = offerByCode.get(row.supplierCode);
    if (offer) seen.add(offer.id);
    const ean = row.ean ? byEan.get(row.ean) : undefined;
    const pair = pairKey(row.brand, row.manufacturerCode);
    const product = offer ? products.get(offer.productId) : (ean ?? (pair ? byPair.get(pair) : undefined));
    const otherOffer = !offer && product ? offerByProduct.get(product.id) : undefined;
    if (otherOffer) seen.add(otherOffer.id);
    if (product) {
      row.productId = product.id;
      row.productName = product.name;
      row.matchedBy = offer ? 'supplierCode' : ean ? 'ean' : 'manufacturerCode';
      if (!product.active) row.warnings.push('O produto está desativado no catálogo.');
    }

    if (!row.supplierCode) return fail('Código do fornecedor vazio.');
    if (text('supplierCode').length > 80) return fail('Código do fornecedor com mais de 80 caracteres.');
    if (!row.name) return fail('Nome vazio.');
    if (text('name').length > 250) return fail('Nome com mais de 250 caracteres.');
    if (text('brand').length > 80 || text('manufacturerCode').length > 80) return fail('Marca ou código do fabricante com mais de 80 caracteres.');
    const price = parsePrice(source.cells[at.price] ?? null);
    if ('problem' in price) return fail(PRICE_MESSAGES[price.problem]);
    row.priceCents = price.cents;

    const keys: [string, string][] = [[`code:${row.supplierCode}`, 'Código do fornecedor repetido']];
    if (product) keys.push([`product:${product.id}`, 'Mesmo produto']);
    else {
      if (row.ean) keys.push([`ean:${row.ean}`, 'EAN repetido']);
      if (pair) keys.push([`pair:${pair}`, 'Marca e código do fabricante repetidos']);
    }
    for (const [key, label] of keys) {
      const line = firstLine.get(key);
      if (line !== undefined) return fail(`${label}: já aparece na linha ${line}.`);
    }
    for (const [key] of keys) firstLine.set(key, source.line);

    if (offer) {
      return { ...row, status: offer.priceCents === price.cents ? 'unchanged' : 'price_changed', offerId: offer.id, oldPriceCents: offer.priceCents, reactivates: !offer.active };
    }
    if (otherOffer) return fail(`O fornecedor já tem oferta deste produto ${otherOffer.supplierCode ? `com o código ${otherOffer.supplierCode}` : 'sem código'}. Altere o código na oferta e importe de novo.`);
    if (product) return { ...row, status: 'new_offer' };
    return { ...row, status: 'new_product' };
  });

  const missing = catalog.offers
    .filter((o) => o.active && !seen.has(o.id))
    .map((o) => ({ offerId: o.id, productId: o.productId, productName: products.get(o.productId)?.name ?? '', supplierCode: o.supplierCode, priceCents: o.priceCents }));
  return { rows: result, missing };
}

export function summarize(rows: readonly PreviewRow[], missing: readonly MissingOffer[]) {
  const count = (status: RowStatus) => rows.filter((r) => r.status === status).length;
  return {
    total: rows.length,
    newOffers: count('new_offer'),
    newProducts: count('new_product'),
    priceChanged: count('price_changed'),
    unchanged: count('unchanged'),
    errors: count('error'),
    reactivated: rows.filter((r) => r.reactivates && r.status !== 'error').length,
    missingOffers: missing.length,
  };
}
export type Summary = ReturnType<typeof summarize>;

// ───────────────────────────── nome parecido (RN-114) ─────────────────────────────

const MAX_SUGGESTIONS = 5;
/** Produtos comparados por linha: as palavras mais raras do nome escolhem quais. Mantém o custo fixo por linha. */
const MAX_CANDIDATES = 200;
const tokensOf = (text: string) => [...new Set(normalize(text).split('-').filter((t) => t.length > 1 || /\d/.test(t)))];

/**
 * Até 5 produtos ativos com palavras em comum. Palavra rara pesa mais ("VIP-1230" diz mais que "câmera"), e a nota é a
 * parte do peso total que os dois nomes compartilham (0 a 1).
 */
export function createSuggester(products: readonly CatalogProduct[]): (name: string, brand: string | null) => Suggestion[] {
  const active = products.filter((p) => p.active);
  const tokens = active.map((p) => new Set(tokensOf(`${p.name} ${p.brand ?? ''} ${p.manufacturerCode ?? ''}`)));
  const postings = new Map<string, number[]>();
  tokens.forEach((set, i) => set.forEach((t) => { const p = postings.get(t); if (p) p.push(i); else postings.set(t, [i]); }));
  const weights = new Map([...postings].map(([t, list]) => [t, Math.log(1 + (active.length + 1) / (list.length + 1))]));
  const unknownWeight = Math.log(active.length + 2);
  const weight = (token: string) => weights.get(token) ?? unknownWeight;
  const sum = (list: Iterable<string>) => { let total = 0; for (const t of list) total += weight(t); return total; };
  const totals = tokens.map(sum);
  return (name, brand) => {
    const own = tokensOf(`${name} ${brand ?? ''}`).sort((a, b) => weight(b) - weight(a));
    const ownTotal = sum(own);
    const candidates = new Set<number>();
    for (const token of own) {
      for (const i of postings.get(token) ?? []) {
        if (candidates.size >= MAX_CANDIDATES) break;
        candidates.add(i);
      }
    }
    return [...candidates]
      .map((i) => ({ i, score: (2 * sum(own.filter((t) => tokens[i]?.has(t)))) / (ownTotal + (totals[i] ?? 0)) }))
      .filter(({ score }) => score >= 0.3)
      .sort((a, b) => b.score - a.score || a.i - b.i)
      .slice(0, MAX_SUGGESTIONS)
      .flatMap(({ i }) => { const p = active[i]; return p ? [{ productId: p.id, name: p.name, brand: p.brand }] : []; });
  };
}

/**
 * Preenche `suggestions` nas linhas sem correspondência, em partes: entre uma e outra, a API atende outras requisições.
 * Produto com oferta do fornecedor, ativa ou não, fica de fora: a aplicação recusaria o vínculo (RN-101).
 */
export async function addSuggestions(rows: readonly PreviewRow[], { products, offers }: Pick<CatalogSnapshot, 'products' | 'offers'>): Promise<PreviewRow[]> {
  if (!rows.some((r) => r.status === 'new_product')) return [...rows];
  const offered = new Set(offers.map((offer) => offer.productId));
  const suggest = createSuggester(products.filter((product) => !offered.has(product.id)));
  const result: PreviewRow[] = [];
  for (const [i, row] of rows.entries()) {
    if (i % 50 === 49) await new Promise((resolve) => setImmediate(resolve));
    result.push(row.status === 'new_product' ? { ...row, suggestions: suggest(row.name, row.brand) } : row);
  }
  return result;
}
