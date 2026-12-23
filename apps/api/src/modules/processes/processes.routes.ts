import fastifyMultipart from '@fastify/multipart';
import type { FastifyRequest } from 'fastify';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { Errors, errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { can, requireUser } from '../access/guard.plugin.js';
import { attachmentDisposition, MAX_FILE_BYTES, MAX_UPLOAD_BODY_BYTES } from './process-files.js';
import {
  assigneesResponseSchema,
  createProcessBodySchema,
  fileContentSchema,
  fileIdParamsSchema,
  listProcessesQuerySchema,
  processCatalogResponseSchema,
  processDetailSchema,
  processFileSchema,
  processIdParamsSchema,
  processListSchema,
  processesSummarySchema,
  stepParamsSchema,
  updateStepBodySchema,
} from './processes.schemas.js';
import { ProcessMessages, type ProcessesService, type UploadedFile } from './processes.service.js';

export interface ProcessesRoutesOptions {
  processes: ProcessesService;
}

const tags = ['Processos'];
const PEOPLE_RULE = 'Processos do setor "DP e RH" exigem também `peopleProcesses:view` (sem ele → 404) e, para alterar, `peopleProcesses:edit` (RN-47).';
const FILE_FIELD = 'file';
/** Cada envio grava até 10 MB no disco do servidor: limite próprio, abaixo do global. */
const uploadRateLimit = { ipRateLimit: { max: 30, timeWindow: '1 minute' } };

const fileFieldError = (message: string) => Errors.validation(message, { fields: [{ field: `body.${FILE_FIELD}`, message }] });

/** Lê o único arquivo do corpo multipart. O service recebe só nome e bytes (não conhece HTTP). */
async function readUpload(request: FastifyRequest): Promise<UploadedFile> {
  if (!request.isMultipart()) throw Errors.unsupportedMediaType('Envie o arquivo como multipart/form-data, no campo "file".');
  try {
    const part = await request.file({ limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5, fieldSize: 1024, parts: 6 } });
    if (!part) throw fileFieldError(ProcessMessages.fileSize);
    const bytes = await part.toBuffer();
    if (part.fieldname !== FILE_FIELD) throw fileFieldError('Envie o arquivo no campo "file".');
    return { filename: part.filename, bytes };
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'FST_REQ_FILE_TOO_LARGE') throw Errors.payloadTooLarge(ProcessMessages.fileSize);
    throw error;
  }
}

