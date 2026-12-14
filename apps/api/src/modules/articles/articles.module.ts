import type { AppModule } from '../module.js';
import { articlesRoutes } from './articles.routes.js';
import { ArticlesService, loadArticles } from './articles.service.js';

/** Artigos 360 (docs/spec/artigos-visao-geral.md). */
export const articlesModule: AppModule = {
  name: 'articles',
  async register(app) {
    // Conteúdo validado no boot: arquivo inválido impede a API de subir.
    await app.register(articlesRoutes, { prefix: '/api/articles', articles: new ArticlesService(loadArticles()) });
  },
};
