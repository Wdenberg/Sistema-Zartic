import { and, asc, eq, inArray, lte, sql } from 'drizzle-orm';
import type { Database, DbOrTx } from '../../../infra/db/client.js';
import {
  catalogImports,
  categories,
  offerPriceHistory,
  productCategories,
  products,
  supplierImportMappings,
  supplierOffers,
  suppliers,
} from '../../../infra/db/schema/index.js';
import { centsToDecimal, decimalToCents } from '../../../shared/money.js';
import { auditService, type AuditActor, type AuditEntry } from '../../audit/audit.service.js';
import type { CatalogSnapshot, Mapping, PreviewRow } from './catalog-import.rules.js';

export interface StoredPreview {
  mapping: Mapping;
  rows: PreviewRow[];
  /** Ofertas ativas que não vieram na planilha. */
  missingOfferIds: string[];
}
export interface ImportRecord {
  id: string;
  supplierId: string;
  status: 'previewed' | 'applied' | 'expired';
  preview: StoredPreview | null;
  summary: Record<string, number>;
  catalogVersion: string;
  expiresAt: Date;
}
export interface NewProduct {
  id: string;
  name: string;
  brand: string | null;
  manufacturerCode: string | null;
  ean: string | null;
  categoryId: string;
  markupGroupId?: string | null;
  markupMillis?: number | null;
}
export interface NewOffer {
  id: string;
  productId: string;
  supplierCode: string;
  priceCents: number;
}
export interface PriceChange {
  offerId: string;
  oldPriceCents: number | null;
  newPriceCents: number;
}

export interface CatalogImportRepository {
  supplierExists(organizationId: string, supplierId: string): Promise<boolean>;
  /** Uma aplicação por vez em cada fornecedor, e nenhuma oferta nova dele até o fim da transação. */
  lockSupplier(organizationId: string, supplierId: string): Promise<void>;
  /** Muda a cada oferta criada, alterada ou excluída do fornecedor. A data pega a troca de uma oferta por outra (RN-104). */
  catalogVersion(organizationId: string, supplierId: string): Promise<string>;
  snapshot(organizationId: string, supplierId: string): Promise<CatalogSnapshot>;

  findMapping(organizationId: string, supplierId: string): Promise<{ mapping: Mapping; updatedAt: Date } | null>;
  saveMapping(organizationId: string, supplierId: string, mapping: Mapping, at: Date): Promise<void>;

  /** Marca as vencidas da organização e apaga o conteúdo delas. */
  expireImports(organizationId: string, at: Date): Promise<void>;
  insertImport(row: Omit<ImportRecord, 'id' | 'status'> & { organizationId: string; fileName: string; preview: StoredPreview; createdBy: string; at: Date }): Promise<string>;
  /** Trava a linha: a segunda aplicação simultânea espera e encontra o resultado da primeira. */
  lockImport(organizationId: string, id: string): Promise<ImportRecord | null>;
  finishImport(organizationId: string, id: string, summary: Record<string, number>, at: Date): Promise<void>;

  insertProducts(organizationId: string, rows: NewProduct[], at: Date): Promise<void>;
  insertOffers(organizationId: string, supplierId: string, rows: NewOffer[], at: Date): Promise<void>;
  /** Novo preço, e a oferta fica ativa. */
  updatePrices(organizationId: string, supplierId: string, rows: { offerId: string; priceCents: number }[], at: Date): Promise<number>;
  setActive(organizationId: string, supplierId: string, offerIds: string[], active: boolean, at: Date): Promise<number>;
  insertPriceChanges(organizationId: string, importId: string, changedBy: string, rows: PriceChange[], at: Date): Promise<void>;
}

export interface CatalogImportUnitOfWork {
  repo: CatalogImportRepository;
  run<T>(fn: (scope: { repo: CatalogImportRepository; audit(actor: AuditActor, entry: AuditEntry): Promise<void> }) => Promise<T>): Promise<T>;
}

/** Bem abaixo dos 65.535 parâmetros por comando do PostgreSQL. */
const CHUNK = 1000;
export async function inChunks<T>(rows: T[], write: (chunk: T[]) => Promise<unknown>): Promise<void> {
  for (let i = 0; i < rows.length; i += CHUNK) await write(rows.slice(i, i + CHUNK));
}

