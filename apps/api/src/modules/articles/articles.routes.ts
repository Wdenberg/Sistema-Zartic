import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { can, requireUser } from '../access/guard.plugin.js';
import { articleListSchema, articleParamsSchema, articleSchema, createArticleBodySchema, listArticlesQuerySchema, updateArticleBodySchema } from './articles.schemas.js';
import type { ArticlesService } from './articles.service.js';

export interface ArticlesRoutesOptions {
  articles: ArticlesService;
}

const tags = ['Artigos'];

/** `/api/articles` — docs/spec/artigos-visao-geral.md, RF-70 e RF-72 a RF-74. */
export const articlesRoutes: FastifyPluginAsyncZod<ArticlesRoutesOptions> = async (app, { articles }) => {
  app.get(
    '',
    {
      config: { access: can('articles:view') },
      schema: {
        tags,
        summary: 'Listar os Artigos 360',
        description: 'Artigos da organização, na ordem de criação (até 200). Sem `status`, só os ativos; os desativados só aparecem para quem tem `articles:edit`.',
        querystring: listArticlesQuerySchema,
        response: { 200: articleListSchema, ...stdErrors },
      },
    },
    async (request) => articles.list(requireUser(request), request.query),
  );

  app.get(
    '/:id',
    {
      config: { access: can('articles:view') },
      schema: {
        tags,
        summary: 'Ler um artigo',
        description: 'Artigo desativado → 404 para quem não tem `articles:edit`.',
        params: articleParamsSchema,
        response: { 200: articleSchema, 404: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => articles.get(requireUser(request), request.params.id),
  );

  app.post(
    '',
    {
      config: { access: can('articles:edit') },
      schema: {
        tags,
        summary: 'Criar artigo',
        description: 'O `id` (endereço `/articles/<id>`) sai do título e não muda depois. `active: false` cria o artigo desativado. Até 200 artigos por organização (acima, 422).',
        body: createArticleBodySchema,
        response: { 201: articleSchema, 409: errorResponseSchema, 422: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => reply.code(201).send(await articles.create(requireUser(request), request.body)),
  );

  app.patch(
    '/:id',
    {
      config: { access: can('articles:edit') },
      schema: {
        tags,
        summary: 'Alterar, ativar ou desativar artigo',
        description:
          'Exige a `revision` atual (409 `REVISION_CONFLICT` se divergir). Só os campos enviados mudam; `sections` substitui a lista inteira. ' +
          '`active: false` desativa e `active: true` reativa.',
        params: articleParamsSchema,
        body: updateArticleBodySchema,
        response: { 200: articleSchema, 404: errorResponseSchema, 409: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => articles.update(requireUser(request), request.params.id, request.body),
  );

  app.delete(
    '/:id',
    {
      config: { access: can('articles:edit') },
      schema: {
        tags,
        summary: 'Excluir artigo',
        description: 'Exclusão definitiva, sem volta. Para tirar do ar sem perder o texto, desative. Sem corpo: envie sem `Content-Type`.',
        params: articleParamsSchema,
        response: { 204: z.null().describe('Artigo excluído.'), 404: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => {
      await articles.delete(requireUser(request), request.params.id);
      return reply.code(204).send(null);
    },
  );
};
