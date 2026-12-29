import { z } from 'zod';
import { Errors } from '../../shared/errors.js';
import { centsToDecimal, decimalToCents } from '../../shared/money.js';
import { decodeCursor, toPage, type Page } from '../../shared/pagination.js';
import { slugify } from '../../shared/slug.js';
import type { UserPrincipal } from '../access/principal.js';
import { diff } from '../audit/audit.service.js';
import type {
  CatalogRepository,
  CatalogTxScope,
  CatalogUnitOfWork,
  CategoryRecord,
  CategoryValues,
  MarkupGroupRecord,
  MarkupGroupValues,
  OfferRecord,
  OfferValues,
  PriceChangeRecord,
  ProductRecord,
  ProductValues,
  SupplierRecord,
  SupplierValues,
} from './catalog.repository.js';
import {
  MAX_CATEGORIES,
  MAX_MARKUP_GROUPS,
  MAX_SORT_ORDER,
  SLUG_MAX,
  type BulkDeleteResult,
  type CategoryDto,
  type CreateCategoryInput,
  type CreateMarkupGroupInput,
  type CreateOfferInput,
  type CreateProductInput,
  type CreateSupplierInput,
  type ListProductsQuery,
  type ListSuppliersQuery,
  type MarkupGroupDto,
  type OfferDto,
  type PriceChangeDto,
  type PriceHistoryQuery,
  type ProductDto,
  type SupplierDto,
  type UpdateCategoryInput,
  type UpdateMarkupGroupInput,
  type UpdateOfferInput,
  type UpdateProductInput,
  type UpdateSupplierInput,
} from './catalog.schemas.js';
import { formatSupplierCode } from './supplier-code.js';
import { zonedWallTime } from '../../shared/time-zone.js';

const SUPPLIER_NOT_FOUND = 'Fornecedor não encontrado.';
const CATEGORY_NOT_FOUND = 'Categoria não encontrada.';
const MARKUP_GROUP_NOT_FOUND = 'Grupo de markup não encontrado.';
const PRODUCT_NOT_FOUND = 'Produto não encontrado.';
const OFFER_NOT_FOUND = 'Oferta não encontrada.';
const INVALID_CURSOR = 'Cursor de paginação inválido. Recomece a listagem.';
const PRIMARY_CATEGORY = 'A categoria principal precisa estar entre as categorias do produto.';

/** 400 com o campo do corpo em `details` (RN-109: também para id inexistente ou de outra organização). */
const invalidField = (field: string, message: string) => Errors.validation(message, { fields: [{ field: `body.${field}`, message }] });

const inProjects = (what: string, projects: number) =>
  Errors.unprocessable(`${what} está em ${projects === 1 ? '1 projeto' : `${projects} projetos`} e não pode ser excluído. Desative para que não apareça em projetos novos.`);

const notFound = (message: string): never => {
  throw Errors.notFound(message);
};

/** Quem usa o registro que se quis excluir: com algum uso, ele ficou. */
type Removal = { name: string; projects: number; products: number };

const uuidSchema = z.uuid();
const dateTimeSchema = z.iso.datetime();

