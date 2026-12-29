import { randomUUID } from 'node:crypto';
import type {
  CatalogRepository,
  CatalogTxScope,
  CatalogUnitOfWork,
  CategoryRecord,
  DeleteTarget,
  ListProductsFilter,
  ListSuppliersFilter,
  MarkupGroupRecord,
  NewPriceChange,
  OfferRecord,
  ProductRecord,
  SupplierRecord,
} from '../../src/modules/catalog/catalog.repository.js';
import type { AuditActor, AuditEntry } from '../../src/modules/audit/audit.service.js';

type Row = { id: string; organizationId: string; revision: number; updatedAt: Date };
type StoredOffer = Omit<OfferRecord, 'supplierName'>;

const byName = (a: { name: string; id: string }, b: { name: string; id: string }) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id);

/** Repositório em memória. Busca, unicidade e FKs são do banco: ficam nos testes de integração. */
class FakeCatalogRepository implements CatalogRepository {
  constructor(private readonly db: FakeCatalogUnitOfWork) {}

  private create<T extends object>(rows: (T & Row)[], { at, ...values }: T & { at: Date }) {
    const row = { ...values, id: randomUUID(), revision: 1, createdAt: at, updatedAt: at } as unknown as T & Row;
    rows.push(row);
    return row;
  }
  private patch<T extends Row>(rows: T[], organizationId: string, id: string, revision: number, patch: Partial<T>, at: Date): T | null {
    const i = rows.findIndex((r) => r.organizationId === organizationId && r.id === id && r.revision === revision);
    const current = rows[i];
    if (!current) return null;
    const next = { ...current, ...patch, revision: revision + 1, updatedAt: at };
    rows[i] = next;
    return next;
  }
  private find<T extends Row>(rows: T[], organizationId: string, id: string) {
    return rows.find((r) => r.organizationId === organizationId && r.id === id) ?? null;
  }

  async listSuppliers(organizationId: string, filter: ListSuppliersFilter) {
    return this.db.suppliers.filter((s) => s.organizationId === organizationId).sort(byName).slice(0, filter.take);
  }
  async findSupplier(organizationId: string, id: string) {
    return this.find(this.db.suppliers, organizationId, id);
  }
  async insertSupplier(row: Parameters<CatalogRepository['insertSupplier']>[0]) {
    const codeSeq = this.db.suppliers.filter((s) => s.organizationId === row.organizationId && s.codeYear === row.codeYear).length + 1;
    return this.create(this.db.suppliers, { ...row, codeSeq } as never) as SupplierRecord;
  }
  async updateSupplier(organizationId: string, id: string, revision: number, patch: Partial<SupplierRecord>, at: Date) {
    return this.patch(this.db.suppliers, organizationId, id, revision, patch, at);
  }

  async countSupplierOffers(organizationId: string, supplierIds: string[]) {
    return new Map(supplierIds.map((id) => [id, this.db.offers.filter((o) => o.organizationId === organizationId && o.supplierId === id).length]));
  }
  async lockForDelete(_organizationId: string, { id }: DeleteTarget) {
    return { projects: this.db.projectsUsing.get(id) ?? 0 };
  }
  async deleteWithOffers(_organizationId: string, { kind, id }: DeleteTarget) {
    const remove = <T>(rows: T[], gone: (row: T) => boolean) => {
      const kept = rows.filter((row) => !gone(row));
      return rows.splice(0, rows.length, ...kept).length - kept.length;
    };
    if (kind === 'supplier') remove(this.db.suppliers, (s) => s.id === id);
    else remove(this.db.products, (p) => p.id === id);
    return remove(this.db.offers, (o) => (kind === 'supplier' ? o.supplierId : o.productId) === id);
  }

  async lockCategoryForDelete(organizationId: string, id: string) {
    const category = this.find(this.db.categories, organizationId, id);
    const products = this.db.products.filter((p) => this.db.productCategories.get(p.id)?.includes(id)).length;
    return category && { category, products, projects: this.db.projectsUsing.get(id) ?? 0 };
  }
  async deleteCategory(organizationId: string, id: string) {
    this.db.categories.splice(0, this.db.categories.length, ...this.db.categories.filter((c) => c.organizationId !== organizationId || c.id !== id));
  }
  async listCategories(organizationId: string) {
    return this.db.categories.filter((c) => c.organizationId === organizationId).sort((a, b) => a.sortOrder - b.sortOrder || byName(a, b));
  }
  async lockCategories() {}
  async insertCategory(row: Parameters<CatalogRepository['insertCategory']>[0]) {
    return this.create(this.db.categories, row as never) as CategoryRecord;
  }
  async updateCategory(organizationId: string, id: string, revision: number, patch: Partial<CategoryRecord>, at: Date) {
    return this.patch(this.db.categories, organizationId, id, revision, patch, at);
  }

