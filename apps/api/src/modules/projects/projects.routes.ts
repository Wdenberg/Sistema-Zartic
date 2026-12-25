import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { can, requireUser } from '../access/guard.plugin.js';
import {
  createProjectBodySchema,
  idParamsSchema,
  listProjectsQuerySchema,
  productSearchQuerySchema,
  productSearchSchema,
  projectListSchema,
  projectSchema,
  refreshResultSchema,
  reopenBodySchema,
  revisionBodySchema,
  updateProjectBodySchema,
} from './projects.schemas.js';
import type { ProjectsService } from './projects.service.js';

export interface ProjectsRoutesOptions {
  projects: ProjectsService;
}

const tags = ['Projetos'];
const REVISION = 'Exige a `revision` atual (409 `REVISION_CONFLICT` se divergir).';
const notFound = { 404: errorResponseSchema, ...stdErrors };
const changeErrors = { 409: errorResponseSchema, 422: errorResponseSchema, ...notFound };

/** `/api/projects` — docs/spec/catalogo-projetos.md, RF-120 a RF-127. */
export const projectsRoutes: FastifyPluginAsyncZod<ProjectsRoutesOptions> = async (app, { projects }) => {
  const view = { access: can('projects:view') };
  const edit = { access: can('projects:edit') };

  app.get(
    '/',
    {
      config: view,
      schema: {
        tags,
        summary: 'Listar projetos',
        description: 'Do atualizado por último para o mais antigo. `q` busca parte do nome, do cliente ou do número. Os arquivados só vêm com `archived=true`. Valores em centavos. Paginação por cursor.',
        querystring: listProjectsQuerySchema,
        response: { 200: projectListSchema, ...stdErrors },
      },
    },
    async (request) => projects.list(requireUser(request), request.query),
  );

  app.post(
    '/',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Criar projeto',
        description: 'Nasce em rascunho e sem itens, com o próximo número do ano (`2026-001`). O número nunca é reutilizado.',
        body: createProjectBodySchema,
        response: { 201: projectSchema, ...stdErrors },
      },
    },
    async (request, reply) => reply.code(201).send(await projects.create(requireUser(request), request.body)),
  );

  app.get(
    '/product-search',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Buscar produtos para o projeto',
        description:
          'Só produtos ativos com oferta ativa de fornecedor ativo, na ordem da categoria principal e do nome: os da mesma categoria vêm juntos. ' +
          '`cheapestOfferId` é a oferta sugerida. Não exige acesso ao catálogo. `productIds` (até 100, separados por vírgula) traz só esses produtos. Paginação por cursor.',
        querystring: productSearchQuerySchema,
        response: { 200: productSearchSchema, ...stdErrors },
      },
    },
    async (request) => projects.searchProducts(requireUser(request), request.query),
  );

  app.get(
    '/:id',
    {
      config: view,
      schema: { tags, summary: 'Consultar projeto', description: 'Dados, itens agrupados pela categoria principal, subtotais Gold e Premium os dados das fotos, na ordem, e as 20 últimas exportações.', params: idParamsSchema, response: { 200: projectSchema, ...notFound } },
    },
    async (request) => projects.get(requireUser(request), request.params.id),
  );

  app.put(
    '/:id',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Salvar projeto e itens',
        description:
          `${REVISION} Só em rascunho (422). Substitui os dados e a lista de itens, na ordem enviada; campo opcional ausente fica vazio. ` +
          'O item que continua mantém os dados e o preço de catálogo da inclusão. Item novo, ou com outro fornecedor, copia a oferta escolhida ou a ativa mais barata. ' +
          'Os totais são calculados pelo servidor.',
        params: idParamsSchema,
        body: updateProjectBodySchema,
        response: { 200: projectSchema, ...changeErrors },
      },
    },
    async (request) => projects.update(requireUser(request), request.params.id, request.body),
  );

  app.post(
    '/:id/refresh-prices',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Atualizar preços pelo catálogo',
        description: `${REVISION} Só em rascunho (422). Preço editado é mantido. Item sem oferta ativa não muda e volta em \`unavailable\`.`,
        params: idParamsSchema,
        body: revisionBodySchema,
        response: { 200: refreshResultSchema, ...changeErrors },
      },
    },
    async (request) => projects.refreshPrices(requireUser(request), request.params.id, request.body.revision),
  );

  app.post(
    '/:id/finalize',
    {
      config: edit,
      schema: { tags, summary: 'Finalizar projeto', description: `${REVISION} Dados e itens ficam somente leitura.`, params: idParamsSchema, body: revisionBodySchema, response: { 200: projectSchema, ...changeErrors } },
    },
    async (request) => projects.finalize(requireUser(request), request.params.id, request.body.revision),
  );

  app.post(
    '/:id/reopen',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Reabrir projeto finalizado',
        description: `${REVISION} Exige justificativa, que vai para a auditoria. Projeto arquivado volta para a lista.`,
        params: idParamsSchema,
        body: reopenBodySchema,
        response: { 200: projectSchema, ...changeErrors },
      },
    },
    async (request) => projects.reopen(requireUser(request), request.params.id, request.body.revision, request.body.reason),
  );

  app.post(
    '/:id/archive',
    {
      config: edit,
      schema: { tags, summary: 'Arquivar projeto finalizado', description: `${REVISION} Sai da lista padrão. Para trazer de volta, reabra.`, params: idParamsSchema, body: revisionBodySchema, response: { 200: projectSchema, ...changeErrors } },
    },
    async (request) => projects.archive(requireUser(request), request.params.id, request.body.revision),
  );

  app.delete(
    '/:id',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Apagar rascunho',
        description: 'Definitivo, com os itens, as fotos e o histórico de exportações. Projeto finalizado → 422. Sem corpo: envie sem `Content-Type`.',
        params: idParamsSchema,
        response: { 204: z.null().describe('Projeto apagado.'), 422: errorResponseSchema, ...notFound },
      },
    },
    async (request, reply) => {
      await projects.delete(requireUser(request), request.params.id);
      return reply.code(204).send(null);
    },
  );
};
