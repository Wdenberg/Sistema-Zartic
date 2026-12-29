import type { Sheet, SheetCell } from '../../../infra/spreadsheet/spreadsheet.js';
import { slugify } from '../../../shared/slug.js';
import { cut } from '../../../shared/text.js';
import { cellText, clean, columnTitles, createSuggester, HEADER_SEARCH_ROWS, parsePrice, PRICE_MESSAGES, type CatalogProduct, type Suggestion } from './catalog-import.rules.js';

/** Regras puras da importação da tabela de preços geral, com vários fornecedores (docs/spec/catalogo-projetos.md, RN-150 a RN-159). */

export const TABLE_FIELDS = ['name', 'cost', 'supplier', 'date', 'note', 'type', 'sale'] as const;
export type TableField = (typeof TABLE_FIELDS)[number];
export const TABLE_REQUIRED = ['name', 'cost', 'supplier'] as const satisfies readonly TableField[];
export type TableMapping = Partial<Record<TableField, string>>;

/** Sem acento, em minúsculas e com um espaço entre as palavras: nomes que só diferem nisso são o mesmo (RN-152, RN-155). */
export const nameKey = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

// ───────────────────────────── aba e colunas (RN-150) ─────────────────────────────

const SYNONYMS: Partial<Record<TableField, string[]>> = {
  name: ['descricao-dos-itens', 'descricao-do-item', 'descricao-do-produto', 'nome-do-produto', 'descricao', 'nome', 'produto', 'item'],
  cost: ['custo', 'preco-de-custo', 'custo-unitario', 'custo-r', 'preco', 'preco-unitario', 'valor', 'valor-unitario'],
  supplier: ['fornecedor', 'fornecedores', 'empresa', 'empresas'],
  date: ['data-da-cotacao', 'data-cotacao', 'cotacao', 'data'],
  note: ['observacao', 'observacoes', 'obs'],
  type: ['tipo'],
};
const DO_NOT_QUOTE = /n[aã]o\s+cotar/i;
const DISCONTINUED = /(?:saiu|fora)\s+de\s+linha|descontinuad/i;

export interface TableHeader {
  /** Posição em `rows`. */
  index: number;
  columns: string[];
  mapping: TableMapping;
}

/** Data ISO (célula de data) ou o número de dias do Excel → `YYYY-MM-DD`. */
export function parseDate(cell: SheetCell | undefined): string | null {
  if (cell === null || cell === undefined) return null;
  if (typeof cell === 'string') {
    const text = cell.trim();
    const [, day, month, year] = /^(\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2})$/.exec(text) ?? [];
    const iso = year ? `${year.length === 2 ? `20${year}` : year}-${month!.padStart(2, '0')}-${day!.padStart(2, '0')}` : text;
    const date = /^\d{4}-\d{2}-\d{2}$/.test(iso) ? new Date(`${iso}T00:00:00Z`) : null;
    return date && !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : null;
  }
  const serial = Number(cell.number);
  // De 2000 a 2100: fora disso, o número não é uma data de cotação.
  return serial >= 36_526 && serial < 73_051 ? new Date((Math.floor(serial) - 25_569) * 86_400_000).toISOString().slice(0, 10) : null;
}

/** Títulos conhecidos e, para as colunas sem título, o conteúdo: datas, "NÃO COTAR" e a fórmula que multiplica o custo. */
function detect(rows: Sheet['rows'], columns: string[]): TableMapping {
  const normalized = columns.map((title) => slugify(title, 200));
  const taken = new Set<number>();
  const mapping: TableMapping = {};
  const take = (field: TableField, index: number | undefined) => {
    if (index === undefined || index < 0) return;
    taken.add(index);
    mapping[field] = columns[index];
  };
  for (const field of TABLE_FIELDS) {
    take(field, SYNONYMS[field]?.map((s) => normalized.findIndex((n, i) => n === s && !taken.has(i))).find((i) => i >= 0));
  }
  const most = (matches: (row: Sheet['rows'][number], i: number) => boolean) => {
    const counts = columns.map((_, i) => (taken.has(i) ? 0 : rows.filter((row) => matches(row, i)).length));
    const max = Math.max(0, ...counts);
    return max > 0 ? counts.indexOf(max) : undefined;
  };
  if (!mapping.date) take('date', most((row, i) => typeof row.cells[i] === 'string' && parseDate(row.cells[i]) !== null));
  if (!mapping.note) take('note', most((row, i) => DO_NOT_QUOTE.test(cellText(row.cells[i]))));
  const cost = mapping.cost === undefined ? -1 : columns.indexOf(mapping.cost);
  if (cost >= 0) take('sale', most((row, i) => parseMarkupFormula(row.formulas[i], cost) !== null));
  return mapping;
}

