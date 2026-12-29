import { and, asc, desc, eq, exists, ilike, inArray, isNotNull, isNull, notInArray, or, sql, type SQL } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import {
  categories,
  customers,
  markupGroups,
  productCategories,
  products,
  projectItems,
  projectExports,
  projectNumberCounters,
  projectPhotos,
  projects,
  supplierOffers,
  suppliers,
  users,
  type ProjectStatus,
} from '../../infra/db/schema/index.js';
import { containsFolded, escapeLike } from '../../infra/db/search.js';
import { NO_MARKUP } from '../../shared/markup.js';
import { centsToDecimal, decimalToCents, MAX_TOTAL_CENTS } from '../../shared/money.js';
import type { QuoteBlock } from '../../shared/quote-blocks.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';
import { isOverridden, type ItemValues, type OfferSource } from './projects.rules.js';

export interface ProjectValues {
  name: string;
  customerId: string | null;
  customerName: string;
  customerAddress: string | null;
  customerContact: string | null;
  customerAttention: string | null;
  customerEmail: string | null;
  apartmentsCount: number | null;
  notes: string | null;
}

export interface ProjectRecord extends ProjectValues {
  id: string;
  organizationId: string;
  numberYear: number;
  numberSeq: number;
  status: ProjectStatus;
  archivedAt: Date | null;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface ItemRecord extends ItemValues {
  id: string;
  totalGoldCents: number;
  totalPremiumCents: number;
}

export interface PhotoRecord {
  id: string;
  organizationId: string;
  projectId: string;
  objectKey: string;
  thumbKey: string;
  fileName: string;
  mime: 'image/png' | 'image/jpeg' | 'image/webp';
  sizeBytes: number;
  width: number;
  height: number;
  includeInProposal: boolean;
  sortOrder: number;
  uploadedBy: string | null;
  createdAt: Date;
}

export interface ExportRecord {
  id: string;
  organizationId: string;
  projectId: string;
  tier: 'gold' | 'premium' | 'internal';
  format: 'pdf' | 'xlsx';
  documentNumber: string;
  projectRevision: number;
  createdBy: string | null;
  createdAt: Date;
}

export interface Subtotals {
  subtotalGoldCents: number;
  subtotalPremiumCents: number;
}

export interface ListProjectsFilter {
  q?: string;
  status?: ProjectStatus;
  archived: boolean;
  take: number;
  before?: { at: Date; id: string };
}

/** Produto ativo com oferta ativa, na ordem da busca: categoria principal e nome. */
export interface SearchedProduct {
  productId: string;
  name: string;
  brand: string | null;
  manufacturerCode: string | null;
  categoryId: string;
  categoryName: string;
  categorySort: number;
}
export type SearchKey = Pick<SearchedProduct, 'categorySort' | 'categoryName' | 'categoryId' | 'name' | 'productId'>;
export interface SearchProductsFilter {
  q?: string;
  categoryId?: string;
  productIds?: string[];
  take: number;
  after?: SearchKey;
}

export interface ProjectsRepository {
  /** Do atualizado por último para o mais antigo. */
  list(organizationId: string, filter: ListProjectsFilter): Promise<ProjectRecord[]>;
  subtotals(organizationId: string, projectIds: string[]): Promise<Map<string, Subtotals>>;
  /** `forUpdate` trava a linha até o fim da transação. */
  find(organizationId: string, id: string, opts?: { forUpdate?: boolean }): Promise<ProjectRecord | null>;
  /** RN-120: próximo número do ano, com a linha do contador travada até o fim da transação. */
  nextNumber(organizationId: string, year: number): Promise<number>;
  insert(row: ProjectValues & { organizationId: string; numberYear: number; numberSeq: number; createdBy: string; at: Date }): Promise<ProjectRecord>;
  /** Avança a `revision`. Chame com a linha travada (`find` com `forUpdate`). */
  update(organizationId: string, id: string, patch: Partial<ProjectValues> & { status?: ProjectStatus; archivedAt?: Date | null }, at: Date): Promise<ProjectRecord>;
  delete(organizationId: string, id: string): Promise<void>;

  /** Por `sort_order`. */
  listItems(organizationId: string, projectId: string): Promise<ItemRecord[]>;
  /** O bloco da cotação de cada categoria dos itens do projeto (RN-168). */
  quoteBlocks(organizationId: string, projectId: string): Promise<Map<string, QuoteBlock | null>>;
  /** A lista vira exatamente esta; o item de um produto que continua mantém o `id`. */
  replaceItems(organizationId: string, projectId: string, items: ItemValues[], at: Date): Promise<void>;

