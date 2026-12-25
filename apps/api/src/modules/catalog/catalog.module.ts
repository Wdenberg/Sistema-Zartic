import type { AppModule } from '../module.js';
import { createCatalogUnitOfWork } from './catalog.repository.js';
import { catalogRoutes } from './catalog.routes.js';
import { CatalogService } from './catalog.service.js';

/** Catálogo de produtos: fornecedores, categorias, produtos e ofertas (docs/spec/catalogo-projetos.md). */
export const catalogModule: AppModule = {
  name: 'catalog',
  async register(app, { db, clock }) {
    await app.register(catalogRoutes, { prefix: '/api/catalog', catalog: new CatalogService(createCatalogUnitOfWork(db), clock) });
  },
};
