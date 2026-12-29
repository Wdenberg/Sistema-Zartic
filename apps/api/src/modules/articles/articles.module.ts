import type { AppModule } from '../module.js';
import { createArticlesUnitOfWork } from './articles.repository.js';
import { articlesRoutes } from './articles.routes.js';
import { ArticlesService } from './articles.service.js';

/** Artigos 360 (docs/spec/artigos-visao-geral.md). */
export const articlesModule: AppModule = {
  name: 'articles',
  async register(app, { db, storage, log, clock }) {
    await app.register(articlesRoutes, { prefix: '/api/articles', articles: new ArticlesService(createArticlesUnitOfWork(db), storage, log, clock) });
  },
};
