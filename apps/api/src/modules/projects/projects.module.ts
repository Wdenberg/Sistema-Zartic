import type { AppModule } from '../module.js';
import { createProjectsUnitOfWork } from './projects.repository.js';
import { projectsRoutes } from './projects.routes.js';
import { ProjectsService } from './projects.service.js';

/** Projetos e propostas Gold/Premium (docs/spec/catalogo-projetos.md). */
export const projectsModule: AppModule = {
  name: 'projects',
  async register(app, { db, clock, env }) {
    await app.register(projectsRoutes, { prefix: '/api/projects', projects: new ProjectsService(createProjectsUnitOfWork(db), env.AUVO_TIMEZONE, clock) });
  },
};
