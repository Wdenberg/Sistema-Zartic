import { SharpImages } from '../../infra/images/images.js';
import { PdfmakePdfs } from '../../infra/pdf/pdf.js';
import { FileWorkbookTemplate } from '../../infra/spreadsheet/workbook-template.js';
import type { AppModule } from '../module.js';
import { projectExportsRoutes } from './project-exports.routes.js';
import { ProjectExportsService } from './project-exports.service.js';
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
    // Uma instância só: envio e exportação dividem o mesmo limite de fotos simultâneas.
    const images = new SharpImages();
    const timeZone = env.AUVO_TIMEZONE;
    await app.register(projectsRoutes, { prefix: '/api/projects', projects: new ProjectsService(uow, storage, log, timeZone, clock) });
    await app.register(projectPhotosRoutes, { prefix: '/api/projects', photos: new ProjectPhotosService(uow, storage, images, log, clock) });
    const quotes = new FileWorkbookTemplate(env.QUOTE_TEMPLATE_PATH, env.QUOTE_PASSWORD);
    const exports = new ProjectExportsService({ uow, storage, images, pdfs: new PdfmakePdfs(), quotes, log, timeZone, clock });
    await app.register(projectExportsRoutes, { prefix: '/api/projects', exports });
  },
};
