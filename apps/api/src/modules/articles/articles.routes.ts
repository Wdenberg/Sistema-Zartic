import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { stdErrors } from '../../shared/errors.js';
import { can } from '../access/guard.plugin.js';
import { articleListSchema } from './articles.schemas.js';
import type { ArticlesService } from './articles.service.js';

export interface ArticlesRoutesOptions {
  articles: ArticlesService;
}

/** `/api/articles` — docs/spec/artigos-visao-geral.md, RF-70. */
export const articlesRoutes: FastifyPluginAsyncZod<ArticlesRoutesOptions> = async (app, { articles }) => {
  app.get(
    '',
    {
      config: { access: can('articles:view') },
      schema: {
        tags: ['Artigos'],
        summary: 'Listar os Artigos 360',
        description: 'Conteúdo estático versionado com a API (`content/articles.json`), validado no boot e mantido em memória. Muda só com deploy.',
        response: { 200: articleListSchema, ...stdErrors },
      },
    },
    async () => articles.all(),
  );
};
