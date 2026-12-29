import fastifyMultipart from '@fastify/multipart';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { Errors } from '../../shared/errors.js';
import { attachmentDisposition, MAX_FILE_BYTES, MAX_UPLOAD_BODY_BYTES, type FileDownload, type UploadedFile } from '../../shared/files.js';

/** Envio e download de arquivos por HTTP, iguais em Processos e Artigos 360. */

const FILE_FIELD = 'file';
/** Folga do corpo multipart para o envelope e os campos de texto. */
const ENVELOPE_BYTES = 1024 * 1024;
export const FILE_SIZE_MESSAGE = 'Envie um arquivo de até 10 MB.';
const NOT_MULTIPART = 'Envie o arquivo como multipart/form-data, no campo "file".';

/** Cada envio grava até 10 MB no disco do servidor: limite próprio, abaixo do global. */
export const uploadRateLimit = { ipRateLimit: { max: 30, timeWindow: '1 minute' } };

const fileFieldError = (message: string) => Errors.validation(message, { fields: [{ field: `body.${FILE_FIELD}`, message }] });

/** Só as rotas do módulo que chama aceitam multipart (o plugin fica encapsulado nele). */
export async function registerUploads(app: Pick<FastifyInstance, 'register'>): Promise<void> {
  await app.register(fastifyMultipart, { throwFileSizeLimit: true, limits: { fileSize: MAX_FILE_BYTES, files: 1 } });
}

/** Opções da rota de envio. Por padrão, até 10 MB. */
export const uploadRouteOf = (maxBodyBytes: number, sizeMessage: string) => ({
  // Explícito para a tabela rota × escopo e para qualquer parser que respeite o limite; o multipart confere o arquivo.
  bodyLimit: maxBodyBytes,
  // Antes de ler o corpo (e depois do guard): tipo de conteúdo e tamanho declarado.
  onRequest: async (request: FastifyRequest) => {
    if (!request.headers['content-type']?.toLowerCase().startsWith('multipart/form-data')) throw Errors.unsupportedMediaType(NOT_MULTIPART);
    if (Number(request.headers['content-length'] ?? 0) > maxBodyBytes) throw Errors.payloadTooLarge(sizeMessage);
  },
});
export const uploadRoute = uploadRouteOf(MAX_UPLOAD_BODY_BYTES, FILE_SIZE_MESSAGE);

/** Lê o único arquivo do corpo multipart. O service recebe só nome e bytes (não conhece HTTP). */
export async function readUpload(request: FastifyRequest): Promise<UploadedFile> {
  if (!request.isMultipart()) throw Errors.unsupportedMediaType(NOT_MULTIPART);
  try {
    const part = await request.file({ limits: { fileSize: MAX_FILE_BYTES, files: 1, fields: 5, fieldSize: 1024, parts: 6 } });
    if (!part) throw fileFieldError(FILE_SIZE_MESSAGE);
    const bytes = await part.toBuffer();
    if (part.fieldname !== FILE_FIELD) throw fileFieldError('Envie o arquivo no campo "file".');
    return { filename: part.filename, bytes };
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'FST_REQ_FILE_TOO_LARGE') throw Errors.payloadTooLarge(FILE_SIZE_MESSAGE);
    throw error;
  }
}

/** Arquivo menor que o padrão, com campos de texto em qualquer ordem. */
export const uploadForm = (maxBytes: number, sizeMessage: string) => ({
  route: uploadRouteOf(maxBytes + ENVELOPE_BYTES, sizeMessage),
  async read(request: FastifyRequest): Promise<{ file: UploadedFile; fields: Record<string, string> }> {
    let file: UploadedFile | undefined;
    const fields: Record<string, string> = {};
    try {
      for await (const part of request.parts({ limits: { fileSize: maxBytes, files: 1, fields: 5, fieldSize: 8 * 1024, parts: 6 } })) {
        if (part.type === 'file') {
          const bytes = await part.toBuffer();
          if (part.fieldname !== FILE_FIELD) throw fileFieldError('Envie o arquivo no campo "file".');
          file = { filename: part.filename, bytes };
        } else {
          if (part.valueTruncated || typeof part.value !== 'string') throw Errors.validation('Campo de texto grande demais ou inválido.');
          fields[part.fieldname] = part.value;
        }
      }
    } catch (error) {
      if ((error as { code?: string } | null)?.code === 'FST_REQ_FILE_TOO_LARGE') throw Errors.payloadTooLarge(sizeMessage);
      throw error;
    }
    if (!file) throw fileFieldError(sizeMessage);
    return { file, fields };
  },
});

/** Sempre como anexo, com o tipo gravado no envio. Um `<img>` da mesma origem mostra a imagem assim mesmo. */
export function sendDownload(reply: FastifyReply, file: FileDownload) {
  reply.header('content-type', file.mime);
  reply.header('content-disposition', attachmentDisposition(file.name));
  if (file.size !== undefined) reply.header('content-length', String(file.size));
  return reply.send(file.body);
}