/** A associação enviada, se a linha tiver todas as colunas dela; senão, a linha com mais títulos reconhecidos. */
export function findTableHeader(rows: Sheet['rows'], sent?: TableMapping, line?: number): TableHeader | null {
  const candidates = rows
    .slice(0, HEADER_SEARCH_ROWS)
    .map((row, index) => ({ index, columns: columnTitles(row), line: row.line }))
    .filter((c) => line === undefined || c.line === line);
  if (sent) {
    const match = candidates.find(({ columns }) => Object.values(sent).every((title) => columns.includes(title)));
    return match ? { index: match.index, columns: match.columns, mapping: sent } : null;
  }
  const known = new Set(Object.values(SYNONYMS).flat());
  const score = (columns: string[]) => columns.filter((title) => known.has(slugify(title, 200))).length;
  const best = candidates.reduce<(typeof candidates)[number] | undefined>((a, b) => (!a || score(b.columns) > score(a.columns) ? b : a), undefined);
  if (!best) return null;
  // As colunas sem título depois da última com título também contam: a data pode estar lá.
  const width = Math.max(...rows.slice(best.index, best.index + 200).map((row) => row.cells.reduce((last, cell, i) => (cell === null ? last : i + 1), 0)));
  const columns = columnTitles({ line: best.line, cells: Array.from({ length: width }, (_, i) => rows[best.index]?.cells[i] ?? null) });
  return { index: best.index, columns, mapping: detect(rows.slice(best.index + 1), columns) };
}

export const missingTableFields = (mapping: TableMapping) => TABLE_REQUIRED.filter((field) => !mapping[field]);

// ───────────────────────────── markup da fórmula (RN-159) ─────────────────────────────

/** Chave das linhas cuja fórmula não diz o markup. */
export const NO_MARKUP_KEY = 'none';
export interface FormulaMarkup {
  /** Células multiplicadas, como `J7` ou `J3×J4`; nula quando a fórmula só tem números. */
  key: string | null;
  /** Os números da fórmula, multiplicados, em milésimos. */
  millis: number;
}

/** `J16*$J$7` → `J7`; `J16*1.5` → 1500. Só produtos com o custo uma vez; qualquer outra conta → `null`. */
export function parseMarkupFormula(formula: string | undefined, costColumn: number): FormulaMarkup | null {
  if (!formula) return null;
  const text = formula.replace(/[\s=()]/g, '');
  if (!/^[\dA-Z$.*]+$/.test(text)) return null;
  const cells: string[] = [];
  let costs = 0;
  let millis = 1000;
  for (const factor of text.split('*')) {
    const fixed = /^\$([A-Z]{1,3})\$(\d{1,7})$/.exec(factor);
    const relative = /^\$?([A-Z]{1,3})\d{1,7}$/.exec(factor);
    if (fixed) cells.push(`${fixed[1]}${fixed[2]}`);
    else if (relative && columnIndex(relative[1]!) === costColumn) costs++;
    else if (/^\d{1,3}(?:\.\d+)?$/.test(factor)) millis = Math.round(millis * Number(factor));
    else return null;
  }
  if (costs !== 1 || (!cells.length && millis === 1000)) return null;
  if (!cells.length) return millis >= 1000 && millis <= 99_999 ? { key: null, millis } : null;
  return { key: [...cells.sort(), ...(millis === 1000 ? [] : [String(millis / 1000)])].join('×'), millis };
}
const columnIndex = (letters: string) => [...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;

/** Até 3 conteúdos diferentes de cada coluna: é o que identifica as que não têm título. */
export function columnSamples(rows: Sheet['rows'], header: TableHeader): string[][] {
  return header.columns.map((_, column) => {
    const found = new Set<string>();
    for (const row of rows.slice(header.index + 1)) {
      const cell = row.cells[column];
      const raw = clean(cell);
      const plain = /^-?\d+\.\d+$/.test(raw) ? Number(raw).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) : raw;
      const date = /^(\d{4})-(\d{2})-(\d{2})/.exec(plain);
      const text = date ? `${date[3]}/${date[2]}/${date[1]}` : cut(plain, 40);
      if (text) found.add(text);
      if (found.size === 3) break;
    }
    return [...found];
  });
}

