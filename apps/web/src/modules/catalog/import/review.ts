import type { ApplyImport, ImportMapping, ImportPreview, ImportRow } from '../api.ts';

/** Regras da conferência da planilha (RN-110 a RN-117), sem tela. */

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;

export type ImportField = keyof ImportMapping;
export const IMPORT_FIELDS: readonly { key: ImportField; label: string; required: boolean }[] = [
  { key: 'supplierCode', label: 'Código do fornecedor', required: true },
  { key: 'name', label: 'Nome do produto', required: true },
  { key: 'price', label: 'Preço', required: true },
  { key: 'brand', label: 'Marca', required: false },
  { key: 'manufacturerCode', label: 'Código do fabricante (modelo)', required: false },
  { key: 'ean', label: 'EAN', required: false },
  { key: 'category', label: 'Categoria', required: false },
];

/** O que dá para recusar antes de enviar. O conteúdo é conferido pela API. */
export function fileProblem(file: Pick<File, 'name' | 'size'>): string | null {
  if (/\.xls$/i.test(file.name)) return 'Este é o formato antigo do Excel (.xls). Salve como .xlsx e escolha de novo.';
  if (!/\.(xlsx|csv)$/i.test(file.name)) return 'Escolha um arquivo .xlsx ou .csv.';
  if (file.size === 0) return 'O arquivo está vazio.';
  return file.size > MAX_IMPORT_BYTES ? 'O arquivo passa de 5 MB.' : null;
}

/** Falta de coluna obrigatória e coluna usada duas vezes, por campo. */
export function mappingErrors(mapping: ImportMapping): Partial<Record<ImportField, string>> {
  const errors: Partial<Record<ImportField, string>> = {};
  const used = new Set<string>();
  for (const { key, required } of IMPORT_FIELDS) {
    const column = mapping[key];
    if (!column) {
      if (required) errors[key] = 'Escolha a coluna.';
    } else if (used.has(column)) errors[key] = 'Esta coluna já está em outro campo.';
    else used.add(column);
  }
  return errors;
}

export type Decision = { action: 'skip' } | { action: 'create'; categoryId?: string } | { action: 'link'; productId: string; productName: string };
/** Por linha do arquivo. */
export type Decisions = Readonly<Record<number, Decision>>;

export type Groups = Record<'unmatched' | 'newOffers' | 'priceChanged' | 'reactivated' | 'errors' | 'unchanged', ImportRow[]>;

export function groupRows(rows: readonly ImportRow[]): Groups {
  const groups: Groups = { unmatched: [], newOffers: [], priceChanged: [], reactivated: [], errors: [], unchanged: [] };
  for (const row of rows) {
    if (row.status === 'new_product') groups.unmatched.push(row);
    else if (row.status === 'new_offer') groups.newOffers.push(row);
    else if (row.status === 'price_changed') groups.priceChanged.push(row);
    else if (row.status === 'error') groups.errors.push(row);
    // Mesmo preço, mas a oferta estava desativada: aplicar a reativa.
    else groups[row.reactivates ? 'reactivated' : 'unchanged'].push(row);
  }
  return groups;
}

export const undecided = (groups: Groups, decisions: Decisions): ImportRow[] => groups.unmatched.filter((row) => !decisions[row.line]);

/** Produtos a criar sem categoria própria nem reconhecida na planilha: precisam da categoria padrão. */
export const withoutCategory = (groups: Groups, decisions: Decisions): number =>
  groups.unmatched.filter((row) => {
    const decision = decisions[row.line];
    return decision?.action === 'create' && !decision.categoryId && !row.categoryId;
  }).length;

