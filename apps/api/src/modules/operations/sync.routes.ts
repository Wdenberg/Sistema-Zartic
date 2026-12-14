import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { can, canAny, requireUser } from '../access/guard.plugin.js';
import { syncBodySchema, syncStateListSchema, syncStateQuerySchema, syncStateSchema } from './operations.schemas.js';
import type { SyncService } from './sync.service.js';

export interface SyncRoutesOptions {
  sync: SyncService;
}

const tags = ['Integrações'];
/** Cada sincronização faz até 41 chamadas ao Auvo (login + 40 páginas). */
const syncRateLimit = { ipRateLimit: { max: 10, timeWindow: '1 minute' } };

/** `/api/integrations/auvo/sync*` — docs/spec/auvo-atendimentos.md, RF-31 e RF-32. */
export const syncRoutes: FastifyPluginAsyncZod<SyncRoutesOptions> = async (app, { sync }) => {
  app.post(
    '/sync',
    {
      config: { access: can('integrations:edit'), ...syncRateLimit },
      schema: {
        tags,
        summary: 'Sincronizar atendimentos do Auvo',
        description:
          'Lê tarefas finalizadas ou chamados da competência (até 40 páginas) e atualiza os atendimentos, sem duplicar e sem apagar fichas ou revisões. ' +
          'Tarefas e chamados são independentes. Execução síncrona: a resposta traz o estado final. ' +
          'Falha → erro (502 do Auvo, 422 sem credencial) e o estado `failed` fica gravado. Outra execução em andamento → 409.',
        body: syncBodySchema,
        response: {
          200: syncStateSchema,
          409: errorResponseSchema,
          422: errorResponseSchema,
          502: errorResponseSchema.describe('Falha do Auvo: `details.resource` e `details.upstreamStatus`.'),
          503: errorResponseSchema,
          ...stdErrors,
        },
      },
    },
    async (request) => {
      const user = requireUser(request);
      return sync.sync({ organizationId: user.organizationId, actor: user }, request.body);
    },
  );

  app.get(
    '/sync-state',
    {
      config: { access: canAny('integrations:view', 'records:view') },
      schema: {
        tags,
        summary: 'Estado das sincronizações',
        description: 'Um item por recurso e competência, da competência mais recente para a mais antiga. `from`/`to` são competências inclusivas.',
        querystring: syncStateQuerySchema,
        response: { 200: syncStateListSchema, ...stdErrors },
      },
    },
    async (request) => sync.listState(requireUser(request).organizationId, request.query),
  );
};
