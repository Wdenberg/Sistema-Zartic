import { sql } from 'drizzle-orm';
import { boolean, check, date, foreignKey, index, integer, jsonb, numeric, pgTable, primaryKey, unique, uniqueIndex, uuid, varchar } from 'drizzle-orm/pg-core';
import type { QuoteBlock } from '../../../shared/quote-blocks.js';
import { id, revision, timestamps, tstz } from './_columns.js';
import { organizations, users } from './identity.js';

/** Catálogo de produtos (docs/spec/catalogo-projetos.md, §5). Nada aqui é apagado, só desativado (RN-104), menos o grupo de markup. */

/** Último código de fornecedor dado no ano (RN-139). Só cresce. */
export const supplierCodeCounters = pgTable(
  'supplier_code_counters',
  {
    organizationId: uuid().notNull(),
    year: integer().notNull(),
    lastSeq: integer().notNull(),
  },
  (t) => [
    primaryKey({ name: 'pk_supplier_code_counters', columns: [t.organizationId, t.year] }),
    foreignKey({ name: 'fk_supplier_code_counters__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
  ],
);

export const suppliers = pgTable(
  'suppliers',
  {
    id: id(),
    organizationId: uuid().notNull(),
    /** Código `001/26`: sequência no ano do cadastro (RN-139). */
    codeYear: integer().notNull(),
    codeSeq: integer().notNull(),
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
    unique('uq_suppliers__organization_id_code_year_code_seq').on(t.organizationId, t.codeYear, t.codeSeq),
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
    /** Onde os itens entram no Excel da cotação (RN-168). Nulo = ainda não escolhido. */
    quoteBlock: varchar({ length: 24 }).$type<QuoteBlock>(),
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
    check('ck_categories__quote_block', sql`${t.quoteBlock} in ('cctv','alarm','electric_fence','pedestrian_access','vehicle_access','traffic_light','guard_tour')`),
  ],
);

/** Markup padrão de um grupo de produtos (RN-137). Só se apaga sem produtos. */
export const markupGroups = pgTable(
  'markup_groups',
  {
    id: id(),
    organizationId: uuid().notNull(),
    name: varchar({ length: 80 }).notNull(),
    /** Milésimos: `1600` = 1,6 (`shared/markup.ts`). */
    markupMillis: integer().notNull(),
    revision: revision(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_markup_groups', columns: [t.id] }),
    foreignKey({ name: 'fk_markup_groups__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    unique('uq_markup_groups__organization_id_id').on(t.organizationId, t.id),
    uniqueIndex('uq_markup_groups__organization_id_name').on(t.organizationId, sql`lower(${t.name})`),
    check('ck_markup_groups__markup_millis', sql`${t.markupMillis} between 1000 and 99999`),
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
    /** Grupo ou valor próprio, nunca os dois; nenhum = 1,0 (RN-138). */
    markupGroupId: uuid(),
    markupMillis: integer(),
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
    foreignKey({
      name: 'fk_products__organization_id_markup_group_id',
      columns: [t.organizationId, t.markupGroupId],
      foreignColumns: [markupGroups.organizationId, markupGroups.id],
    }).onDelete('restrict'),
    unique('uq_products__organization_id_id').on(t.organizationId, t.id),
    uniqueIndex('uq_products__organization_id_ean').on(t.organizationId, t.ean).where(sql`${t.ean} is not null`),
    uniqueIndex('uq_products__organization_id_brand_manufacturer_code')
      .on(t.organizationId, sql`lower(${t.brand})`, sql`lower(${t.manufacturerCode})`)
      .where(sql`${t.brand} is not null and ${t.manufacturerCode} is not null`),
    index('ix_products__organization_id_name').on(t.organizationId, t.name),
    index('ix_products__organization_id_primary_category_id').on(t.organizationId, t.primaryCategoryId),
    index('ix_products__organization_id_markup_group_id').on(t.organizationId, t.markupGroupId),
    check('ck_products__markup', sql`${t.markupMillis} between 1000 and 99999 and ${t.markupGroupId} is null or ${t.markupMillis} is null`),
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
    /** Nulo quando o fornecedor não tem código: a tabela de preços geral não traz (RN-151). */
    supplierCode: varchar({ length: 80 }),
    /** Texto decimal no código; centavos inteiros na API (`shared/money.ts`, RN-105). */
    price: numeric({ precision: 12, scale: 2 }).notNull(),
    priceUpdatedAt: tstz().notNull(),
    /** Dia da cotação, se conhecido (RN-119). */
    priceDate: date({ mode: 'string' }),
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

/** Associação de colunas da última importação aplicada de cada fornecedor (RN-117). */
export const supplierImportMappings = pgTable(
  'supplier_import_mappings',
  {
    organizationId: uuid().notNull(),
    supplierId: uuid().notNull(),
    /** Campo → título da coluna. */
    mapping: jsonb().$type<Record<string, string>>().notNull(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_supplier_import_mappings', columns: [t.organizationId, t.supplierId] }),
    foreignKey({ name: 'fk_supplier_import_mappings__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    foreignKey({
      name: 'fk_supplier_import_mappings__organization_id_supplier_id',
      columns: [t.organizationId, t.supplierId],
      foreignColumns: [suppliers.organizationId, suppliers.id],
    }).onDelete('cascade'),
  ],
);

/** Nome de fornecedor escrito na tabela geral → o que a pessoa escolheu para ele na última importação (RN-152). */
export const supplierImportAliases = pgTable(
  'supplier_import_aliases',
  {
    organizationId: uuid().notNull(),
    /** Sem acento, em minúsculas e com um espaço entre as palavras. */
    nameKey: varchar({ length: 180 }).notNull(),
    /** Nulo: as linhas desse nome são ignoradas. */
    supplierId: uuid(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_supplier_import_aliases', columns: [t.organizationId, t.nameKey] }),
    foreignKey({ name: 'fk_supplier_import_aliases__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    foreignKey({
      name: 'fk_supplier_import_aliases__organization_id_supplier_id',
      columns: [t.organizationId, t.supplierId],
      foreignColumns: [suppliers.organizationId, suppliers.id],
    }).onDelete('cascade'),
    index('ix_supplier_import_aliases__organization_id_supplier_id').on(t.organizationId, t.supplierId),
  ],
);

/** Importação de planilha: a pré-visualização e, depois, o registro do que foi aplicado (RN-113, RN-116). */
export const catalogImports = pgTable(
  'catalog_imports',
  {
    id: id(),
    organizationId: uuid().notNull(),
    /** Planilha de um fornecedor (RF-107) ou tabela geral, com vários (RF-111). */
    kind: varchar({ length: 16 }).$type<'supplier' | 'price_table'>().notNull().default('supplier'),
    /** Nulo na tabela geral. */
    supplierId: uuid(),
    status: varchar({ length: 16 }).$type<'previewed' | 'applied' | 'expired'>().notNull().default('previewed'),
    fileName: varchar({ length: 180 }).notNull(),
    /** Linhas classificadas e a associação usada. Apagado quando a importação é aplicada ou expira. */
    preview: jsonb(),
    /** Contagens da pré-visualização e, depois de aplicada, do resultado. */
    summary: jsonb().$type<Record<string, number>>().notNull(),
    /** Estado das ofertas do fornecedor na leitura: se mudar, a aplicação é recusada. */
    catalogVersion: varchar({ length: 60 }).notNull(),
    expiresAt: tstz().notNull(),
    appliedAt: tstz(),
    createdBy: uuid(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_catalog_imports', columns: [t.id] }),
    foreignKey({ name: 'fk_catalog_imports__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    foreignKey({
      name: 'fk_catalog_imports__organization_id_supplier_id',
      columns: [t.organizationId, t.supplierId],
      foreignColumns: [suppliers.organizationId, suppliers.id],
    }).onDelete('restrict'),
    // SQL: ON DELETE SET NULL ("created_by").
    foreignKey({
      name: 'fk_catalog_imports__organization_id_created_by',
      columns: [t.organizationId, t.createdBy],
      foreignColumns: [users.organizationId, users.id],
    }).onDelete('set null'),
    unique('uq_catalog_imports__organization_id_id').on(t.organizationId, t.id),
    index('ix_catalog_imports__organization_id_created_at').on(t.organizationId, t.createdAt),
    index('ix_catalog_imports__organization_id_supplier_id').on(t.organizationId, t.supplierId),
    index('ix_catalog_imports__organization_id_created_by').on(t.organizationId, t.createdBy),
    check('ck_catalog_imports__kind', sql`${t.kind} in ('supplier','price_table') and (${t.kind} = 'supplier') = (${t.supplierId} is not null)`),
    check('ck_catalog_imports__status', sql`${t.status} in ('previewed','applied','expired')`),
    check('ck_catalog_imports__preview', sql`(${t.status} = 'previewed') = (${t.preview} is not null)`),
    check('ck_catalog_imports__applied_at', sql`(${t.status} = 'applied') = (${t.appliedAt} is not null)`),
  ],
);

/** Toda mudança de preço, manual ou por importação (RN-106). Só recebe inserções, e sai com a oferta (RN-104). */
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
    importId: uuid(),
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
    foreignKey({
      name: 'fk_offer_price_history__organization_id_import_id',
      columns: [t.organizationId, t.importId],
      foreignColumns: [catalogImports.organizationId, catalogImports.id],
    }).onDelete('restrict'),
    index('ix_offer_price_history__organization_id_import_id').on(t.organizationId, t.importId),
    check('ck_offer_price_history__import', sql`(${t.source} = 'import') = (${t.importId} is not null)`),
    index('ix_offer_price_history__organization_id_offer_id_changed_at_id').on(t.organizationId, t.offerId, t.changedAt, t.id),
    index('ix_offer_price_history__organization_id_changed_by').on(t.organizationId, t.changedBy),
    check('ck_offer_price_history__source', sql`${t.source} in ('manual','import')`),
    check('ck_offer_price_history__prices', sql`${t.oldPrice} >= 0 and ${t.newPrice} >= 0`),
  ],
);
