import type { AppModule } from '../module.js';
import { createServiceAccountsUnitOfWork } from './service-accounts.repository.js';
import { serviceAccountsRoutes } from './service-accounts.routes.js';
import { ServiceAccountsService } from './service-accounts.service.js';

/** Contas de serviço (docs/spec/identidade.md, RF-14). */
export const serviceAccountsModule: AppModule = {
  name: 'service-accounts',
  async register(app, { db, clock }) {
    const serviceAccounts = new ServiceAccountsService(createServiceAccountsUnitOfWork(db), clock);
    await app.register(serviceAccountsRoutes, { prefix: '/api/admin/service-accounts', serviceAccounts });
  },
};
