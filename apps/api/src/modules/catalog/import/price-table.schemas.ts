import { z } from 'zod';
import { markupSchema } from '../../../shared/markup.js';
import { centsSchema } from '../../../shared/money.js';
import { MAX_IMPORT_ROWS } from './catalog-import.schemas.js';
import { MAX_SUPPLIER_NAME, TABLE_FIELDS, TABLE_REQUIRED } from './price-table.rules.js';

/** Importação da tabela de preços geral (docs/spec/catalogo-projetos.md, §4.6). */

const title = z.string().trim().min(1).max(110);
/** Campo `mapping` do envio, em JSON: título da coluna de cada campo. */
export const sentTableMappingSchema = z.strictObject({
  columns: z
    .strictObject({ name: title, cost: title, supplier: title, date: title.optional(), note: title.optional(), type: title.optional(), sale: title.optional() })
    .refine((columns) => new Set(Object.values(columns)).size === Object.values(columns).length, 'Cada coluna só pode ser usada em um campo.'),
  headerLine: z.number().int().min(1).max(1_048_576).optional(),
});
export const sentSheetSchema = z.string().min(1).max(100);

const count = z.number().int();
const line = z.number().int().min(1);
const key = z.string().min(1).max(200);

export const tableRowSchema = z
  .object({
    /** Linha no arquivo. */
    line: count,
    status: z.enum(['new_product', 'new_offer', 'price_changed', 'unchanged', 'older_quote', 'duplicate', 'excluded', 'error']),
    /** Por que a linha não entra. */
    reason: z.string().nullable(),
    name: z.string(),
    supplier: z.string(),
    costCents: centsSchema.nullable(),
    date: z.iso.date().nullable(),
    note: z.string().nullable(),
    type: z.string().nullable(),
    markupKey: z.string().nullable(),
    ownMarkupMillis: z.number().int().nullable(),
    productId: z.uuid().nullable(),
    productName: z.string().nullable(),
    oldPriceCents: centsSchema.nullable(),
    suggestions: z.array(z.object({ productId: z.uuid(), name: z.string(), brand: z.string().nullable() })),
    warnings: z.array(z.string()),
  })
  .meta({ id: 'PriceTableRow' });

export const tablePreviewSchema = z
  .object({
    /** Nulo quando falta associar coluna obrigatória: envie de novo com `mapping`. */
    importId: z.uuid().nullable(),
    expiresAt: z.iso.datetime().nullable(),
    fileName: z.string(),
    sheets: z.array(z.string()),
    /** A aba lida: a enviada ou a sugerida. */
    sheet: z.string(),
    headerLine: count,
    detectedColumns: z.array(z.string()),
    /** Exemplos do conteúdo de cada coluna, na mesma ordem. */
    columnSamples: z.array(z.array(z.string())),
    mapping: z.object(Object.fromEntries(TABLE_FIELDS.map((f) => [f, z.string().optional()])) as Record<(typeof TABLE_FIELDS)[number], z.ZodOptional<z.ZodString>>),
    missingFields: z.array(z.enum(TABLE_REQUIRED)),
    summary: z.object({ total: count, newProducts: count, newOffers: count, priceChanged: count, unchanged: count, olderQuotes: count, duplicates: count, excluded: count, errors: count }),
    suppliers: z.array(
      z.object({
        /** Identifica o nome nas decisões. */
        key,
        name: z.string(),
        rows: count,
        /** O já reconhecido, pelo nome ou pela escolha da importação anterior. */
        supplierId: z.uuid().nullable(),
        /** Ignorado na importação anterior. */
        ignored: z.boolean(),
        /** Nomes parecidos: cadastrados (`supplierId`) ou da própria planilha (`key`). */
        similar: z.array(z.object({ supplierId: z.uuid().nullable(), key: key.nullable(), name: z.string() })),
      }),
    ),
    /** Títulos encontrados, com as linhas que cada um traz. */
    sections: z.array(z.object({ line: count, title: z.string(), rows: count })),
    types: z.array(z.object({ type: z.string(), rows: count })),
    /** Conjuntos de markup das fórmulas; `none` são as linhas sem fórmula reconhecida. `markupMillis`: o valor nas células, se houver. */
    markups: z.array(z.object({ key, rows: count, markupMillis: z.number().int().nullable(), examples: z.array(z.string()) })),
    rows: z.array(tableRowSchema),
  })
  .meta({ id: 'PriceTablePreview' });
export type TablePreviewDto = z.infer<typeof tablePreviewSchema>;

/** Uma categoria existente ou o nome de uma nova. */
const categoryChoiceSchema = z.union([z.strictObject({ categoryId: z.uuid() }), z.strictObject({ name: z.string().trim().min(1).max(80) })]);
export type CategoryChoice = z.output<typeof categoryChoiceSchema>;

export const applyTableBodySchema = z
  .strictObject({
    /** Uma decisão por nome de fornecedor. Criar dois com o mesmo `name` cadastra um só. */
    suppliers: z
      .array(
        z.strictObject({
          key,
          action: z.enum(['link', 'create', 'skip']),
          /** Só em `link`. */
          supplierId: z.uuid().optional(),
          /** Só em `create`. Ausente, vale o nome da planilha. */
          name: z.string().trim().min(1).max(MAX_SUPPLIER_NAME).optional(),
        }),
      )
      .max(MAX_IMPORT_ROWS),
    /** Cada trecho começa em `line` e vai até o próximo. */
    sections: z.array(z.strictObject({ line, category: categoryChoiceSchema })).max(500),
    /** Categoria dos tipos da planilha. Vale mais que a do trecho. */
    types: z.array(z.strictObject({ type: z.string().min(1).max(80), category: categoryChoiceSchema })).max(200),
    /** Markup dos produtos novos de cada conjunto: um grupo, um valor ou nenhum dos dois (sem markup). */
    markups: z.array(z.strictObject({ key, markupGroupId: z.uuid().optional(), markupMillis: markupSchema.optional() })).max(200),
    /** Exceções. Sem decisão, a linha usa o produto de mesmo nome ou cria um. */
    rows: z.array(z.strictObject({ line, action: z.enum(['link', 'skip']), productId: z.uuid().optional() })).max(MAX_IMPORT_ROWS),
  })
  .meta({ id: 'ApplyPriceTableRequest' });
export type ApplyTableInput = z.output<typeof applyTableBodySchema>;

export const tableResultSchema = z
  .object({ suppliersCreated: count, categoriesCreated: count, productsCreated: count, offersCreated: count, pricesChanged: count, unchanged: count, skipped: count, errors: count })
  .meta({ id: 'PriceTableResult' });
export type TableResultDto = z.infer<typeof tableResultSchema>;
