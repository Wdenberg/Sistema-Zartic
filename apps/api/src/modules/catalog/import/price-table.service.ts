import { SpreadsheetError, type Sheet, type Spreadsheets } from '../../../infra/spreadsheet/spreadsheet.js';
import { Errors } from '../../../shared/errors.js';
import { sanitizeFileName, type UploadedFile } from '../../../shared/files.js';
import { MAX_MARKUP, MIN_MARKUP } from '../../../shared/markup.js';
import { zonedWallTime } from '../../../shared/time-zone.js';
import type { UserPrincipal } from '../../access/principal.js';
import { cellText, HEADER_SEARCH_ROWS } from './catalog-import.rules.js';
import { MAX_IMPORT_ROWS } from './catalog-import.schemas.js';
import { readError, TOO_MANY_ROWS } from './catalog-import.service.js';
import { invalidField, planTable } from './price-table.plan.js';
import type { PriceTableUnitOfWork } from './price-table.repository.js';
import {
  checkRows, countUsable, columnSamples, findTableHeader, missingTableFields, nameKey, NO_MARKUP_KEY, parseTable, similarNames, suggestProducts, summarizeTable,
  type CheckedRow, type TableMapping, type TableRow, type TableSection,
} from './price-table.rules.js';
import { sentSheetSchema, sentTableMappingSchema, type ApplyTableInput, type TablePreviewDto, type TableResultDto } from './price-table.schemas.js';

/** RN-158: a conferência de uma tabela grande leva mais que a hora da planilha de um fornecedor. */
const PREVIEW_TTL_MS = 8 * 60 * 60 * 1000;
const READ_LIMITS = { rows: MAX_IMPORT_ROWS + HEADER_SEARCH_ROWS, columns: 100, cellChars: 500 };

