import type { AppModule } from '../module.js';
import { createCustomersUnitOfWork } from './customers.repository.js';
import { customersRoutes } from './customers.routes.js';
import { CustomersService } from './customers.service.js';

/** Clientes (docs/spec/clientes.md). */
export const customersModule: AppModule = {
  name: 'customers',
  async register(app, { db, cache, clock }) {
    await app.register(customersRoutes, { prefix: '/api/customers', customers: new CustomersService(createCustomersUnitOfWork(db), cache, clock) });
  },
};
