import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { sendDownload } from '../../infra/http/upload.js';
import { XLSX_MIME } from '../../infra/spreadsheet/spreadsheet.js';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { fileContentOf } from '../../shared/files.js';
import { can, requireUser } from '../access/guard.plugin.js';
import type { ProjectExportsService } from './project-exports.service.js';
import { exportBodySchema, idParamsSchema, listExportsQuerySchema, projectExportListSchema } from './projects.schemas.js';

/** Gerar um PDF com fotos é caro: limite próprio, por usuário. */
const exportRateLimit = { principalRateLimit: { max: 10, timeWindow: '1 minute' } };

const tags = ['Projetos'];
const notFound = { 404: errorResponseSchema, ...stdErrors };

/** `/api/projects/{id}/exports` — docs/spec/catalogo-projetos.md, RF-160 a RF-162. */
export const projectExportsRoutes: FastifyPluginAsyncZod<{ exports: ProjectExportsService }> = async (app, { exports }) => {
  app.post(
    '/:id/exports',
    {
      config: { access: can('projects:edit'), ...exportRateLimit },
      schema: {
        tags,
        summary: 'Exportar proposta em PDF ou Excel interno',
        description:
          'Responde o próprio arquivo, com o número do documento no nome, e registra a exportação com a `revision`. Usa só os dados gravados. ' +
          'O PDF Gold ou Premium não traz fornecedor nem preço de catálogo e leva as fotos marcadas para a proposta, até 24 (mais que isso → 422). ' +
          'O Excel é interno: não envie ao cliente. Pacote sem item → 422.',
        params: idParamsSchema,
        body: exportBodySchema,
        response: { 200: fileContentOf(['application/pdf', XLSX_MIME], 'O documento exportado.'), 422: errorResponseSchema, 503: errorResponseSchema, ...notFound },
      },
    },
    async (request, reply) => sendDownload(reply, await exports.create(requireUser(request), request.params.id, request.body)),
  );

  app.get(
    '/:id/exports',
    {
      config: { access: can('projects:view') },
      schema: {
        tags,
        summary: 'Listar exportações do projeto',
        description: 'Da mais recente para a mais antiga. O arquivo não é guardado: para tê-lo de novo, exporte outra vez. Paginação por cursor.',
        params: idParamsSchema,
        querystring: listExportsQuerySchema,
        response: { 200: projectExportListSchema, ...notFound },
      },
    },
    async (request) => exports.list(requireUser(request), request.params.id, request.query),
  );
};
