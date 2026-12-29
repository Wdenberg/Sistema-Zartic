import type { FastifyReply } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { readUpload, registerUploads, sendDownload, uploadRoute } from '../../infra/http/upload.js';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { fileContentOf, type FileDownload } from '../../shared/files.js';
import { can, requireUser } from '../access/guard.plugin.js';
import type { ProjectPhotosService } from './project-photos.service.js';
import { idParamsSchema, photoOrderBodySchema, photoParamsSchema, projectPhotoSchema, projectPhotosSchema, updatePhotoBodySchema } from './projects.schemas.js';

/** 200 fotos em fila levam pouco mais de 3 minutos. */
const uploadLimit = { principalRateLimit: { max: 60, timeWindow: '1 minute' } };

const tags = ['Projetos'];
const notFound = { 404: errorResponseSchema, ...stdErrors };

/** O arquivo de uma foto nunca muda. O navegador guarda por 1 hora, só para a mesma sessão. */
function sendPhoto(reply: FastifyReply, file: FileDownload) {
  reply.header('cache-control', 'private, max-age=3600');
  // O CORS já pode ter posto `Origin`.
  const vary = reply.getHeader('vary');
  reply.header('vary', vary ? `${String(vary)}, Cookie` : 'Cookie');
  return sendDownload(reply, file);
}

/** `/api/projects/{id}/photos` — docs/spec/catalogo-projetos.md, RF-140 a RF-142. */
export const projectPhotosRoutes: FastifyPluginAsyncZod<{ photos: ProjectPhotosService }> = async (app, { photos }) => {
  await registerUploads(app);
  const view = { access: can('projects:view') };
  const edit = { access: can('projects:edit') };

  app.post(
    '/:id/photos',
    {
      ...uploadRoute,
      config: { ...edit, ...uploadLimit },
      schema: {
        tags,
        summary: 'Enviar foto do projeto',
        description:
          'Corpo `multipart/form-data` com uma foto no campo `file` (até 10 MB e 50 megapixels). O tipo é detectado pelos primeiros bytes (JPEG, PNG ou WebP): outro → 415. ' +
          'A API gira a foto pelo EXIF, remove todos os metadados (inclusive a localização) e gera a miniatura. Até 200 fotos e 1 GB por projeto (422). ' +
          'Vale também em projeto finalizado e não muda a `revision`.',
        consumes: ['multipart/form-data'],
        params: idParamsSchema,
        response: { 201: projectPhotoSchema, 413: errorResponseSchema, 415: errorResponseSchema, 422: errorResponseSchema, 503: errorResponseSchema, ...notFound },
      },
    },
    async (request, reply) => reply.code(201).send(await photos.upload(requireUser(request), request.params.id, await readUpload(request))),
  );

  app.put(
    '/:id/photos/order',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Reordenar fotos',
        description: 'A lista precisa ter exatamente as fotos do projeto (422 se faltar ou sobrar alguma).',
        params: idParamsSchema,
        body: photoOrderBodySchema,
        response: { 200: projectPhotosSchema, 422: errorResponseSchema, ...notFound },
      },
    },
    async (request) => photos.reorder(requireUser(request), request.params.id, request.body.photoIds),
  );

  app.patch(
    '/:id/photos/:photoId',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Marcar foto para a proposta ou mudar a posição',
        description: '`includeInProposal` põe ou tira a foto do PDF. `sortOrder` é a nova posição, a partir de 0; as outras fotos se ajustam.',
        params: photoParamsSchema,
        body: updatePhotoBodySchema,
        response: { 200: projectPhotoSchema, ...notFound },
      },
    },
    async (request) => photos.update(requireUser(request), request.params.id, request.params.photoId, request.body),
  );

  app.delete(
    '/:id/photos/:photoId',
    {
      config: edit,
      schema: {
        tags,
        summary: 'Remover foto',
        description: 'Definitivo: apaga a foto e a miniatura. Sem corpo: envie sem `Content-Type`.',
        params: photoParamsSchema,
        response: { 204: z.null().describe('Foto removida.'), ...notFound },
      },
    },
    async (request, reply) => {
      await photos.delete(requireUser(request), request.params.id, request.params.photoId);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/:id/photos/:photoId',
    {
      config: view,
      schema: {
        tags,
        summary: 'Baixar foto',
        params: photoParamsSchema,
        response: { 200: fileContentOf(['image/jpeg', 'image/png', 'image/webp'], 'A foto, já sem metadados.'), 503: errorResponseSchema, ...notFound },
      },
    },
    async (request, reply) => sendPhoto(reply, await photos.open(requireUser(request), request.params.id, request.params.photoId, 'original')),
  );

  app.get(
    '/:id/photos/:photoId/thumb',
    {
      config: view,
      schema: {
        tags,
        summary: 'Baixar miniatura da foto',
        params: photoParamsSchema,
        response: { 200: fileContentOf(['image/webp'], 'Miniatura de até 400 px no maior lado.'), 503: errorResponseSchema, ...notFound },
      },
    },
    async (request, reply) => sendPhoto(reply, await photos.open(requireUser(request), request.params.id, request.params.photoId, 'thumb')),
  );
};