export class DrizzleCatalogImportRepository implements CatalogImportRepository {
  constructor(protected readonly db: DbOrTx) {}

  async supplierExists(organizationId: string, supplierId: string) {
    const rows = await this.db.select({ id: suppliers.id }).from(suppliers).where(and(eq(suppliers.organizationId, organizationId), eq(suppliers.id, supplierId))).limit(1);
    return rows.length > 0;
  }

  async lockSupplier(organizationId: string, supplierId: string) {
    await this.db.select({ id: suppliers.id }).from(suppliers).where(and(eq(suppliers.organizationId, organizationId), eq(suppliers.id, supplierId))).for('update');
    // As ofertas também: uma alteração manual em andamento termina antes da conferência da versão, ou espera a aplicação.
    await this.db.select({ id: supplierOffers.id }).from(supplierOffers).where(this.ofSupplier(organizationId, supplierId)).orderBy(asc(supplierOffers.id)).for('update');
  }

  async catalogVersion(organizationId: string, supplierId: string) {
    const [row] = await this.db
      .select({ version: sql<string>`count(*)::text || ':' || coalesce(sum(${supplierOffers.revision}), 0)::text || ':' || coalesce(extract(epoch from max(${supplierOffers.updatedAt})), 0)::text` })
      .from(supplierOffers)
      .where(this.ofSupplier(organizationId, supplierId));
    return row?.version ?? '0:0:0';
  }

  async snapshot(organizationId: string, supplierId: string): Promise<CatalogSnapshot> {
    const productRows = await this.db
      .select({ id: products.id, name: products.name, brand: products.brand, manufacturerCode: products.manufacturerCode, ean: products.ean, active: products.active })
      .from(products)
      .where(eq(products.organizationId, organizationId))
      .orderBy(asc(products.name), asc(products.id));
    const offerRows = await this.db
      .select({ id: supplierOffers.id, productId: supplierOffers.productId, supplierCode: supplierOffers.supplierCode, price: supplierOffers.price, active: supplierOffers.active, revision: supplierOffers.revision })
      .from(supplierOffers)
      .where(this.ofSupplier(organizationId, supplierId))
      .orderBy(asc(supplierOffers.supplierCode), asc(supplierOffers.id));
    const categoryRows = await this.db.select({ id: categories.id, name: categories.name, slug: categories.slug }).from(categories).where(eq(categories.organizationId, organizationId));
    return { products: productRows, offers: offerRows.map(({ price, ...o }) => ({ ...o, priceCents: decimalToCents(price) })), categories: categoryRows };
  }

  async findMapping(organizationId: string, supplierId: string) {
    const [row] = await this.db
      .select({ mapping: supplierImportMappings.mapping, updatedAt: supplierImportMappings.updatedAt })
      .from(supplierImportMappings)
      .where(and(eq(supplierImportMappings.organizationId, organizationId), eq(supplierImportMappings.supplierId, supplierId)));
    return row ?? null;
  }

  async saveMapping(organizationId: string, supplierId: string, mapping: Mapping, at: Date) {
    await this.db
      .insert(supplierImportMappings)
      .values({ organizationId, supplierId, mapping, createdAt: at, updatedAt: at })
      .onConflictDoUpdate({ target: [supplierImportMappings.organizationId, supplierImportMappings.supplierId], set: { mapping, updatedAt: at } });
  }

  async expireImports(organizationId: string, at: Date) {
    await this.db
      .update(catalogImports)
      .set({ status: 'expired', preview: null, updatedAt: at })
      .where(and(eq(catalogImports.organizationId, organizationId), eq(catalogImports.status, 'previewed'), lte(catalogImports.expiresAt, at)));
  }

  async insertImport({ at, ...row }: Parameters<CatalogImportRepository['insertImport']>[0]) {
    const [saved] = await this.db.insert(catalogImports).values({ ...row, createdAt: at, updatedAt: at }).returning({ id: catalogImports.id });
    if (!saved) throw new Error('insert_returned_no_rows');
    return saved.id;
  }

