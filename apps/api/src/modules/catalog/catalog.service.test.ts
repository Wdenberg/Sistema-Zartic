import { beforeEach, describe, expect, it } from 'vitest';
import { FakeCatalogUnitOfWork } from '../../../test/fakes/catalog-uow.js';
import { fakeClock, type FakeClock } from '../../../test/fakes/clock.js';
import type { AppError } from '../../shared/errors.js';
import type { UserPrincipal } from '../access/principal.js';
import {
  createCategoryBodySchema,
  createMarkupGroupBodySchema,
  createProductBodySchema,
  createSupplierBodySchema,
  MAX_CATEGORIES,
  MAX_MARKUP_GROUPS,
  updateOfferBodySchema,
  updateProductBodySchema,
  type CategoryDto,
} from './catalog.schemas.js';
import { CatalogService } from './catalog.service.js';

const ORG_A = '00000000-0000-4000-8000-00000000000a';
const ORG_B = '00000000-0000-4000-8000-00000000000b';
const GHOST = '00000000-0000-4000-8000-0000000000ff';
const USER = '00000000-0000-4000-8000-000000000001';
const principal = (organizationId: string): UserPrincipal => ({
  kind: 'user', userId: USER, organizationId, name: 'Pessoa', email: 'pessoa@empresa.invalid', role: 'member', scopes: new Set(['catalog:view', 'catalog:edit']), sessionId: 's1',
});
const editor = principal(ORG_A);
const other = principal(ORG_B);
const fieldOf = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => [(e as AppError).code, (e as AppError).details]);
const invalid = (field: string, message: string) => ['VALIDATION_ERROR', { fields: [{ field: `body.${field}`, message }] }];
const errorOf = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => (e as AppError).code);

