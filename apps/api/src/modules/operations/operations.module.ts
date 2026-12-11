import type { AppModule } from '../module.js';
import { createOperationsUnitOfWork } from './operations.repository.js';
import { operationsRoutes } from './operations.routes.js';
import { OperationsService } from './operations.service.js';
import { syncRoutes } from './sync.routes.js';
import { SyncService } from './sync.service.js';

/** Sincronização e atendimentos (docs/spec/auvo-atendimentos.md). Usa o serviço `auvo`, publicado por `integrations/auvo`. */
export const operationsModule: AppModule = {
  name: 'operations',
  async register(app, ctx) {
    const auvo = ctx.service('auvo');
    const uow = createOperationsUnitOfWork(ctx.db);
    await app.register(syncRoutes, { prefix: '/api/integrations/auvo', sync: new SyncService(uow, auvo, ctx.cache, ctx.log, ctx.clock) });
    await app.register(operationsRoutes, { prefix: '/api/operations', operations: new OperationsService(uow, auvo, ctx.cache, ctx.clock, ctx.env.AUVO_TIMEZONE) });
  },
};
