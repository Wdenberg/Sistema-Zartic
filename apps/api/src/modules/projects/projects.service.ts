import { z } from 'zod';
import { Errors } from '../../shared/errors.js';
import { decodeCursor, toPage, type Page } from '../../shared/pagination.js';
import { zonedWallTime } from '../../shared/time-zone.js';
import type { UserPrincipal } from '../access/principal.js';
import { diff } from '../audit/audit.service.js';
import type { ObjectStorage } from '../../infra/storage/object-storage.js';
import { exportDto } from './project-exports.js';
import { deletePhotoObjects, photoDto, type LoggerLike } from './project-photos.js';
import type { ItemRecord, PhotoRecord, ProjectRecord, ProjectsRepository, ProjectsTxScope, ProjectsUnitOfWork, ProjectValues, Subtotals } from './projects.repository.js';
import { fitsTotals, formatProjectNumber, groupByCategory, isOverridden, keepsSnapshot, planItems, refreshPrices, subtotals, type FieldError, type ItemValues } from './projects.rules.js';
import {
  RECENT_EXPORTS,
  type CreateProjectInput,
  type ListProjectsQuery,
  type ProductSearchDto,
  type ProductSearchQuery,
  type ProjectDto,
  type ProjectExportDto,
  type ProjectItemDto,
  type ProjectSummaryDto,
  type RefreshResultDto,
  type UpdateProjectInput,
} from './projects.schemas.js';

const PROJECT_NOT_FOUND = 'Projeto não encontrado.';
const FINALIZED = 'O projeto está finalizado. Reabra-o para alterar.';
const TOTAL_TOO_LARGE = 'O total do projeto passa do limite de R$ 999.999.999.999,99. Confira as quantidades e os preços.';
const NO_SUBTOTALS: Subtotals = { subtotalGoldCents: 0, subtotalPremiumCents: 0 };

const uuidSchema = z.uuid();
const dateTimeSchema = z.iso.datetime();
const invalidCursor = () => Errors.validation('Cursor de paginação inválido. Recomece a listagem.');
const invalidFields = (fields: FieldError[]) => Errors.validation(fields[0]?.message, { fields });

const numberOf = (p: ProjectRecord) => formatProjectNumber(p.numberYear, p.numberSeq);

const summaryDto = (p: ProjectRecord, totals: Subtotals) => ({
  id: p.id,
  number: numberOf(p),
  name: p.name,
  status: p.status,
  archivedAt: p.archivedAt?.toISOString() ?? null,
  ...totals,
  revision: p.revision,
  createdAt: p.createdAt.toISOString(),
  updatedAt: p.updatedAt.toISOString(),
});

const itemDto = (i: ItemRecord): ProjectItemDto => ({
  id: i.id,
  productId: i.productId,
  productName: i.productName,
  productCode: i.productCode,
  brand: i.brand,
  supplierOfferId: i.supplierOfferId,
  supplierId: i.supplierId,
  supplierName: i.supplierName,
  supplierCode: i.supplierCode,
  quantity: i.quantity,
  unitCostCents: i.unitCostCents,
  markupMillis: i.markupMillis,
  markupGroupName: i.markupGroupName,
  catalogUnitPriceCents: i.catalogUnitPriceCents,
  unitPriceCents: i.unitPriceCents,
  priceOverridden: isOverridden(i),
  includedGold: i.includedGold,
  includedPremium: i.includedPremium,
  totalGoldCents: i.totalGoldCents,
  totalPremiumCents: i.totalPremiumCents,
  sortOrder: i.sortOrder,
});

const projectDto = (p: ProjectRecord, items: ItemRecord[], photos: PhotoRecord[], exports: ProjectExportDto[]): ProjectDto => ({
  ...summaryDto(p, {
    subtotalGoldCents: items.reduce((sum, i) => sum + i.totalGoldCents, 0),
    subtotalPremiumCents: items.reduce((sum, i) => sum + i.totalPremiumCents, 0),
  }),
  customer: {
    customerId: p.customerId,
    name: p.customerName,
    address: p.customerAddress,
    contact: p.customerContact,
    attention: p.customerAttention,
    email: p.customerEmail,
    apartmentsCount: p.apartmentsCount,
  },
  notes: p.notes,
  groups: groupByCategory(items).map((g) => ({ categoryId: g.categoryId, categoryName: g.categoryName, items: g.items.map(itemDto) })),
  photos: photos.map(photoDto),
  exports,
});

const toValues = ({ name, customer, notes }: CreateProjectInput): ProjectValues => ({
  name,
  customerId: customer.customerId,
  customerName: customer.name,
  customerAddress: customer.address,
  customerContact: customer.contact,
  customerAttention: customer.attention,
  customerEmail: customer.email,
  apartmentsCount: customer.apartmentsCount,
  notes,
});

