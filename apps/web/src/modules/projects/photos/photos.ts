import type { Photo } from '../api.ts';

/** Regras puras das fotos (`docs/spec/catalogo-projetos.md` §4.4). A API confere tudo de novo. */

export const MAX_PHOTOS = 200;
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
/** P1: acima disso, a exportação do PDF é recusada. */
export const MAX_PROPOSAL_PHOTOS = 24;
export const ACCEPT = '.jpg,.jpeg,.png,.webp';

const HEIC = 'Formato HEIC (iPhone) não é aceito. Converta para JPEG ou, no iPhone, use Ajustes › Câmera › Formatos › Mais compatível.';

/** O que a tela recusa antes de enviar. O tipo verdadeiro é o dos primeiros bytes, e quem confere é a API. */
export function photoProblem(file: Pick<File, 'name' | 'type' | 'size'>): string | null {
  const extension = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase() ?? '';
  if (/^image\/hei[cf]/.test(file.type) || ['heic', 'heif'].includes(extension)) return HEIC;
  if (!['jpg', 'jpeg', 'png', 'webp'].includes(extension) && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return 'Use uma foto JPEG, PNG ou WebP.';
  if (file.size === 0) return 'O arquivo está vazio.';
  if (file.size > MAX_FILE_BYTES) return 'A foto passa de 10 MB.';
  return null;
}

export type Refused = { name: string; reason: string };

/** Separa o que entra na fila do que não entra. `free`: as vagas do projeto, já sem as fotos na fila. */
export function selectPhotos(files: readonly File[], free: number): { accepted: File[]; refused: Refused[] } {
  const accepted: File[] = [];
  const refused: Refused[] = [];
  for (const file of files) {
    const reason = photoProblem(file) ?? (accepted.length >= free ? `Sem vaga: o limite é de ${MAX_PHOTOS} fotos por projeto.` : null);
    if (reason) refused.push({ name: file.name, reason });
    else accepted.push(file);
  }
  return { accepted, refused };
}

/** Tira a foto do lugar e a põe na posição `to`, como a API faz com `sortOrder`. */
export function movePhoto(photos: readonly Photo[], id: string, to: number): Photo[] {
  const photo = photos.find((p) => p.id === id);
  if (!photo) return [...photos];
  const rest = photos.filter((p) => p !== photo);
  rest.splice(Math.max(0, to), 0, photo);
  return rest.map((p, sortOrder) => ({ ...p, sortOrder }));
}

/**
 * Onde pôr a foto que acabou de chegar para o lote ficar na ordem escolhida: três envios ao mesmo tempo terminam em
 * qualquer ordem. `sequence` é a ordem de escolha das fotos desta visita. No fim, se nenhuma posterior chegou antes.
 */
export function arrivalIndex(photos: readonly Photo[], sequence: ReadonlyMap<string, number>, own: number): number {
  const at = photos.findIndex((photo) => (sequence.get(photo.id) ?? 0) > own);
  return at < 0 ? photos.length : at;
}

const stem = (name: string) => name.normalize('NFC').replace(/\p{Cc}/gu, '').replace(/\s+/g, ' ').trim().replace(/\.(jpe?g|png|webp)$/i, '').trimEnd();
/** A API guarda o nome enviado, com a extensão do tipo verdadeiro: a comparação ignora a extensão. */
export const sameName = (a: string, b: string) => stem(a) === stem(b);

/** `1572864` → `1,5 MB`; abaixo de 1 MB, em KB. */
export const formatSize = (bytes: number) =>
  bytes > 0 && bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} KB` : `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
