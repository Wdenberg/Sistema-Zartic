import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { stdErrors } from '../../shared/errors.js';
import { can, requireUser } from '../access/guard.plugin.js';
import { overviewSchema } from './overview.schemas.js';
import type { OverviewService } from './overview.service.js';

export interface OverviewRoutesOptions {
  overview: OverviewService;
}

/** `/api/overview` — docs/spec/artigos-visao-geral.md. Substitui o `overview` do antigo `GET /api/internal/data`, sem devolver registros. */
export const overviewRoutes: FastifyPluginAsyncZod<OverviewRoutesOptions> = async (app, { overview }) => {
  app.get(
    '',
    {
      config: { access: can('home:view') },
      schema: {
        tags: ['Visão geral'],
        summary: 'Visão geral da operação',
        description:
          'Só agregados: clientes ativos, atendimentos da competência atual por tipo, sincronizações com falha e, com `processes:view`, processos atrasados. ' +
          'Cache de 60 s por organização; cadastro e importação de clientes e o fim de uma sincronização invalidam.',
        response: { 200: overviewSchema, ...stdErrors },
      },
    },
    async (request) => overview.get(requireUser(request)),
  );
};
