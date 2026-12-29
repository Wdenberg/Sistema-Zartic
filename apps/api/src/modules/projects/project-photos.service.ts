import { randomUUID } from 'node:crypto';
import { ImageError, type Images, type ProcessedImage } from '../../infra/images/images.js';
import { InvalidObjectKeyError, type ObjectStorage } from '../../infra/storage/object-storage.js';
import { Errors } from '../../shared/errors.js';
import { detectFileMime, MAX_FILE_BYTES, type FileDownload, type UploadedFile } from '../../shared/files.js';
import type { UserPrincipal } from '../access/principal.js';
import { deletePhotoObjects, photoDto, photoFileName, photoKeys, type LoggerLike } from './project-photos.js';
import type { PhotoRecord, ProjectRecord, ProjectsRepository, ProjectsUnitOfWork } from './projects.repository.js';
import { formatProjectNumber } from './projects.rules.js';
import { MAX_PHOTOS, MAX_PHOTOS_BYTES, type ProjectPhotoDto, type ProjectPhotosDto, type UpdatePhotoInput } from './projects.schemas.js';

const PROJECT_NOT_FOUND = 'Projeto não encontrado.';
const PHOTO_NOT_FOUND = 'Foto não encontrada.';
const PHOTO_SIZE = 'Envie uma foto de até 10 MB.';

const IMAGE_ERRORS = {
  unreadable: () => Errors.unprocessable('Não foi possível ler a foto. O arquivo pode estar corrompido.'),
  too_many_pixels: () => Errors.unprocessable('A foto passa de 50 megapixels. Envie uma versão menor.'),
  busy: () => Errors.unavailable('Muitas fotos em processamento. Tente novamente em instantes.'),
};

const photoAudit = (project: ProjectRecord, p: PhotoRecord) => ({
  projectId: project.id,
  number: formatProjectNumber(project.numberYear, project.numberSeq),
  name: p.fileName,
  mime: p.mime,
  sizeBytes: p.sizeBytes,
});

/**
 * Fotos do projeto (docs/spec/catalogo-projetos.md, RF-140 a RF-142). Valem em qualquer status (RN-129) e não mudam a
 * `revision` do projeto: quem edita os itens não recebe 409 porque outra pessoa enviou uma foto.
 */