/** Importação da tabela de preços geral, com vários fornecedores (docs/spec/catalogo-projetos.md, RF-111). */
export class PriceTableService {
  constructor(
    private readonly uow: PriceTableUnitOfWork,
    private readonly spreadsheets: Spreadsheets,
    private readonly timeZone: string,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** Etapa 1. O catálogo não muda. */
  async preview(actor: UserPrincipal, file: UploadedFile, fields: { sheet?: string | undefined; mapping?: string | undefined }): Promise<TablePreviewDto> {
    const org = actor.organizationId;
    const { repo } = this.uow;
    const at = this.clock();
    const today = at.toISOString().slice(0, 10);
    const sent = fields.mapping === undefined ? undefined : parseMapping(fields.mapping);
    const sheets = await this.read(file);
    const sheet = pickSheet(sheets, fields.sheet, today);
    if (sheet.truncated) throw Errors.unprocessable(TOO_MANY_ROWS);
    const header = findTableHeader(sheet.rows, sent?.columns, sent?.headerLine);
    if (!header) throw sent ? invalidField('mapping.columns', 'A aba não tem todas as colunas associadas. Confira os títulos.') : Errors.unprocessable('A aba está vazia.');
    if (sheet.rows.length - header.index - 1 > MAX_IMPORT_ROWS) throw Errors.unprocessable(TOO_MANY_ROWS);

    const fileName = sanitizeFileName(file.filename);
    const base = {
      fileName, sheets: sheets.map((s) => s.name), sheet: sheet.name,
      headerLine: sheet.rows[header.index]?.line ?? 1, detectedColumns: header.columns, columnSamples: columnSamples(sheet.rows, header), mapping: header.mapping,
    };
    const missing = missingTableFields(header.mapping);
    if (missing.length) return { importId: null, expiresAt: null, ...base, missingFields: missing, summary: summarizeTable([]), suppliers: [], sections: [], types: [], markups: [], rows: [] };

    const table = parseTable(sheet.rows, header, today);
    // A versão vem antes da leitura: uma mudança entre as duas faz a aplicação recusar, nunca passar.
    const catalogVersion = await repo.tableVersion(org);
    const snapshot = await repo.tableSnapshot(org);
    const aliases = new Map((await repo.listAliases(org)).map((a) => [a.nameKey, a.supplierId]));
    const registered = new Map(snapshot.suppliers.map((s) => [nameKey(s.name), s.id]));
    const known = (key: string) => (aliases.has(key) ? aliases.get(key)! : (registered.get(key) ?? null));
    const usable = table.rows.filter((r) => !r.excluded && !r.error);
    const suppliers = supplierList(usable, snapshot.suppliers, known, (key) => aliases.get(key) === null);
    // Os ainda sem decisão aparecem como novos, e não como ignorados.
    const checked = checkRows(table.rows, (key) => known(key) ?? `new:${key}`, snapshot);
    const rows = await suggestProducts(checked, snapshot.products);
    const summary = summarizeTable(rows);
    const expiresAt = new Date(at.getTime() + PREVIEW_TTL_MS);
    const importId = await this.uow.run(async (scope) => {
      await scope.repo.expireImports(org, at);
      const id = await scope.repo.insertTableImport({ organizationId: org, fileName, preview: table, summary, catalogVersion, expiresAt, createdBy: actor.userId, at });
      await scope.audit(actor, { action: 'catalog.import_previewed', entityType: 'catalog_import', entityId: id, after: { total: summary.total, discarded: summary.errors } });
      return id;
    });
    return {
      importId, expiresAt: expiresAt.toISOString(), ...base, missingFields: [], summary, suppliers,
      sections: sectionList(usable, table.sections), types: typeList(usable), markups: markupList(usable, sheet), rows: rows.map(toRowDto),
    };
  }

  /** Etapa 2: tudo ou nada, com todos os fornecedores numa transação só (RN-158). */
  async apply(actor: UserPrincipal, importId: string, input: ApplyTableInput): Promise<TableResultDto> {
    const org = actor.organizationId;
    const at = this.clock();
    return this.uow.run(async ({ repo, audit }) => {
      const record = await repo.lockTableImport(org, importId);
      if (!record) throw Errors.notFound('Importação não encontrada.');
      if (record.status === 'applied') throw Errors.conflict('Esta importação já foi aplicada.');
      if (!record.preview || record.expiresAt <= at) throw Errors.conflict('A pré-visualização expirou. Envie a planilha de novo.');
      await repo.lockCatalog(org);
      if ((await repo.tableVersion(org)) !== record.catalogVersion) throw Errors.conflict('O catálogo mudou depois da pré-visualização. Envie a planilha de novo.');

      const plan = planTable(record.preview, input, await repo.tableSnapshot(org));
      const codes = await repo.insertSuppliers(org, zonedWallTime(at.getTime(), this.timeZone).year, plan.newSuppliers, at);
      await repo.insertCategories(org, plan.newCategories, at);
      await repo.insertProducts(org, plan.products, at);
      await repo.insertTableOffers(org, plan.offers, at);
      await repo.updateOffers(org, plan.updates, at);
      await repo.insertPriceChanges(org, importId, actor.userId, plan.history, at);
      await repo.saveAliases(org, plan.aliases, at);

      for (const [i, { id, name }] of plan.newSuppliers.entries()) await audit(actor, { action: 'supplier.created', entityType: 'supplier', entityId: id, after: { number: codes[i], name, document: null, active: true } });
      for (const { id, ...category } of plan.newCategories) await audit(actor, { action: 'category.created', entityType: 'category', entityId: id, after: { ...category, active: true } });
      const result: TableResultDto = {
        suppliersCreated: plan.newSuppliers.length,
        categoriesCreated: plan.newCategories.length,
        productsCreated: plan.products.length,
        offersCreated: plan.offers.length,
        pricesChanged: plan.updates.filter((u) => u.priceChanged).length,
        unchanged: plan.unchanged,
        skipped: plan.skipped,
        errors: plan.errors,
      };
      await repo.finishImport(org, importId, result, at);
      const { productsCreated, offersCreated, pricesChanged: updated, errors: discarded } = result;
      await audit(actor, { action: 'catalog.import_applied', entityType: 'catalog_import', entityId: importId, after: { productsCreated, offersCreated, updated, discarded } });
      return result;
    });
  }

  private async read(file: UploadedFile): Promise<Sheet[]> {
    if (file.bytes.length === 0) throw invalidField('file', 'O arquivo está vazio.');
    try {
      return await this.spreadsheets.readWorkbook(file.bytes, READ_LIMITS);
    } catch (error) {
      if (!(error instanceof SpreadsheetError)) throw error;
      throw error.problem === 'unsupported' ? Errors.unsupportedMediaType('Envie uma planilha .xlsx.') : readError[error.problem]();
    }
  }
}

function pickSheet(sheets: Sheet[], sent: string | undefined, today: string): Sheet {
  if (sent !== undefined) {
    const found = sentSheetSchema.safeParse(sent).success ? sheets.find((s) => s.name === sent) : undefined;
    if (!found) throw invalidField('sheet', 'A planilha não tem essa aba.');
    return found;
  }
  const scored = sheets.map((sheet) => ({ sheet, rows: countUsable(sheet, today) }));
  const best = scored.reduce<(typeof scored)[number] | undefined>((a, b) => (!a || b.rows > a.rows ? b : a), undefined);
  if (!best) throw Errors.unprocessable('A planilha está vazia.');
  // Nenhuma reconhecida: a primeira com conteúdo, para a pessoa associar as colunas.
  return best.rows > 0 ? best.sheet : (sheets.find((s) => s.truncated || s.rows.length > 1) ?? best.sheet);
}

function parseMapping(json: string) {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw invalidField('mapping', 'A associação de colunas não é um JSON válido.');
  }
  const parsed = sentTableMappingSchema.safeParse(value);
  if (parsed.success) return { ...parsed.data, columns: parsed.data.columns as TableMapping };
  throw invalidField(['mapping', ...(parsed.error.issues[0]?.path ?? [])].join('.'), 'Associe uma coluna diferente a cada campo. Nome, custo e fornecedor são obrigatórios.');
}

