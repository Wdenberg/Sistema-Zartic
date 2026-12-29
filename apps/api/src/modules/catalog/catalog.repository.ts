import { and, asc, count, desc, eq, exists, ilike, inArray, or, sql, type SQL } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { categories, markupGroups, offerPriceHistory, productCategories, products, supplierOffers, suppliers, users } from '../../infra/db/schema/index.js';
import { containsFolded, escapeLike } from '../../infra/db/search.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';

interface RecordFields {
  id: string;
  organizationId: string;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface SupplierValues {
  name: string;
  /** CNPJ sem pontuação. */
  document: string | null;
  active: boolean;
}
export type SupplierRecord = SupplierValues & RecordFields;

export interface CategoryValues {
  name: string;
  slug: string;
  sortOrder: number;
  active: boolean;
}
export type CategoryRecord = CategoryValues & RecordFields;

export interface MarkupGroupValues {
  name: string;
  /** Milésimos: `1600` = 1,6. */
  markupMillis: number;
}
export type MarkupGroupRecord = MarkupGroupValues & RecordFields & { productsCount: number };

export interface ProductValues {
  name: string;
  description: string | null;
  brand: string | null;
  manufacturerCode: string | null;
  ean: string | null;
  primaryCategoryId: string;
  markupGroupId: string | null;
  markupMillis: number | null;
  active: boolean;
}
export type ProductRecord = ProductValues & RecordFields;

export interface OfferValues {
  supplierCode: string;
  /** Decimal do `numeric(12,2)`, nunca `number` (RN-105). */
  price: string;
  active: boolean;
}
export type OfferRecord = OfferValues & RecordFields & { productId: string; supplierId: string; supplierName: string; priceUpdatedAt: Date };

export interface PriceChangeRecord {
  id: string;
  oldPrice: string | null;
  newPrice: string;
  source: 'manual' | 'import';
  changedByName: string | null;
  changedAt: Date;
}
export interface NewPriceChange {
  organizationId: string;
  offerId: string;
  oldPrice: string | null;
  newPrice: string;
  source: 'manual' | 'import';
  changedBy: string;
  changedAt: Date;
}

type New<Values> = Values & { organizationId: string; at: Date };
/** Chave da última linha da página anterior: ordenação por `(name, id)`. */
type AfterName = { name: string; id: string };

export interface ListSuppliersFilter {
  q?: string;
  active?: boolean;
  take: number;
  after?: AfterName;
}
export interface ListProductsFilter extends ListSuppliersFilter {
  categoryId?: string;
  supplierId?: string;
}

/**
 * Nos `update*`, `null` = a `revision` divergiu (ou o registro não existe): nada foi gravado. Um `patch` vazio só avança
 * a `revision`.
 */
export interface CatalogRepository {
  listSuppliers(organizationId: string, filter: ListSuppliersFilter): Promise<SupplierRecord[]>;
  findSupplier(organizationId: string, id: string): Promise<SupplierRecord | null>;
  insertSupplier(row: New<SupplierValues>): Promise<SupplierRecord>;
  updateSupplier(organizationId: string, id: string, expectedRevision: number, patch: Partial<SupplierValues>, at: Date): Promise<SupplierRecord | null>;

  /** Todas, ativas ou não, por `(sort_order, name, id)`. */
  listCategories(organizationId: string): Promise<CategoryRecord[]>;
  /** Uma criação de categoria por vez na organização, até o fim da transação: a contagem do teto (RN-108) vale. */
  lockCategories(organizationId: string): Promise<void>;
  insertCategory(row: New<CategoryValues>): Promise<CategoryRecord>;
  updateCategory(organizationId: string, id: string, expectedRevision: number, patch: Partial<CategoryValues>, at: Date): Promise<CategoryRecord | null>;

  /** Todos, por nome, com a contagem de produtos. */
  listMarkupGroups(organizationId: string): Promise<MarkupGroupRecord[]>;
  /** Uma criação por vez na organização, até o fim da transação (RN-137). */
  lockMarkupGroups(organizationId: string): Promise<void>;
  insertMarkupGroup(row: New<MarkupGroupValues>): Promise<{ id: string }>;
  updateMarkupGroup(organizationId: string, id: string, expectedRevision: number, patch: Partial<MarkupGroupValues>, at: Date): Promise<boolean>;
  deleteMarkupGroup(organizationId: string, id: string): Promise<void>;

