import { z } from 'zod';
import { isValidCnpj, normalizeCnpj } from '../../shared/cnpj.js';
import { markupSchema } from '../../shared/markup.js';
import { centsSchema } from '../../shared/money.js';
import { cursorSchema, limitSchema } from '../../shared/pagination.js';
import { QUOTE_BLOCK_IDS } from '../../shared/quote-blocks.js';

/** Catálogo de produtos (docs/spec/catalogo-projetos.md, §6.1). */

/** RN-108. */
export const MAX_CATEGORIES = 100;
/** RN-137. */
export const MAX_MARKUP_GROUPS = 100;
export const MAX_CATEGORIES_PER_PRODUCT = 20;
export const MAX_SORT_ORDER = 10_000;
export const SLUG_MAX = 60;

const tooLong = (max: number) => `Use no máximo ${max} caracteres.`;
const required = (max: number) => z.string().trim().min(1, 'Preencha este campo.').max(max, tooLong(max));
/** Texto opcional: `null` ou vazio = sem valor. */
const optional = (max: number) => z.string().trim().max(max, tooLong(max)).nullable().transform((v) => v || null);

/** CNPJ com ou sem pontuação, inclusive o alfanumérico, com os dígitos verificadores conferidos. Gravado sem pontuação. */
const documentSchema = z
  .string()
  .trim()
  .max(20, tooLong(20))
  .nullable()
  .transform((v) => (v ? normalizeCnpj(v) : null))
  .refine((v) => v === null || isValidCnpj(v), 'CNPJ inválido. Confira os 14 caracteres.');

const eanSchema = z
  .string()
  .trim()
  .max(14, tooLong(14))
  .nullable()
  .transform((v) => v || null)
  .refine((v) => v === null || /^(\d{8}|\d{12,14})$/.test(v), 'Informe um EAN com 8, 12, 13 ou 14 dígitos.');

const slugSchema = z.string().regex(/^[a-z0-9-]{1,60}$/, 'Use só letras minúsculas sem acento, números e hífen (até 60).');
const sortOrderSchema = z.number().int().min(0).max(MAX_SORT_ORDER);
const revisionSchema = z.number().int().min(1).max(2_147_483_647);

/** Corpo de `PATCH`: a `revision` lida e ao menos um campo. */
const patchBody = <S extends z.ZodRawShape>(shape: S) =>
  z
    .strictObject({ revision: revisionSchema, ...z.strictObject(shape).partial().shape })
    .refine((body) => Object.entries(body).some(([key, value]) => key !== 'revision' && value !== undefined), { message: 'Informe ao menos um campo para alterar.' });