/** `/api/processes` — docs/spec/processos.md, RF-50 a RF-52, RN-40 a RN-48. */
export const processesRoutes: FastifyPluginAsyncZod<ProcessesRoutesOptions> = async (app, { processes }) => {
  // Só as rotas deste módulo aceitam multipart (o plugin fica encapsulado aqui).
  await app.register(fastifyMultipart, { throwFileSizeLimit: true, limits: { fileSize: MAX_FILE_BYTES, files: 1 } });

  app.get(
    '/',
    {
      config: { access: can('processes:view') },
      schema: {
        tags,
        summary: 'Listar processos',
        description: `Mais recentes primeiro (\`updatedAt\` desc), com cursor. Filtros opcionais, combinados: setor; \`q\`, parte do título, da referência ou do nome do modelo, sem diferenciar maiúsculas nem acentos; e \`situation\`: \`late\` (etapa aberta com prazo vencido), \`attention\` (sem atraso, com etapa bloqueada, em validação, sem responsável, sem prazo ou a menos de 24 h dele), \`on_track\`, \`completed\` ou \`unassigned\` (etapa aberta sem responsável ativo). Cada item traz as etapas; histórico e anexos vêm no detalhe. ${PEOPLE_RULE}`,
        querystring: listProcessesQuerySchema,
        response: { 200: processListSchema, ...stdErrors },
      },
    },
    async (request) => processes.list(requireUser(request), request.query),
  );

  app.get(
    '/catalog',
    {
      config: { access: can('processes:view') },
      schema: {
        tags,
        summary: 'Catálogo de modelos e indicadores',
        description: 'Modelos de processo (com as etapas) e indicadores sugeridos. Conteúdo estático, muda só com deploy.',
        response: { 200: processCatalogResponseSchema, ...stdErrors },
      },
    },
    async () => processes.getCatalog(),
  );

  app.get(
    '/summary',
    {
      config: { access: can('processes:view') },
      schema: {
        tags,
        summary: 'Resumo dos processos',
        description:
          'Só agregados, sobre todos os processos que a pessoa vê: processos iniciados, etapas abertas, sem responsável elegível e ' +
          `com prazo vencido, etapas concluídas e a pontualidade contra o prazo original (RN-43), e as horas realizadas. ${PEOPLE_RULE}`,
        response: { 200: processesSummarySchema, ...stdErrors },
      },
    },
    async (request) => processes.summary(requireUser(request)),
  );

  app.get(
    '/assignees',
    {
      config: { access: can('processes:view') },
      schema: {
        tags,
        summary: 'Responsáveis possíveis',
        description: 'Usuários `active` da organização e o proprietário (RN-48): o proprietário primeiro, depois por nome. No máximo 500 (§8.1).',
        response: { 200: assigneesResponseSchema, ...stdErrors },
      },
    },
    async (request) => processes.assignees(requireUser(request)),
  );

  app.post(
    '/',
    {
      config: { access: can('processes:edit') },
      schema: {
        tags,
        summary: 'Iniciar processo a partir de um modelo',
        description: `Copia as etapas do modelo, com responsáveis e prazos em aberto. Modelo inexistente → 400. ${PEOPLE_RULE}`,
        body: createProcessBodySchema,
        response: { 201: processDetailSchema, ...stdErrors },
      },
    },
    async (request, reply) => reply.code(201).send(await processes.create(requireUser(request), request.body)),
  );

  app.get(
    '/:id',
    {
      config: { access: can('processes:view') },
      schema: {
        tags,
        summary: 'Consultar processo',
        description: `Etapas, histórico (últimas 500 alterações) e anexos. ${PEOPLE_RULE}`,
        params: processIdParamsSchema,
        response: { 200: processDetailSchema, 404: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => processes.get(requireUser(request), request.params.id),
  );

  app.patch(
    '/:id/steps/:stepId',
    {
      config: { access: can('processes:edit') },
      schema: {
        tags,
        summary: 'Alterar etapa',
        description:
          'Alteração parcial: campo ausente fica como está; exige a `revision` atual do processo (409 `REVISION_CONFLICT`). ' +
          '`reason` é obrigatório ao bloquear (RN-42), ao mudar um prazo já definido (RN-43) e ao reabrir (RN-44) → 400. ' +
          'Concluir sem anexo na etapa → 422 (RN-41). Responsável: usuário ativo, o proprietário ou `null` (RN-48). ' +
          `Sem mudança efetiva → 200 sem gravar. ${PEOPLE_RULE}`,
        params: stepParamsSchema,
        body: updateStepBodySchema,
        response: { 200: processDetailSchema, 404: errorResponseSchema, 409: errorResponseSchema, 422: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => processes.updateStep(requireUser(request), request.params.id, request.params.stepId, request.body),
  );

  app.post(
    '/:id/steps/:stepId/files',
    {
      config: { access: can('processes:edit'), ...uploadRateLimit },
      // Explícito para a tabela rota × escopo e para qualquer parser que respeite o limite; o multipart confere o arquivo.
      bodyLimit: MAX_UPLOAD_BODY_BYTES,
      // Antes de ler o corpo (e depois do guard): tipo de conteúdo e tamanho declarado.
      onRequest: async (request) => {
        if (!request.headers['content-type']?.toLowerCase().startsWith('multipart/form-data')) {
          throw Errors.unsupportedMediaType('Envie o arquivo como multipart/form-data, no campo "file".');
        }
        if (Number(request.headers['content-length'] ?? 0) > MAX_UPLOAD_BODY_BYTES) throw Errors.payloadTooLarge(ProcessMessages.fileSize);
      },
      schema: {
        tags,
        summary: 'Anexar documento à etapa',
        description:
          'Corpo `multipart/form-data` com um arquivo no campo `file` (até 10 MB; corpo até 11 MB). ' +
          'O tipo é detectado pelos primeiros bytes (PDF, PNG, JPEG ou WebP), nunca pela extensão (RN-46): outro tipo → 415. ' +
          `Vazio → 400; acima de 10 MB → 413; etapa com 30 anexos → 422. Limite de 30 envios por minuto por IP. ${PEOPLE_RULE}`,
        consumes: ['multipart/form-data'],
        params: stepParamsSchema,
        response: {
          201: processFileSchema,
          404: errorResponseSchema,
          413: errorResponseSchema,
          415: errorResponseSchema,
          422: errorResponseSchema,
          503: errorResponseSchema,
          ...stdErrors,
        },
      },
    },
    async (request, reply) => {
      const principal = requireUser(request);
      const file = await readUpload(request);
      return reply.code(201).send(await processes.uploadFile(principal, request.params.id, request.params.stepId, file));
    },
  );

  app.get(
    '/files/:fileId',
    {
      config: { access: can('processes:view') },
      schema: {
        tags,
        summary: 'Baixar documento',
        description:
          'Stream do arquivo, sempre como anexo (`Content-Disposition: attachment`), com o `Content-Type` gravado no envio. ' +
          `Registro sem arquivo no armazenamento → 404. ${PEOPLE_RULE}`,
        params: fileIdParamsSchema,
        response: { 200: fileContentSchema, 404: errorResponseSchema, 503: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => {
      const file = await processes.openFile(requireUser(request), request.params.fileId);
      reply.header('content-type', file.mime);
      reply.header('content-disposition', attachmentDisposition(file.name));
      if (file.size !== undefined) reply.header('content-length', String(file.size));
      return reply.send(file.body);
    },
  );

  app.delete(
    '/files/:fileId',
    {
      config: { access: can('processes:edit') },
      schema: {
        tags,
        summary: 'Remover documento',
        description:
          'Remove o registro e o arquivo. O último documento de uma etapa concluída só sai depois de reabrir a etapa (RN-41) → 422. ' +
          `Sem corpo: envie sem \`Content-Type\`. ${PEOPLE_RULE}`,
        params: fileIdParamsSchema,
        response: { 204: z.null().describe('Documento removido.'), 404: errorResponseSchema, 422: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => {
      await processes.deleteFile(requireUser(request), request.params.fileId);
      return reply.code(204).send(null);
    },
  );
};