  /** Por `sort_order`. Para mudar a lista, trave antes o projeto (`find` com `forUpdate`). */
  listPhotos(organizationId: string, projectId: string): Promise<PhotoRecord[]>;
  findPhoto(organizationId: string, projectId: string, photoId: string): Promise<PhotoRecord | null>;
  insertPhoto(row: PhotoRecord): Promise<PhotoRecord>;
  setPhotoInProposal(organizationId: string, projectId: string, photoId: string, includeInProposal: boolean): Promise<void>;
  /** `sort_order` = posição na lista, a partir de 0. */
  setPhotoOrder(organizationId: string, projectId: string, photoIds: string[]): Promise<void>;
  deletePhoto(organizationId: string, projectId: string, photoId: string): Promise<void>;

  insertExport(row: ExportRecord): Promise<void>;
  /** Da mais recente para a mais antiga. */
  listExports(organizationId: string, projectId: string, page: { take: number; before?: { at: Date; id: string } }): Promise<(ExportRecord & { createdByName: string | null })[]>;

  customerExists(organizationId: string, customerId: string): Promise<boolean>;
  /** Ofertas que podem entrar num projeto: oferta, produto e fornecedor ativos. */
  listAvailableOffers(organizationId: string, productIds: string[]): Promise<OfferSource[]>;
  searchProducts(organizationId: string, filter: SearchProductsFilter): Promise<SearchedProduct[]>;
}

export interface ProjectsTxScope {
  repo: ProjectsRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

/** Unidade de trabalho: tudo dentro de `run` é uma transação (inclusive a auditoria). */
export interface ProjectsUnitOfWork {
  repo: ProjectsRepository;
  run<T>(fn: (scope: ProjectsTxScope) => Promise<T>): Promise<T>;
}

const projectColumns = {
  id: projects.id,
  organizationId: projects.organizationId,
  numberYear: projects.numberYear,
  numberSeq: projects.numberSeq,
  name: projects.name,
  customerId: projects.customerId,
  customerName: projects.customerName,
  customerAddress: projects.customerAddress,
  customerContact: projects.customerContact,
  customerAttention: projects.customerAttention,
  customerEmail: projects.customerEmail,
  apartmentsCount: projects.apartmentsCount,
  notes: projects.notes,
  status: projects.status,
  archivedAt: projects.archivedAt,
  revision: projects.revision,
  createdAt: projects.createdAt,
  updatedAt: projects.updatedAt,
};

const photosOf = (organizationId: string, projectId: string, photoId?: string) =>
  and(eq(projectPhotos.organizationId, organizationId), eq(projectPhotos.projectId, projectId), photoId ? eq(projectPhotos.id, photoId) : undefined);

const totalCents = (decimal: string) => decimalToCents(decimal, MAX_TOTAL_CENTS);

function first<T>(rows: T[]): T {
  const [row] = rows;
  if (!row) throw new Error('write_returned_no_rows');
  return row;
}

export class DrizzleProjectsRepository implements ProjectsRepository {
  constructor(private readonly db: DbOrTx) {}

  async list(organizationId: string, filter: ListProjectsFilter) {
    const conditions: (SQL | undefined)[] = [
      eq(projects.organizationId, organizationId),
      filter.archived ? isNotNull(projects.archivedAt) : isNull(projects.archivedAt),
    ];
    if (filter.status) conditions.push(eq(projects.status, filter.status));
    if (filter.q) {
      // O mesmo formato de `formatProjectNumber`.
      const number = sql`${projects.numberYear} || '-' || lpad(${projects.numberSeq}::text, greatest(3, length(${projects.numberSeq}::text)), '0')`;
      conditions.push(or(containsFolded(projects.name, filter.q), containsFolded(projects.customerName, filter.q), sql`${number} ilike ${`%${escapeLike(filter.q)}%`}`));
    }
    if (filter.before) conditions.push(sql`(${projects.updatedAt}, ${projects.id}) < (${filter.before.at.toISOString()}::timestamptz, ${filter.before.id}::uuid)`);
    return this.db.select(projectColumns).from(projects).where(and(...conditions)).orderBy(desc(projects.updatedAt), desc(projects.id)).limit(filter.take);
  }

  async subtotals(organizationId: string, projectIds: string[]) {
    if (!projectIds.length) return new Map<string, Subtotals>();
    const rows = await this.db
      .select({ projectId: projectItems.projectId, gold: sql<string>`sum(${projectItems.totalGold})::text`, premium: sql<string>`sum(${projectItems.totalPremium})::text` })
      .from(projectItems)
      .where(and(eq(projectItems.organizationId, organizationId), inArray(projectItems.projectId, projectIds)))
      .groupBy(projectItems.projectId);
    return new Map(rows.map((r) => [r.projectId, { subtotalGoldCents: totalCents(r.gold), subtotalPremiumCents: totalCents(r.premium) }]));
  }