const recordFields = { active: z.boolean(), revision: z.number().int(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() };
const activeQuery = z.enum(['true', 'false']).transform((v) => v === 'true').optional();
const searchQuery = z.string().trim().max(120, tooLong(120)).optional();

export const idParamsSchema = z.object({ id: z.uuid() });

// ───────────────────────────── exclusão em lote ─────────────────────────────

/** RN-166. */
export const MAX_BULK_DELETE = 100;
export const bulkDeleteBodySchema = z
  .strictObject({ ids: z.array(z.uuid()).min(1, 'Marque ao menos um item.').max(MAX_BULK_DELETE, `Envie até ${MAX_BULK_DELETE} itens por vez.`) })
  .meta({ id: 'CatalogBulkDeleteRequest' });
export const bulkDeleteResultSchema = z
  .object({
    /** Quantos saíram. Id que não existe mais não conta nem dá erro. */
    deleted: z.number().int(),
    /** Os que ficaram, por estarem em uso (RN-104). */
    kept: z.array(z.object({ id: z.uuid(), name: z.string(), reason: z.enum(['in_project', 'has_products']) })),
  })
  .meta({ id: 'CatalogBulkDeleteResult' });
export type BulkDeleteResult = z.infer<typeof bulkDeleteResultSchema>;

// ───────────────────────────── fornecedores ─────────────────────────────

export const supplierSchema = z
  .object({
    id: z.uuid(),
    /** Gerado no cadastro, como `001/26` (RN-139). */
    code: z.string(),
    name: z.string(),
    document: z.string().nullable(),
    /** Custos cadastrados: saem junto se o fornecedor for excluído (RN-104). */
    offersCount: z.number().int(),
    ...recordFields,
  })
  .meta({ id: 'Supplier' });
export type SupplierDto = z.infer<typeof supplierSchema>;
export const supplierListSchema = z.object({ items: z.array(supplierSchema), nextCursor: z.string().nullable() }).meta({ id: 'SupplierList' });

const supplierFields = { name: required(180), document: documentSchema, active: z.boolean() };
export const createSupplierBodySchema = z
  .strictObject({ ...supplierFields, document: documentSchema.optional(), active: z.boolean().default(true) })
  .meta({ id: 'CreateSupplierRequest' });
export type CreateSupplierInput = z.output<typeof createSupplierBodySchema>;
export const updateSupplierBodySchema = patchBody(supplierFields).meta({ id: 'UpdateSupplierRequest' });
export type UpdateSupplierInput = z.output<typeof updateSupplierBodySchema>;

export const listSuppliersQuerySchema = z.object({
  /** Parte do nome (sem diferenciar maiúsculas nem acentos) ou do CNPJ. */
  q: searchQuery,
  active: activeQuery,
  limit: limitSchema,
  cursor: cursorSchema.optional(),
});
export type ListSuppliersQuery = z.output<typeof listSuppliersQuerySchema>;

// ───────────────────────────── categorias ─────────────────────────────

/** RN-168: onde os itens da categoria entram no Excel da cotação. `null` = ainda não escolhido. */
const quoteBlockSchema = z.enum(QUOTE_BLOCK_IDS).nullable();
export const categorySchema = z.object({ id: z.uuid(), name: z.string(), slug: z.string(), sortOrder: z.number().int(), quoteBlock: quoteBlockSchema, ...recordFields }).meta({ id: 'CatalogCategory' });
export type CategoryDto = z.infer<typeof categorySchema>;
export const categoryListSchema = z.object({ items: z.array(categorySchema) }).meta({ id: 'CatalogCategoryList' });

const categoryFields = { name: required(80), slug: slugSchema, sortOrder: sortOrderSchema, quoteBlock: quoteBlockSchema, active: z.boolean() };
export const createCategoryBodySchema = z
  .strictObject({ ...categoryFields, slug: slugSchema.optional(), sortOrder: sortOrderSchema.optional(), quoteBlock: quoteBlockSchema.default(null), active: z.boolean().default(true) })
  .meta({ id: 'CreateCatalogCategoryRequest' });
export type CreateCategoryInput = z.output<typeof createCategoryBodySchema>;
export const updateCategoryBodySchema = patchBody(categoryFields).meta({ id: 'UpdateCatalogCategoryRequest' });
export type UpdateCategoryInput = z.output<typeof updateCategoryBodySchema>;

// ───────────────────────────── markup ─────────────────────────────

export const markupGroupSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    /** Milésimos: `1600` = 1,6. */
    markupMillis: z.number().int(),
    /** Produtos no grupo, ativos ou não. Só um grupo sem produtos pode ser apagado. */
    productsCount: z.number().int(),
    revision: z.number().int(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'MarkupGroup' });
export type MarkupGroupDto = z.infer<typeof markupGroupSchema>;
export const markupGroupListSchema = z.object({ items: z.array(markupGroupSchema) }).meta({ id: 'MarkupGroupList' });

const markupGroupFields = { name: required(80), markupMillis: markupSchema };
export const createMarkupGroupBodySchema = z.strictObject(markupGroupFields).meta({ id: 'CreateMarkupGroupRequest' });
export type CreateMarkupGroupInput = z.output<typeof createMarkupGroupBodySchema>;
export const updateMarkupGroupBodySchema = patchBody(markupGroupFields).meta({ id: 'UpdateMarkupGroupRequest' });
export type UpdateMarkupGroupInput = z.output<typeof updateMarkupGroupBodySchema>;

// ───────────────────────────── ofertas ─────────────────────────────

export const offerSchema = z
  .object({
    id: z.uuid(),
    productId: z.uuid(),
    supplierId: z.uuid(),
    supplierName: z.string(),
    supplierCode: z.string().nullable(),
    /** Custo de compra no fornecedor (RN-118). */
    priceCents: centsSchema,
    priceUpdatedAt: z.iso.datetime(),
    /** Dia da cotação (RN-119). */
    priceDate: z.iso.date().nullable(),
    ...recordFields,
  })
  .meta({ id: 'Offer' });
