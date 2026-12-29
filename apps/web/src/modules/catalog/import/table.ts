import { parseMarkup } from '../../../lib/markup.ts';
import type { ApplyTable, Category, TablePreview, TableRow } from '../api.ts';

/** Regras da tela da tabela geral (`docs/spec/catalogo-projetos.md`, RN-150 a RN-159). Quem confere e grava é a API. */

export const TABLE_FIELDS = [
  { key: 'name', label: 'Nome do produto', required: true },
  { key: 'cost', label: 'Custo', required: true },
  { key: 'supplier', label: 'Fornecedor', required: true },
  { key: 'date', label: 'Data da cotação', required: false },
  { key: 'note', label: 'Observação', required: false },
  { key: 'type', label: 'Tipo', required: false },
  { key: 'sale', label: 'Venda (fórmula do markup)', required: false },
] as const;
export type TableField = (typeof TABLE_FIELDS)[number]['key'];
export type TableMapping = TablePreview['mapping'];

/** `new` (com o nome em `name`), `previous` (junto com o trecho de cima), o id de uma categoria ou `''`. */
export interface CategoryPick {
  value: string;
  name: string;
}
export interface SectionPick extends CategoryPick {
  line: number;
  title: string;
}
export interface TableDecisions {
  /** `create`, `skip`, `link:<id>` ou `same:<chave>`, para o mesmo de outro nome da planilha. */
  suppliers: Record<string, string>;
  sections: SectionPick[];
  types: Record<string, CategoryPick>;
  /** `''`, `none`, `own` (com o número em `own`) ou o id de um grupo. */
  markups: Record<string, { value: string; own: string }>;
  /** Exceções: `skip` ou o id do produto a vincular. */
  rows: Record<number, string>;
}

const fold = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const LEAVES_OUT = new Set(['duplicate', 'excluded', 'error']);
/** Só produto novo recebe categoria e markup. */
const newRows = (preview: TablePreview) => preview.rows.filter((row) => row.status === 'new_product');

/** "FIBRA ÓPTICA" → "Fibra óptica". */
const sentence = (title: string) => title.charAt(0) + title.slice(1).toLowerCase();

export function initialDecisions(preview: TablePreview, categories: readonly Category[]): TableDecisions {
  const known = (name: string) => categories.find((category) => category.active && fold(category.name) === fold(name))?.id;
  return {
    suppliers: Object.fromEntries(preview.suppliers.map((s) => [s.key, s.ignored ? 'skip' : s.supplierId ? `link:${s.supplierId}` : 'create'])),
    sections: preview.sections.map(({ line, title }) => ({ line, title, value: known(title) ?? 'new', name: sentence(title).slice(0, 80) })),
    // O tipo vale mais que o trecho (RN-154), mas só entra sozinho quando já é uma categoria.
    types: Object.fromEntries(preview.types.map(({ type }) => [type, { value: known(type) ?? '', name: type }])),
    markups: Object.fromEntries(preview.markups.map(({ key, markupMillis }) => [key, { value: markupMillis === null ? '' : 'own', own: markupMillis === null ? '' : String(markupMillis / 1000).replace('.', ',') }])),
    rows: {},
  };
}

/** A conferência refeita com o mesmo arquivo: as escolhas ficam, menos o vínculo com algo que saiu da lista. */
export function keepTableDecisions(old: TableDecisions, preview: TablePreview, categories: readonly Category[]): TableDecisions {
  const fresh = initialDecisions(preview, categories);
  const status = new Map(preview.rows.map((row) => [row.line, row.status]));
  return {
    suppliers: Object.fromEntries(Object.entries(fresh.suppliers).map(([key, value]) => [key, old.suppliers[key] ?? value])),
    sections: old.sections,
    types: { ...fresh.types, ...old.types },
    markups: { ...fresh.markups, ...old.markups },
    rows: Object.fromEntries(Object.entries(old.rows).filter(([line, value]) => value === 'skip' || status.get(Number(line)) === 'new_product')),
  };
}

/** Linhas de produto novo de cada trecho, contando os que a pessoa abriu. */
export function sectionCounts(preview: TablePreview, sections: readonly SectionPick[]): number[] {
  const lines = newRows(preview).map((row) => row.line);
  return sections.map((section, i) => lines.filter((line) => line >= section.line && line < (sections[i + 1]?.line ?? Infinity)).length);
}
export const splitSection = (sections: readonly SectionPick[], line: number): SectionPick[] =>
  sections.some((s) => s.line === line) ? [...sections] : [...sections, { line, title: `A partir da linha ${line}`, value: 'new', name: '' }].sort((a, b) => a.line - b.line);

/** Só o que pede escolha: conjuntos de markup com produto novo. */
export function pendingMarkups(preview: TablePreview) {
  const rows = newRows(preview);
  return preview.markups.map((m) => ({ ...m, rows: rows.filter((row) => row.markupKey === m.key).length })).filter((m) => m.rows > 0);
}

/** Segue os "é o mesmo que" até o nome que decide; num círculo, o primeiro em ordem alfabética cria o fornecedor. */
function resolveSupplier(key: string, choices: TableDecisions['suppliers']): { key: string; value: string } {
  const seen: string[] = [];
  let at = key;
  while (choices[at]?.startsWith('same:')) {
    if (seen.includes(at)) return { key: seen.slice(seen.indexOf(at)).sort()[0]!, value: 'create' };
    seen.push(at);
    at = choices[at]!.slice(5);
  }
  return { key: at, value: choices[at] ?? 'create' };
}

const isNamed = (pick: CategoryPick) => pick.value !== 'new' || pick.name.trim() !== '';