  async find(organizationId: string, id: string, opts: { forUpdate?: boolean } = {}) {
    const query = this.db.select(projectColumns).from(projects).where(and(eq(projects.organizationId, organizationId), eq(projects.id, id))).limit(1);
    const [row] = await (opts.forUpdate ? query.for('update') : query);
    return row ?? null;
  }

  async nextNumber(organizationId: string, year: number) {
    const rows = await this.db
      .insert(projectNumberCounters)
      .values({ organizationId, year, lastSeq: 1 })
      .onConflictDoUpdate({ target: [projectNumberCounters.organizationId, projectNumberCounters.year], set: { lastSeq: sql`${projectNumberCounters.lastSeq} + 1` } })
      .returning({ seq: projectNumberCounters.lastSeq });
    return first(rows).seq;
  }

  async insert({ at, ...row }: Parameters<ProjectsRepository['insert']>[0]) {
    return first(await this.db.insert(projects).values({ ...row, createdAt: at, updatedAt: at }).returning(projectColumns));
  }

  async update(organizationId: string, id: string, patch: Parameters<ProjectsRepository['update']>[2], at: Date) {
    return first(
      await this.db
        .update(projects)
        .set({ ...patch, revision: sql`${projects.revision} + 1`, updatedAt: at })
        .where(and(eq(projects.organizationId, organizationId), eq(projects.id, id)))
        .returning(projectColumns),
    );
  }

  async delete(organizationId: string, id: string) {
    await this.db.delete(projects).where(and(eq(projects.organizationId, organizationId), eq(projects.id, id)));
  }

  async listItems(organizationId: string, projectId: string): Promise<ItemRecord[]> {
    const rows = await this.db
      .select()
      .from(projectItems)
      .where(and(eq(projectItems.organizationId, organizationId), eq(projectItems.projectId, projectId)))
      .orderBy(asc(projectItems.sortOrder), asc(projectItems.id));
    return rows.map((r) => ({
      id: r.id,
      productId: r.productId,
      supplierOfferId: r.supplierOfferId,
      supplierId: r.supplierId,
      productName: r.productName,
      productCode: r.productCode,
      brand: r.brand,
      categoryId: r.categoryId,
      categoryName: r.categoryName,
      categorySort: r.categorySort,
      supplierName: r.supplierName,
      supplierCode: r.supplierCode,
      quantity: r.quantity,
      unitCostCents: decimalToCents(r.unitCost),
      markupMillis: r.markupMillis,
      markupGroupName: r.markupGroupName,
      catalogUnitPriceCents: decimalToCents(r.catalogUnitPrice),
      unitPriceCents: decimalToCents(r.unitPrice),
      includedGold: r.includedGold,
      includedPremium: r.includedPremium,
      totalGoldCents: totalCents(r.totalGold),
      totalPremiumCents: totalCents(r.totalPremium),
      sortOrder: r.sortOrder,
    }));
  }

  async quoteBlocks(organizationId: string, projectId: string) {
    const rows = await this.db
      .selectDistinct({ id: categories.id, block: categories.quoteBlock })
      .from(projectItems)
      .innerJoin(categories, and(eq(categories.organizationId, projectItems.organizationId), eq(categories.id, projectItems.categoryId)))
      .where(and(eq(projectItems.organizationId, organizationId), eq(projectItems.projectId, projectId)));
    return new Map(rows.map((r) => [r.id, r.block]));
  }

