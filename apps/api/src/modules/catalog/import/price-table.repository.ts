import { createHash } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import type { Database } from '../../../infra/db/client.js';
import { catalogImports, categories, markupGroups, products, supplierImportAliases, supplierOffers, suppliers } from '../../../infra/db/schema/index.js';
import { centsToDecimal, decimalToCents } from '../../../shared/money.js';
import { auditService, type AuditActor, type AuditEntry } from '../../audit/audit.service.js';
import { DrizzleCatalogImportRepository, inChunks, type CatalogImportRepository } from './catalog-import.repository.js';
import { formatSupplierCode, reserveSupplierCodes } from '../supplier-code.js';
import type { TableRow, TableSection, TableSnapshot } from './price-table.rules.js';

export interface StoredTable {
  rows: TableRow[];
  sections: TableSection[];
}
export interface TableImportRecord {
  id: string;
  status: 'previewed' | 'applied' | 'expired';
  preview: StoredTable | null;
  catalogVersion: string;
  expiresAt: Date;
}
export interface NewTableOffer {
  id: string;
  productId: string;
  supplierId: string;
  priceCents: number;
  priceDate: string | null;
}
export interface OfferUpdate {
  offerId: string;
  priceCents: number;
  priceDate: string | null;
  priceChanged: boolean;
}

export interface PriceTableRepository extends Pick<CatalogImportRepository, 'expireImports' | 'finishImport' | 'insertProducts' | 'insertPriceChanges'> {
  /** Espera as alterações manuais em andamento e segura as próximas até o fim da transação. */
  lockCatalog(organizationId: string): Promise<void>;
  /** Muda a cada produto ou oferta criado, alterado ou excluído. A data pega a troca de um registro por outro (RN-104). */
  tableVersion(organizationId: string): Promise<string>;
  tableSnapshot(organizationId: string): Promise<TableSnapshot>;
  listAliases(organizationId: string): Promise<{ nameKey: string; supplierId: string | null }[]>;
  saveAliases(organizationId: string, rows: { nameKey: string; supplierId: string | null }[], at: Date): Promise<void>;
  insertTableImport(row: { organizationId: string; fileName: string; preview: StoredTable; summary: Record<string, number>; catalogVersion: string; expiresAt: Date; createdBy: string; at: Date }): Promise<string>;
  /** Trava a linha: a segunda aplicação simultânea espera e encontra o resultado da primeira. */
  lockTableImport(organizationId: string, id: string): Promise<TableImportRecord | null>;
  /** Devolve os códigos, na ordem das linhas (RN-139). */
  insertSuppliers(organizationId: string, codeYear: number, rows: { id: string; name: string }[], at: Date): Promise<string[]>;
  insertCategories(organizationId: string, rows: { id: string; name: string; slug: string; sortOrder: number }[], at: Date): Promise<void>;
  insertTableOffers(organizationId: string, rows: NewTableOffer[], at: Date): Promise<void>;
  /** Custo e data novos, e a oferta fica ativa. */
  updateOffers(organizationId: string, rows: OfferUpdate[], at: Date): Promise<void>;
}

export interface PriceTableUnitOfWork {
  repo: PriceTableRepository;
  run<T>(fn: (scope: { repo: PriceTableRepository; audit(actor: AuditActor, entry: AuditEntry): Promise<void> }) => Promise<T>): Promise<T>;
}

export class DrizzlePriceTableRepository extends DrizzleCatalogImportRepository implements PriceTableRepository {
  async lockCatalog(organizationId: string) {
    // Fornecedores primeiro, como na importação por fornecedor.
    await this.db.select({ id: suppliers.id }).from(suppliers).where(eq(suppliers.organizationId, organizationId)).orderBy(asc(suppliers.id)).for('update');
    await this.db.select({ id: supplierOffers.id }).from(supplierOffers).where(eq(supplierOffers.organizationId, organizationId)).orderBy(asc(supplierOffers.id)).for('update');
    await this.db.select({ id: products.id }).from(products).where(eq(products.organizationId, organizationId)).orderBy(asc(products.id)).for('update');
  }

  async tableVersion(organizationId: string) {
    const [offers] = await this.db.select({ version: sql<string>`count(*)::text || ':' || coalesce(sum(${supplierOffers.revision}), 0)::text || ':' || coalesce(extract(epoch from max(${supplierOffers.updatedAt})), 0)::text` }).from(supplierOffers).where(eq(supplierOffers.organizationId, organizationId));
    const [items] = await this.db.select({ version: sql<string>`count(*)::text || ':' || coalesce(sum(${products.revision}), 0)::text || ':' || coalesce(extract(epoch from max(${products.updatedAt})), 0)::text` }).from(products).where(eq(products.organizationId, organizationId));
    // A coluna tem 60 caracteres.
    return createHash('sha256').update(`${offers?.version}|${items?.version}`).digest('base64url');
  }

