import type { ObjectStorage } from '../../infra/storage/object-storage.js';
import { FILE_NAME_MAX, sanitizeFileName } from '../../shared/files.js';
import type { PhotoRecord } from './projects.repository.js';
import type { ProjectPhotoDto } from './projects.schemas.js';

export type LoggerLike = { warn: (obj: object, msg: string) => void; error: (obj: object, msg: string) => void };

/** RN-143: só IDs do servidor, nunca o nome do arquivo (ADR-015). */
export function photoKeys(organizationId: string, projectId: string, photoId: string) {
  const objectKey = `projects/${organizationId}/${projectId}/${photoId}`;
  return { objectKey, thumbKey: `${objectKey}.thumb.webp` };
}

export const photoDto = (p: PhotoRecord): ProjectPhotoDto => ({
  id: p.id,
  fileName: p.fileName,
  mime: p.mime,
  sizeBytes: p.sizeBytes,
  width: p.width,
  height: p.height,
  includeInProposal: p.includeInProposal,
  sortOrder: p.sortOrder,
  createdAt: p.createdAt.toISOString(),
});

const EXTENSIONS = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' } as const;

/** O nome enviado, com a extensão do tipo verdadeiro: um PNG chamado `sala.jpg` vira `sala.png`. */
export function photoFileName(raw: string | undefined, mime: PhotoRecord['mime']): string {
  const extension = EXTENSIONS[mime];
  const base = (raw?.trim() ? sanitizeFileName(raw) : '').replace(/\.(jpe?g|png|webp)$/i, '') || 'Foto';
  return Array.from(base).slice(0, FILE_NAME_MAX - extension.length).join('').trimEnd() + extension;
}

/** O registro já saiu do banco (ou nem entrou): falhar aqui deixa só um arquivo órfão, que fica no log. */
export async function deletePhotoObjects(storage: ObjectStorage, log: LoggerLike, photos: readonly Pick<PhotoRecord, 'id' | 'objectKey' | 'thumbKey'>[]): Promise<void> {
  for (const photo of photos) {
    for (const key of [photo.objectKey, photo.thumbKey]) {
      await storage.delete(key).catch((err: unknown) => log.error({ err, photoId: photo.id }, 'project_photo_object_delete_failed'));
    }
  }
}