  async replaceItems(organizationId: string, projectId: string, items: ItemValues[], at: Date) {
    const ofProject = and(eq(projectItems.organizationId, organizationId), eq(projectItems.projectId, projectId));
    await this.db.delete(projectItems).where(items.length ? and(ofProject, notInArray(projectItems.productId, items.map((i) => i.productId))) : ofProject);
    if (!items.length) return;
    const rows = items.map((i) => ({
      organizationId,
      projectId,
      productId: i.productId,
      supplierOfferId: i.supplierOfferId,
      supplierId: i.supplierId,
      productName: i.productName,
      productCode: i.productCode,
      brand: i.brand,
      categoryId: i.categoryId,
      categoryName: i.categoryName,
      categorySort: i.categorySort,
      supplierName: i.supplierName,
      supplierCode: i.supplierCode,
      quantity: i.quantity,
      unitCost: centsToDecimal(i.unitCostCents),
      markupMillis: i.markupMillis,
      markupGroupName: i.markupGroupName,
      catalogUnitPrice: centsToDecimal(i.catalogUnitPriceCents),
      unitPrice: centsToDecimal(i.unitPriceCents),
      priceOverridden: isOverridden(i),
      includedGold: i.includedGold,
      includedPremium: i.includedPremium,
      sortOrder: i.sortOrder,
      createdAt: at,
      updatedAt: at,
    }));
    await this.db
      .insert(projectItems)
      .values(rows)
      .onConflictDoUpdate({
        target: [projectItems.organizationId, projectItems.projectId, projectItems.productId],
        set: {
          supplierOfferId: sql`excluded.supplier_offer_id`,
          supplierId: sql`excluded.supplier_id`,
          productName: sql`excluded.product_name`,
          productCode: sql`excluded.product_code`,
          brand: sql`excluded.brand`,
          categoryId: sql`excluded.category_id`,
          categoryName: sql`excluded.category_name`,
          categorySort: sql`excluded.category_sort`,
          supplierName: sql`excluded.supplier_name`,
          supplierCode: sql`excluded.supplier_code`,
          quantity: sql`excluded.quantity`,
          unitCost: sql`excluded.unit_cost`,
          markupMillis: sql`excluded.markup_millis`,
          markupGroupName: sql`excluded.markup_group_name`,
          catalogUnitPrice: sql`excluded.catalog_unit_price`,
          unitPrice: sql`excluded.unit_price`,
          priceOverridden: sql`excluded.price_overridden`,
          includedGold: sql`excluded.included_gold`,
          includedPremium: sql`excluded.included_premium`,
          sortOrder: sql`excluded.sort_order`,
          updatedAt: sql`excluded.updated_at`,
        },
      });
  }

  async listPhotos(organizationId: string, projectId: string): Promise<PhotoRecord[]> {
    return this.db.select().from(projectPhotos).where(photosOf(organizationId, projectId)).orderBy(asc(projectPhotos.sortOrder), asc(projectPhotos.id));
  }

  async findPhoto(organizationId: string, projectId: string, photoId: string): Promise<PhotoRecord | null> {
    const [row] = await this.db.select().from(projectPhotos).where(photosOf(organizationId, projectId, photoId)).limit(1);
    return row ?? null;
  }

  async insertPhoto(row: PhotoRecord): Promise<PhotoRecord> {
    return first(await this.db.insert(projectPhotos).values(row).returning());
  }

  async setPhotoInProposal(organizationId: string, projectId: string, photoId: string, includeInProposal: boolean) {
    await this.db.update(projectPhotos).set({ includeInProposal }).where(photosOf(organizationId, projectId, photoId));
  }

  async setPhotoOrder(organizationId: string, projectId: string, photoIds: string[]) {
    const position = sql`(o.position - 1)::int`;
    await this.db
      .update(projectPhotos)
      .set({ sortOrder: position })
      .from(sql`jsonb_array_elements_text(${JSON.stringify(photoIds)}::jsonb) with ordinality as o(id, position)`)
      .where(and(photosOf(organizationId, projectId), sql`${projectPhotos.id} = o.id::uuid`, sql`${projectPhotos.sortOrder} <> ${position}`));
  }

  async deletePhoto(organizationId: string, projectId: string, photoId: string) {
    await this.db.delete(projectPhotos).where(photosOf(organizationId, projectId, photoId));
  }

  async insertExport(row: ExportRecord) {
    await this.db.insert(projectExports).values(row);
  }

  async listExports(organizationId: string, projectId: string, { take, before }: { take: number; before?: { at: Date; id: string } }) {
    const rows = await this.db
      .select({ record: projectExports, createdByName: users.name })
      .from(projectExports)
      .leftJoin(users, and(eq(users.organizationId, projectExports.organizationId), eq(users.id, projectExports.createdBy)))
      .where(
        and(
          eq(projectExports.organizationId, organizationId),
          eq(projectExports.projectId, projectId),
          before ? sql`(${projectExports.createdAt}, ${projectExports.id}) < (${before.at.toISOString()}::timestamptz, ${before.id}::uuid)` : undefined,
        ),
      )
      .orderBy(desc(projectExports.createdAt), desc(projectExports.id))
      .limit(take);
    return rows.map(({ record, createdByName }) => ({ ...record, createdByName }));
  }

  async customerExists(organizationId: string, customerId: string) {
    const rows = await this.db.select({ id: customers.id }).from(customers).where(and(eq(customers.organizationId, organizationId), eq(customers.id, customerId))).limit(1);
    return rows.length > 0;
  }