  async tableSnapshot(organizationId: string): Promise<TableSnapshot> {
    const productRows = await this.db
      .select({ id: products.id, name: products.name, brand: products.brand, manufacturerCode: products.manufacturerCode, ean: products.ean, active: products.active })
      .from(products)
      .where(eq(products.organizationId, organizationId))
      .orderBy(asc(products.name), asc(products.id));
    const offerRows = await this.db
      .select({
        id: supplierOffers.id,
        productId: supplierOffers.productId,
        supplierId: supplierOffers.supplierId,
        price: supplierOffers.price,
        priceDate: supplierOffers.priceDate,
        priceUpdatedAt: supplierOffers.priceUpdatedAt,
        active: supplierOffers.active,
      })
      .from(supplierOffers)
      .where(eq(supplierOffers.organizationId, organizationId));
    const supplierRows = await this.db.select({ id: suppliers.id, name: suppliers.name }).from(suppliers).where(eq(suppliers.organizationId, organizationId)).orderBy(asc(suppliers.name), asc(suppliers.id));
    const categoryRows = await this.db
      .select({ id: categories.id, name: categories.name, slug: categories.slug, sortOrder: categories.sortOrder })
      .from(categories)
      .where(eq(categories.organizationId, organizationId));
    const groupRows = await this.db.select({ id: markupGroups.id }).from(markupGroups).where(eq(markupGroups.organizationId, organizationId));
    return {
      products: productRows,
      offers: offerRows.map(({ price, ...o }) => ({ ...o, priceCents: decimalToCents(price) })),
      suppliers: supplierRows,
      categories: categoryRows,
      markupGroupIds: groupRows.map((g) => g.id),
    };
  }

  async listAliases(organizationId: string) {
    return this.db.select({ nameKey: supplierImportAliases.nameKey, supplierId: supplierImportAliases.supplierId }).from(supplierImportAliases).where(eq(supplierImportAliases.organizationId, organizationId));
  }

  async saveAliases(organizationId: string, rows: { nameKey: string; supplierId: string | null }[], at: Date) {
    await inChunks(rows, (chunk) =>
      this.db
        .insert(supplierImportAliases)
        .values(chunk.map((r) => ({ ...r, organizationId, createdAt: at, updatedAt: at })))
        .onConflictDoUpdate({ target: [supplierImportAliases.organizationId, supplierImportAliases.nameKey], set: { supplierId: sql`excluded.supplier_id`, updatedAt: at } }),
    );
  }

  async insertTableImport({ at, ...row }: Parameters<PriceTableRepository['insertTableImport']>[0]) {
    const [saved] = await this.db.insert(catalogImports).values({ ...row, kind: 'price_table', createdAt: at, updatedAt: at }).returning({ id: catalogImports.id });
    if (!saved) throw new Error('insert_returned_no_rows');
    return saved.id;
  }

  async lockTableImport(organizationId: string, id: string): Promise<TableImportRecord | null> {
    const [row] = await this.db
      .select({ id: catalogImports.id, status: catalogImports.status, preview: catalogImports.preview, catalogVersion: catalogImports.catalogVersion, expiresAt: catalogImports.expiresAt })
      .from(catalogImports)
      .where(and(eq(catalogImports.organizationId, organizationId), eq(catalogImports.id, id), eq(catalogImports.kind, 'price_table')))
      .for('update');
    // Gravado só por `insertTableImport`, com este formato.
    return row ? { ...row, preview: row.preview as StoredTable | null } : null;
  }

  async insertSuppliers(organizationId: string, codeYear: number, rows: { id: string; name: string }[], at: Date) {
    if (!rows.length) return [];
    const first = await reserveSupplierCodes(this.db, organizationId, codeYear, rows.length);
    const numbered = rows.map((r, i) => ({ ...r, codeYear, codeSeq: first + i }));
    await inChunks(numbered, (chunk) => this.db.insert(suppliers).values(chunk.map((r) => ({ ...r, organizationId, createdAt: at, updatedAt: at }))));
    return numbered.map((r) => formatSupplierCode(r.codeYear, r.codeSeq));
  }

  async insertCategories(organizationId: string, rows: { id: string; name: string; slug: string; sortOrder: number }[], at: Date) {
    await inChunks(rows, (chunk) => this.db.insert(categories).values(chunk.map((r) => ({ ...r, organizationId, createdAt: at, updatedAt: at }))));
  }

  async insertTableOffers(organizationId: string, rows: NewTableOffer[], at: Date) {
    await inChunks(rows, (chunk) =>
      this.db.insert(supplierOffers).values(chunk.map(({ priceCents, ...o }) => ({ ...o, organizationId, price: centsToDecimal(priceCents), priceUpdatedAt: at, createdAt: at, updatedAt: at }))),
    );
  }

  async updateOffers(organizationId: string, rows: OfferUpdate[], at: Date) {
    await inChunks(rows, (chunk) => {
      const values = JSON.stringify(chunk.map((r) => ({ id: r.offerId, price: centsToDecimal(r.priceCents), price_date: r.priceDate, changed: r.priceChanged })));
      return this.db
        .update(supplierOffers)
        .set({
          price: sql`v.price`,
          priceDate: sql`v.price_date`,
          priceUpdatedAt: sql`case when v.changed then ${at.toISOString()}::timestamptz else ${supplierOffers.priceUpdatedAt} end`,
          active: true,
          updatedAt: at,
          revision: sql`${supplierOffers.revision} + 1`,
        })
        .from(sql`jsonb_to_recordset(${values}::jsonb) as v(id uuid, price numeric(12,2), price_date date, changed boolean)`)
        .where(and(eq(supplierOffers.organizationId, organizationId), sql`${supplierOffers.id} = v.id`));
    });
  }
}

export function createPriceTableUnitOfWork(db: Database): PriceTableUnitOfWork {
  return {
    repo: new DrizzlePriceTableRepository(db),
    run: (fn) => db.transaction((tx) => fn({ repo: new DrizzlePriceTableRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
