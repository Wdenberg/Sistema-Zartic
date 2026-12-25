import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, integer, numeric, pgTable, primaryKey, unique, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import { id, revision, timestamps, tstz } from './_columns.js';
import { organizations, users } from './identity.js';

/** Catálogo de produtos (docs/spec/catalogo-projetos.md, §5). Nada aqui é apagado, só desativado (RN-104). */

export const suppliers = pgTable(
  'suppliers',
  {
    id: id(),
    organizationId: uuid().notNull(),
    name: varchar({ length: 180 }).notNull(),
    /** CNPJ sem pontuação. */
    document: varchar({ length: 14 }),
    active: boolean().notNull().default(true),
    revision: revision(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_suppliers', columns: [t.id] }),
    foreignKey({ name: 'fk_suppliers__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    unique('uq_suppliers__organization_id_id').on(t.organizationId, t.id),
    uniqueIndex('uq_suppliers__organization_id_document').on(t.organizationId, t.document).where(sql`${t.document} is not null`),
    index('ix_suppliers__organization_id_name').on(t.organizationId, t.name),
  ],
);

export const categories = pgTable(
  'categories',
  {
    id: id(),
    organizationId: uuid().notNull(),
    name: varchar({ length: 80 }).notNull(),
    slug: varchar({ length: 60 }).notNull(),
    sortOrder: integer().notNull(),
    active: boolean().notNull().default(true),
    revision: revision(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_categories', columns: [t.id] }),
    foreignKey({ name: 'fk_categories__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    unique('uq_categories__organization_id_id').on(t.organizationId, t.id),
    unique('uq_categories__organization_id_slug').on(t.organizationId, t.slug),
    check('ck_categories__slug', sql`${t.slug} ~ '^[a-z0-9-]{1,60}$'`),
    check('ck_categories__sort_order', sql`${t.sortOrder} between 0 and 10000`),
  ],
);

export const products = pgTable(
  'products',
  {
    id: id(),
    organizationId: uuid().notNull(),
    name: varchar({ length: 250 }).notNull(),
    description: varchar({ length: 1000 }),
    brand: varchar({ length: 80 }),
    manufacturerCode: varchar({ length: 80 }),
    ean: varchar({ length: 14 }),
    /** Também está em `product_categories` (RN-103): garantido no service. */
    primaryCategoryId: uuid().notNull(),
    active: boolean().notNull().default(true),
    revision: revision(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_products', columns: [t.id] }),
    foreignKey({ name: 'fk_products__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    foreignKey({
      name: 'fk_products__organization_id_primary_category_id',
      columns: [t.organizationId, t.primaryCategoryId],
      foreignColumns: [categories.organizationId, categories.id],
    }).onDelete('restrict'),
    unique('uq_products__organization_id_id').on(t.organizationId, t.id),
    uniqueIndex('uq_products__organization_id_ean').on(t.organizationId, t.ean).where(sql`${t.ean} is not null`),
    uniqueIndex('uq_products__organization_id_brand_manufacturer_code')
      .on(t.organizationId, sql`lower(${t.brand})`, sql`lower(${t.manufacturerCode})`)
      .where(sql`${t.brand} is not null and ${t.manufacturerCode} is not null`),
    index('ix_products__organization_id_name').on(t.organizationId, t.name),
    index('ix_products__organization_id_primary_category_id').on(t.organizationId, t.primaryCategoryId),
    check('ck_products__ean', sql`${t.ean} ~ '^([0-9]{8}|[0-9]{12,14})$'`),
  ],
);

export const productCategories = pgTable(
  'product_categories',
  {
    organizationId: uuid().notNull(),
    productId: uuid().notNull(),
    categoryId: uuid().notNull(),
  },
  (t) => [
    primaryKey({ name: 'pk_product_categories', columns: [t.organizationId, t.productId, t.categoryId] }),
    foreignKey({ name: 'fk_product_categories__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    foreignKey({
      name: 'fk_product_categories__organization_id_product_id',
      columns: [t.organizationId, t.productId],
      foreignColumns: [products.organizationId, products.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'fk_product_categories__organization_id_category_id',
      columns: [t.organizationId, t.categoryId],
      foreignColumns: [categories.organizationId, categories.id],
    }).onDelete('restrict'),
    index('ix_product_categories__organization_id_category_id').on(t.organizationId, t.categoryId),
  ],
);

/** Preço de um produto em um fornecedor (RN-101). */
export const supplierOffers = pgTable(
  'supplier_offers',
  {
    id: id(),
    organizationId: uuid().notNull(),
    productId: uuid().notNull(),
    supplierId: uuid().notNull(),
    supplierCode: varchar({ length: 80 }).notNull(),
    /** Texto decimal no código; centavos inteiros na API (`shared/money.ts`, RN-105). */
    price: numeric({ precision: 12, scale: 2 }).notNull(),
    priceUpdatedAt: tstz().notNull(),
    active: boolean().notNull().default(true),
    revision: revision(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_supplier_offers', columns: [t.id] }),
    foreignKey({ name: 'fk_supplier_offers__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    foreignKey({
      name: 'fk_supplier_offers__organization_id_product_id',
      columns: [t.organizationId, t.productId],
      foreignColumns: [products.organizationId, products.id],
    }).onDelete('restrict'),
    // Índice da FK: as duas chaves únicas de fornecedor começam por (organization_id, supplier_id).
    foreignKey({
      name: 'fk_supplier_offers__organization_id_supplier_id',
      columns: [t.organizationId, t.supplierId],
      foreignColumns: [suppliers.organizationId, suppliers.id],
    }).onDelete('restrict'),
    unique('uq_supplier_offers__organization_id_id').on(t.organizationId, t.id),
    unique('uq_supplier_offers__organization_id_supplier_id_supplier_code').on(t.organizationId, t.supplierId, t.supplierCode),
    unique('uq_supplier_offers__organization_id_supplier_id_product_id').on(t.organizationId, t.supplierId, t.productId),
    index('ix_supplier_offers__organization_id_product_id').on(t.organizationId, t.productId),
    check('ck_supplier_offers__price', sql`${t.price} >= 0`),
  ],
);

/** Toda mudança de preço, manual ou por importação (RN-106). Só recebe inserções. */
export const offerPriceHistory = pgTable(
  'offer_price_history',
  {
    id: id(),
    organizationId: uuid().notNull(),
    offerId: uuid().notNull(),
    /** Nulo na primeira linha, gravada com a oferta. */
    oldPrice: numeric({ precision: 12, scale: 2 }),
    newPrice: numeric({ precision: 12, scale: 2 }).notNull(),
    source: varchar({ length: 16 }).$type<'manual' | 'import'>().notNull(),
    changedBy: uuid(),
    changedAt: tstz().notNull(),
  },
  (t) => [
    primaryKey({ name: 'pk_offer_price_history', columns: [t.id] }),
    foreignKey({ name: 'fk_offer_price_history__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    foreignKey({
      name: 'fk_offer_price_history__organization_id_offer_id',
      columns: [t.organizationId, t.offerId],
      foreignColumns: [supplierOffers.organizationId, supplierOffers.id],
    }).onDelete('restrict'),
    // SQL: ON DELETE SET NULL ("changed_by").
    foreignKey({
      name: 'fk_offer_price_history__organization_id_changed_by',
      columns: [t.organizationId, t.changedBy],
      foreignColumns: [users.organizationId, users.id],
    }).onDelete('set null'),
    index('ix_offer_price_history__organization_id_offer_id_changed_at_id').on(t.organizationId, t.offerId, t.changedAt, t.id),
    index('ix_offer_price_history__organization_id_changed_by').on(t.organizationId, t.changedBy),
    check('ck_offer_price_history__source', sql`${t.source} in ('manual','import')`),
    check('ck_offer_price_history__prices', sql`${t.oldPrice} >= 0 and ${t.newPrice} >= 0`),
  ],
);