/** O que falta para continuar, na ordem da tela. */
export function tableProblems(preview: TablePreview, decisions: TableDecisions): string[] {
  const problems: string[] = [];
  const counts = sectionCounts(preview, decisions.sections);
  decisions.sections.forEach((section, i) => {
    if (i === 0 && section.value === 'previous') problems.push('O primeiro trecho não tem outro acima: escolha uma categoria para ele.');
    else if (counts[i] && !isNamed(section)) problems.push(`Escreva o nome da categoria do trecho da linha ${section.line}.`);
  });
  for (const [type, pick] of Object.entries(decisions.types)) if (!isNamed(pick)) problems.push(`Escreva o nome da categoria do tipo ${type}.`);
  for (const { key } of pendingMarkups(preview)) {
    const choice = decisions.markups[key];
    if (!choice?.value || (choice.value === 'own' && parseMarkup(choice.own) === null)) problems.push(`Escolha o markup de: ${markupLabel(key)}.`);
  }
  return problems;
}

/** "Coluna 13" não diz nada: mostra a letra do Excel e o que há nela. */
export function columnLabel(preview: TablePreview, index: number): string {
  const title = preview.detectedColumns[index]!;
  const samples = preview.columnSamples[index]!.join(' · ');
  const untitled = title === `Coluna ${index + 1}`;
  const letter = (n: number): string => (n < 26 ? '' : letter(Math.floor(n / 26) - 1)) + String.fromCharCode(65 + (n % 26));
  return `${letter(index)}: ${untitled ? (samples ? 'sem título' : 'vazia') : title}${samples ? ` (ex.: ${samples})` : ''}`;
}

export const markupLabel = (key: string) => (key === 'none' ? 'sem fórmula na planilha' : `${key.includes('×') ? 'células' : 'célula'} ${key.replaceAll('×', ' × ')}`);

export function toTableBody(preview: TablePreview, decisions: TableDecisions): ApplyTable {
  const names = new Map(preview.suppliers.map((s) => [s.key, s.name]));
  const category = (pick: CategoryPick) => (pick.value === 'new' ? { name: pick.name.trim() } : { categoryId: pick.value });
  return {
    suppliers: preview.suppliers.map(({ key }) => {
      const target = resolveSupplier(key, decisions.suppliers);
      if (target.value === 'skip') return { key, action: 'skip' };
      if (target.value.startsWith('link:')) return { key, action: 'link', supplierId: target.value.slice(5) };
      return target.key === key ? { key, action: 'create' } : { key, action: 'create', name: names.get(target.key)! };
    }),
    // Trecho sem produto novo e sem nome não decide nada.
    sections: decisions.sections.filter((s) => s.value !== 'previous' && isNamed(s)).map((s) => ({ line: s.line, category: category(s) })),
    types: Object.entries(decisions.types).filter(([, pick]) => pick.value).map(([type, pick]) => ({ type, category: category(pick) })),
    markups: pendingMarkups(preview).map(({ key }) => {
      const { value, own } = decisions.markups[key]!;
      return value === 'none' ? { key } : value === 'own' ? { key, markupMillis: parseMarkup(own)! } : { key, markupGroupId: value };
    }),
    rows: Object.entries(decisions.rows).map(([line, value]) => (value === 'skip' ? { line: Number(line), action: 'skip' } : { line: Number(line), action: 'link', productId: value })),
  };
}

export const TABLE_GROUPS: readonly { status: TableRow['status']; title: string; hint: string; open: boolean }[] = [
  { status: 'new_product', title: 'Produtos novos', hint: 'Serão criados. Se um deles já está no catálogo com outro nome, vincule.', open: true },
  { status: 'new_offer', title: 'Produtos do catálogo sem este fornecedor', hint: 'O custo entra como uma oferta nova.', open: true },
  { status: 'price_changed', title: 'Custos alterados', hint: 'O custo da planilha substitui o do catálogo.', open: true },
  { status: 'error', title: 'Linhas com erro', hint: 'Ficam de fora. Corrija na planilha e envie de novo quando quiser.', open: true },
  { status: 'older_quote', title: 'Cotação mais antiga que a do catálogo', hint: 'O custo do catálogo é mantido.', open: false },
  { status: 'duplicate', title: 'Repetidas na planilha', hint: 'Vale a cotação mais recente do mesmo produto e fornecedor.', open: false },
  { status: 'excluded', title: 'Fora da importação', hint: 'Sem custo, sem fornecedor ou marcadas como “NÃO COTAR”.', open: false },
  { status: 'unchanged', title: 'Sem mudança', hint: 'O custo é o mesmo do catálogo.', open: false },
];
export const canDecide = (row: TableRow) => !LEAVES_OUT.has(row.status) && row.status !== 'older_quote' && row.status !== 'unchanged';

/** Os números esperados. A API refaz a conta com as escolhas finais. */
export function tableTotals(preview: TablePreview, decisions: TableDecisions) {
  const body = toTableBody(preview, decisions);
  const ignored = new Set(body.suppliers.filter((s) => s.action === 'skip').map((s) => s.key));
  const kept = preview.rows.filter((row) => canDecide(row) && decisions.rows[row.line] !== 'skip' && !ignored.has(supplierKey(row.supplier)));
  return {
    suppliers: new Set(body.suppliers.filter((s) => s.action === 'create').map((s) => fold(s.name ?? preview.suppliers.find((p) => p.key === s.key)!.name))).size,
    products: new Set(kept.filter((row) => row.status === 'new_product' && !decisions.rows[row.line]).map((row) => supplierKey(row.name))).size,
    costs: kept.filter((row) => row.status !== 'price_changed').length,
    changed: kept.filter((row) => row.status === 'price_changed').length,
  };
}
/** A mesma chave da API: sem acento, em minúsculas e com um espaço entre as palavras. */
const supplierKey = (name: string) => fold(name).replace(/\s+/g, ' ');
