import type { AppModule } from '../module.js';
import { createOverviewRepository } from './overview.repository.js';
import { overviewRoutes } from './overview.routes.js';
import { OverviewService } from './overview.service.js';

/** Visão geral (docs/spec/artigos-visao-geral.md). */
export const overviewModule: AppModule = {
  name: 'overview',
  async register(app, { db, cache, clock, env }) {
    await app.register(overviewRoutes, { prefix: '/api/overview', overview: new OverviewService(createOverviewRepository(db), cache, clock, env.AUVO_TIMEZONE) });
  },
};