// ───────────────────────────── linhas (RN-153, RN-154, RN-157) ─────────────────────────────

export interface TableRow {
  /** Linha no arquivo, a partir de 1. */
  line: number;
  name: string;
  supplier: string;
  costCents: number | null;
  date: string | null;
  note: string | null;
  type: string | null;
  /** Conjunto de markup (`J7`, `none`), ou nulo com valor fixo em `ownMarkupMillis`. */
  markupKey: string | null;
  ownMarkupMillis: number | null;
  /** Fica fora da importação, com o motivo. */
  excluded: string | null;
  error: string | null;
  warnings: string[];
}
export interface TableSection {
  line: number;
  title: string;
}

/** Menor texto que conta como descrição quebrada em várias linhas. */
const LONG_TEXT = 60;
const MAX_NAME = 250;
export const MAX_SUPPLIER_NAME = 180;

export function parseTable(rows: Sheet['rows'], header: TableHeader, today: string): { rows: TableRow[]; sections: TableSection[] } {
  const at = Object.fromEntries(TABLE_FIELDS.map((f) => [f, header.mapping[f] === undefined ? -1 : header.columns.indexOf(header.mapping[f]!)])) as Record<TableField, number>;
  const result: TableRow[] = [];
  const sections: TableSection[] = [];
  /** Linhas só com texto, à espera da linha com o custo. */
  let pending: TableRow[] = [];
  const flush = () => {
    result.push(...pending);
    pending = [];
  };

  for (const source of rows.slice(header.index + 1)) {
    const text = (field: TableField) => clean(source.cells[at[field]]);
    const [name, supplier, note, rawDate] = [text('name'), text('supplier'), text('note'), text('date')];
    const costCell = source.cells[at.cost] ?? null;
    const price = parsePrice(costCell);
    const hasCost = 'cents' in price && price.cents > 0;
    const formula = parseMarkupFormula(source.formulas[at.sale], at.cost);
    if (!name && !supplier && !hasCost) {
      flush();
      continue;
    }
    // Título: em maiúsculas, sem custo, fornecedor nem fórmula de venda.
    if (!hasCost && !supplier && !formula && /\p{L}/u.test(name) && name === name.toUpperCase()) {
      flush();
      sections.push({ line: source.line, title: cut(name, 80) });
      continue;
    }
    const parsedDate = parseDate(source.cells[at.date]);
    const date = parsedDate && parsedDate <= today ? parsedDate : null;
    const row: TableRow = {
      line: source.line,
      name,
      supplier: cut(supplier, MAX_SUPPLIER_NAME),
      costCents: hasCost ? price.cents : null,
      date,
      note: cut(note, 200) || null,
      type: cut(text('type'), 80) || null,
      markupKey: formula ? formula.key : NO_MARKUP_KEY,
      ownMarkupMillis: formula && formula.key === null ? formula.millis : null,
      excluded: null,
      error: null,
      warnings: [],
    };
    if (rawDate && !date) row.warnings.push('Data da cotação inválida ou no futuro: foi ignorada.');
    if (!hasCost && !supplier && !rawDate && name.length >= LONG_TEXT) {
      if (pending.length && pending.at(-1)!.line !== source.line - 1) flush();
      pending.push({ ...row, excluded: 'Sem custo.' });
      continue;
    }
    if (pending.length) {
      if (hasCost && pending.at(-1)!.line === source.line - 1) {
        row.name = [...pending.map((p) => p.name), name].filter(Boolean).join(' ');
        row.warnings.push(`Nome montado com ${pending.length + 1} linhas da planilha. Confira.`);
        pending = [];
      } else flush();
    }
    if (DO_NOT_QUOTE.test(`${name} ${note}`)) row.excluded = 'Marcado como "NÃO COTAR".';
    else if ('problem' in price && price.problem !== 'empty') row.error = PRICE_MESSAGES[price.problem];
    else if (!hasCost) row.excluded = 'Sem custo.';
    else if (!supplier) row.excluded = 'Sem fornecedor.';
    else if (!row.name) row.error = 'Nome vazio.';
    else if (row.name.length > MAX_NAME) row.error = `Nome com mais de ${MAX_NAME} caracteres.`;
    else if (supplier.length > MAX_SUPPLIER_NAME) row.error = `Fornecedor com mais de ${MAX_SUPPLIER_NAME} caracteres.`;
    if (DISCONTINUED.test(`${name} ${note}`)) row.warnings.push('A planilha diz que saiu de linha.');
    row.name = cut(row.name, MAX_NAME);
    result.push(row);
  }
  flush();
  return { rows: result, sections };
}

