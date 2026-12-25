import { z } from 'zod';
import { isValidCnpj, normalizeCnpj } from '../../shared/cnpj.js';
import { centsSchema } from '../../shared/money.js';
import { cursorSchema, limitSchema } from '../../shared/pagination.js';

/** Catálogo de produtos (docs/spec/catalogo-projetos.md, §6.1). */

/** RN-108. */
export const MAX_CATEGORIES = 100;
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
  .transform((v) => (v && normalizeCnpj(v)) || null)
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

// ───────────────────────────── fornecedores ─────────────────────────────

export const supplierSchema = z.object({ id: z.uuid(), name: z.string(), document: z.string().nullable(), ...recordFields }).meta({ id: 'Supplier' });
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

export const categorySchema = z.object({ id: z.uuid(), name: z.string(), slug: z.string(), sortOrder: z.number().int(), ...recordFields }).meta({ id: 'CatalogCategory' });
export type CategoryDto = z.infer<typeof categorySchema>;
export const categoryListSchema = z.object({ items: z.array(categorySchema) }).meta({ id: 'CatalogCategoryList' });

const categoryFields = { name: required(80), slug: slugSchema, sortOrder: sortOrderSchema, active: z.boolean() };
export const createCategoryBodySchema = z
  .strictObject({ ...categoryFields, slug: slugSchema.optional(), sortOrder: sortOrderSchema.optional(), active: z.boolean().default(true) })
  .meta({ id: 'CreateCatalogCategoryRequest' });
export type CreateCategoryInput = z.output<typeof createCategoryBodySchema>;
export const updateCategoryBodySchema = patchBody(categoryFields).meta({ id: 'UpdateCatalogCategoryRequest' });
export type UpdateCategoryInput = z.output<typeof updateCategoryBodySchema>;

// ───────────────────────────── ofertas ─────────────────────────────

export const offerSchema = z
  .object({
    id: z.uuid(),
    productId: z.uuid(),
    supplierId: z.uuid(),
    supplierName: z.string(),
    supplierCode: z.string(),
    priceCents: centsSchema,
    priceUpdatedAt: z.iso.datetime(),
    ...recordFields,
  })
  .meta({ id: 'Offer' });
export type OfferDto = z.infer<typeof offerSchema>;

const offerFields = { supplierCode: required(80), priceCents: centsSchema, active: z.boolean() };
export const createOfferBodySchema = z.strictObject({ supplierId: z.uuid(), ...offerFields, active: z.boolean().default(true) }).meta({ id: 'CreateOfferRequest' });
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
    /** Todas, inclusive as desativadas, na ordem do nome do fornecedor. */
    offers: z.array(offerSchema),
    ...recordFields,
  })
  .meta({ id: 'Product' });
export type ProductDto = z.infer<typeof productSchema>;
export const productListSchema = z.object({ items: z.array(productSchema), nextCursor: z.string().nullable() }).meta({ id: 'ProductList' });

const productTexts = { description: optional(1000), brand: optional(80), manufacturerCode: optional(80), ean: eanSchema };
const productFields = {
  name: required(250),
  ...productTexts,
  primaryCategoryId: z.uuid(),
  categoryIds: z.array(z.uuid()).min(1, 'Escolha ao menos uma categoria.').max(MAX_CATEGORIES_PER_PRODUCT, `Use no máximo ${MAX_CATEGORIES_PER_PRODUCT} categorias.`),
  active: z.boolean(),
};
export const createProductBodySchema = z
  .strictObject({ ...productFields, ...z.strictObject(productTexts).partial().shape, active: z.boolean().default(true) })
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
