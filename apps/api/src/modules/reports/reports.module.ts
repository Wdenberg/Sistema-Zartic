import type { AppModule } from '../module.js';
import { createReportsUnitOfWork } from './reports.repository.js';
import { reportsRoutes } from './reports.routes.js';
import { ReportsService } from './reports.service.js';

/** Relatórios (docs/spec/relatorios.md). */
export const reportsModule: AppModule = {
  name: 'reports',
  async register(app, { db, cache, log, clock, env }) {
    await app.register(reportsRoutes, { prefix: '/api/reports', reports: new ReportsService(createReportsUnitOfWork(db), cache, log, clock, env.AUVO_TIMEZONE) });
  },
};
