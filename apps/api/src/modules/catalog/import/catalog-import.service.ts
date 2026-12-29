import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { SpreadsheetError, XLSX_MIME, type SheetRow, type SpreadsheetProblem, type Spreadsheets } from '../../../infra/spreadsheet/spreadsheet.js';
import { Errors } from '../../../shared/errors.js';
import { sanitizeFileName, type FileDownload, type UploadedFile } from '../../../shared/files.js';
import type { UserPrincipal } from '../../access/principal.js';
import type { CatalogImportUnitOfWork, NewOffer, NewProduct, PriceChange, StoredPreview } from './catalog-import.repository.js';
import { addSuggestions, classifyRows, findHeader, HEADER_SEARCH_ROWS, missingFields, summarize, type CatalogSnapshot, type Mapping, type PreviewRow } from './catalog-import.rules.js';
import { MAX_IMPORT_ROWS, sentMappingSchema, type ApplyInput, type ApplyResultDto, type PreviewDto, type SavedMappingDto } from './catalog-import.schemas.js';

/** RN-116. */
const PREVIEW_TTL_MS = 60 * 60 * 1000;
const READ_LIMITS = { rows: MAX_IMPORT_ROWS + HEADER_SEARCH_ROWS, columns: 100, cellChars: 500 };

const SUPPLIER_NOT_FOUND = 'Fornecedor não encontrado.';
export const TOO_MANY_ROWS = 'A planilha passa de 5.000 linhas. Divida em arquivos menores.';

const invalidField = (field: string, message: string) => Errors.validation(message, { fields: [{ field: `body.${field}`, message }] });

export const readError: Record<SpreadsheetProblem, () => Error> = {
  unsupported: () => Errors.unsupportedMediaType('Envie uma planilha .xlsx ou .csv.'),
  legacy_or_encrypted: () => Errors.unsupportedMediaType('Planilha no formato antigo (.xls) ou com senha. Salve como .xlsx, sem senha, e envie de novo.'),
  unreadable: () => Errors.unprocessable('Não foi possível ler a planilha. Abra o arquivo, salve de novo como .xlsx ou .csv e tente outra vez.'),
  too_many_rows: () => Errors.unprocessable(TOO_MANY_ROWS),
  unsafe: () => Errors.unprocessable('A planilha é grande ou complexa demais para ser lida. Copie só a tabela de preços para um arquivo novo.'),
};

const TEMPLATE_ROWS = [
  ['Código do fornecedor', 'Nome', 'Preço', 'Marca', 'Código do fabricante', 'EAN', 'Categoria'].map((value) => ({ value, bold: true })),
  ['EXEMPLO-001', 'Produto de exemplo (apague esta linha)', 1234.56, 'Marca Exemplo', 'MOD-001', '', 'CFTV'],
];

