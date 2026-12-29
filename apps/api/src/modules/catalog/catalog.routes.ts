import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { can, requireUser } from '../access/guard.plugin.js';
import {
  bulkDeleteBodySchema,
  bulkDeleteResultSchema,
  categoryListSchema,
  categorySchema,
  createCategoryBodySchema,
  createMarkupGroupBodySchema,
  createOfferBodySchema,
  createProductBodySchema,
  createSupplierBodySchema,
  idParamsSchema,
  listProductsQuerySchema,
  listSuppliersQuerySchema,
  markupGroupListSchema,
  markupGroupSchema,
  offerSchema,
  priceHistoryQuerySchema,
  priceHistorySchema,
  productListSchema,
  productSchema,
  supplierListSchema,
  supplierSchema,
  updateCategoryBodySchema,
  updateMarkupGroupBodySchema,
  updateOfferBodySchema,
  updateProductBodySchema,
  updateSupplierBodySchema,
} from './catalog.schemas.js';
import type { CatalogService } from './catalog.service.js';

export interface CatalogRoutesOptions {
  catalog: CatalogService;
}

const tags = ['Catálogo'];
const PATCH_RULE = 'Exige a `revision` atual (409 `REVISION_CONFLICT` se divergir). Só os campos enviados mudam; `active: false` desativa (nada é apagado).';
const CENTS = 'Preço em centavos inteiros (`1999` = R$ 19,99).';
const MARKUP = 'Markup em milésimos (`1600` = 1,6), de 1000 a 99999.';
const BULK = 'Até 100 ids por vez, numa transação só. A resposta diz quantos saíram e quais ficaram; id que não existe mais é ignorado.';
const errors404and409 = { 404: errorResponseSchema, 409: errorResponseSchema, ...stdErrors };