  listProducts(organizationId: string, filter: ListProductsFilter): Promise<ProductRecord[]>;
  findProduct(organizationId: string, id: string): Promise<ProductRecord | null>;
  insertProduct(row: New<ProductValues>): Promise<ProductRecord>;
  updateProduct(organizationId: string, id: string, expectedRevision: number, patch: Partial<ProductValues>, at: Date): Promise<ProductRecord | null>;
  /** Na ordem das categorias. */
  listProductCategories(organizationId: string, productIds: string[]): Promise<{ productId: string; categoryId: string }[]>;
  replaceProductCategories(organizationId: string, productId: string, categoryIds: string[]): Promise<void>;

  /** Por nome do fornecedor. */
  listOffers(organizationId: string, productIds: string[]): Promise<OfferRecord[]>;
  findOffer(organizationId: string, id: string): Promise<OfferRecord | null>;
  insertOffer(row: New<OfferValues> & { productId: string; supplierId: string }): Promise<{ id: string }>;
  updateOffer(organizationId: string, id: string, expectedRevision: number, patch: Partial<OfferValues> & { priceUpdatedAt?: Date }, at: Date): Promise<boolean>;

  insertPriceChange(row: NewPriceChange): Promise<void>;
  /** Do mais recente para o mais antigo. */
  listPriceChanges(organizationId: string, offerId: string, filter: { take: number; before?: { at: Date; id: string } }): Promise<PriceChangeRecord[]>;
}

export interface CatalogTxScope {
  repo: CatalogRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

/** Unidade de trabalho: tudo dentro de `run` é uma transação (inclusive a auditoria). */
export interface CatalogUnitOfWork {
  repo: CatalogRepository;
  run<T>(fn: (scope: CatalogTxScope) => Promise<T>): Promise<T>;
}

function first<T>(rows: T[]): T {
  const [row] = rows;
  if (!row) throw new Error('insert_returned_no_rows');
  return row;
}

const offerColumns = {
  id: supplierOffers.id,
  organizationId: supplierOffers.organizationId,
  productId: supplierOffers.productId,
  supplierId: supplierOffers.supplierId,
  supplierName: suppliers.name,
  supplierCode: supplierOffers.supplierCode,
  price: supplierOffers.price,
  priceUpdatedAt: supplierOffers.priceUpdatedAt,
  active: supplierOffers.active,
  revision: supplierOffers.revision,
  createdAt: supplierOffers.createdAt,
  updatedAt: supplierOffers.updatedAt,
};

export class DrizzleCatalogRepository implements CatalogRepository {
  constructor(private readonly db: DbOrTx) {}

  // ───────────────────────────── fornecedores ─────────────────────────────

  async listSuppliers(organizationId: string, filter: ListSuppliersFilter) {
    const conditions: (SQL | undefined)[] = [eq(suppliers.organizationId, organizationId)];
    if (filter.active !== undefined) conditions.push(eq(suppliers.active, filter.active));
    if (filter.q) {
      // O CNPJ é gravado sem pontuação: "12.345.678/0001" acha "12345678000190".
      const document = filter.q.replace(/[.\-/\s]/g, '');
      conditions.push(or(containsFolded(suppliers.name, filter.q), document.length >= 3 ? ilike(suppliers.document, `%${escapeLike(document)}%`) : undefined));
    }
    // Comparação de tupla: usa ix_suppliers__organization_id_name e é estável com nomes repetidos.
    if (filter.after) conditions.push(sql`(${suppliers.name}, ${suppliers.id}) > (${filter.after.name}, ${filter.after.id}::uuid)`);
    return this.db.select().from(suppliers).where(and(...conditions)).orderBy(asc(suppliers.name), asc(suppliers.id)).limit(filter.take);
  }

  async findSupplier(organizationId: string, id: string) {
    const [row] = await this.db.select().from(suppliers).where(and(eq(suppliers.organizationId, organizationId), eq(suppliers.id, id))).limit(1);
    return row ?? null;
  }

  async insertSupplier({ at, ...row }: New<SupplierValues>) {
    return first(await this.db.insert(suppliers).values({ ...row, createdAt: at, updatedAt: at }).returning());
  }

  async updateSupplier(organizationId: string, id: string, expectedRevision: number, patch: Partial<SupplierValues>, at: Date) {
    const [row] = await this.db
      .update(suppliers)
      .set({ ...patch, revision: sql`${suppliers.revision} + 1`, updatedAt: at })
      .where(and(eq(suppliers.organizationId, organizationId), eq(suppliers.id, id), eq(suppliers.revision, expectedRevision)))
      .returning();
    return row ?? null;
  }

  // ───────────────────────────── categorias ─────────────────────────────

