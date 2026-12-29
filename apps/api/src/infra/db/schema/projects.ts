import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, integer, numeric, pgTable, primaryKey, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import { id, revision, timestamps, tstz } from './_columns.js';
import { categories, products, supplierOffers, suppliers } from './catalog.js';
import { organizations, users } from './identity.js';
import { customers } from './operations.js';

/** Projetos e propostas Gold/Premium (docs/spec/catalogo-projetos.md, §5). */

export type ProjectStatus = 'draft' | 'finalized';

/** Último número dado no ano (RN-120). Só cresce: apagar um projeto não devolve o número. */
export const projectNumberCounters = pgTable(
  'project_number_counters',
  {
    organizationId: uuid().notNull(),
    year: integer().notNull(),
    lastSeq: integer().notNull(),
  },
  (t) => [
    primaryKey({ name: 'pk_project_number_counters', columns: [t.organizationId, t.year] }),
    foreignKey({ name: 'fk_project_number_counters__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
  ],
);

export const projects = pgTable(
  'projects',
  {
    id: id(),
    organizationId: uuid().notNull(),
    numberYear: integer().notNull(),
    numberSeq: integer().notNull(),
    name: varchar({ length: 180 }).notNull(),
    /** Vínculo opcional. Os dados abaixo são os digitados no projeto e não acompanham o cadastro (RN-132). */
    customerId: uuid(),
    customerName: varchar({ length: 180 }).notNull(),
    customerAddress: varchar({ length: 300 }),
    customerContact: varchar({ length: 120 }),
    customerAttention: varchar({ length: 120 }),
    customerEmail: varchar({ length: 254 }),
    apartmentsCount: integer(),
    notes: varchar({ length: 2000 }),
    status: varchar({ length: 16 }).$type<ProjectStatus>().notNull().default('draft'),
    archivedAt: tstz(),
    revision: revision(),
    createdBy: uuid(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_projects', columns: [t.id] }),
    foreignKey({ name: 'fk_projects__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    // SQL: ON DELETE SET NULL ("customer_id").
    foreignKey({
      name: 'fk_projects__organization_id_customer_id',
      columns: [t.organizationId, t.customerId],
      foreignColumns: [customers.organizationId, customers.id],
    }).onDelete('set null'),
    // SQL: ON DELETE SET NULL ("created_by").
    foreignKey({
      name: 'fk_projects__organization_id_created_by',
      columns: [t.organizationId, t.createdBy],
      foreignColumns: [users.organizationId, users.id],
    }).onDelete('set null'),
    unique('uq_projects__organization_id_id').on(t.organizationId, t.id),
    unique('uq_projects__organization_id_number_year_number_seq').on(t.organizationId, t.numberYear, t.numberSeq),
    // Lida de trás para a frente, serve a lista (`updated_at desc, id desc`).
    index('ix_projects__organization_id_updated_at_id').on(t.organizationId, t.updatedAt, t.id),
    index('ix_projects__organization_id_customer_id').on(t.organizationId, t.customerId),
    index('ix_projects__organization_id_created_by').on(t.organizationId, t.createdBy),
    check('ck_projects__status', sql`${t.status} in ('draft','finalized')`),
    // RN-130: só projeto finalizado é arquivado.
    check('ck_projects__archived_is_finalized', sql`${t.archivedAt} is null or ${t.status} = 'finalized'`),
    check('ck_projects__apartments_count', sql`${t.apartmentsCount} between 0 and 100000`),
  ],
);

/** Item incluído no projeto, com a cópia congelada do catálogo (RN-125). */
export const projectItems = pgTable(
  'project_items',
  {
    id: id(),
    organizationId: uuid().notNull(),
    projectId: uuid().notNull(),
    productId: uuid().notNull(),
    supplierOfferId: uuid(),
    supplierId: uuid().notNull(),
    productName: varchar({ length: 250 }).notNull(),
    /** Código do fabricante. */
    productCode: varchar({ length: 80 }),
    brand: varchar({ length: 80 }),
    categoryId: uuid().notNull(),
    categoryName: varchar({ length: 80 }).notNull(),
    categorySort: integer().notNull(),
    supplierName: varchar({ length: 180 }).notNull(),
    supplierCode: varchar({ length: 80 }).notNull(),
    quantity: integer().notNull(),
    /** Custo congelado, em reais, e o markup do item: juntos, dão o `catalog_unit_price` (RN-134). */
    unitCost: numeric({ precision: 12, scale: 2 }).notNull(),
    markupMillis: integer().notNull(),
    /** Nome do grupo de markup quando o item entrou; nulo se o produto não tinha grupo. */
    markupGroupName: varchar({ length: 80 }),
    catalogUnitPrice: numeric({ precision: 12, scale: 2 }).notNull(),
    unitPrice: numeric({ precision: 12, scale: 2 }).notNull(),
    priceOverridden: boolean().notNull(),
    includedGold: boolean().notNull(),
    includedPremium: boolean().notNull(),
    /** Calculados pelo banco (RN-128). */
    totalGold: numeric({ precision: 14, scale: 2 }).generatedAlwaysAs(sql`case when included_gold then quantity * unit_price else 0 end`).notNull(),
    totalPremium: numeric({ precision: 14, scale: 2 }).generatedAlwaysAs(sql`case when included_premium then quantity * unit_price else 0 end`).notNull(),
    sortOrder: integer().notNull(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_project_items', columns: [t.id] }),
    foreignKey({ name: 'fk_project_items__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    // Índice da FK: a chave única começa por (organization_id, project_id).
    foreignKey({
      name: 'fk_project_items__organization_id_project_id',
      columns: [t.organizationId, t.projectId],
      foreignColumns: [projects.organizationId, projects.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'fk_project_items__organization_id_product_id',
      columns: [t.organizationId, t.productId],
      foreignColumns: [products.organizationId, products.id],
    }).onDelete('restrict'),
    // SQL: ON DELETE SET NULL ("supplier_offer_id").
    foreignKey({
      name: 'fk_project_items__organization_id_supplier_offer_id',
      columns: [t.organizationId, t.supplierOfferId],
      foreignColumns: [supplierOffers.organizationId, supplierOffers.id],
    }).onDelete('set null'),
    foreignKey({
      name: 'fk_project_items__organization_id_supplier_id',
      columns: [t.organizationId, t.supplierId],
      foreignColumns: [suppliers.organizationId, suppliers.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'fk_project_items__organization_id_category_id',
      columns: [t.organizationId, t.categoryId],
      foreignColumns: [categories.organizationId, categories.id],
    }).onDelete('restrict'),
    unique('uq_project_items__organization_id_project_id_product_id').on(t.organizationId, t.projectId, t.productId),
    index('ix_project_items__organization_id_product_id').on(t.organizationId, t.productId),
    index('ix_project_items__organization_id_supplier_offer_id').on(t.organizationId, t.supplierOfferId),
    index('ix_project_items__organization_id_supplier_id').on(t.organizationId, t.supplierId),
    index('ix_project_items__organization_id_category_id').on(t.organizationId, t.categoryId),
    check('ck_project_items__quantity', sql`${t.quantity} between 1 and 100000`),
    check('ck_project_items__package', sql`${t.includedGold} or ${t.includedPremium}`),
    check('ck_project_items__markup_millis', sql`${t.markupMillis} between 1000 and 99999`),
    check('ck_project_items__catalog_unit_price', sql`${t.unitCost} >= 0 and ${t.catalogUnitPrice} = round(${t.unitCost} * ${t.markupMillis} / 1000, 2)`),
    check('ck_project_items__prices', sql`${t.catalogUnitPrice} >= 0 and ${t.unitPrice} >= 0`),
    check('ck_project_items__price_overridden', sql`${t.priceOverridden} = (${t.unitPrice} <> ${t.catalogUnitPrice})`),
  ],
);

/** Fotos do projeto (RN-140 a RN-143). Os arquivos ficam na porta ObjectStorage, já sem metadados; aqui, o registro. */
export const projectPhotos = pgTable(
  'project_photos',
  {
    id: id(),
    organizationId: uuid().notNull(),
    projectId: uuid().notNull(),
    /** projects/<org>/<projeto>/<id> */
    objectKey: varchar({ length: 300 }).notNull(),
    /** projects/<org>/<projeto>/<id>.thumb.webp */
    thumbKey: varchar({ length: 300 }).notNull(),
    fileName: varchar({ length: 180 }).notNull(),
    mime: varchar({ length: 60 }).$type<'image/png' | 'image/jpeg' | 'image/webp'>().notNull(),
    /** Do arquivo gravado, depois do tratamento. */
    sizeBytes: integer().notNull(),
    width: integer().notNull(),
    height: integer().notNull(),
    includeInProposal: boolean().notNull().default(false),
    sortOrder: integer().notNull(),
    uploadedBy: uuid(),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    primaryKey({ name: 'pk_project_photos', columns: [t.id] }),
    foreignKey({ name: 'fk_project_photos__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    foreignKey({
      name: 'fk_project_photos__organization_id_project_id',
      columns: [t.organizationId, t.projectId],
      foreignColumns: [projects.organizationId, projects.id],
    }).onDelete('cascade'),
    // SQL: ON DELETE SET NULL ("uploaded_by").
    foreignKey({
      name: 'fk_project_photos__organization_id_uploaded_by',
      columns: [t.organizationId, t.uploadedBy],
      foreignColumns: [users.organizationId, users.id],
    }).onDelete('set null'),
    index('ix_project_photos__organization_id_project_id_sort_order').on(t.organizationId, t.projectId, t.sortOrder),
    index('ix_project_photos__organization_id_uploaded_by').on(t.organizationId, t.uploadedBy),
    check('ck_project_photos__size', sql`${t.sizeBytes} > 0 and ${t.sizeBytes} <= 10485760`),
    check('ck_project_photos__mime', sql`${t.mime} in ('image/png','image/jpeg','image/webp')`),
    check('ck_project_photos__dimensions', sql`${t.width} > 0 and ${t.height} > 0`),
  ],
);

/** Exportações feitas (RF-162). O arquivo não é guardado: só o registro. */
export const projectExports = pgTable(
  'project_exports',
  {
    id: id(),
    organizationId: uuid().notNull(),
    projectId: uuid().notNull(),
    tier: varchar({ length: 16 }).$type<'gold' | 'premium' | 'internal'>().notNull(),
    format: varchar({ length: 8 }).$type<'pdf' | 'xlsx'>().notNull(),
    documentNumber: varchar({ length: 40 }).notNull(),
    /** A `revision` do projeto exportada (RN-165). */
    projectRevision: integer().notNull(),
    createdBy: uuid(),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    primaryKey({ name: 'pk_project_exports', columns: [t.id] }),
    foreignKey({ name: 'fk_project_exports__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    foreignKey({
      name: 'fk_project_exports__organization_id_project_id',
      columns: [t.organizationId, t.projectId],
      foreignColumns: [projects.organizationId, projects.id],
    }).onDelete('cascade'),
    // SQL: ON DELETE SET NULL ("created_by").
    foreignKey({
      name: 'fk_project_exports__organization_id_created_by',
      columns: [t.organizationId, t.createdBy],
      foreignColumns: [users.organizationId, users.id],
    }).onDelete('set null'),
    // Lido de trás para a frente, serve o histórico (`created_at desc, id desc`).
    index('ix_project_exports__organization_id_project_id_created_at_id').on(t.organizationId, t.projectId, t.createdAt, t.id),
    index('ix_project_exports__organization_id_created_by').on(t.organizationId, t.createdBy),
    check('ck_project_exports__tier_format', sql`(${t.tier} in ('gold','premium') and ${t.format} = 'pdf') or (${t.tier} = 'internal' and ${t.format} = 'xlsx')`),
  ],
);