/** `/api/catalog` — docs/spec/catalogo-projetos.md, RF-101 a RF-106. */
export const catalogRoutes: FastifyPluginAsyncZod<CatalogRoutesOptions> = async (app, { catalog }) => {
  const view = { access: can('catalog:view') };
  const edit = { access: can('catalog:edit') };

  app.get(
    '/suppliers',
    {
      config: view,
      schema: {
        tags,
        summary: 'Listar fornecedores',
        description: 'Por nome. `q` busca parte do nome, sem diferenciar maiúsculas nem acentos, ou do CNPJ. Paginação por cursor.',
        querystring: listSuppliersQuerySchema,
        response: { 200: supplierListSchema, ...stdErrors },
      },
    },
    async (request) => catalog.listSuppliers(requireUser(request), request.query),
  );

  app.post(
    '/suppliers',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Cadastrar fornecedor',
        description: 'CNPJ opcional, com ou sem pontuação, com os dígitos verificadores conferidos (400). CNPJ já cadastrado → 409.',
        body: createSupplierBodySchema,
        response: { 201: supplierSchema, 409: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => reply.code(201).send(await catalog.createSupplier(requireUser(request), request.body)),
  );

  app.patch(
    '/suppliers/:id',
    {
      config: edit,
      schema: { tags, summary: 'Alterar ou desativar fornecedor', description: PATCH_RULE, params: idParamsSchema, body: updateSupplierBodySchema, response: { 200: supplierSchema, ...errors404and409 } },
    },
    async (request) => catalog.updateSupplier(requireUser(request), request.params.id, request.body),
  );

  app.get(
    '/categories',
    {
      config: view,
      schema: { tags, summary: 'Listar categorias', description: 'Todas (até 100), ativas ou não, na ordem de `sortOrder`.', response: { 200: categoryListSchema, ...stdErrors } },
    },
    async (request) => catalog.listCategories(requireUser(request)),
  );

  app.post(
    '/categories',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Criar categoria',
        description: 'Sem `slug`, ele sai do nome; sem `sortOrder`, a categoria vai para o fim. Slug repetido → 409. Até 100 categorias por organização (acima, 422).',
        body: createCategoryBodySchema,
        response: { 201: categorySchema, 409: errorResponseSchema, 422: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => reply.code(201).send(await catalog.createCategory(requireUser(request), request.body)),
  );

  app.patch(
    '/categories/:id',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Alterar, reordenar ou desativar categoria',
        description: `${PATCH_RULE} Reordene por \`sortOrder\`.`,
        params: idParamsSchema,
        body: updateCategoryBodySchema,
        response: { 200: categorySchema, ...errors404and409 },
      },
    },
    async (request) => catalog.updateCategory(requireUser(request), request.params.id, request.body),
  );

  app.get(
    '/markup-groups',
    {
      config: view,
      schema: { tags, summary: 'Listar grupos de markup', description: `Todos (até 100), por nome. ${MARKUP}`, response: { 200: markupGroupListSchema, ...stdErrors } },
    },
    async (request) => catalog.listMarkupGroups(requireUser(request)),
  );

  app.post(
    '/markup-groups',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Criar grupo de markup',
        description: `${MARKUP} Nome repetido → 409. Até 100 por organização (acima, 422).`,
        body: createMarkupGroupBodySchema,
        response: { 201: markupGroupSchema, 409: errorResponseSchema, 422: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => reply.code(201).send(await catalog.createMarkupGroup(requireUser(request), request.body)),
  );

  app.patch(
    '/markup-groups/:id',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Alterar grupo de markup',
        description: `Exige a \`revision\` atual (409 \`REVISION_CONFLICT\` se divergir). ${MARKUP} O valor novo vale para os próximos itens; os projetos existentes não mudam.`,
        params: idParamsSchema,
        body: updateMarkupGroupBodySchema,
        response: { 200: markupGroupSchema, ...errors404and409 },
      },
    },
    async (request) => catalog.updateMarkupGroup(requireUser(request), request.params.id, request.body),
  );

  app.delete(
    '/suppliers/:id',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Excluir fornecedor',
        description: 'Com os custos e o histórico de preços dele; os produtos ficam. Recusado (422) se estiver em algum projeto: nesse caso, desative.',
        params: idParamsSchema,
        response: { 204: z.null(), 404: errorResponseSchema, 422: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => {
      await catalog.deleteSupplier(requireUser(request), request.params.id);
      return reply.code(204).send(null);
    },
  );

  app.delete(
    '/products/:id',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Excluir produto',
        description: 'Com os custos e o histórico de preços dele. Recusado (422) se estiver em algum projeto: nesse caso, desative.',
        params: idParamsSchema,
        response: { 204: z.null(), 404: errorResponseSchema, 422: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => {
      await catalog.deleteProduct(requireUser(request), request.params.id);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/suppliers/delete',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Excluir vários fornecedores',
        description: `Com os custos e o histórico de preços deles; os produtos ficam. Quem está em algum projeto não sai. ${BULK}`,
        body: bulkDeleteBodySchema,
        response: { 200: bulkDeleteResultSchema, ...stdErrors },
      },
    },
    async (request) => catalog.deleteSuppliers(requireUser(request), request.body.ids),
  );

  app.post(
    '/categories/delete',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Excluir várias categorias',
        description: `Categoria com produto (mesmo como secundária) ou em algum projeto não sai. ${BULK}`,
        body: bulkDeleteBodySchema,
        response: { 200: bulkDeleteResultSchema, ...stdErrors },
      },
    },
    async (request) => catalog.deleteCategories(requireUser(request), request.body.ids),
  );

  app.post(
    '/products/delete',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Excluir vários produtos',
        description: `Com os custos e o histórico de preços deles. Quem está em algum projeto não sai. ${BULK}`,
        body: bulkDeleteBodySchema,
        response: { 200: bulkDeleteResultSchema, ...stdErrors },
      },
    },
    async (request) => catalog.deleteProducts(requireUser(request), request.body.ids),
  );

  app.delete(
    '/markup-groups/:id',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Apagar grupo de markup',
        description: 'Só sem produtos (422 caso contrário). Os projetos guardam o markup de cada item e não mudam.',
        params: idParamsSchema,
        response: { 204: z.null(), 404: errorResponseSchema, 422: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => {
      await catalog.deleteMarkupGroup(requireUser(request), request.params.id);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/products',
    {
      config: view,
      schema: {
        tags,
        summary: 'Listar produtos com as ofertas',
        description:
          'Por nome. `q` busca parte do nome, da marca, do código do fabricante, do EAN ou do código em um fornecedor. `categoryId` vale para qualquer categoria do produto e ' +
          '`supplierId` para qualquer oferta. Paginação por cursor.',
        querystring: listProductsQuerySchema,
        response: { 200: productListSchema, ...stdErrors },
      },
    },
    async (request) => catalog.listProducts(requireUser(request), request.query),
  );

  app.post(
    '/products',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Cadastrar produto',
        description: '`primaryCategoryId` precisa estar em `categoryIds`, e todas precisam existir (400). EAN repetido, ou marca e código do fabricante repetidos → 409. As ofertas são cadastradas à parte.',
        body: createProductBodySchema,
        response: { 201: productSchema, 409: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => reply.code(201).send(await catalog.createProduct(requireUser(request), request.body)),
  );

  app.get(
    '/products/:id',
    {
      config: view,
      schema: { tags, summary: 'Consultar produto com as ofertas', params: idParamsSchema, response: { 200: productSchema, 404: errorResponseSchema, ...stdErrors } },
    },
    async (request) => catalog.getProduct(requireUser(request), request.params.id),
  );

  app.patch(
    '/products/:id',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Alterar ou desativar produto',
        description: `${PATCH_RULE} \`categoryIds\` substitui a lista, e a categoria principal precisa continuar nela (400). Categoria inexistente → 400.`,
        params: idParamsSchema,
        body: updateProductBodySchema,
        response: { 200: productSchema, ...errors404and409 },
      },
    },
    async (request) => catalog.updateProduct(requireUser(request), request.params.id, request.body),
  );

  app.post(
    '/products/:id/offers',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Cadastrar oferta de um fornecedor',
        description: `${CENTS} Fornecedor inexistente → 400. Código repetido no fornecedor, ou segunda oferta do mesmo fornecedor no produto → 409.`,
        params: idParamsSchema,
        body: createOfferBodySchema,
        response: { 201: offerSchema, ...errors404and409 },
      },
    },
    async (request, reply) => reply.code(201).send(await catalog.createOffer(requireUser(request), request.params.id, request.body)),
  );

  app.patch(
    '/offers/:id',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Alterar preço, código ou situação da oferta',
        description: `${PATCH_RULE} ${CENTS} Mudança de preço entra no histórico.`,
        params: idParamsSchema,
        body: updateOfferBodySchema,
        response: { 200: offerSchema, ...errors404and409 },
      },
    },
    async (request) => catalog.updateOffer(requireUser(request), request.params.id, request.body),
  );

  app.get(
    '/offers/:id/price-history',
    {
      config: view,
      schema: {
        tags,
        summary: 'Histórico de preços da oferta',
        description: `Do mais recente para o mais antigo. ${CENTS} Paginação por cursor.`,
        params: idParamsSchema,
        querystring: priceHistoryQuerySchema,
        response: { 200: priceHistorySchema, 404: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => catalog.priceHistory(requireUser(request), request.params.id, request.query),
  );
};
