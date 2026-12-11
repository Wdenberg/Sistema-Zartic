import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { canAny, requireUser } from '../access/guard.plugin.js';
import { listOperationsQuerySchema, operationIdParamsSchema, operationListSchema, operationSchema } from './operations.schemas.js';
import type { OperationsService } from './operations.service.js';

export interface OperationsRoutesOptions {
  operations: OperationsService;
}

const tags = ['Atendimentos'];
/** Cada pedido de ficha faz uma chamada ao Auvo. */
const detailRateLimit = { ipRateLimit: { max: 30, timeWindow: '1 minute' } };

/** `/api/operations` — docs/spec/auvo-atendimentos.md, RF-33 e RF-35. */
export const operationsRoutes: FastifyPluginAsyncZod<OperationsRoutesOptions> = async (app, { operations }) => {
  app.get(
    '',
    {
      config: { access: canAny('records:view', 'reports:view') },
      schema: {
        tags,
        summary: 'Listar atendimentos',
        description:
          'Tarefas (OS) e chamados sincronizados do Auvo. Ordem: data de referência decrescente (agendamento da tarefa, abertura do chamado), sem data por último. ' +
          '`from`/`to` são dias inclusivos no fuso `AUVO_TIMEZONE` e filtram essa data. Paginação por cursor opaco: repita com `cursor = nextCursor` até vir `null`.',
        querystring: listOperationsQuerySchema,
        response: { 200: operationListSchema, ...stdErrors },
      },
    },
    async (request) => operations.list(requireUser(request), request.query),
  );

  app.post(
    '/:id/technical-detail',
    {
      config: { access: canAny('records:edit', 'reports:edit'), ...detailRateLimit },
      schema: {
        tags,
        summary: 'Buscar ficha técnica da OS no Auvo',
        description:
          'Lê `GET /v2/tasks/{id}` no Auvo (somente leitura) e grava a ficha no atendimento, substituindo a anterior. ' +
          'Só para tarefas; chamado → 422. Ficha de outra OS ou cliente → 502. Sem corpo: envie sem `Content-Type` ou com `{}`.',
        params: operationIdParamsSchema,
        response: {
          200: operationSchema,
          404: errorResponseSchema,
          422: errorResponseSchema,
          502: errorResponseSchema.describe('Falha do Auvo: `details.resource` e `details.upstreamStatus`.'),
          503: errorResponseSchema,
          ...stdErrors,
        },
      },
    },
    async (request) => operations.fetchTechnicalDetail(requireUser(request), request.params.id),
  );
};
