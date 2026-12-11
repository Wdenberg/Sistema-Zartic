import type { AppModule } from '../module.js';
import { DrizzleAuditRepository } from './audit.repository.js';
import { auditRoutes } from './audit.routes.js';
import { AuditQueryService } from './audit.service.js';

/** Consulta da trilha de auditoria (docs/spec/identidade.md, RF-13). */
export const auditModule: AppModule = {
  name: 'audit',
  async register(app, { db }) {
    await app.register(auditRoutes, { prefix: '/api/admin/audit', audit: new AuditQueryService(new DrizzleAuditRepository(db)) });
  },
};
