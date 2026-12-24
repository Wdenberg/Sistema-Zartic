import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { readUpload, registerUploads, sendDownload, uploadRateLimit, uploadRoute } from '../../infra/http/upload.js';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { fileContentSchema } from '../../shared/files.js';
import { can, requireUser } from '../access/guard.plugin.js';
import { articleFileParamsSchema, articleFileSchema, articleListSchema, articleParamsSchema, articleSchema, createArticleBodySchema, listArticlesQuerySchema, updateArticleBodySchema } from './articles.schemas.js';
import type { ArticlesService } from './articles.service.js';

export interface ArticlesRoutesOptions {
  articles: ArticlesService;
}

const tags = ['Artigos'];

/** `/api/articles` — docs/spec/artigos-visao-geral.md, RF-70 e RF-72 a RF-75. */
export const articlesRoutes: FastifyPluginAsyncZod<ArticlesRoutesOptions> = async (app, { articles }) => {
  await registerUploads(app);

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

  app.post(
    '/:id/files',
    {
      config: { access: can('articles:edit'), ...uploadRateLimit },
      ...uploadRoute,
      schema: {
        tags,
        summary: 'Anexar imagem ou PDF',
        description:
          'Corpo `multipart/form-data` com um arquivo no campo `file` (até 10 MB). O tipo é detectado pelos primeiros bytes (PDF, PNG, JPEG ou WebP): outro → 415. ' +
          'Vazio → 400; acima de 10 MB → 413; artigo com 10 arquivos → 422. Limite de 30 envios por minuto por IP. Não muda a `revision` do artigo.',
        consumes: ['multipart/form-data'],
        params: articleParamsSchema,
        response: {
          201: articleFileSchema,
          404: errorResponseSchema,
          413: errorResponseSchema,
          415: errorResponseSchema,
          422: errorResponseSchema,
          503: errorResponseSchema,
          ...stdErrors,
        },
      },
    },
    async (request, reply) => {
      const principal = requireUser(request);
      return reply.code(201).send(await articles.uploadFile(principal, request.params.id, await readUpload(request)));
    },
  );

  app.get(
    '/:id/files/:fileId',
    {
      config: { access: can('articles:view') },
      schema: {
        tags,
        summary: 'Abrir imagem ou PDF do artigo',
        description: 'Stream do arquivo, com `Content-Disposition: attachment` e o tipo gravado no envio. Artigo desativado → 404 para quem não tem `articles:edit`.',
        params: articleFileParamsSchema,
        response: { 200: fileContentSchema, 404: errorResponseSchema, 503: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => sendDownload(reply, await articles.openFile(requireUser(request), request.params.id, request.params.fileId)),
  );

  app.delete(
    '/:id/files/:fileId',
    {
      config: { access: can('articles:edit') },
      schema: {
        tags,
        summary: 'Remover imagem ou PDF do artigo',
        description: 'Remove o registro e o arquivo, sem volta. Sem corpo: envie sem `Content-Type`.',
        params: articleFileParamsSchema,
        response: { 204: z.null().describe('Arquivo removido.'), 404: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => {
      await articles.deleteFile(requireUser(request), request.params.id, request.params.fileId);
      return reply.code(204).send(null);
    },
  );
};