/** Endereço, contatos, e-mail e observações não vão para a trilha (ADR-007): ela só diz que mudaram. */
const auditView = ({ name, customerId, customerName, apartmentsCount }: ProjectValues) => ({ name, customerId, customerName, apartmentsCount });
const contactView = ({ customerAddress, customerContact, customerAttention, customerEmail, notes }: ProjectValues) => ({
  customerAddress, customerContact, customerAttention, customerEmail, notes,
});

const itemView = (i: ItemValues) =>
  JSON.stringify([i.supplierOfferId, i.supplierId, i.quantity, i.unitCostCents, i.markupMillis, i.catalogUnitPriceCents, i.unitPriceCents, i.includedGold, i.includedPremium, i.sortOrder]);

/** Casos de uso dos projetos (docs/spec/catalogo-projetos.md, RF-120 a RF-127). */
export class ProjectsService {
  constructor(
    private readonly uow: ProjectsUnitOfWork,
    private readonly storage: ObjectStorage,
    private readonly log: LoggerLike,
    /** O ano do número é o do fuso da empresa, não o UTC (RN-120). */
    private readonly timeZone: string,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async list(actor: UserPrincipal, query: ListProjectsQuery): Promise<Page<ProjectSummaryDto>> {
    let before: { at: Date; id: string } | undefined;
    if (query.cursor) {
      const [at, id] = decodeCursor(query.cursor, 2) as [string, string];
      if (!dateTimeSchema.safeParse(at).success || !uuidSchema.safeParse(id).success) throw invalidCursor();
      before = { at: new Date(at), id };
    }
    const { repo } = this.uow;
    const rows = await repo.list(actor.organizationId, { q: query.q || undefined, status: query.status, archived: query.archived, take: query.limit + 1, before });
    const page = toPage(rows, query.limit, (p) => [p.updatedAt.toISOString(), p.id]);
    const totals = await repo.subtotals(actor.organizationId, page.items.map((p) => p.id));
    return { items: page.items.map((p) => ({ ...summaryDto(p, totals.get(p.id) ?? NO_SUBTOTALS), customerName: p.customerName })), nextCursor: page.nextCursor };
  }

  async get(actor: UserPrincipal, id: string): Promise<ProjectDto> {
    const project = await this.uow.repo.find(actor.organizationId, id);
    if (!project) throw Errors.notFound(PROJECT_NOT_FOUND);
    return this.dto(this.uow.repo, project);
  }

  async create(actor: UserPrincipal, input: CreateProjectInput): Promise<ProjectDto> {
    const at = this.clock();
    const org = actor.organizationId;
    const values = toValues(input);
    return this.uow.run(async ({ repo, audit }) => {
      await this.checkCustomer(repo, org, values.customerId);
      const numberYear = zonedWallTime(at.getTime(), this.timeZone).year;
      const numberSeq = await repo.nextNumber(org, numberYear);
      const project = await repo.insert({ ...values, organizationId: org, numberYear, numberSeq, createdBy: actor.userId, at });
      await audit(actor, { action: 'project.created', entityType: 'project', entityId: project.id, after: { number: numberOf(project), ...auditView(project) } });
      return projectDto(project, [], [], []);
    });
  }

  /** RF-122: dados e itens numa gravação só. */
  async update(actor: UserPrincipal, id: string, { revision, items: inputs, ...fields }: UpdateProjectInput): Promise<ProjectDto> {
    const at = this.clock();
    const org = actor.organizationId;
    const values = toValues(fields);
    return this.uow.run(async ({ repo, audit }) => {
      const project = await this.lockDraft(repo, org, id, revision);
      await this.checkCustomer(repo, org, values.customerId);

      const current = await repo.listItems(org, id);
      const currentByProduct = new Map<string, ItemValues>(current.map((i) => [i.productId, i]));
      const included = inputs.filter((input) => !keepsSnapshot(currentByProduct.get(input.productId), input)).map((input) => input.productId);
      const { items, errors } = planItems(current, inputs, await repo.listAvailableOffers(org, included));
      if (errors.length) throw invalidFields(errors);
      if (!fitsTotals(items)) throw invalidFields([{ field: 'body.items', message: TOTAL_TOO_LARGE }]);

      const added = items.filter((i) => !currentByProduct.has(i.productId));
      const changed = items.filter((i) => {
        const before = currentByProduct.get(i.productId);
        return before && itemView(before) !== itemView(i);
      });
      const kept = new Set(items.map((i) => i.productId));
      const removed = current.filter((i) => !kept.has(i.productId));
      const itemsChanged = added.length + changed.length + removed.length > 0;
      const changes = diff(auditView(project), auditView(values));
      const contacts = Object.keys(diff(contactView(project), contactView(values)).after);
      if (!itemsChanged && !contacts.length && !Object.keys(changes.after).length) return this.dto(repo, project);

      if (itemsChanged) await repo.replaceItems(org, id, items, at);
      const saved = await repo.update(org, id, values, at);
      const number = numberOf(project);
      await audit(actor, {
        action: 'project.updated',
        entityType: 'project',
        entityId: id,
        before: { ...changes.before, ...(itemsChanged ? subtotals(current) : {}) },
        after: {
          number,
          ...changes.after,
          ...(contacts.length ? { changedFields: contacts } : {}),
          ...(itemsChanged ? { ...subtotals(items), itemsAdded: added.length, itemsChanged: changed.length, itemsRemoved: removed.length } : {}),
        },
      });
      // RN-126: um evento por preço editado nesta gravação.
      for (const item of items) {
        const before = currentByProduct.get(item.productId);
        const same = before && before.unitPriceCents === item.unitPriceCents && before.catalogUnitPriceCents === item.catalogUnitPriceCents;
        if (!isOverridden(item) || same) continue;
        await audit(actor, {
          action: 'project.item_price_overridden',
          entityType: 'project',
          entityId: id,
          before: { unitPriceCents: before?.unitPriceCents ?? item.catalogUnitPriceCents },
          after: { number, productId: item.productId, productName: item.productName, catalogUnitPriceCents: item.catalogUnitPriceCents, unitPriceCents: item.unitPriceCents },
        });
      }
      return this.dto(repo, saved);
    });
  }

  /** RN-127. */
  async refreshPrices(actor: UserPrincipal, id: string, revision: number): Promise<RefreshResultDto> {
    const at = this.clock();
    const org = actor.organizationId;
    return this.uow.run(async ({ repo, audit }) => {
      const project = await this.lockDraft(repo, org, id, revision);
      const current = await repo.listItems(org, id);
      const { items, changed, unavailable } = refreshPrices(current, await repo.listAvailableOffers(org, current.map((i) => i.productId)));
      if (!changed.length) return { project: await this.dto(repo, project), changed, unavailable };
      if (!fitsTotals(items)) throw Errors.unprocessable(TOTAL_TOO_LARGE);
      await repo.replaceItems(org, id, items, at);
      const saved = await repo.update(org, id, {}, at);
      await audit(actor, {
        action: 'project.prices_refreshed',
        entityType: 'project',
        entityId: id,
        before: subtotals(current),
        after: { number: numberOf(project), ...subtotals(items), itemsChanged: changed.length, itemsUnavailable: unavailable.length },
      });
      return { project: await this.dto(repo, saved), changed, unavailable };
    });
  }

  /** RN-129. */
  async finalize(actor: UserPrincipal, id: string, revision: number): Promise<ProjectDto> {
    const at = this.clock();
    return this.uow.run(async (scope) => {
      await this.lockDraft(scope.repo, actor.organizationId, id, revision);
      return this.changeStatus(scope, actor, id, { status: 'finalized' }, { action: 'project.finalized', before: { status: 'draft' }, after: { status: 'finalized' } }, at);
    });
  }

  /** RN-129. Um projeto arquivado volta para a lista: rascunho nunca fica arquivado (RN-130). */
  async reopen(actor: UserPrincipal, id: string, revision: number, reason: string): Promise<ProjectDto> {
    const at = this.clock();
    return this.uow.run(async (scope) => {
      const project = await this.lock(scope.repo, actor.organizationId, id, revision);
      if (project.status !== 'finalized') throw Errors.unprocessable('O projeto já está em rascunho.');
      const change = { action: 'project.reopened' as const, before: { status: 'finalized' }, after: { status: 'draft', reason } };
      return this.changeStatus(scope, actor, id, { status: 'draft', archivedAt: null }, change, at);
    });
  }

  /** RN-130. */
  async archive(actor: UserPrincipal, id: string, revision: number): Promise<ProjectDto> {
    const at = this.clock();
    return this.uow.run(async (scope) => {
      const project = await this.lock(scope.repo, actor.organizationId, id, revision);
      if (project.status !== 'finalized') throw Errors.unprocessable('Só um projeto finalizado pode ser arquivado. Rascunho pode ser apagado.');
      if (project.archivedAt) throw Errors.unprocessable('O projeto já está arquivado.');
      return this.changeStatus(scope, actor, id, { archivedAt: at }, { action: 'project.archived', before: { archivedAt: null }, after: { archivedAt: at.toISOString() } }, at);
    });
  }

  /** RN-130: só rascunho. Itens e fotos saem pela FK; os arquivos das fotos, depois do commit. */
  async delete(actor: UserPrincipal, id: string): Promise<void> {
    const org = actor.organizationId;
    const photos = await this.uow.run(async ({ repo, audit }) => {
      // Travado: um envio de foto simultâneo espera e, sem o projeto, apaga os próprios arquivos.
      const project = await repo.find(org, id, { forUpdate: true });
      if (!project) throw Errors.notFound(PROJECT_NOT_FOUND);
      if (project.status !== 'draft') throw Errors.unprocessable('Só um rascunho pode ser apagado. Projeto finalizado pode ser arquivado.');
      const items = await repo.listItems(org, id);
      const attached = await repo.listPhotos(org, id);
      await repo.delete(org, id);
      await audit(actor, {
        action: 'project.deleted',
        entityType: 'project',
        entityId: id,
        before: { number: numberOf(project), ...auditView(project), ...subtotals(items), items: items.length, photos: attached.length },
      });
      return attached;
    });
    await deletePhotoObjects(this.storage, this.log, photos);
  }

  /** RF-123. */
  async searchProducts(actor: UserPrincipal, query: ProductSearchQuery): Promise<ProductSearchDto> {
    const org = actor.organizationId;
    let after: Parameters<ProjectsRepository['searchProducts']>[1]['after'];
    if (query.cursor) {
      const [sort, categoryName, categoryId, name, productId] = decodeCursor(query.cursor, 5) as [string, string, string, string, string];
      if (!/^\d{1,9}$/.test(sort) || !uuidSchema.safeParse(categoryId).success || !uuidSchema.safeParse(productId).success) throw invalidCursor();
      after = { categorySort: Number(sort), categoryName, categoryId, name, productId };
    }
    const { repo } = this.uow;
    const rows = await repo.searchProducts(org, { q: query.q || undefined, categoryId: query.categoryId, productIds: query.productIds, take: query.limit + 1, after });
    const page = toPage(rows, query.limit, (p) => [String(p.categorySort), p.categoryName, p.categoryId, p.name, p.productId]);
    const offers = await repo.listAvailableOffers(org, page.items.map((p) => p.productId));
    offers.sort((a, b) => a.priceCents - b.priceCents || a.supplierName.localeCompare(b.supplierName, 'pt-BR') || (a.offerId < b.offerId ? -1 : 1));
    const items = page.items.flatMap(({ categorySort: _sort, ...product }) => {
      const own = offers.filter((o) => o.productId === product.productId);
      // Uma oferta desativada entre as duas leituras pode deixar o produto sem nenhuma: ele sai da página.
      const [cheapestOffer] = own;
      if (!cheapestOffer) return [];
      return [
        {
          ...product,
          cheapestOfferId: cheapestOffer.offerId,
          markupMillis: cheapestOffer.markupMillis,
          markupGroupName: cheapestOffer.markupGroupName,
          offers: own.map(({ offerId, supplierId, supplierName, supplierCode, priceCents }) => ({ offerId, supplierId, supplierName, supplierCode, priceCents })),
        },
      ];
    });
    return { items, nextCursor: page.nextCursor };
  }

  // ───────────────────────────── apoio ─────────────────────────────

  private async lock(repo: ProjectsRepository, organizationId: string, id: string, revision: number): Promise<ProjectRecord> {
    const project = await repo.find(organizationId, id, { forUpdate: true });
    if (!project) throw Errors.notFound(PROJECT_NOT_FOUND);
    if (project.revision !== revision) throw Errors.revision();
    return project;
  }

  private async lockDraft(repo: ProjectsRepository, organizationId: string, id: string, revision: number): Promise<ProjectRecord> {
    const project = await this.lock(repo, organizationId, id, revision);
    if (project.status !== 'draft') throw Errors.unprocessable(FINALIZED);
    return project;
  }

  private async changeStatus(
    { repo, audit }: ProjectsTxScope,
    actor: UserPrincipal,
    id: string,
    patch: Parameters<ProjectsRepository['update']>[2],
    change: { action: 'project.finalized' | 'project.reopened' | 'project.archived'; before: Record<string, unknown>; after: Record<string, unknown> },
    at: Date,
  ): Promise<ProjectDto> {
    const saved = await repo.update(actor.organizationId, id, patch, at);
    await audit(actor, { action: change.action, entityType: 'project', entityId: id, before: change.before, after: { number: numberOf(saved), ...change.after } });
    return this.dto(repo, saved);
  }

  /** RN-109. */
  private async checkCustomer(repo: ProjectsRepository, organizationId: string, customerId: string | null): Promise<void> {
    if (customerId && !(await repo.customerExists(organizationId, customerId))) throw invalidFields([{ field: 'body.customer.customerId', message: 'Cliente não encontrado.' }]);
  }

  private async dto(repo: ProjectsRepository, project: ProjectRecord): Promise<ProjectDto> {
    const { organizationId, id } = project;
    const exports = await repo.listExports(organizationId, id, { take: RECENT_EXPORTS });
    return projectDto(project, await repo.listItems(organizationId, id), await repo.listPhotos(organizationId, id), exports.map(exportDto));
  }
}
