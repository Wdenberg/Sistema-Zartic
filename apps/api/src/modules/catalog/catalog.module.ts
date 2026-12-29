import { FileSpreadsheets } from '../../infra/spreadsheet/spreadsheet.js';
import type { AppModule } from '../module.js';
import { createCatalogUnitOfWork } from './catalog.repository.js';
import { catalogRoutes } from './catalog.routes.js';
import { CatalogService } from './catalog.service.js';
import { createCatalogImportUnitOfWork } from './import/catalog-import.repository.js';
import { catalogImportRoutes } from './catalog-import.routes.js';
import { CatalogImportService } from './import/catalog-import.service.js';
import { createPriceTableUnitOfWork } from './import/price-table.repository.js';
import { PriceTableService } from './import/price-table.service.js';

/** Catálogo de produtos: fornecedores, categorias, produtos e ofertas (docs/spec/catalogo-projetos.md). */
export const catalogModule: AppModule = {
  name: 'catalog',
  async register(app, { db, clock, env }) {
    const timeZone = env.AUVO_TIMEZONE;
    await app.register(catalogRoutes, { prefix: '/api/catalog', catalog: new CatalogService(createCatalogUnitOfWork(db), timeZone, clock) });
    const spreadsheets = new FileSpreadsheets();
    await app.register(catalogImportRoutes, {
      prefix: '/api/catalog',
      imports: new CatalogImportService(createCatalogImportUnitOfWork(db), spreadsheets, clock),
      priceTables: new PriceTableService(createPriceTableUnitOfWork(db), spreadsheets, timeZone, clock),
    });
  },
};