  async lockImport(organizationId: string, id: string): Promise<ImportRecord | null> {
    const [row] = await this.db
      .select({
        id: catalogImports.id,
        supplierId: catalogImports.supplierId,
        status: catalogImports.status,
        preview: catalogImports.preview,
        summary: catalogImports.summary,
        catalogVersion: catalogImports.catalogVersion,
        expiresAt: catalogImports.expiresAt,
      })
      .from(catalogImports)
      .where(and(eq(catalogImports.organizationId, organizationId), eq(catalogImports.id, id), eq(catalogImports.kind, 'supplier')))
      .for('update');
    // Gravado só por `insertImport`, com este formato; o fornecedor é garantido por ck_catalog_imports__kind.
    return row?.supplierId ? { ...row, supplierId: row.supplierId, preview: row.preview as StoredPreview | null } : null;
  }

  async finishImport(organizationId: string, id: string, summary: Record<string, number>, at: Date) {
    await this.db
      .update(catalogImports)
      .set({ status: 'applied', preview: null, summary, appliedAt: at, updatedAt: at })
      .where(and(eq(catalogImports.organizationId, organizationId), eq(catalogImports.id, id)));
  }

  async insertProducts(organizationId: string, rows: NewProduct[], at: Date) {
    await inChunks(rows, (chunk) =>
      this.db.insert(products).values(chunk.map(({ categoryId, ...p }) => ({ ...p, organizationId, primaryCategoryId: categoryId, createdAt: at, updatedAt: at }))),
    );
    await inChunks(rows, (chunk) => this.db.insert(productCategories).values(chunk.map((p) => ({ organizationId, productId: p.id, categoryId: p.categoryId }))));
  }

  async insertOffers(organizationId: string, supplierId: string, rows: NewOffer[], at: Date) {
    await inChunks(rows, (chunk) =>
      this.db
        .insert(supplierOffers)
        .values(chunk.map(({ priceCents, ...o }) => ({ ...o, organizationId, supplierId, price: centsToDecimal(priceCents), priceUpdatedAt: at, createdAt: at, updatedAt: at }))),
    );
  }

  async updatePrices(organizationId: string, supplierId: string, rows: { offerId: string; priceCents: number }[], at: Date) {
    let updated = 0;
    await inChunks(rows, async (chunk) => {
      const values = JSON.stringify(chunk.map((r) => ({ id: r.offerId, price: centsToDecimal(r.priceCents) })));
      const saved = await this.db
        .update(supplierOffers)
        .set({ price: sql`v.price`, priceDate: null, active: true, priceUpdatedAt: at, updatedAt: at, revision: sql`${supplierOffers.revision} + 1` })
        .from(sql`jsonb_to_recordset(${values}::jsonb) as v(id uuid, price numeric(12,2))`)
        .where(and(this.ofSupplier(organizationId, supplierId), sql`${supplierOffers.id} = v.id`))
        .returning({ id: supplierOffers.id });
      updated += saved.length;
    });
    return updated;
  }

  async setActive(organizationId: string, supplierId: string, offerIds: string[], active: boolean, at: Date) {
    let updated = 0;
    await inChunks(offerIds, async (chunk) => {
      const saved = await this.db
        .update(supplierOffers)
        .set({ active, updatedAt: at, revision: sql`${supplierOffers.revision} + 1` })
        .where(and(this.ofSupplier(organizationId, supplierId), inArray(supplierOffers.id, chunk), eq(supplierOffers.active, !active)))
        .returning({ id: supplierOffers.id });
      updated += saved.length;
    });
    return updated;
  }

  async insertPriceChanges(organizationId: string, importId: string, changedBy: string, rows: PriceChange[], at: Date) {
    await inChunks(rows, (chunk) =>
      this.db.insert(offerPriceHistory).values(
        chunk.map((r) => ({
          organizationId,
          offerId: r.offerId,
          oldPrice: r.oldPriceCents === null ? null : centsToDecimal(r.oldPriceCents),
          newPrice: centsToDecimal(r.newPriceCents),
          source: 'import' as const,
          importId,
          changedBy,
          changedAt: at,
        })),
      ),
    );
  }

  private ofSupplier(organizationId: string, supplierId: string) {
    return and(eq(supplierOffers.organizationId, organizationId), eq(supplierOffers.supplierId, supplierId));
  }
}

export function createCatalogImportUnitOfWork(db: Database): CatalogImportUnitOfWork {
  return {
    repo: new DrizzleCatalogImportRepository(db),
    run: (fn) => db.transaction((tx) => fn({ repo: new DrizzleCatalogImportRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
