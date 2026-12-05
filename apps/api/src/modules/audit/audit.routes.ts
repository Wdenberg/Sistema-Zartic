import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { stdErrors } from '../../shared/errors.js';
import { can, requireUser } from '../access/guard.plugin.js';
import { auditListSchema, listAuditQuerySchema } from './audit.schemas.js';
import type { AuditQueryService } from './audit.service.js';

export interface AuditRoutesOptions {
  audit: AuditQueryService;
}

/** `/api/admin/audit` — SPEC RF-13, §6, §8.5. */
export const auditRoutes: FastifyPluginAsyncZod<AuditRoutesOptions> = async (app, { audit }) => {
  app.get(
    '',
    {
      config: { access: can('admin:view') },
      schema: {
        tags: ['Administração'],
        summary: 'Consultar a trilha de auditoria',
        description:
          'Só registros da sua organização, dos mais novos para os mais antigos. Filtros combináveis (E): `action`, `entityType`, `entityId`, `actorId`, ' +
          '`from` (inclusivo) e `to` (exclusivo), em ISO-8601. Paginação por cursor opaco: repita com `cursor = nextCursor` até vir `null`.',
        querystring: listAuditQuerySchema,
        response: { 200: auditListSchema, ...stdErrors },
      },
    },
    async (request) => audit.list(requireUser(request), request.query),
  );
};