const isUsable = (row: TableRow) => !row.excluded && !row.error;

/** Quantas linhas a aba traria: a sugerida é a que tem mais (RN-150). */
export function countUsable(sheet: Sheet, today: string): number {
  const header = findTableHeader(sheet.rows);
  return header && !missingTableFields(header.mapping).length ? parseTable(sheet.rows, header, today).rows.filter(isUsable).length : 0;
}

// ───────────────────────────── conferência com o catálogo (RN-152, RN-155, RN-156, RN-158) ─────────────────────────────

export interface TableOffer {
  id: string;
  productId: string;
  supplierId: string;
  priceCents: number;
  priceDate: string | null;
  priceUpdatedAt: Date;
  active: boolean;
}
export interface TableSnapshot {
  products: readonly CatalogProduct[];
  offers: readonly TableOffer[];
  suppliers: readonly { id: string; name: string }[];
  categories: readonly { id: string; name: string; slug: string; sortOrder: number }[];
  markupGroupIds: readonly string[];
}

export type TableStatus = 'new_product' | 'new_offer' | 'price_changed' | 'unchanged' | 'older_quote' | 'duplicate' | 'excluded' | 'error';
export interface CheckedRow extends TableRow {
  status: TableStatus;
  /** Por que não entra: exclusão, erro, repetição ou cotação antiga. */
  reason: string | null;
  productId: string | null;
  productName: string | null;
  offerId: string | null;
  oldPriceCents: number | null;
  suggestions: Suggestion[];
}

/** Fornecedor de um nome: o id do cadastrado, `new:<nome>` para o que será criado ou nulo para ignorar. */
export type SupplierOf = (key: string) => string | null;

export const offerKey = (productId: string, supplierId: string) => `${productId} ${supplierId}`;

/** O que a linha faz com a oferta atual. A cotação mais antiga que a do catálogo não a substitui (RN-158). */
export function compareOffer(row: Pick<TableRow, 'costCents' | 'date'>, offer: TableOffer | undefined): 'new_offer' | 'price_changed' | 'unchanged' | 'older_quote' {
  if (!offer) return 'new_offer';
  if (offer.priceCents === row.costCents) return 'unchanged';
  // Sem data de cotação, vale o dia em que o custo foi gravado.
  const current = offer.priceDate ?? offer.priceUpdatedAt.toISOString().slice(0, 10);
  return row.date !== null && row.date < current ? 'older_quote' : 'price_changed';
}