  async listMarkupGroups(organizationId: string) {
    return this.db.markupGroups
      .filter((g) => g.organizationId === organizationId)
      .sort(byName)
      .map((g) => ({ ...g, productsCount: this.db.products.filter((p) => p.markupGroupId === g.id).length }));
  }
  async lockMarkupGroups() {}
  async insertMarkupGroup(row: Parameters<CatalogRepository['insertMarkupGroup']>[0]) {
    return this.create(this.db.markupGroups, row as never) as { id: string };
  }
  async updateMarkupGroup(organizationId: string, id: string, revision: number, patch: Partial<MarkupGroupRecord>, at: Date) {
    return this.patch(this.db.markupGroups, organizationId, id, revision, patch, at) !== null;
  }
  async deleteMarkupGroup(organizationId: string, id: string) {
    const at = this.db.markupGroups.findIndex((g) => g.organizationId === organizationId && g.id === id);
    if (at >= 0) this.db.markupGroups.splice(at, 1);
  }

  async listProducts(organizationId: string, filter: ListProductsFilter) {
    return this.db.products.filter((p) => p.organizationId === organizationId).sort(byName).slice(0, filter.take);
  }
  async findProduct(organizationId: string, id: string) {
    return this.find(this.db.products, organizationId, id);
  }
  async insertProduct(row: Parameters<CatalogRepository['insertProduct']>[0]) {
    return this.create(this.db.products, row as never) as ProductRecord;
  }
  async updateProduct(organizationId: string, id: string, revision: number, patch: Partial<ProductRecord>, at: Date) {
    return this.patch(this.db.products, organizationId, id, revision, patch, at);
  }
  async listProductCategories(_organizationId: string, productIds: string[]) {
    return productIds.flatMap((productId) => (this.db.productCategories.get(productId) ?? []).map((categoryId) => ({ productId, categoryId })));
  }
  async replaceProductCategories(_organizationId: string, productId: string, categoryIds: string[]) {
    this.db.productCategories.set(productId, categoryIds);
  }

  private withSupplier(offer: StoredOffer): OfferRecord {
    return { ...offer, supplierName: this.db.suppliers.find((s) => s.id === offer.supplierId)?.name ?? '' };
  }
  async listOffers(organizationId: string, productIds: string[]) {
    return this.db.offers.filter((o) => o.organizationId === organizationId && productIds.includes(o.productId)).map((o) => this.withSupplier(o));
  }
  async findOffer(organizationId: string, id: string) {
    const offer = this.find(this.db.offers, organizationId, id);
    return offer && this.withSupplier(offer);
  }
  async insertOffer(row: Parameters<CatalogRepository['insertOffer']>[0]) {
    return this.create(this.db.offers, { ...row, priceUpdatedAt: row.at } as never);
  }
  async updateOffer(organizationId: string, id: string, revision: number, patch: Partial<StoredOffer>, at: Date) {
    return this.patch(this.db.offers, organizationId, id, revision, patch, at) !== null;
  }
  async insertPriceChange(row: NewPriceChange) {
    this.db.priceChanges.push(row);
  }
  async listPriceChanges(organizationId: string, offerId: string, filter: { take: number }) {
    return this.db.priceChanges
      .filter((h) => h.organizationId === organizationId && h.offerId === offerId)
      .reverse()
      .slice(0, filter.take)
      .map((h) => ({ id: randomUUID(), oldPrice: h.oldPrice, newPrice: h.newPrice, source: h.source, changedByName: 'Pessoa', changedAt: h.changedAt }));
  }
}

export class FakeCatalogUnitOfWork implements CatalogUnitOfWork {
  readonly suppliers: SupplierRecord[] = [];
  readonly categories: CategoryRecord[] = [];
  readonly markupGroups: MarkupGroupRecord[] = [];
  readonly products: ProductRecord[] = [];
  readonly productCategories = new Map<string, string[]>();
  readonly offers: StoredOffer[] = [];
  readonly priceChanges: NewPriceChange[] = [];
  /** Projetos que usam o produto ou o fornecedor. */
  readonly projectsUsing = new Map<string, number>();
  readonly audit: { actor: AuditActor; entry: AuditEntry }[] = [];
  readonly repo: CatalogRepository = new FakeCatalogRepository(this);

  run<T>(fn: (scope: CatalogTxScope) => Promise<T>): Promise<T> {
    return fn({ repo: this.repo, audit: async (actor, entry) => void this.audit.push({ actor, entry }) });
  }
}