const recordDto = (r: { active: boolean; revision: number; createdAt: Date; updatedAt: Date }) => ({
  active: r.active,
  revision: r.revision,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

const toSupplierDto = (s: SupplierRecord, offersCount = 0): SupplierDto => ({ id: s.id, code: formatSupplierCode(s.codeYear, s.codeSeq), name: s.name, document: s.document, offersCount, ...recordDto(s) });

const toCategoryDto = (c: CategoryRecord): CategoryDto => ({ id: c.id, name: c.name, slug: c.slug, sortOrder: c.sortOrder, quoteBlock: c.quoteBlock, ...recordDto(c) });

const toMarkupGroupDto = (g: MarkupGroupRecord): MarkupGroupDto => ({
  id: g.id,
  name: g.name,
  markupMillis: g.markupMillis,
  productsCount: g.productsCount,
  revision: g.revision,
  createdAt: g.createdAt.toISOString(),
  updatedAt: g.updatedAt.toISOString(),
});

const toOfferDto = (o: OfferRecord): OfferDto => ({
  id: o.id,
  productId: o.productId,
  supplierId: o.supplierId,
  supplierName: o.supplierName,
  supplierCode: o.supplierCode,
  priceCents: decimalToCents(o.price),
  priceUpdatedAt: o.priceUpdatedAt.toISOString(),
  priceDate: o.priceDate,
  ...recordDto(o),
});

const toProductDto = (p: ProductRecord, categoryIds: string[], offers: OfferRecord[]): ProductDto => ({
  id: p.id,
  name: p.name,
  description: p.description,
  brand: p.brand,
  manufacturerCode: p.manufacturerCode,
  ean: p.ean,
  primaryCategoryId: p.primaryCategoryId,
  categoryIds,
  markupGroupId: p.markupGroupId,
  markupMillis: p.markupMillis,
  offers: offers.map(toOfferDto),
  ...recordDto(p),
});

const toPriceChangeDto = (h: PriceChangeRecord): PriceChangeDto => ({
  id: h.id,
  oldPriceCents: h.oldPrice === null ? null : decimalToCents(h.oldPrice),
  newPriceCents: decimalToCents(h.newPrice),
  source: h.source,
  changedByName: h.changedByName,
  changedAt: h.changedAt.toISOString(),
});

// Só estes campos vão para a auditoria (o registro inteiro traria ids e datas).
const supplierView = ({ name, document, active }: SupplierValues) => ({ name, document, active });
const categoryView = ({ name, slug, sortOrder, quoteBlock, active }: CategoryValues) => ({ name, slug, sortOrder, quoteBlock, active });
const markupGroupView = ({ name, markupMillis }: MarkupGroupValues) => ({ name, markupMillis });
const productView = ({ name, description, brand, manufacturerCode, ean, primaryCategoryId, markupGroupId, markupMillis, active }: ProductValues, categoryIds: string[]) => ({
  name, description, brand, manufacturerCode, ean, primaryCategoryId, categoryIds: [...categoryIds].sort(), markupGroupId, markupMillis, active,
});
const offerView = ({ supplierCode, priceDate, active }: Pick<OfferValues, 'supplierCode' | 'priceDate' | 'active'>) => ({ supplierCode, priceDate, active });

/** Só os campos enviados: ausente no `PATCH` chega como `undefined` e não muda o gravado. */
const sent = <T extends object>(fields: T) => Object.fromEntries(Object.entries(fields).filter(([, v]) => v !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> };

const isEmpty = (o: object) => Object.keys(o).length === 0;

function decodeNameCursor(cursor: string | undefined): { name: string; id: string } | undefined {
  if (!cursor) return undefined;
  const [name, id] = decodeCursor(cursor, 2) as [string, string];
  if (!uuidSchema.safeParse(id).success) throw Errors.validation(INVALID_CURSOR);
  return { name, id };
}

/** Casos de uso do catálogo (docs/spec/catalogo-projetos.md, RF-101 a RF-106). */
export class CatalogService {
  constructor(
    private readonly uow: CatalogUnitOfWork,
    private readonly timeZone: string,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  // ───────────────────────────── fornecedores (RF-101) ─────────────────────────────

  async listSuppliers(actor: UserPrincipal, query: ListSuppliersQuery): Promise<Page<SupplierDto>> {
    const after = decodeNameCursor(query.cursor);
    const rows = await this.uow.repo.listSuppliers(actor.organizationId, { q: query.q || undefined, active: query.active, take: query.limit + 1, after });
    const page = toPage(rows, query.limit, (s) => [s.name, s.id]);
    const offers = await this.uow.repo.countSupplierOffers(actor.organizationId, page.items.map((s) => s.id));
    return { items: page.items.map((s) => toSupplierDto(s, offers.get(s.id))), nextCursor: page.nextCursor };
  }

  async createSupplier(actor: UserPrincipal, input: CreateSupplierInput): Promise<SupplierDto> {
    const at = this.clock();
    return this.uow.run(async ({ repo, audit }) => {
      const row = await repo.insertSupplier({ organizationId: actor.organizationId, codeYear: zonedWallTime(at.getTime(), this.timeZone).year, name: input.name, document: input.document ?? null, active: input.active, at });
      await audit(actor, { action: 'supplier.created', entityType: 'supplier', entityId: row.id, after: { number: formatSupplierCode(row.codeYear, row.codeSeq), ...supplierView(row) } });
      return toSupplierDto(row);
    });
  }

  async updateSupplier(actor: UserPrincipal, id: string, { revision, ...fields }: UpdateSupplierInput): Promise<SupplierDto> {
    const at = this.clock();
    return this.uow.run(async ({ repo, audit }) => {
      const current = await repo.findSupplier(actor.organizationId, id);
      if (!current) throw Errors.notFound(SUPPLIER_NOT_FOUND);
      if (current.revision !== revision) throw Errors.revision();
      const offers = (await repo.countSupplierOffers(actor.organizationId, [id])).get(id);
      const patch = sent(fields);
      const changes = diff(supplierView(current), supplierView({ ...current, ...patch }));
      if (isEmpty(changes.after)) return toSupplierDto(current, offers);
      const row = await repo.updateSupplier(actor.organizationId, id, revision, patch, at);
      if (!row) throw Errors.revision();
      await audit(actor, { action: 'supplier.updated', entityType: 'supplier', entityId: id, ...changes });
      return toSupplierDto(row, offers);
    });
  }

  /** RN-104: com os custos e o histórico dele. Os produtos ficam. */
  async deleteSupplier(actor: UserPrincipal, id: string): Promise<void> {
    await this.uow.run(async (scope) => {
      const { projects } = (await this.removeSupplier(scope, actor, id)) ?? notFound(SUPPLIER_NOT_FOUND);
      if (projects > 0) throw inProjects('Este fornecedor', projects);
    });
  }

  /** RN-166: os que estão em projeto ficam, e a resposta diz quais. */
  async deleteSuppliers(actor: UserPrincipal, ids: string[]): Promise<BulkDeleteResult> {
    return this.removeMany(ids, (scope, id) => this.removeSupplier(scope, actor, id));
  }

  /** Só exclui fora de projetos. `null` = não existe. */
  private async removeSupplier({ repo, audit }: CatalogTxScope, actor: UserPrincipal, id: string): Promise<Removal | null> {
    const org = actor.organizationId;
    const { projects } = await repo.lockForDelete(org, { kind: 'supplier', id });
    const current = await repo.findSupplier(org, id);
    if (!current) return null;
    if (projects === 0) {
      const offersDeleted = await repo.deleteWithOffers(org, { kind: 'supplier', id });
      await audit(actor, { action: 'supplier.deleted', entityType: 'supplier', entityId: id, before: { number: formatSupplierCode(current.codeYear, current.codeSeq), ...supplierView(current) }, after: { offersDeleted } });
    }
    return { name: current.name, projects, products: 0 };
  }

  /** Tudo numa transação. Em ordem de id, para dois lotes ao mesmo tempo não travarem um ao outro. */
  private async removeMany(ids: string[], remove: (scope: CatalogTxScope, id: string) => Promise<Removal | null>): Promise<BulkDeleteResult> {
    return this.uow.run(async (scope) => {
      const result: BulkDeleteResult = { deleted: 0, kept: [] };
      for (const id of [...new Set(ids)].sort()) {
        const found = await remove(scope, id);
        if (!found) continue;
        if (found.projects > 0) result.kept.push({ id, name: found.name, reason: 'in_project' });
        else if (found.products > 0) result.kept.push({ id, name: found.name, reason: 'has_products' });
        else result.deleted += 1;
      }
      return result;
    });
  }

  // ───────────────────────────── categorias (RF-102) ─────────────────────────────

  async listCategories(actor: UserPrincipal): Promise<{ items: CategoryDto[] }> {
    return { items: (await this.uow.repo.listCategories(actor.organizationId)).map(toCategoryDto) };
  }

  async createCategory(actor: UserPrincipal, input: CreateCategoryInput): Promise<CategoryDto> {
    const at = this.clock();
    const slug = input.slug ?? slugify(input.name, SLUG_MAX);
    if (!slug) throw invalidField('name', 'Use ao menos uma letra ou número no nome.');
    return this.uow.run(async ({ repo, audit }) => {
      await repo.lockCategories(actor.organizationId);
      const existing = await repo.listCategories(actor.organizationId);
      if (existing.length >= MAX_CATEGORIES) throw Errors.unprocessable(`O limite é de ${MAX_CATEGORIES} categorias. Reaproveite uma categoria existente.`);
      const last = existing.at(-1)?.sortOrder ?? 0;
      const row = await repo.insertCategory({
        organizationId: actor.organizationId,
        name: input.name,
        slug,
        sortOrder: input.sortOrder ?? Math.min(last + 1, MAX_SORT_ORDER),
        quoteBlock: input.quoteBlock,
        active: input.active,
        at,
      });
      await audit(actor, { action: 'category.created', entityType: 'category', entityId: row.id, after: categoryView(row) });
      return toCategoryDto(row);
    });
  }

  async updateCategory(actor: UserPrincipal, id: string, { revision, ...fields }: UpdateCategoryInput): Promise<CategoryDto> {
    const at = this.clock();
    return this.uow.run(async ({ repo, audit }) => {
      const current = (await repo.listCategories(actor.organizationId)).find((c) => c.id === id);
      if (!current) throw Errors.notFound(CATEGORY_NOT_FOUND);
      if (current.revision !== revision) throw Errors.revision();
      const patch = sent(fields);
      const changes = diff(categoryView(current), categoryView({ ...current, ...patch }));
      if (isEmpty(changes.after)) return toCategoryDto(current);
      const row = await repo.updateCategory(actor.organizationId, id, revision, patch, at);
      if (!row) throw Errors.revision();
      await audit(actor, { action: 'category.updated', entityType: 'category', entityId: id, ...changes });
      return toCategoryDto(row);
    });
  }

  /** RN-104 e RN-166: só saem as que não têm produto nem estão em projeto. */
  async deleteCategories(actor: UserPrincipal, ids: string[]): Promise<BulkDeleteResult> {
    const org = actor.organizationId;
    return this.removeMany(ids, async ({ repo, audit }, id) => {
      const found = await repo.lockCategoryForDelete(org, id);
      if (!found) return null;
      const { category, products, projects } = found;
      if (products === 0 && projects === 0) {
        await repo.deleteCategory(org, id);
        await audit(actor, { action: 'category.deleted', entityType: 'category', entityId: id, before: categoryView(category) });
      }
      return { name: category.name, products, projects };
    });
  }

  // ───────────────────────────── markup (RF-112) ─────────────────────────────

  async listMarkupGroups(actor: UserPrincipal): Promise<{ items: MarkupGroupDto[] }> {
    return { items: (await this.uow.repo.listMarkupGroups(actor.organizationId)).map(toMarkupGroupDto) };
  }

  async createMarkupGroup(actor: UserPrincipal, input: CreateMarkupGroupInput): Promise<MarkupGroupDto> {
    const at = this.clock();
    const org = actor.organizationId;
    return this.uow.run(async ({ repo, audit }) => {
      await repo.lockMarkupGroups(org);
      if ((await repo.listMarkupGroups(org)).length >= MAX_MARKUP_GROUPS) throw Errors.unprocessable(`O limite é de ${MAX_MARKUP_GROUPS} grupos de markup. Reaproveite um grupo existente.`);
      const { id } = await repo.insertMarkupGroup({ organizationId: org, name: input.name, markupMillis: input.markupMillis, at });
      await audit(actor, { action: 'markup_group.created', entityType: 'markup_group', entityId: id, after: markupGroupView(input) });
      return toMarkupGroupDto(await this.markupGroup(repo, org, id));
    });
  }

  /** O valor novo vale para os próximos itens: o projeto guarda o markup de cada um (RN-134). */
  async updateMarkupGroup(actor: UserPrincipal, id: string, { revision, ...fields }: UpdateMarkupGroupInput): Promise<MarkupGroupDto> {
    const at = this.clock();
    const org = actor.organizationId;
    return this.uow.run(async ({ repo, audit }) => {
      const current = await this.markupGroup(repo, org, id);
      if (current.revision !== revision) throw Errors.revision();
      const patch = sent(fields);
      const changes = diff(markupGroupView(current), markupGroupView({ ...current, ...patch }));
      if (isEmpty(changes.after)) return toMarkupGroupDto(current);
      if (!(await repo.updateMarkupGroup(org, id, revision, patch, at))) throw Errors.revision();
      await audit(actor, { action: 'markup_group.updated', entityType: 'markup_group', entityId: id, ...changes });
      return toMarkupGroupDto(await this.markupGroup(repo, org, id));
    });
  }

  /** RN-137: com produtos, é recusado. Sem o grupo, eles passariam a sair pelo custo. */
  async deleteMarkupGroup(actor: UserPrincipal, id: string): Promise<void> {
    const org = actor.organizationId;
    await this.uow.run(async ({ repo, audit }) => {
      const current = await this.markupGroup(repo, org, id);
      if (current.productsCount > 0) {
        const products = current.productsCount === 1 ? '1 produto usa' : `${current.productsCount} produtos usam`;
        throw Errors.unprocessable(`${products} este markup. Troque o markup deles antes de apagar.`);
      }
      await repo.deleteMarkupGroup(org, id);
      await audit(actor, { action: 'markup_group.deleted', entityType: 'markup_group', entityId: id, before: markupGroupView(current) });
    });
  }

  // ───────────────────────────── produtos (RF-103, RF-104) ─────────────────────────────

  async listProducts(actor: UserPrincipal, query: ListProductsQuery): Promise<Page<ProductDto>> {
    const org = actor.organizationId;
    const rows = await this.uow.repo.listProducts(org, {
      q: query.q || undefined,
      categoryId: query.categoryId,
      supplierId: query.supplierId,
      active: query.active,
      take: query.limit + 1,
      after: decodeNameCursor(query.cursor),
    });
    const page = toPage(rows, query.limit, (p) => [p.name, p.id]);
    const ids = page.items.map((p) => p.id);
    const [links, offers] = await Promise.all([this.uow.repo.listProductCategories(org, ids), this.uow.repo.listOffers(org, ids)]);
    return {
      items: page.items.map((p) =>
        toProductDto(p, links.filter((l) => l.productId === p.id).map((l) => l.categoryId), offers.filter((o) => o.productId === p.id)),
      ),
      nextCursor: page.nextCursor,
    };
  }

  async getProduct(actor: UserPrincipal, id: string): Promise<ProductDto> {
    const product = await this.uow.repo.findProduct(actor.organizationId, id);
    if (!product) throw Errors.notFound(PRODUCT_NOT_FOUND);
    return this.productDto(this.uow.repo, product);
  }

  /** RN-104: com os custos e o histórico dele. */
  async deleteProduct(actor: UserPrincipal, id: string): Promise<void> {
    await this.uow.run(async (scope) => {
      const { projects } = (await this.removeProduct(scope, actor, id)) ?? notFound(PRODUCT_NOT_FOUND);
      if (projects > 0) throw inProjects('Este produto', projects);
    });
  }

  /** RN-166. */
  async deleteProducts(actor: UserPrincipal, ids: string[]): Promise<BulkDeleteResult> {
    return this.removeMany(ids, (scope, id) => this.removeProduct(scope, actor, id));
  }

  private async removeProduct({ repo, audit }: CatalogTxScope, actor: UserPrincipal, id: string): Promise<Removal | null> {
    const org = actor.organizationId;
    const { projects } = await repo.lockForDelete(org, { kind: 'product', id });
    const current = await repo.findProduct(org, id);
    if (!current) return null;
    if (projects === 0) {
      const categoryIds = (await repo.listProductCategories(org, [id])).map((l) => l.categoryId);
      const offersDeleted = await repo.deleteWithOffers(org, { kind: 'product', id });
      await audit(actor, { action: 'product.deleted', entityType: 'product', entityId: id, before: productView(current, categoryIds), after: { offersDeleted } });
    }
    return { name: current.name, projects, products: 0 };
  }

  async createProduct(actor: UserPrincipal, input: CreateProductInput): Promise<ProductDto> {
    const at = this.clock();
    const org = actor.organizationId;
    return this.uow.run(async ({ repo, audit }) => {
      const categoryIds = await this.checkCategories(repo, org, input.primaryCategoryId, input.categoryIds);
      const markup = { markupGroupId: input.markupGroupId ?? null, markupMillis: input.markupMillis ?? null };
      await this.checkMarkup(repo, org, markup);
      const row = await repo.insertProduct({
        organizationId: org,
        name: input.name,
        description: input.description ?? null,
        brand: input.brand ?? null,
        manufacturerCode: input.manufacturerCode ?? null,
        ean: input.ean ?? null,
        primaryCategoryId: input.primaryCategoryId,
        ...markup,
        active: input.active,
        at,
      });
      await repo.replaceProductCategories(org, row.id, categoryIds);
      await audit(actor, { action: 'product.created', entityType: 'product', entityId: row.id, after: productView(row, categoryIds) });
      return this.productDto(repo, row);
    });
  }

  async updateProduct(actor: UserPrincipal, id: string, { revision, categoryIds, ...fields }: UpdateProductInput): Promise<ProductDto> {
    const at = this.clock();
    const org = actor.organizationId;
    return this.uow.run(async ({ repo, audit }) => {
      const current = await repo.findProduct(org, id);
      if (!current) throw Errors.notFound(PRODUCT_NOT_FOUND);
      if (current.revision !== revision) throw Errors.revision();
      const currentIds = (await repo.listProductCategories(org, [id])).map((l) => l.categoryId);
      const patch = sent(fields);
      const next = { ...current, ...patch };
      const nextIds = await this.checkCategories(repo, org, next.primaryCategoryId, categoryIds ?? currentIds);
      await this.checkMarkup(repo, org, next);
      const changes = diff(productView(current, currentIds), productView(next, nextIds));
      if (isEmpty(changes.after)) return this.productDto(repo, current);
      const row = await repo.updateProduct(org, id, revision, patch, at);
      if (!row) throw Errors.revision();
      if ('categoryIds' in changes.after) await repo.replaceProductCategories(org, id, nextIds);
      await audit(actor, { action: 'product.updated', entityType: 'product', entityId: id, ...changes });
      return this.productDto(repo, row);
    });
  }

  // ───────────────────────────── ofertas (RF-105, RF-106) ─────────────────────────────

  async createOffer(actor: UserPrincipal, productId: string, input: CreateOfferInput): Promise<OfferDto> {
    const at = this.clock();
    const org = actor.organizationId;
    return this.uow.run(async (scope) => {
      const { repo, audit } = scope;
      if (!(await repo.findProduct(org, productId))) throw Errors.notFound(PRODUCT_NOT_FOUND);
      if (!(await repo.findSupplier(org, input.supplierId))) throw invalidField('supplierId', SUPPLIER_NOT_FOUND);
      const price = centsToDecimal(input.priceCents);
      const values = { supplierCode: input.supplierCode ?? null, priceDate: input.priceDate ?? null, active: input.active };
      const { id } = await repo.insertOffer({ organizationId: org, productId, supplierId: input.supplierId, ...values, price, at });
      await repo.insertPriceChange({ organizationId: org, offerId: id, oldPrice: null, newPrice: price, source: 'manual', changedBy: actor.userId, changedAt: at });
      await audit(actor, {
        action: 'offer.created',
        entityType: 'offer',
        entityId: id,
        after: { productId, supplierId: input.supplierId, ...offerView(values), priceCents: input.priceCents },
      });
      return this.offerDto(scope, org, id);
    });
  }

  /** RN-106: mudou o preço, o histórico e a auditoria próprios entram na mesma transação. */
  async updateOffer(actor: UserPrincipal, id: string, { revision, priceCents, ...fields }: UpdateOfferInput): Promise<OfferDto> {
    const at = this.clock();
    const org = actor.organizationId;
    return this.uow.run(async (scope) => {
      const { repo, audit } = scope;
      const current = await repo.findOffer(org, id);
      if (!current) throw Errors.notFound(OFFER_NOT_FOUND);
      if (current.revision !== revision) throw Errors.revision();
      const oldCents = decimalToCents(current.price);
      const priceChanged = priceCents !== undefined && priceCents !== oldCents;
      // RN-119: a data antiga não vale para o preço novo.
      const patch = { ...(priceChanged ? { priceDate: null } : {}), ...sent(fields) };
      const changes = diff(offerView(current), offerView({ ...current, ...patch }));
      if (isEmpty(changes.after) && !priceChanged) return toOfferDto(current);

      const newPrice = priceChanged ? centsToDecimal(priceCents) : current.price;
      const saved = await repo.updateOffer(org, id, revision, { ...patch, ...(priceChanged ? { price: newPrice, priceUpdatedAt: at } : {}) }, at);
      if (!saved) throw Errors.revision();
      if (priceChanged) {
        await repo.insertPriceChange({ organizationId: org, offerId: id, oldPrice: current.price, newPrice, source: 'manual', changedBy: actor.userId, changedAt: at });
        await audit(actor, { action: 'offer.price_changed', entityType: 'offer', entityId: id, before: { priceCents: oldCents }, after: { priceCents } });
      }
      if (!isEmpty(changes.after)) await audit(actor, { action: 'offer.updated', entityType: 'offer', entityId: id, ...changes });
      return this.offerDto(scope, org, id);
    });
  }

  async priceHistory(actor: UserPrincipal, offerId: string, query: PriceHistoryQuery): Promise<Page<PriceChangeDto>> {
    let before: { at: Date; id: string } | undefined;
    if (query.cursor) {
      const [at, id] = decodeCursor(query.cursor, 2) as [string, string];
      if (!dateTimeSchema.safeParse(at).success || !uuidSchema.safeParse(id).success) throw Errors.validation(INVALID_CURSOR);
      before = { at: new Date(at), id };
    }
    if (!(await this.uow.repo.findOffer(actor.organizationId, offerId))) throw Errors.notFound(OFFER_NOT_FOUND);
    const rows = await this.uow.repo.listPriceChanges(actor.organizationId, offerId, { take: query.limit + 1, before });
    // `changed_at` vem do relógio da aplicação, com milissegundos: o ISO-8601 do cursor não perde precisão.
    const page = toPage(rows, query.limit, (h) => [h.changedAt.toISOString(), h.id]);
    return { items: page.items.map(toPriceChangeDto), nextCursor: page.nextCursor };
  }

  // ───────────────────────────── apoio ─────────────────────────────

  /** RN-103 e RN-109: a principal está entre as categorias, e todas são da organização. Devolve sem repetição. */
  private async checkCategories(repo: CatalogRepository, organizationId: string, primaryCategoryId: string, categoryIds: string[]): Promise<string[]> {
    const ids = [...new Set(categoryIds)];
    if (!ids.includes(primaryCategoryId)) throw invalidField('primaryCategoryId', PRIMARY_CATEGORY);
    const known = new Set((await repo.listCategories(organizationId)).map((c) => c.id));
    if (!ids.every((id) => known.has(id))) throw invalidField('categoryIds', CATEGORY_NOT_FOUND);
    return ids;
  }

  /** RN-138 e RN-109. */
  private async checkMarkup(repo: CatalogRepository, organizationId: string, { markupGroupId, markupMillis }: Pick<ProductValues, 'markupGroupId' | 'markupMillis'>): Promise<void> {
    if (markupGroupId === null) return;
    if (markupMillis !== null) throw invalidField('markupMillis', 'Escolha um grupo de markup ou um valor próprio, não os dois.');
    if (!(await repo.listMarkupGroups(organizationId)).some((g) => g.id === markupGroupId)) throw invalidField('markupGroupId', MARKUP_GROUP_NOT_FOUND);
  }

  private async markupGroup(repo: CatalogRepository, organizationId: string, id: string): Promise<MarkupGroupRecord> {
    const group = (await repo.listMarkupGroups(organizationId)).find((g) => g.id === id);
    if (!group) throw Errors.notFound(MARKUP_GROUP_NOT_FOUND);
    return group;
  }

  private async productDto(repo: CatalogRepository, row: ProductRecord): Promise<ProductDto> {
    const links = await repo.listProductCategories(row.organizationId, [row.id]);
    return toProductDto(row, links.map((l) => l.categoryId), await repo.listOffers(row.organizationId, [row.id]));
  }

  private async offerDto({ repo }: CatalogTxScope, organizationId: string, id: string): Promise<OfferDto> {
    const row = await repo.findOffer(organizationId, id);
    if (!row) throw Errors.notFound(OFFER_NOT_FOUND);
    return toOfferDto(row);
  }
}