  async listAvailableOffers(organizationId: string, productIds: string[]): Promise<OfferSource[]> {
    if (!productIds.length) return [];
    const rows = await this.db
      .select({
        offerId: supplierOffers.id,
        productId: products.id,
        productName: products.name,
        productCode: products.manufacturerCode,
        brand: products.brand,
        categoryId: categories.id,
        categoryName: categories.name,
        categorySort: categories.sortOrder,
        supplierId: suppliers.id,
        supplierName: suppliers.name,
        supplierCode: supplierOffers.supplierCode,
        price: supplierOffers.price,
        markupMillis: sql<number>`coalesce(${products.markupMillis}, ${markupGroups.markupMillis}, ${NO_MARKUP}::int)`,
        markupGroupName: markupGroups.name,
      })
      .from(supplierOffers)
      .innerJoin(products, and(eq(products.organizationId, supplierOffers.organizationId), eq(products.id, supplierOffers.productId)))
      .innerJoin(suppliers, and(eq(suppliers.organizationId, supplierOffers.organizationId), eq(suppliers.id, supplierOffers.supplierId)))
      .innerJoin(categories, and(eq(categories.organizationId, products.organizationId), eq(categories.id, products.primaryCategoryId)))
      .leftJoin(markupGroups, and(eq(markupGroups.organizationId, products.organizationId), eq(markupGroups.id, products.markupGroupId)))
      .where(
        and(
          eq(supplierOffers.organizationId, organizationId),
          inArray(supplierOffers.productId, productIds),
          eq(supplierOffers.active, true),
          eq(products.active, true),
          eq(suppliers.active, true),
        ),
      );
    return rows.map(({ price, ...row }) => ({ ...row, priceCents: decimalToCents(price) }));
  }

  async searchProducts(organizationId: string, filter: SearchProductsFilter) {
    const activeOffer = (condition?: SQL) =>
      exists(
        this.db
          .select({ one: sql`1` })
          .from(supplierOffers)
          .innerJoin(suppliers, and(eq(suppliers.organizationId, supplierOffers.organizationId), eq(suppliers.id, supplierOffers.supplierId)))
          .where(
            and(eq(supplierOffers.organizationId, organizationId), eq(supplierOffers.productId, products.id), eq(supplierOffers.active, true), eq(suppliers.active, true), condition),
          ),
      );
    const conditions: (SQL | undefined)[] = [eq(products.organizationId, organizationId), eq(products.active, true), activeOffer()];
    if (filter.productIds) conditions.push(inArray(products.id, filter.productIds));
    if (filter.categoryId) {
      conditions.push(
        exists(
          this.db
            .select({ one: sql`1` })
            .from(productCategories)
            .where(and(eq(productCategories.organizationId, organizationId), eq(productCategories.productId, products.id), eq(productCategories.categoryId, filter.categoryId))),
        ),
      );
    }
    if (filter.q) {
      const pattern = `%${escapeLike(filter.q)}%`;
      conditions.push(
        or(
          containsFolded(products.name, filter.q),
          containsFolded(products.brand, filter.q),
          ilike(products.manufacturerCode, pattern),
          ilike(products.ean, pattern),
          activeOffer(ilike(supplierOffers.supplierCode, pattern)),
        ),
      );
    }
    if (filter.after) {
      const { categorySort, categoryName, categoryId, name, productId } = filter.after;
      conditions.push(
        sql`(${categories.sortOrder}, ${categories.name}, ${categories.id}, ${products.name}, ${products.id}) > (${categorySort}::int, ${categoryName}, ${categoryId}::uuid, ${name}, ${productId}::uuid)`,
      );
    }
    return this.db
      .select({
        productId: products.id,
        name: products.name,
        brand: products.brand,
        manufacturerCode: products.manufacturerCode,
        categoryId: categories.id,
        categoryName: categories.name,
        categorySort: categories.sortOrder,
      })
      .from(products)
      .innerJoin(categories, and(eq(categories.organizationId, products.organizationId), eq(categories.id, products.primaryCategoryId)))
      .where(and(...conditions))
      .orderBy(asc(categories.sortOrder), asc(categories.name), asc(categories.id), asc(products.name), asc(products.id))
      .limit(filter.take);
  }
}

export function createProjectsUnitOfWork(db: Database): ProjectsUnitOfWork {
  return {
    repo: new DrizzleProjectsRepository(db),
    run: (fn) => db.transaction((tx) => fn({ repo: new DrizzleProjectsRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