  async listCategories(organizationId: string) {
    return this.db.select().from(categories).where(eq(categories.organizationId, organizationId)).orderBy(asc(categories.sortOrder), asc(categories.name), asc(categories.id));
  }

  async lockCategories(organizationId: string) {
    await this.db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`categories:${organizationId}`}, 0))`);
  }

  async insertCategory({ at, ...row }: New<CategoryValues>) {
    return first(await this.db.insert(categories).values({ ...row, createdAt: at, updatedAt: at }).returning());
  }

  async updateCategory(organizationId: string, id: string, expectedRevision: number, patch: Partial<CategoryValues>, at: Date) {
    const [row] = await this.db
      .update(categories)
      .set({ ...patch, revision: sql`${categories.revision} + 1`, updatedAt: at })
      .where(and(eq(categories.organizationId, organizationId), eq(categories.id, id), eq(categories.revision, expectedRevision)))
      .returning();
    return row ?? null;
  }

  // ───────────────────────────── markup ─────────────────────────────

  async listMarkupGroups(organizationId: string) {
    const rows = await this.db
      .select({ group: markupGroups, productsCount: count(products.id) })
      .from(markupGroups)
      .leftJoin(products, and(eq(products.organizationId, markupGroups.organizationId), eq(products.markupGroupId, markupGroups.id)))
      .where(eq(markupGroups.organizationId, organizationId))
      .groupBy(markupGroups.id)
      .orderBy(asc(markupGroups.name), asc(markupGroups.id));
    return rows.map(({ group, productsCount }) => ({ ...group, productsCount }));
  }

  async lockMarkupGroups(organizationId: string) {
    await this.db.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`markup_groups:${organizationId}`}, 0))`);
  }

  async insertMarkupGroup({ at, ...row }: New<MarkupGroupValues>) {
    return first(await this.db.insert(markupGroups).values({ ...row, createdAt: at, updatedAt: at }).returning({ id: markupGroups.id }));
  }

  async updateMarkupGroup(organizationId: string, id: string, expectedRevision: number, patch: Partial<MarkupGroupValues>, at: Date) {
    const rows = await this.db
      .update(markupGroups)
      .set({ ...patch, revision: sql`${markupGroups.revision} + 1`, updatedAt: at })
      .where(and(eq(markupGroups.organizationId, organizationId), eq(markupGroups.id, id), eq(markupGroups.revision, expectedRevision)))
      .returning({ id: markupGroups.id });
    return rows.length > 0;
  }

  async deleteMarkupGroup(organizationId: string, id: string) {
    await this.db.delete(markupGroups).where(and(eq(markupGroups.organizationId, organizationId), eq(markupGroups.id, id)));
  }

  // ───────────────────────────── produtos ─────────────────────────────

  async listProducts(organizationId: string, filter: ListProductsFilter) {
    const conditions: (SQL | undefined)[] = [eq(products.organizationId, organizationId)];
    if (filter.active !== undefined) conditions.push(eq(products.active, filter.active));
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
    if (filter.supplierId) conditions.push(this.hasOffer(organizationId, eq(supplierOffers.supplierId, filter.supplierId)));
    if (filter.q) {
      const pattern = `%${escapeLike(filter.q)}%`;
      conditions.push(
        or(
          containsFolded(products.name, filter.q),
          containsFolded(products.brand, filter.q),
          ilike(products.manufacturerCode, pattern),
          ilike(products.ean, pattern),
          this.hasOffer(organizationId, ilike(supplierOffers.supplierCode, pattern)),
        ),
      );
    }
    if (filter.after) conditions.push(sql`(${products.name}, ${products.id}) > (${filter.after.name}, ${filter.after.id}::uuid)`);
    return this.db.select().from(products).where(and(...conditions)).orderBy(asc(products.name), asc(products.id)).limit(filter.take);
  }

  async findProduct(organizationId: string, id: string) {
    const [row] = await this.db.select().from(products).where(and(eq(products.organizationId, organizationId), eq(products.id, id))).limit(1);
    return row ?? null;
  }

  async insertProduct({ at, ...row }: New<ProductValues>) {
    return first(await this.db.insert(products).values({ ...row, createdAt: at, updatedAt: at }).returning());
  }

  async updateProduct(organizationId: string, id: string, expectedRevision: number, patch: Partial<ProductValues>, at: Date) {
    const [row] = await this.db
      .update(products)
      .set({ ...patch, revision: sql`${products.revision} + 1`, updatedAt: at })
      .where(and(eq(products.organizationId, organizationId), eq(products.id, id), eq(products.revision, expectedRevision)))
      .returning();
    return row ?? null;
  }

  async listProductCategories(organizationId: string, productIds: string[]) {
    if (!productIds.length) return [];
    return this.db
      .select({ productId: productCategories.productId, categoryId: productCategories.categoryId })
      .from(productCategories)
      .innerJoin(categories, and(eq(categories.organizationId, productCategories.organizationId), eq(categories.id, productCategories.categoryId)))
      .where(and(eq(productCategories.organizationId, organizationId), inArray(productCategories.productId, productIds)))
      .orderBy(asc(categories.sortOrder), asc(categories.name), asc(categories.id));
  }

  async replaceProductCategories(organizationId: string, productId: string, categoryIds: string[]) {
    await this.db.delete(productCategories).where(and(eq(productCategories.organizationId, organizationId), eq(productCategories.productId, productId)));
    await this.db.insert(productCategories).values(categoryIds.map((categoryId) => ({ organizationId, productId, categoryId })));
  }

  // ───────────────────────────── ofertas ─────────────────────────────

  async listOffers(organizationId: string, productIds: string[]) {
    if (!productIds.length) return [];
    return this.selectOffers(and(eq(supplierOffers.organizationId, organizationId), inArray(supplierOffers.productId, productIds)));
  }

  async findOffer(organizationId: string, id: string) {
    const [row] = await this.selectOffers(and(eq(supplierOffers.organizationId, organizationId), eq(supplierOffers.id, id)));
    return row ?? null;
  }

  async insertOffer({ at, ...row }: New<OfferValues> & { productId: string; supplierId: string }) {
    return first(await this.db.insert(supplierOffers).values({ ...row, priceUpdatedAt: at, createdAt: at, updatedAt: at }).returning({ id: supplierOffers.id }));
  }

  async updateOffer(organizationId: string, id: string, expectedRevision: number, patch: Partial<OfferValues> & { priceUpdatedAt?: Date }, at: Date) {
    const rows = await this.db
      .update(supplierOffers)
      .set({ ...patch, revision: sql`${supplierOffers.revision} + 1`, updatedAt: at })
      .where(and(eq(supplierOffers.organizationId, organizationId), eq(supplierOffers.id, id), eq(supplierOffers.revision, expectedRevision)))
      .returning({ id: supplierOffers.id });
    return rows.length > 0;
  }

  async insertPriceChange(row: NewPriceChange) {
    await this.db.insert(offerPriceHistory).values(row);
  }

  async listPriceChanges(organizationId: string, offerId: string, filter: { take: number; before?: { at: Date; id: string } }) {
    return this.db
      .select({
        id: offerPriceHistory.id,
        oldPrice: offerPriceHistory.oldPrice,
        newPrice: offerPriceHistory.newPrice,
        source: offerPriceHistory.source,
        changedByName: users.name,
        changedAt: offerPriceHistory.changedAt,
      })
      .from(offerPriceHistory)
      .leftJoin(users, and(eq(users.organizationId, offerPriceHistory.organizationId), eq(users.id, offerPriceHistory.changedBy)))
      .where(
        and(
          eq(offerPriceHistory.organizationId, organizationId),
          eq(offerPriceHistory.offerId, offerId),
          filter.before
            ? sql`(${offerPriceHistory.changedAt}, ${offerPriceHistory.id}) < (${filter.before.at.toISOString()}::timestamptz, ${filter.before.id}::uuid)`
            : undefined,
        ),
      )
      .orderBy(desc(offerPriceHistory.changedAt), desc(offerPriceHistory.id))
      .limit(filter.take);
  }

  // ───────────────────────────── apoio ─────────────────────────────

  private selectOffers(where: SQL | undefined): Promise<OfferRecord[]> {
    return this.db
      .select(offerColumns)
      .from(supplierOffers)
      .innerJoin(suppliers, and(eq(suppliers.organizationId, supplierOffers.organizationId), eq(suppliers.id, supplierOffers.supplierId)))
      .where(where)
      .orderBy(asc(suppliers.name), asc(supplierOffers.id));
  }

  /** O produto da linha tem uma oferta que atende à condição. */
  private hasOffer(organizationId: string, condition: SQL): SQL {
    return exists(
      this.db
        .select({ one: sql`1` })
        .from(supplierOffers)
        .where(and(eq(supplierOffers.organizationId, organizationId), eq(supplierOffers.productId, products.id), condition)),
    );
  }
}

export function createCatalogUnitOfWork(db: Database): CatalogUnitOfWork {
  return {
    repo: new DrizzleCatalogRepository(db),
    run: (fn) => db.transaction((tx) => fn({ repo: new DrizzleCatalogRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
