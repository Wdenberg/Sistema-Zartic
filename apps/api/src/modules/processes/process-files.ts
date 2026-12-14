import type { ProcessFileMime } from './processes.schemas.js';

/** RN-46 (limites da versão Sites). O corpo multipart aceita até 11 MB (SPEC §8.1) para caber o arquivo e o envelope. */
export const MAX_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_FILES_PER_STEP = 30;
export const MAX_UPLOAD_BODY_BYTES = 11 * 1024 * 1024;
/** `process_files.name` é varchar(180). */
export const FILE_NAME_MAX = 180;
const DEFAULT_FILE_NAME = 'Documento';

const startsWith = (bytes: Uint8Array, signature: readonly number[], offset = 0) =>
  bytes.length >= offset + signature.length && signature.every((b, i) => bytes[offset + i] === b);

const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

/**
 * RN-46: o tipo vem dos primeiros bytes, nunca da extensão nem do `Content-Type` enviado pelo navegador.
 * Assinaturas da versão Sites: `%PDF-`, PNG (8 bytes), JPEG (`FF D8 FF`) e WebP (`RIFF....WEBP`).
 */
export function detectFileMime(bytes: Uint8Array): ProcessFileMime | null {
  if (startsWith(bytes, ascii('%PDF-'))) return 'application/pdf';
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (startsWith(bytes, ascii('RIFF')) && startsWith(bytes, ascii('WEBP'), 8)) return 'image/webp';
  return null;
}

// Controles C0/C1 e marcas de direção (permitem disfarçar a extensão: "fatura\u202Efdp.exe").
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * Nome exibido e usado no download. Vem do cliente, então é só um rótulo: nunca vira caminho nem chave
 * (a chave usa IDs do servidor). Fica o último segmento do caminho, sem caracteres de controle, com espaços
 * normalizados e até 180 caracteres (a versão Sites também cortava). Vazio → "Documento".
 */
export function sanitizeFileName(raw: string | undefined | null): string {
  const base = (raw ?? '').split(/[\\/]/).pop() ?? '';
  const clean = base.normalize('NFC').replace(UNSAFE_CHARS, '').replace(/\s+/g, ' ').trim();
  const chars = Array.from(clean);
  const cut = chars.length > FILE_NAME_MAX ? chars.slice(0, FILE_NAME_MAX).join('').trimEnd() : clean;
  return cut || DEFAULT_FILE_NAME;
}

/** RFC 5987: `encodeURIComponent` ainda deixa passar `'()*`, que têm significado no parâmetro estendido. */
const encodeRfc5987 = (value: string) => encodeURIComponent(value).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

/**
 * `Content-Disposition` do download: sempre anexo (o navegador não abre o arquivo na origem da API).
 * `filename` em ASCII como alternativa e `filename*` com o nome original em UTF-8 (RFC 6266).
 */
export function attachmentDisposition(name: string): string {
  const safe = sanitizeFileName(name);
  const fallback = safe.replace(/[^\x20-\x7e]|["\\%]/g, '_');
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encodeRfc5987(safe)}`;
}

/** Chave no armazenamento (ADR-010/015): só IDs gerados pelo servidor, nunca o nome do arquivo. */
export const processFileKey = (organizationId: string, runId: string, fileId: string) => `processes/${organizationId}/${runId}/${fileId}`;