export type OfferDto = z.infer<typeof offerSchema>;

const offerFields = { supplierCode: optional(80), priceCents: centsSchema, priceDate: z.iso.date().nullable(), active: z.boolean() };
export const createOfferBodySchema = z
  .strictObject({ supplierId: z.uuid(), ...offerFields, supplierCode: offerFields.supplierCode.optional(), priceDate: offerFields.priceDate.optional(), active: z.boolean().default(true) })
  .meta({ id: 'CreateOfferRequest' });
export type CreateOfferInput = z.output<typeof createOfferBodySchema>;
export const updateOfferBodySchema = patchBody(offerFields).meta({ id: 'UpdateOfferRequest' });
export type UpdateOfferInput = z.output<typeof updateOfferBodySchema>;

export const priceChangeSchema = z
  .object({
    id: z.uuid(),
    /** `null` na primeira linha, gravada com a oferta. */
    oldPriceCents: centsSchema.nullable(),
    newPriceCents: centsSchema,
    source: z.enum(['manual', 'import']),
    changedByName: z.string().nullable(),
    changedAt: z.iso.datetime(),
  })
  .meta({ id: 'OfferPriceChange' });
export type PriceChangeDto = z.infer<typeof priceChangeSchema>;
export const priceHistorySchema = z.object({ items: z.array(priceChangeSchema), nextCursor: z.string().nullable() }).meta({ id: 'OfferPriceHistory' });
export const priceHistoryQuerySchema = z.object({ limit: limitSchema, cursor: cursorSchema.optional() });
export type PriceHistoryQuery = z.output<typeof priceHistoryQuerySchema>;

// ───────────────────────────── produtos ─────────────────────────────

export const productSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    description: z.string().nullable(),
    brand: z.string().nullable(),
    manufacturerCode: z.string().nullable(),
    ean: z.string().nullable(),
    primaryCategoryId: z.uuid(),
    categoryIds: z.array(z.uuid()),
    markupGroupId: z.uuid().nullable(),
    /** Valor próprio do produto, em milésimos. Nulo: vale o do grupo; sem grupo, 1,0. */
    markupMillis: z.number().int().nullable(),
    /** Todas, inclusive as desativadas, na ordem do nome do fornecedor. */
    offers: z.array(offerSchema),
    ...recordFields,
  })
  .meta({ id: 'Product' });
export type ProductDto = z.infer<typeof productSchema>;
export const productListSchema = z.object({ items: z.array(productSchema), nextCursor: z.string().nullable() }).meta({ id: 'ProductList' });

const productTexts = { description: optional(1000), brand: optional(80), manufacturerCode: optional(80), ean: eanSchema };
/** Grupo ou valor próprio, nunca os dois (RN-138). */
const productMarkup = { markupGroupId: z.uuid().nullable(), markupMillis: markupSchema.nullable() };
const productFields = {
  name: required(250),
  ...productTexts,
  ...productMarkup,
  primaryCategoryId: z.uuid(),
  categoryIds: z.array(z.uuid()).min(1, 'Escolha ao menos uma categoria.').max(MAX_CATEGORIES_PER_PRODUCT, `Use no máximo ${MAX_CATEGORIES_PER_PRODUCT} categorias.`),
  active: z.boolean(),
};
export const createProductBodySchema = z
  .strictObject({ ...productFields, ...z.strictObject({ ...productTexts, ...productMarkup }).partial().shape, active: z.boolean().default(true) })
  .meta({ id: 'CreateProductRequest' });
export type CreateProductInput = z.output<typeof createProductBodySchema>;
export const updateProductBodySchema = patchBody(productFields).meta({ id: 'UpdateProductRequest' });
export type UpdateProductInput = z.output<typeof updateProductBodySchema>;

export const listProductsQuerySchema = z.object({
  /** Parte do nome ou da marca (sem diferenciar maiúsculas nem acentos), do código do fabricante, do EAN ou do código em um fornecedor. */
  q: searchQuery,
  categoryId: z.uuid().optional(),
  supplierId: z.uuid().optional(),
  active: activeQuery,
  limit: limitSchema,
  cursor: cursorSchema.optional(),
});
export type ListProductsQuery = z.output<typeof listProductsQuerySchema>;
