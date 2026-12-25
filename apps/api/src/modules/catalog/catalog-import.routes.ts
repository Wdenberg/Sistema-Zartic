import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { registerUploads, sendDownload, uploadForm } from '../../infra/http/upload.js';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { can, requireUser } from '../access/guard.plugin.js';
import { idParamsSchema } from './catalog.schemas.js';
import { applyBodySchema, applyResultSchema, importParamsSchema, MAX_IMPORT_BYTES, previewSchema, savedMappingSchema, templateSchema } from './import/catalog-import.schemas.js';
import type { CatalogImportService } from './import/catalog-import.service.js';

const tags = ['Catálogo'];
/** Ler e aplicar uma planilha é caro: limite próprio, por usuário. */
const importRateLimit = { principalRateLimit: { max: 10, timeWindow: '1 minute' } };
const upload = uploadForm(MAX_IMPORT_BYTES, 'Envie uma planilha de até 5 MB.');

/** Importação de planilha de preços, em `/api/catalog` (RF-107 a RF-109). */
export const catalogImportRoutes: FastifyPluginAsyncZod<{ imports: CatalogImportService }> = async (app, { imports }) => {
  await registerUploads(app);
  const edit = { access: can('catalog:edit') };

  app.get(
    '/imports/template',
    {
      config: { access: can('catalog:view') },
      schema: { tags, summary: 'Baixar modelo de planilha', description: '`.xlsx` com os cabeçalhos reconhecidos e uma linha de exemplo.', response: { 200: templateSchema, ...stdErrors } },
    },
    async (_request, reply) => sendDownload(reply, await imports.template()),
  );

  app.get(
    '/suppliers/:id/import-mapping',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Consultar a associação de colunas do fornecedor',
        description: 'A da última importação aplicada; `columns` nulo se nunca houve.',
        params: idParamsSchema,
        response: { 200: savedMappingSchema, 404: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => imports.savedMapping(requireUser(request), request.params.id),
  );

  app.post(
    '/suppliers/:id/imports',
    {
      config: { ...edit, ...importRateLimit },
      ...upload.route,
      schema: {
        tags,
        summary: 'Pré-visualizar planilha de preços',
        description:
          'Corpo `multipart/form-data` com a planilha no campo `file` (`.xlsx` ou `.csv`, até 5 MB e 5.000 linhas) e, opcional, `mapping` em JSON: ' +
          '`{ "columns": { "supplierCode": "Título", "name": "…", "price": "…", "brand"?, "manufacturerCode"?, "ean"?, "category"? }, "headerLine"? }`. ' +
          'Sem `mapping`, usa a associação salva ou detecta pelos títulos; se faltar coluna obrigatória, responde com `importId` nulo e `missingFields`. ' +
          'O catálogo não muda. A pré-visualização vale 1 hora. Limite de 10 por minuto por usuário.',
        consumes: ['multipart/form-data'],
        params: idParamsSchema,
        response: { 200: previewSchema, 404: errorResponseSchema, 413: errorResponseSchema, 415: errorResponseSchema, 422: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => {
      const actor = requireUser(request);
      const { file, fields } = await upload.read(request);
      return imports.preview(actor, request.params.id, file, fields.mapping);
    },
  );

  app.post(
    '/imports/:importId/apply',
    {
      config: { ...edit, ...importRateLimit },
      schema: {
        tags,
        summary: 'Aplicar importação',
        description:
          'Tudo ou nada. Linhas sem produto correspondente (`new_product`) exigem decisão: `link` com `productId`, `create` ou `skip`. As demais só aceitam `skip`; `new_offer` aceita `link` com outro produto. ' +
          'Linhas com erro nunca são gravadas. 409 se a pré-visualização expirou, já foi aplicada, ou se o catálogo do fornecedor mudou. Limite de 10 por minuto por usuário.',
        params: importParamsSchema,
        body: applyBodySchema,
        response: { 200: applyResultSchema, 404: errorResponseSchema, 409: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => imports.apply(requireUser(request), request.params.importId, request.body),
  );
};