describe('CatalogService', () => {
  let uow: FakeCatalogUnitOfWork;
  let clock: FakeClock;
  let service: CatalogService;
  let cftv: CategoryDto;
  let infra: CategoryDto;
  const actions = () => uow.audit.map((a) => a.entry.action);
  const category = (name: string, actor = editor) => service.createCategory(actor, createCategoryBodySchema.parse({ name }));
  const supplier = (name = 'Fornecedor Fictício', actor = editor) => service.createSupplier(actor, createSupplierBodySchema.parse({ name }));
  const product = (patch: Record<string, unknown> = {}) =>
    service.createProduct(editor, createProductBodySchema.parse({ name: 'Câmera fictícia', primaryCategoryId: cftv.id, categoryIds: [cftv.id], ...patch }));

  beforeEach(async () => {
    uow = new FakeCatalogUnitOfWork();
    clock = fakeClock();
    service = new CatalogService(uow, 'America/Recife', clock);
    cftv = await category('CFTV');
    infra = await category('INFRA');
    uow.audit.length = 0;
  });

  describe('markup (RF-112, RN-137, RN-138)', () => {
    const group = (name = 'Geral', markupMillis = 1600, actor = editor) => service.createMarkupGroup(actor, { name, markupMillis });

    it('cria, altera e apaga, com auditoria; sem mudança real, nada é gravado', async () => {
      const created = await group();
      expect(created).toMatchObject({ name: 'Geral', markupMillis: 1600, productsCount: 0, revision: 1 });
      expect((await service.updateMarkupGroup(editor, created.id, { revision: 1, name: 'Geral' })).revision).toBe(1);
      expect(await service.updateMarkupGroup(editor, created.id, { revision: 1, markupMillis: 1750 })).toMatchObject({ markupMillis: 1750, revision: 2 });
      expect(await errorOf(service.updateMarkupGroup(editor, created.id, { revision: 1, markupMillis: 2000 }))).toBe('REVISION_CONFLICT');
      await service.deleteMarkupGroup(editor, created.id);
      expect((await service.listMarkupGroups(editor)).items).toEqual([]);
      expect(uow.audit.map(({ entry }) => [entry.action, entry.before, entry.after])).toEqual([
        ['markup_group.created', undefined, { name: 'Geral', markupMillis: 1600 }],
        ['markup_group.updated', { markupMillis: 1600 }, { markupMillis: 1750 }],
        ['markup_group.deleted', { name: 'Geral', markupMillis: 1750 }, undefined],
      ]);
    });

    it('com produtos não é apagado; sem eles, é', async () => {
      const { id } = await group();
      const used = await product({ markupGroupId: id });
      expect(await errorOf(service.deleteMarkupGroup(editor, id))).toBe('UNPROCESSABLE');
      await service.updateProduct(editor, used.id, { revision: 1, markupGroupId: null, markupMillis: 1500 });
      await service.deleteMarkupGroup(editor, id);
    });

    it('o produto tem grupo ou valor próprio, nunca os dois, e o grupo é da organização', async () => {
      const { id } = await group();
      expect(await product()).toMatchObject({ markupGroupId: null, markupMillis: null });
      const both = invalid('markupMillis', 'Escolha um grupo de markup ou um valor próprio, não os dois.');
      expect(await fieldOf(product({ markupGroupId: id, markupMillis: 1500 }))).toEqual(both);
      const own = await product({ markupMillis: 1500 });
      expect(await fieldOf(service.updateProduct(editor, own.id, { revision: 1, markupGroupId: id }))).toEqual(both);
      const foreign = await group('Outro', 2000, other);
      for (const markupGroupId of [GHOST, foreign.id]) expect(await fieldOf(product({ markupGroupId }))).toEqual(invalid('markupGroupId', 'Grupo de markup não encontrado.'));
      expect(await errorOf(service.deleteMarkupGroup(editor, foreign.id))).toBe('NOT_FOUND');
    });

    it('limites: de 1 a 99,999, inteiro em milésimos, e 100 grupos', async () => {
      for (const markupMillis of [999, 100_000, 1.6, -1]) expect(createMarkupGroupBodySchema.safeParse({ name: 'X', markupMillis }).success, String(markupMillis)).toBe(false);
      for (let n = 0; n < MAX_MARKUP_GROUPS; n++) await group(`Grupo ${n}`);
      expect(await errorOf(group('Mais um'))).toBe('UNPROCESSABLE');
      expect(await group('Mais um', 1600, other)).toMatchObject({ name: 'Mais um' });
    });
  });

  describe('categorias (RF-102, RN-108)', () => {
    it('slug sai do nome e a ordem vai para o fim; nome sem letra → 400', async () => {
      expect([cftv.slug, cftv.sortOrder, infra.slug, infra.sortOrder]).toEqual(['cftv', 1, 'infra', 2]);
      expect(await category('Áudio e Vídeo')).toMatchObject({ slug: 'audio-e-video', sortOrder: 3, active: true, revision: 1 });
      expect(await errorOf(category('???'))).toBe('VALIDATION_ERROR');
    });

    it('acima do teto → 422; a outra organização não conta', async () => {
      for (let n = 2; n < MAX_CATEGORIES; n++) await category(`Categoria ${n}`);
      expect(await errorOf(category('Mais uma'))).toBe('UNPROCESSABLE');
      expect(await category('Primeira da B', other)).toMatchObject({ sortOrder: 1 });
    });

    it('altera, audita só o que mudou e não grava sem mudança real', async () => {
      const updated = await service.updateCategory(editor, cftv.id, { revision: 1, name: 'Câmeras', sortOrder: 1 });
      expect(updated).toMatchObject({ name: 'Câmeras', slug: 'cftv', revision: 2 });
      expect(uow.audit).toMatchObject([{ entry: { action: 'category.updated', before: { name: 'CFTV' }, after: { name: 'Câmeras' } } }]);
      expect(await service.updateCategory(editor, cftv.id, { revision: 2, name: 'Câmeras' })).toMatchObject({ revision: 2 });
      expect(uow.audit).toHaveLength(1);
      expect(await errorOf(service.updateCategory(editor, cftv.id, { revision: 1, name: 'Velho' }))).toBe('REVISION_CONFLICT');
      expect(await errorOf(service.updateCategory(other, cftv.id, { revision: 2, name: 'Invadida' }))).toBe('NOT_FOUND');
    });
  });

  describe('fornecedores (RF-101, RN-104)', () => {
    it('CNPJ é normalizado, inclusive o alfanumérico; formato errado é recusado', () => {
      const document = (value: unknown) => createSupplierBodySchema.safeParse({ name: 'X', document: value }).data?.document;
      expect(document('12.345.678/0001-95')).toBe('12345678000195');
      expect(document('12.abc.345/01de-35')).toBe('12ABC34501DE35');
      expect([document(''), document(null)]).toEqual([null, null]);
      for (const bad of ['123', '...', '12.345.678/0001-90', '12.abc.345/01de-36', '12.345.678/0001-9X', '1234567800019500']) expect(createSupplierBodySchema.safeParse({ name: 'X', document: bad }).success, bad).toBe(false);
    });

    it('desativa por PATCH e audita', async () => {
      const created = await supplier();
      expect(await service.updateSupplier(editor, created.id, { revision: 1, active: false })).toMatchObject({ active: false, revision: 2 });
      expect(uow.audit.at(-1)?.entry).toMatchObject({ action: 'supplier.updated', before: { active: true }, after: { active: false } });
      expect(await errorOf(service.updateSupplier(editor, created.id, { revision: 1, active: true }))).toBe('REVISION_CONFLICT');
      expect(await errorOf(service.updateSupplier(other, created.id, { revision: 2, active: true }))).toBe('NOT_FOUND');
    });
  });

  describe('produtos (RF-104, RN-103)', () => {
    it('a categoria principal precisa estar entre as categorias (400), na criação e na alteração', async () => {
      expect(await errorOf(product({ categoryIds: [infra.id] }))).toBe('VALIDATION_ERROR');
      const created = await product({ categoryIds: [cftv.id, infra.id, cftv.id] });
      expect(created.categoryIds).toEqual([cftv.id, infra.id]);
      // Vale a combinação do enviado com o gravado.
      expect(await errorOf(service.updateProduct(editor, created.id, { revision: 1, categoryIds: [infra.id] }))).toBe('VALIDATION_ERROR');
      expect(await service.updateProduct(editor, created.id, { revision: 1, primaryCategoryId: infra.id, categoryIds: [infra.id] })).toMatchObject({
        primaryCategoryId: infra.id, categoryIds: [infra.id], revision: 2,
      });
      expect(await errorOf(service.updateProduct(editor, created.id, { revision: 2, primaryCategoryId: cftv.id }))).toBe('VALIDATION_ERROR');
    });

    it('categoria inexistente ou de outra organização → 400 com o campo, sem gravar (RN-109)', async () => {
      const foreign = await category('Da B', other);
      uow.audit.length = 0;
      const expected = invalid('categoryIds', 'Categoria não encontrada.');
      for (const id of [foreign.id, GHOST]) {
        expect(await fieldOf(product({ categoryIds: [cftv.id, id] }))).toEqual(expected);
        expect(await fieldOf(product({ primaryCategoryId: id, categoryIds: [id] }))).toEqual(expected);
      }
      expect([uow.products, uow.audit]).toEqual([[], []]);
      const created = await product();
      expect(await fieldOf(service.updateProduct(editor, created.id, { revision: 1, categoryIds: [cftv.id, foreign.id] }))).toEqual(expected);
      expect(uow.products[0]).toMatchObject({ revision: 1 });
    });

    it('sem mudança real (mesmas categorias em outra ordem) nada é gravado; texto vazio limpa o campo', async () => {
      const created = await product({ brand: 'Marca', categoryIds: [cftv.id, infra.id] });
      uow.audit.length = 0;
      expect(await service.updateProduct(editor, created.id, { revision: 1, name: created.name, categoryIds: [infra.id, cftv.id] })).toMatchObject({ revision: 1 });
      expect(uow.audit).toEqual([]);
      const cleared = await service.updateProduct(editor, created.id, updateProductBodySchema.parse({ revision: 1, brand: ' ' }));
      expect(cleared).toMatchObject({ brand: null, revision: 2 });
      expect(uow.audit).toMatchObject([{ entry: { action: 'product.updated', before: { brand: 'Marca' }, after: { brand: null } } }]);
    });

    it('EAN: 8, 12, 13 ou 14 dígitos; PATCH exige revision e ao menos um campo', () => {
      const ean = (value: string) => updateProductBodySchema.safeParse({ revision: 1, ean: value }).success;
      expect(['12345678', '123456789012', '7891234567895', '17891234567892', ''].map(ean)).toEqual([true, true, true, true, true]);
      expect(['1234567', '123456789', '789123456789X'].map(ean)).toEqual([false, false, false]);
      expect(updateProductBodySchema.safeParse({ revision: 1 }).success).toBe(false);
      expect(updateProductBodySchema.safeParse({ name: 'X' }).success).toBe(false);
    });
  });

  describe('ofertas e histórico (RN-101, RN-105, RN-106)', () => {
    async function offer(priceCents = 1999) {
      const [p, s] = [await product(), await supplier()];
      const created = await service.createOffer(editor, p.id, { supplierId: s.id, supplierCode: 'F-1', priceCents, active: true });
      uow.audit.length = 0;
      return created;
    }

    it('cadastro grava o preço em decimal e a primeira linha do histórico', async () => {
      const created = await offer();
      expect(created).toMatchObject({ priceCents: 1999, supplierName: 'Fornecedor Fictício', revision: 1 });
      expect(uow.offers[0]?.price).toBe('19.99');
      expect(uow.priceChanges).toMatchObject([{ offerId: created.id, oldPrice: null, newPrice: '19.99', source: 'manual', changedBy: USER }]);
    });

    it('mudar o preço grava histórico, data do preço e auditoria própria', async () => {
      const created = await offer();
      clock.advance(1000);
      const updated = await service.updateOffer(editor, created.id, { revision: 1, priceCents: 2050 });
      expect(updated).toMatchObject({ priceCents: 2050, revision: 2, priceUpdatedAt: clock().toISOString() });
      expect(uow.priceChanges.at(-1)).toMatchObject({ oldPrice: '19.99', newPrice: '20.50' });
      expect(uow.audit).toMatchObject([{ entry: { action: 'offer.price_changed', before: { priceCents: 1999 }, after: { priceCents: 2050 } } }]);
      expect((await service.priceHistory(editor, created.id, { limit: 50 })).items.map((h) => [h.oldPriceCents, h.newPriceCents])).toEqual([[1999, 2050], [null, 1999]]);
    });

    it('mudar só o código não mexe no histórico; preço e código juntos gravam os dois eventos; preço igual não grava nada', async () => {
      const created = await offer();
      clock.advance(1000);
      const renamed = await service.updateOffer(editor, created.id, { revision: 1, supplierCode: 'F-2', priceCents: 1999 });
      expect(renamed.priceUpdatedAt).toBe(created.priceUpdatedAt);
      expect(uow.priceChanges).toHaveLength(1);
      expect(actions()).toEqual(['offer.updated']);
      await service.updateOffer(editor, created.id, { revision: 2, active: false, priceCents: 0 });
      expect(actions()).toEqual(['offer.updated', 'offer.price_changed', 'offer.updated']);
      expect(await service.updateOffer(editor, created.id, { revision: 3, priceCents: 0 })).toMatchObject({ revision: 3 });
      expect(uow.priceChanges).toHaveLength(2);
    });

    it('revisão antiga → 409; fornecedor inexistente ou de outra organização → 400 (RN-109); produto ou oferta de outra organização → 404', async () => {
      const created = await offer();
      expect(await errorOf(service.updateOffer(editor, created.id, { revision: 9, priceCents: 1 }))).toBe('REVISION_CONFLICT');
      expect(await errorOf(service.updateOffer(other, created.id, { revision: 1, priceCents: 1 }))).toBe('NOT_FOUND');
      expect(await errorOf(service.priceHistory(other, created.id, { limit: 50 }))).toBe('NOT_FOUND');
      const foreign = await supplier('Da B', other);
      const input = { supplierId: foreign.id, supplierCode: 'X', priceCents: 1, active: true };
      for (const supplierId of [foreign.id, GHOST]) {
        expect(await fieldOf(service.createOffer(editor, created.productId, { ...input, supplierId }))).toEqual(invalid('supplierId', 'Fornecedor não encontrado.'));
      }
      expect([uow.offers.length, uow.priceChanges.length]).toEqual([1, 1]);
      expect(await errorOf(service.createOffer(other, created.productId, input))).toBe('NOT_FOUND');
    });

    it('preço fora de centavos inteiros é recusado na entrada', () => {
      for (const priceCents of [19.99, -1, '1999', null]) expect(updateOfferBodySchema.safeParse({ revision: 1, priceCents }).success, String(priceCents)).toBe(false);
    });
  });
});