export class ProjectPhotosService {
  constructor(
    private readonly uow: ProjectsUnitOfWork,
    private readonly storage: ObjectStorage,
    private readonly images: Images,
    private readonly log: LoggerLike,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async upload(actor: UserPrincipal, projectId: string, file: UploadedFile): Promise<ProjectPhotoDto> {
    const org = actor.organizationId;
    if (!(await this.uow.repo.find(org, projectId))) throw Errors.notFound(PROJECT_NOT_FOUND);
    if (file.bytes.length === 0) throw Errors.validation(PHOTO_SIZE, { fields: [{ field: 'body.file', message: PHOTO_SIZE }] });
    if (file.bytes.length > MAX_FILE_BYTES) throw Errors.payloadTooLarge(PHOTO_SIZE);
    const mime = detectFileMime(file.bytes);
    if (!mime || mime === 'application/pdf') throw Errors.unsupportedMediaType('Formato não aceito. Use JPG, PNG ou WebP.');
    // Recusa cedo, sem gastar o tratamento; a conferência que vale é a da transação.
    checkLimits(await this.uow.repo.listPhotos(org, projectId), 0);

    const image = await this.processImage(file.bytes, mime);
    if (image.bytes.length > MAX_FILE_BYTES) throw Errors.unprocessable('A foto passa de 10 MB depois de tratada. Envie uma versão menor ou em JPG.');

    const id = randomUUID();
    const row: PhotoRecord = {
      id,
      organizationId: org,
      projectId,
      ...photoKeys(org, projectId, id),
      fileName: photoFileName(file.filename, mime),
      mime,
      sizeBytes: image.bytes.length,
      width: image.width,
      height: image.height,
      includeInProposal: false,
      sortOrder: 0,
      uploadedBy: actor.userId,
      createdAt: this.clock(),
    };
    try {
      await this.storageCall('put', id, () => this.storage.put(row.objectKey, image.bytes, mime));
      await this.storageCall('put', id, () => this.storage.put(row.thumbKey, image.thumb, 'image/webp'));
      return await this.uow.run(async ({ repo, audit }) => {
        // RN-140: com o projeto travado, dois envios simultâneos não passam do limite.
        const { project, photos } = await this.lock(repo, org, projectId);
        checkLimits(photos, row.sizeBytes);
        const saved = await repo.insertPhoto({ ...row, sortOrder: photos.length });
        await audit(actor, { action: 'project.photo_uploaded', entityType: 'project_photo', entityId: id, after: photoAudit(project, saved) });
        return photoDto(saved);
      });
    } catch (error) {
      await deletePhotoObjects(this.storage, this.log, [row]);
      throw error;
    }
  }

  async update(actor: UserPrincipal, projectId: string, photoId: string, input: UpdatePhotoInput): Promise<ProjectPhotoDto> {
    const org = actor.organizationId;
    return this.uow.run(async ({ repo }) => {
      const { photos } = await this.lock(repo, org, projectId);
      if (!photos.some((p) => p.id === photoId)) throw Errors.notFound(PHOTO_NOT_FOUND);
      if (input.includeInProposal !== undefined) await repo.setPhotoInProposal(org, projectId, photoId, input.includeInProposal);
      if (input.sortOrder !== undefined) {
        const ids = photos.map((p) => p.id).filter((id) => id !== photoId);
        ids.splice(input.sortOrder, 0, photoId);
        await repo.setPhotoOrder(org, projectId, ids);
      }
      const saved = await repo.findPhoto(org, projectId, photoId);
      if (!saved) throw Errors.notFound(PHOTO_NOT_FOUND);
      return photoDto(saved);
    });
  }

  async reorder(actor: UserPrincipal, projectId: string, photoIds: string[]): Promise<ProjectPhotosDto> {
    const org = actor.organizationId;
    return this.uow.run(async ({ repo }) => {
      const { photos } = await this.lock(repo, org, projectId);
      const sent = new Set(photoIds);
      if (sent.size !== photoIds.length || sent.size !== photos.length || !photos.every((p) => sent.has(p.id))) {
        throw Errors.unprocessable('As fotos do projeto mudaram. Recarregue e ordene de novo.');
      }
      await repo.setPhotoOrder(org, projectId, photoIds);
      return { items: (await repo.listPhotos(org, projectId)).map(photoDto) };
    });
  }

  async delete(actor: UserPrincipal, projectId: string, photoId: string): Promise<void> {
    const org = actor.organizationId;
    const removed = await this.uow.run(async ({ repo, audit }) => {
      const { project, photos } = await this.lock(repo, org, projectId);
      const photo = photos.find((p) => p.id === photoId);
      if (!photo) throw Errors.notFound(PHOTO_NOT_FOUND);
      await repo.deletePhoto(org, projectId, photoId);
      await repo.setPhotoOrder(org, projectId, photos.filter((p) => p !== photo).map((p) => p.id));
      await audit(actor, { action: 'project.photo_deleted', entityType: 'project_photo', entityId: photoId, before: photoAudit(project, photo) });
      return photo;
    });
    await deletePhotoObjects(this.storage, this.log, [removed]);
  }

  /** RF-142. */
  async open(actor: UserPrincipal, projectId: string, photoId: string, version: 'original' | 'thumb'): Promise<FileDownload> {
    const photo = await this.uow.repo.findPhoto(actor.organizationId, projectId, photoId);
    if (!photo) throw Errors.notFound(PHOTO_NOT_FOUND);
    const thumb = version === 'thumb';
    const object = await this.storageCall('get', photoId, () => this.storage.get(thumb ? photo.thumbKey : photo.objectKey));
    if (!object) {
      this.log.warn({ photoId, version }, 'project_photo_object_missing');
      throw Errors.notFound('Foto não disponível.');
    }
    return { body: object.body, size: object.size, ...(thumb ? { mime: 'image/webp', name: photoFileName(photo.fileName, 'image/webp') } : { mime: photo.mime, name: photo.fileName }) };
  }

  // ───────────────────────────── apoio ─────────────────────────────

  private async lock(repo: ProjectsRepository, organizationId: string, projectId: string) {
    const project = await repo.find(organizationId, projectId, { forUpdate: true });
    if (!project) throw Errors.notFound(PROJECT_NOT_FOUND);
    return { project, photos: await repo.listPhotos(organizationId, projectId) };
  }

  private async processImage(bytes: Uint8Array, mime: PhotoRecord['mime']): Promise<ProcessedImage> {
    try {
      return await this.images.process(bytes, mime);
    } catch (error) {
      if (!(error instanceof ImageError)) throw error;
      this.log.warn({ err: error, mime, sizeBytes: bytes.length }, 'project_photo_rejected');
      throw IMAGE_ERRORS[error.code]();
    }
  }

  /** Falha do armazenamento → 503. Chave inválida é erro de programação e continua 500. */
  private async storageCall<T>(op: 'put' | 'get', photoId: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (err) {
      if (err instanceof InvalidObjectKeyError) throw err;
      this.log.error({ err, op, photoId }, 'project_photo_storage_failed');
      throw Errors.unavailable('Armazenamento de arquivos indisponível. Tente novamente.');
    }
  }
}

/** RN-140. */
function checkLimits(photos: readonly PhotoRecord[], addedBytes: number): void {
  if (photos.length >= MAX_PHOTOS) throw Errors.unprocessable(`Limite de ${MAX_PHOTOS} fotos por projeto.`);
  if (photos.reduce((sum, p) => sum + p.sizeBytes, addedBytes) > MAX_PHOTOS_BYTES) throw Errors.unprocessable('As fotos do projeto passam de 1 GB. Remova alguma antes de enviar outra.');
}