/** Importação de planilha por fornecedor (docs/spec/catalogo-projetos.md, RF-107 a RF-109). */
export class CatalogImportService {
  constructor(
    private readonly uow: CatalogImportUnitOfWork,
    private readonly spreadsheets: Spreadsheets,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  /** RF-109. */
  async template(): Promise<FileDownload> {
    const bytes = await this.spreadsheets.write('Preços', TEMPLATE_ROWS, [22, 42, 12, 18, 22, 18, 16]);
    return { body: Readable.from([bytes]), mime: XLSX_MIME, name: 'modelo-importacao-precos.xlsx', size: bytes.length };
  }

  /** RF-108. */
  async savedMapping(actor: UserPrincipal, supplierId: string): Promise<SavedMappingDto> {
    if (!(await this.uow.repo.supplierExists(actor.organizationId, supplierId))) throw Errors.notFound(SUPPLIER_NOT_FOUND);
    const saved = await this.uow.repo.findMapping(actor.organizationId, supplierId);
    return { columns: saved?.mapping ?? null, updatedAt: saved?.updatedAt.toISOString() ?? null };
  }

  /** RF-107, etapa 1. O catálogo não muda (RN-113). */
  async preview(actor: UserPrincipal, supplierId: string, file: UploadedFile, mappingJson: string | undefined): Promise<PreviewDto> {
    const org = actor.organizationId;
    const { repo } = this.uow;
    const sent = mappingJson === undefined ? undefined : parseMapping(mappingJson);
    if (!(await repo.supplierExists(org, supplierId))) throw Errors.notFound(SUPPLIER_NOT_FOUND);

    const rows = await this.read(file);
    const header = findHeader(rows, sent?.columns ?? (await repo.findMapping(org, supplierId))?.mapping, sent?.headerLine);
    if (!header) throw sent?.headerLine ? invalidField('mapping.headerLine', 'Não há cabeçalho nessa linha.') : Errors.unprocessable('A planilha está vazia.');
    if (sent && header.mapping !== sent.columns) throw invalidField('mapping.columns', 'A planilha não tem todas as colunas associadas. Confira os títulos.');
    const dataRows = rows.length - header.index - 1;
    if (dataRows > MAX_IMPORT_ROWS) throw Errors.unprocessable(TOO_MANY_ROWS);
    if (dataRows === 0) throw Errors.unprocessable('A planilha não tem linhas depois do cabeçalho.');

    const fileName = sanitizeFileName(file.filename);
    const base = { fileName, headerLine: rows[header.index]?.line ?? 1, detectedColumns: header.columns, mapping: header.mapping };
    const missing = missingFields(header.mapping) as PreviewDto['missingFields'];
    if (missing.length) return { importId: null, expiresAt: null, ...base, missingFields: missing, summary: summarize([], []), rows: [], missingOffers: [] };

    // A versão vem antes da leitura: uma mudança entre as duas faz a aplicação recusar, nunca passar.
    const catalogVersion = await repo.catalogVersion(org, supplierId);
    const snapshot = await repo.snapshot(org, supplierId);
    const { rows: classifiedRows, missing: missingOffers } = classifyRows(rows, header, snapshot);
    const previewRows = await addSuggestions(classifiedRows, snapshot);
    const summary = summarize(previewRows, missingOffers);
    const at = this.clock();
    const expiresAt = new Date(at.getTime() + PREVIEW_TTL_MS);
    const preview: StoredPreview = { mapping: header.mapping, rows: previewRows, missingOfferIds: missingOffers.map((o) => o.offerId) };
    const importId = await this.uow.run(async (scope) => {
      await scope.repo.expireImports(org, at);
      const id = await scope.repo.insertImport({ organizationId: org, supplierId, fileName, preview, summary, catalogVersion, expiresAt, createdBy: actor.userId, at });
      await scope.audit(actor, { action: 'catalog.import_previewed', entityType: 'catalog_import', entityId: id, after: { supplierId, total: summary.total, discarded: summary.errors } });
      return id;
    });
    return { importId, expiresAt: expiresAt.toISOString(), ...base, missingFields: [], summary, rows: previewRows, missingOffers };
  }

  /** RF-107, etapa 2: tudo ou nada (RN-116). */
  async apply(actor: UserPrincipal, importId: string, input: ApplyInput): Promise<ApplyResultDto> {
    const org = actor.organizationId;
    const at = this.clock();
    return this.uow.run(async ({ repo, audit }) => {
      const record = await repo.lockImport(org, importId);
      if (!record) throw Errors.notFound('Importação não encontrada.');
      if (record.status === 'applied') throw Errors.conflict('Esta importação já foi aplicada.');
      if (!record.preview || record.expiresAt <= at) throw Errors.conflict('A pré-visualização expirou. Envie a planilha de novo.');
      const { supplierId, preview } = record;
      await repo.lockSupplier(org, supplierId);
      if ((await repo.catalogVersion(org, supplierId)) !== record.catalogVersion) {
        throw Errors.conflict('O catálogo deste fornecedor mudou depois da pré-visualização. Envie a planilha de novo.');
      }

      const plan = planApply(preview.rows, input, await repo.snapshot(org, supplierId));
      await repo.insertProducts(org, plan.products, at);
      await repo.insertOffers(org, supplierId, plan.offers, at);
      await repo.updatePrices(org, supplierId, plan.priceChanges.map((c) => ({ offerId: c.offerId, priceCents: c.newPriceCents })), at);
      await repo.setActive(org, supplierId, plan.reactivate, true, at);
      const offersDeactivated = input.missingOffers === 'deactivate' ? await repo.setActive(org, supplierId, preview.missingOfferIds, false, at) : 0;
      // RN-106: a primeira linha do histórico entra com a oferta, sem preço anterior.
      const history: PriceChange[] = [...plan.offers.map((o) => ({ offerId: o.id, oldPriceCents: null, newPriceCents: o.priceCents })), ...plan.priceChanges];
      await repo.insertPriceChanges(org, importId, actor.userId, history, at);
      await repo.saveMapping(org, supplierId, preview.mapping, at);

      const result: ApplyResultDto = {
        productsCreated: plan.products.length,
        offersCreated: plan.offers.length,
        pricesChanged: plan.priceChanges.length,
        offersReactivated: plan.reactivated,
        offersDeactivated,
        unchanged: plan.unchanged,
        skipped: plan.skipped,
        errors: plan.errors,
      };
      await repo.finishImport(org, importId, result, at);
      // Só o que mudou, e as linhas com erro (`discarded`); `updated` são os preços alterados. As demais contagens ficam em `catalog_imports.summary`.
      const { unchanged: _unchanged, skipped: _skipped, errors: discarded, pricesChanged: updated, ...changes } = result;
      await audit(actor, { action: 'catalog.import_applied', entityType: 'catalog_import', entityId: importId, after: { supplierId, ...changes, updated, discarded } });
      return result;
    });
  }

  private async read(file: UploadedFile): Promise<SheetRow[]> {
    if (file.bytes.length === 0) throw invalidField('file', 'O arquivo está vazio.');
    try {
      return await this.spreadsheets.read(file.bytes, READ_LIMITS);
    } catch (error) {
      if (error instanceof SpreadsheetError) throw readError[error.problem]();
      throw error;
    }
  }
}

function parseMapping(json: string) {
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    throw invalidField('mapping', 'A associação de colunas não é um JSON válido.');
  }
  const parsed = sentMappingSchema.safeParse(value);
  if (parsed.success) return { ...parsed.data, columns: parsed.data.columns as Mapping };
  const issue = parsed.error.issues[0];
  throw invalidField(['mapping', ...(issue?.path ?? [])].join('.'), 'Associe uma coluna diferente a cada campo. Código do fornecedor, nome e preço são obrigatórios.');
}