/** Vínculos que a API recusaria: um produto só tem uma oferta por fornecedor (RN-101). Por linha, com o motivo. */
export function repeatedLinks({ rows, missingOffers }: Pick<ImportPreview, 'rows' | 'missingOffers'>, decisions: Decisions): ReadonlyMap<number, string> {
  const offered = new Map<string, string>(missingOffers.map((offer) => [offer.productId, 'Este produto já tem oferta deste fornecedor.']));
  for (const row of rows) {
    const skipped = row.status === 'new_offer' && decisions[row.line]?.action === 'skip';
    if (row.productId && row.status !== 'error' && !skipped) offered.set(row.productId, `Este produto já está na linha ${row.line}.`);
  }
  const repeated = new Map<number, string>();
  for (const row of rows) {
    const decision = decisions[row.line];
    if (row.status !== 'new_product' || decision?.action !== 'link') continue;
    const reason = offered.get(decision.productId);
    if (reason) repeated.set(row.line, reason);
    else offered.set(decision.productId, `Este produto já está na linha ${row.line}.`);
  }
  return repeated;
}

/** Corpo da aplicação, na ordem das linhas. */
export function toApplyBody(rows: readonly ImportRow[], decisions: Decisions, missingOffers: ApplyImport['missingOffers'], defaultCategoryId: string): ApplyImport {
  return {
    decisions: rows.flatMap((row): ApplyImport['decisions'] => {
      const decision = decisions[row.line];
      if (!decision) return [];
      if (decision.action === 'link') return [{ row: row.line, action: 'link', productId: decision.productId }];
      if (decision.action === 'create') return [{ row: row.line, action: 'create', ...(decision.categoryId ? { categoryId: decision.categoryId } : {}) }];
      return [{ row: row.line, action: 'skip' }];
    }),
    missingOffers,
    ...(defaultCategoryId ? { defaultCategoryId } : {}),
  };
}

/** O que a aplicação vai fazer, para o resumo antes de confirmar. */
export function planTotals(groups: Groups, decisions: Decisions, missing: number, missingOffers: ApplyImport['missingOffers']) {
  const kept = (rows: readonly ImportRow[]) => rows.filter((row) => decisions[row.line]?.action !== 'skip');
  const all = Object.values(groups).flat();
  return {
    productsCreated: groups.unmatched.filter((row) => decisions[row.line]?.action === 'create').length,
    offersCreated: kept(groups.unmatched).length + kept(groups.newOffers).length,
    pricesChanged: kept(groups.priceChanged).length,
    offersReactivated: kept([...groups.priceChanged, ...groups.reactivated]).filter((row) => row.reactivates).length,
    offersDeactivated: missingOffers === 'deactivate' ? missing : 0,
    unchanged: groups.unchanged.length,
    skipped: all.filter((row) => decisions[row.line]?.action === 'skip').length,
    errors: groups.errors.length,
  };
}

/** As decisões que ainda cabem depois de reler o mesmo arquivo: as linhas são as mesmas, mas o catálogo pode ter mudado. */
export function keepDecisions(decisions: Decisions, preview: Pick<ImportPreview, 'rows'>): Decisions {
  const kept: Record<number, Decision> = {};
  for (const row of preview.rows) {
    const decision = decisions[row.line];
    if (!decision || row.status === 'error') continue;
    if (row.status === 'new_product' || decision.action === 'skip') kept[row.line] = decision;
  }
  return kept;
}

const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1, signDisplay: 'exceptZero' });
/** `1000 → 1125` = `+12,5%`. Sem preço anterior, ou zero, não há percentual. */
export const variation = (oldCents: number | null, newCents: number | null): string => (!oldCents || newCents === null ? '—' : percent.format((newCents - oldCents) / oldCents));

/** Texto que começa como fórmula ganha um apóstrofo: o Excel não o executa ao abrir o CSV. */
const csvCell = (value: string | number) => `"${String(value).replace(/^[=+\-@\t\r]/, "'$&").replaceAll('"', '""')}"`;

/** Lista de erros para corrigir na planilha. Com BOM e `;`, que o Excel em português abre direto. */
export const errorsCsv = (rows: readonly ImportRow[]): string =>
  `\uFEFF${[['Linha', 'Código', 'Nome', 'Motivo'], ...rows.map((row) => [row.line, row.supplierCode, row.name, row.error ?? ''])].map((cells) => cells.map(csvCell).join(';')).join('\r\n')}\r\n`;
