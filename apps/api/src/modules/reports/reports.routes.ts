import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { can, requireUser } from '../access/guard.plugin.js';
import {
  customerIdParamsSchema,
  notesBodySchema,
  notesDtoSchema,
  operationIdParamsSchema,
  reportQuerySchema,
  reportSchema,
  reviewBodySchema,
  reviewDtoSchema,
} from './reports.schemas.js';
import type { ReportsService } from './reports.service.js';

export interface ReportsRoutesOptions {
  reports: ReportsService;
}

const tags = ['Relatórios'];
const PERIOD_RULES = '`from`/`to` (`AAAA-MM-DD`) são dias inclusivos no fuso `AUVO_TIMEZONE`, com início ≤ fim e no máximo 12 meses.';
const REVISION_RULES = 'Sem `revision` cria; registro já existente sem `revision`, ou `revision` diferente da atual → 409 `REVISION_CONFLICT`.';

/** `/api/reports` — docs/spec/relatorios.md, RF-40 a RF-43. */
export const reportsRoutes: FastifyPluginAsyncZod<ReportsRoutesOptions> = async (app, { reports }) => {
  app.put(
    '/reviews/:operationId',
    {
      config: { access: can('reports:edit') },
      schema: {
        tags,
        summary: 'Salvar revisão técnica do atendimento',
        description: `Ocorrências, checklist, materiais, evidências (links HTTPS), plano de ação e horários (RN-30 a RN-34). ${REVISION_RULES}`,
        params: operationIdParamsSchema,
        body: reviewBodySchema,
        response: { 200: reviewDtoSchema, 404: errorResponseSchema, 409: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => reports.saveReview(requireUser(request), request.params.operationId, request.body),
  );

  app.get(
    '/:customerId',
    {
      config: { access: can('reports:view') },
      schema: {
        tags,
        summary: 'Relatório técnico do cliente no período',
        description:
          `Atendimentos do período com revisões, notas, cobertura da sincronização por competência (RN-25) e a análise (RN-30, RN-31). ${PERIOD_RULES} ` +
          'Resultado em cache por até 10 min; salvar revisão ou notas, sincronizar ou buscar ficha técnica invalida.',
        params: customerIdParamsSchema,
        querystring: reportQuerySchema,
        response: { 200: reportSchema, 404: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => reports.get(requireUser(request), request.params.customerId, request.query),
  );

  app.get(
    '/:customerId/export.csv',
    {
      config: { access: can('reports:view') },
      schema: {
        tags,
        summary: 'Exportar relatório em CSV de conferência',
        description: `UTF-8 com BOM, separador \`;\`. Sem identificadores internos nem dados de contato (RNF-11). ${PERIOD_RULES}`,
        params: customerIdParamsSchema,
        querystring: reportQuerySchema,
        response: { 200: z.string().describe('text/csv'), 404: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => {
      const csv = await reports.exportCsv(requireUser(request), request.params.customerId, request.query);
      reply.header('content-type', 'text/csv; charset=utf-8');
      reply.header('content-disposition', `attachment; filename="${csv.filename}"`);
      return csv.content;
    },
  );

  app.put(
    '/:customerId/notes',
    {
      config: { access: can('reports:edit') },
      schema: {
        tags,
        summary: 'Salvar notas do relatório',
        description: `Responsável, escopo, resumo, conclusão e quem conferiu, por cliente e período exato (\`startDate\`, \`endDate\`). ${REVISION_RULES}`,
        params: customerIdParamsSchema,
        body: notesBodySchema,
        response: { 200: notesDtoSchema, 404: errorResponseSchema, 409: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => reports.saveNotes(requireUser(request), request.params.customerId, request.body),
  );
};