/** Decisões + pré-visualização → o que gravar. Lança 400 com o campo na primeira decisão que não cabe. */
export function planApply(rows: readonly PreviewRow[], input: ApplyInput, catalog: CatalogSnapshot) {
  const byLine = new Map(rows.map((r) => [r.line, r]));
  const decisions = new Map<number, { index: number; decision: ApplyInput['decisions'][number] }>();
  input.decisions.forEach((decision, index) => {
    const row = byLine.get(decision.row);
    const field = `decisions.${index}`;
    if (!row) throw invalidField(`${field}.row`, `A linha ${decision.row} não está na pré-visualização.`);
    if (decisions.has(decision.row)) throw invalidField(`${field}.row`, `A linha ${decision.row} tem mais de uma decisão.`);
    const allowed = { new_product: ['link', 'create', 'skip'], new_offer: ['link', 'skip'], price_changed: ['skip'], unchanged: ['skip'], error: ['skip'] }[row.status];
    if (!allowed.includes(decision.action)) throw invalidField(`${field}.action`, `A linha ${decision.row} não aceita essa decisão.`);
    if (decision.productId && decision.action !== 'link') throw invalidField(`${field}.productId`, 'O produto só é informado para vincular.');
    if (decision.categoryId && decision.action !== 'create') throw invalidField(`${field}.categoryId`, 'A categoria só é informada para criar.');
    decisions.set(decision.row, { index, decision });
  });
  const undecided = rows.filter((r) => r.status === 'new_product' && !decisions.has(r.line)).map((r) => r.line);
  if (undecided.length) {
    const shown = undecided.slice(0, 10).join(', ') + (undecided.length > 10 ? '…' : '');
    throw invalidField('decisions', `Escolha vincular, criar ou ignorar para as linhas sem produto correspondente: ${shown}.`);
  }

  const productIds = new Set(catalog.products.map((p) => p.id));
  const categoryIds = new Set(catalog.categories.map((c) => c.id));
  /** RN-101: uma oferta por fornecedor em cada produto. */
  const offered = new Set(catalog.offers.map((o) => o.productId));
  if (input.defaultCategoryId && !categoryIds.has(input.defaultCategoryId)) throw invalidField('defaultCategoryId', 'Categoria não encontrada.');

  const products: NewProduct[] = [];
  const offers: NewOffer[] = [];
  const priceChanges: PriceChange[] = [];
  const reactivate: string[] = [];
  let [reactivated, unchanged, skipped, errors] = [0, 0, 0, 0];

  for (const row of rows) {
    const { decision, index } = decisions.get(row.line) ?? {};
    if (row.status === 'error' || row.priceCents === null) {
      errors++;
      continue;
    }
    if (decision?.action === 'skip') {
      skipped++;
      continue;
    }
    if (row.offerId) {
      if (row.reactivates) reactivated++;
      if (row.status === 'price_changed') priceChanges.push({ offerId: row.offerId, oldPriceCents: row.oldPriceCents, newPriceCents: row.priceCents });
      else if (row.reactivates) reactivate.push(row.offerId);
      else unchanged++;
      continue;
    }
    let productId: string;
    if (decision?.action === 'create') {
      const categoryId = decision.categoryId ?? row.categoryId ?? input.defaultCategoryId;
      if (!categoryId) throw invalidField(`decisions.${index}.categoryId`, `Escolha a categoria do produto da linha ${row.line}.`);
      if (!categoryIds.has(categoryId)) throw invalidField(`decisions.${index}.categoryId`, 'Categoria não encontrada.');
      productId = randomUUID();
      products.push({ id: productId, name: row.name, brand: row.brand, manufacturerCode: row.manufacturerCode, ean: row.ean, categoryId });
    } else {
      const linked = decision?.productId ?? row.productId;
      const field = `decisions.${index}.productId`;
      if (!linked) throw invalidField(field, `Escolha o produto da linha ${row.line}.`);
      // Reconhecido na leitura e excluído depois: não há escolha para corrigir, só ler de novo.
      if (!productIds.has(linked) && index === undefined) throw Errors.conflict('O catálogo mudou depois da pré-visualização. Envie a planilha de novo.');
      if (!productIds.has(linked)) throw invalidField(field, 'Produto não encontrado.');
      if (offered.has(linked)) throw invalidField(index === undefined ? 'decisions' : field, `O produto da linha ${row.line} já tem oferta deste fornecedor.`);
      productId = linked;
    }
    offered.add(productId);
    offers.push({ id: randomUUID(), productId, supplierCode: row.supplierCode, priceCents: row.priceCents });
  }
  return { products, offers, priceChanges, reactivate, reactivated, unchanged, skipped, errors };
}