export function checkRows(rows: readonly TableRow[], supplierOf: SupplierOf, { products, offers }: Pick<TableSnapshot, 'products' | 'offers'>): CheckedRow[] {
  const byName = new Map<string, CatalogProduct>();
  // Entre produtos com o mesmo nome, o ativo.
  for (const product of products) if (!byName.get(nameKey(product.name))?.active) byName.set(nameKey(product.name), product);
  const offerOf = new Map(offers.map((o) => [offerKey(o.productId, o.supplierId), o]));

  // RN-156: por nome e fornecedor, vale a cotação mais recente; no empate, a última linha.
  const winners = new Map<string, TableRow>();
  const groupOf = (row: TableRow, supplier: string) => `${nameKey(row.name)}\u0000${supplier}`;
  for (const row of rows) {
    const supplier = isUsable(row) ? supplierOf(nameKey(row.supplier)) : null;
    if (supplier === null) continue;
    const current = winners.get(groupOf(row, supplier));
    if (!current || (row.date ?? '') >= (current.date ?? '')) winners.set(groupOf(row, supplier), row);
  }

  return rows.map((row): CheckedRow => {
    const base = { ...row, reason: null, productId: null, productName: null, offerId: null, oldPriceCents: null, suggestions: [] };
    if (row.error) return { ...base, status: 'error', reason: row.error };
    if (row.excluded) return { ...base, status: 'excluded', reason: row.excluded };
    const supplier = supplierOf(nameKey(row.supplier));
    if (supplier === null) return { ...base, status: 'excluded', reason: 'Fornecedor ignorado.' };
    const winner = winners.get(groupOf(row, supplier));
    if (winner && winner !== row) return { ...base, status: 'duplicate', reason: `Repetido: vale a linha ${winner.line}.` };
    const product = byName.get(nameKey(row.name));
    if (!product) return { ...base, status: 'new_product' };
    const offer = offerOf.get(offerKey(product.id, supplier));
    const status = compareOffer(row, offer);
    return {
      ...base,
      status,
      reason: status === 'older_quote' ? 'O custo do catálogo é mais recente.' : null,
      productId: product.id,
      productName: product.name,
      offerId: offer?.id ?? null,
      oldPriceCents: offer?.priceCents ?? null,
      warnings: product.active ? row.warnings : [...row.warnings, 'O produto está desativado no catálogo.'],
    };
  });
}

/** Produtos parecidos nas linhas sem produto, em partes: entre uma e outra, a API atende outras requisições. */
export async function suggestProducts(rows: readonly CheckedRow[], products: readonly CatalogProduct[]): Promise<CheckedRow[]> {
  if (!products.length) return [...rows];
  const suggest = createSuggester(products);
  const result: CheckedRow[] = [];
  for (const [i, row] of rows.entries()) {
    if (i % 50 === 49) await new Promise((resolve) => setImmediate(resolve));
    result.push(row.status === 'new_product' ? { ...row, suggestions: suggest(row.name, null) } : row);
  }
  return result;
}

/** Semelhança de 0 a 1 pelos pares de letras, sem contar espaço e pontuação: "SecuriCenter" = "Securi Center". */
function similarity(a: string, b: string): number {
  const pairs = (text: string) => {
    const letters = slugify(text, 200).replaceAll('-', '');
    return Array.from({ length: Math.max(letters.length - 1, 0) }, (_, i) => letters.slice(i, i + 2));
  };
  const [first, second] = [pairs(a), pairs(b)];
  if (!first.length || !second.length) return 0;
  const left = [...second];
  const common = first.filter((pair) => {
    const i = left.indexOf(pair);
    if (i >= 0) left.splice(i, 1);
    return i >= 0;
  }).length;
  return (2 * common) / (first.length + second.length);
}
/** Até 3 nomes parecidos, nunca unidos sozinhos (RN-152). */
export const similarNames = <T extends { name: string }>(name: string, others: readonly T[]): T[] =>
  others
    .map((other) => ({ other, score: similarity(name, other.name) }))
    .filter(({ score }) => score >= 0.7)
    .sort((a, b) => b.score - a.score)
    .slice(0, 3)
    .map(({ other }) => other);

export function summarizeTable(rows: readonly CheckedRow[]) {
  const count = (status: TableStatus) => rows.filter((r) => r.status === status).length;
  return {
    total: rows.length,
    newProducts: new Set(rows.filter((r) => r.status === 'new_product').map((r) => nameKey(r.name))).size,
    newOffers: count('new_product') + count('new_offer'),
    priceChanged: count('price_changed'),
    unchanged: count('unchanged'),
    olderQuotes: count('older_quote'),
    duplicates: count('duplicate'),
    excluded: count('excluded'),
    errors: count('error'),
  };
}
