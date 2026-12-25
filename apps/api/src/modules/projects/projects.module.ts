import { SharpImages } from '../../infra/images/images.js';
import type { AppModule } from '../module.js';
import { projectPhotosRoutes } from './project-photos.routes.js';
import { ProjectPhotosService } from './project-photos.service.js';
import { createProjectsUnitOfWork } from './projects.repository.js';
import { projectsRoutes } from './projects.routes.js';
import { ProjectsService } from './projects.service.js';

/** Projetos e propostas Gold/Premium (docs/spec/catalogo-projetos.md). */
export const projectsModule: AppModule = {
  name: 'projects',
  async register(app, { db, storage, log, clock, env }) {
    const uow = createProjectsUnitOfWork(db);
    await app.register(projectsRoutes, { prefix: '/api/projects', projects: new ProjectsService(uow, storage, log, env.AUVO_TIMEZONE, clock) });
    await app.register(projectPhotosRoutes, { prefix: '/api/projects', photos: new ProjectPhotosService(uow, storage, new SharpImages(), log, clock) });
  },
};
