import type { AppModule } from '../module.js';
import { loadProcessCatalog } from './process-catalog.js';
import { createProcessesUnitOfWork } from './processes.repository.js';
import { processesRoutes } from './processes.routes.js';
import { ProcessesService } from './processes.service.js';

/** Processos e anexos (docs/spec/processos.md). */
export const processesModule: AppModule = {
  name: 'processes',
  async register(app, { db, storage, log, clock }) {
    // Catálogo validado no boot: JSON inválido impede a API de subir (SPEC §9).
    const processes = new ProcessesService(createProcessesUnitOfWork(db), storage, loadProcessCatalog(), log, clock);
    await app.register(processesRoutes, { prefix: '/api/processes', processes });
  },
};