/** Conta as linhas por chave, na ordem em que aparecem. */
function groupRows(rows: readonly TableRow[], keyOf: (row: TableRow) => string | null): Map<string, TableRow[]> {
  const groups = new Map<string, TableRow[]>();
  for (const row of rows) {
    const key = keyOf(row);
    if (key === null) continue;
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return groups;
}

function supplierList(rows: readonly TableRow[], registered: readonly { id: string; name: string }[], known: (key: string) => string | null, ignored: (key: string) => boolean): TablePreviewDto['suppliers'] {
  const groups = [...groupRows(rows, (r) => nameKey(r.supplier))].map(([key, own]) => ({ key, name: own[0]!.supplier, rows: own.length }));
  const candidates = [...registered.map(({ id, name }) => ({ supplierId: id as string | null, key: null as string | null, name })), ...groups.map(({ key, name }) => ({ supplierId: null, key, name }))];
  return groups
    .map((group) => {
      const supplierId = known(group.key);
      return { ...group, supplierId, ignored: ignored(group.key), similar: supplierId ? [] : similarNames(group.name, candidates.filter((c) => c.key !== group.key)) };
    })
    .sort((a, b) => b.rows - a.rows || a.name.localeCompare(b.name, 'pt-BR'));
}

function sectionList(rows: readonly TableRow[], sections: readonly TableSection[]): TablePreviewDto['sections'] {
  // As linhas antes do primeiro título também precisam de um trecho.
  const first = rows[0]?.line;
  const all = first !== undefined && !(sections[0] && sections[0].line <= first) ? [{ line: first, title: 'Início da tabela' }, ...sections] : sections;
  return all.map((s, i) => ({ ...s, rows: rows.filter((r) => r.line >= s.line && r.line < (all[i + 1]?.line ?? Infinity)).length }));
}

const typeList = (rows: readonly TableRow[]) => [...groupRows(rows, (r) => (r.type ? nameKey(r.type) : null)).values()].map((own) => ({ type: own[0]!.type!, rows: own.length }));

function markupList(rows: readonly TableRow[], sheet: Sheet): TablePreviewDto['markups'] {
  return [...groupRows(rows, (r) => r.markupKey)]
    .map(([key, own]) => ({ key, rows: own.length, markupMillis: key === NO_MARKUP_KEY ? null : cellsValue(key, sheet), examples: [...new Set(own.map((r) => r.name))].slice(0, 3) }))
    .sort((a, b) => b.rows - a.rows);
}

/** `J3×J4` → o produto dos valores nessas células, em milésimos, se todas tiverem número. */
function cellsValue(key: string, sheet: Sheet): number | null {
  let value = 1000;
  for (const factor of key.split('×')) {
    const at = /^([A-Z]{1,3})(\d+)$/.exec(factor);
    const column = at ? [...at[1]!].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1 : -1;
    const text = at ? cellText(sheet.rows.find((r) => r.line === Number(at[2]))?.cells[column]) : factor;
    if (!/^\d+(?:[.,]\d+)?$/.test(text)) return null;
    value *= Number(text.replace(',', '.'));
  }
  const millis = Math.round(value);
  return millis >= MIN_MARKUP && millis <= MAX_MARKUP ? millis : null;
}

const toRowDto = ({ excluded: _excluded, error: _error, offerId: _offerId, ...row }: CheckedRow): TablePreviewDto['rows'][number] => row;
