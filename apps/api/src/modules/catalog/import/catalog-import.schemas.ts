import { Readable } from 'node:stream';
import { z } from 'zod';
import { centsSchema } from '../../../shared/money.js';
import { FIELDS, REQUIRED_FIELDS } from './catalog-import.rules.js';

/** Importação de planilha de preços (docs/spec/catalogo-projetos.md, §6.1). */

/** RN-110. */
export const MAX_IMPORT_BYTES = 5 * 1024 * 1024;
export const MAX_IMPORT_ROWS = 5000;
export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const importParamsSchema = z.object({ importId: z.uuid() });

const title = z.string().trim().min(1).max(110);
const mappingShape = { supplierCode: title, name: title, price: title, brand: title.optional(), manufacturerCode: title.optional(), ean: title.optional(), category: title.optional() };
const differentColumns = (mapping: Record<string, string | undefined>) => {
  const titles = Object.values(mapping).filter((t) => t !== undefined);
  return new Set(titles).size === titles.length;
};

/** Campo `mapping` do envio, em JSON: título da coluna de cada campo. */
export const sentMappingSchema = z.strictObject({
  columns: z.strictObject(mappingShape).refine(differentColumns, 'Cada coluna só pode ser usada em um campo.'),
  /** Linha do cabeçalho no arquivo. Ausente = detectada. */
  headerLine: z.number().int().min(1).max(1_048_576).optional(),
});

const partialMappingSchema = z.object(Object.fromEntries(FIELDS.map((f) => [f, z.string().optional()])) as Record<(typeof FIELDS)[number], z.ZodOptional<z.ZodString>>);
export const savedMappingSchema = z.object({ columns: partialMappingSchema.nullable(), updatedAt: z.iso.datetime().nullable() }).meta({ id: 'SupplierImportMapping' });
export type SavedMappingDto = z.infer<typeof savedMappingSchema>;

export const previewRowSchema = z
  .object({
    /** Linha no arquivo. */
    line: z.number().int(),
    status: z.enum(['new_offer', 'new_product', 'price_changed', 'unchanged', 'error']),
    supplierCode: z.string(),
    name: z.string(),
    brand: z.string().nullable(),
    manufacturerCode: z.string().nullable(),
    ean: z.string().nullable(),
    category: z.string().nullable(),
    categoryId: z.uuid().nullable(),
    priceCents: centsSchema.nullable(),
    oldPriceCents: centsSchema.nullable(),
    offerId: z.uuid().nullable(),
    productId: z.uuid().nullable(),
    productName: z.string().nullable(),
    matchedBy: z.enum(['supplierCode', 'ean', 'manufacturerCode']).nullable(),
    reactivates: z.boolean(),
    suggestions: z.array(z.object({ productId: z.uuid(), name: z.string(), brand: z.string().nullable() })),
    error: z.string().nullable(),
    warnings: z.array(z.string()),
  })
  .meta({ id: 'CatalogImportRow' });

const missingOfferSchema = z.object({ offerId: z.uuid(), productId: z.uuid(), productName: z.string(), supplierCode: z.string(), priceCents: centsSchema });
const count = z.number().int();

export const previewSchema = z
  .object({
    /** Nulo quando falta associar coluna obrigatória: envie de novo com `mapping`. */
    importId: z.uuid().nullable(),
    expiresAt: z.iso.datetime().nullable(),
    fileName: z.string(),
    headerLine: z.number().int(),
    detectedColumns: z.array(z.string()),
    mapping: partialMappingSchema,
    missingFields: z.array(z.enum(REQUIRED_FIELDS)),
    summary: z.object({ total: count, newOffers: count, newProducts: count, priceChanged: count, unchanged: count, errors: count, reactivated: count, missingOffers: count }),
    rows: z.array(previewRowSchema),
    missingOffers: z.array(missingOfferSchema),
  })
  .meta({ id: 'CatalogImportPreview' });
export type PreviewDto = z.infer<typeof previewSchema>;

export const applyBodySchema = z
  .strictObject({
    decisions: z
      .array(
        z.strictObject({
          /** `line` da pré-visualização. */
          row: z.number().int().min(1),
          action: z.enum(['link', 'create', 'skip']),
          /** Só em `link`. */
          productId: z.uuid().optional(),
          /** Só em `create`: ausente, vale a categoria da planilha e, sem ela, `defaultCategoryId`. */
          categoryId: z.uuid().optional(),
        }),
      )
      .max(MAX_IMPORT_ROWS),
    missingOffers: z.enum(['keep', 'deactivate']),
    /** Categoria principal dos produtos criados sem categoria reconhecida. */
    defaultCategoryId: z.uuid().optional(),
  })
  .meta({ id: 'ApplyCatalogImportRequest' });
export type ApplyInput = z.output<typeof applyBodySchema>;

export const applyResultSchema = z
  .object({ productsCreated: count, offersCreated: count, pricesChanged: count, offersReactivated: count, offersDeactivated: count, unchanged: count, skipped: count, errors: count })
  .meta({ id: 'CatalogImportResult' });
export type ApplyResultDto = z.infer<typeof applyResultSchema>;

export const templateSchema = z.custom<Readable>((value) => value instanceof Readable).meta({
  description: 'Modelo de planilha.',
  content: { [XLSX_MIME]: { schema: { type: 'string', format: 'binary' } } },
});
