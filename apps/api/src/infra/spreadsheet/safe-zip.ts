import { promisify } from 'node:util';
import { crc32, deflateRaw, inflateRaw } from 'node:zlib';

/**
 * Entrada `.xlsx` não confiável (ADR-020 §2). A biblioteca de leitura ignora o índice do zip e varre as entradas na ordem
 * do arquivo, então conferir o índice e entregar o arquivo original não protegeria. Aqui a API lê o índice, aplica os
 * limites, descompacta ela mesma com teto real e devolve um zip novo, sem compressão, só com os XML da planilha: macros,
 * imagens e outros anexos ficam de fora, e a biblioteca só vê o que foi conferido.
 */
export const ZIP_LIMITS = { totalBytes: 50 * 1024 * 1024, entries: 1000, ratio: 100 };

export type ZipProblem = 'not_zip' | 'invalid' | 'too_large' | 'too_many_entries' | 'ratio' | 'size_mismatch';
export class UnsafeZipError extends Error {
  constructor(readonly problem: ZipProblem) {
    super(`unsafe_zip_${problem}`);
    this.name = 'UnsafeZipError';
  }
}

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const END_SIZE = 22;
const inflate = promisify(inflateRaw) as (data: Buffer, options: { maxOutputLength: number }) => Promise<Buffer>;
const deflate = promisify(deflateRaw) as (data: Buffer) => Promise<Buffer>;

interface ZipEntry {
  name: string;
  method: number;
  compressed: number;
  size: number;
  offset: number;
}

function readIndex(zip: Buffer): ZipEntry[] {
  if (zip.length < END_SIZE || zip.readUInt32LE(0) !== LOCAL) throw new UnsafeZipError('not_zip');
  // O fim do índice pode ter um comentário de até 65.535 bytes depois.
  let end = zip.length - END_SIZE;
  const stop = Math.max(0, end - 0xffff);
  while (end >= stop && zip.readUInt32LE(end) !== END) end--;
  if (end < stop) throw new UnsafeZipError('invalid');
  const count = zip.readUInt16LE(end + 10);
  if (count > ZIP_LIMITS.entries) throw new UnsafeZipError('too_many_entries');

  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  let total = 0;
  let at = zip.readUInt32LE(end + 16);
  for (let i = 0; i < count; i++) {
    if (at + 46 > zip.length || zip.readUInt32LE(at) !== CENTRAL) throw new UnsafeZipError('invalid');
    const flags = zip.readUInt16LE(at + 8);
    const nameLength = zip.readUInt16LE(at + 28);
    const entry = {
      method: zip.readUInt16LE(at + 10),
      compressed: zip.readUInt32LE(at + 20),
      size: zip.readUInt32LE(at + 24),
      offset: zip.readUInt32LE(at + 42),
      name: zip.toString('utf8', at + 46, at + 46 + nameLength),
    };
    // Senha (bit 0), método desconhecido ou nome repetido. ZIP64 traz 0xFFFFFFFF no tamanho e cai no teto total.
    if (flags & 1 || (entry.method !== 0 && entry.method !== 8) || names.has(entry.name)) throw new UnsafeZipError('invalid');
    total += entry.size;
    if (total > ZIP_LIMITS.totalBytes) throw new UnsafeZipError('too_large');
    if (entry.size > entry.compressed * ZIP_LIMITS.ratio) throw new UnsafeZipError('ratio');
    names.add(entry.name);
    entries.push(entry);
    at += 46 + nameLength + zip.readUInt16LE(at + 30) + zip.readUInt16LE(at + 32);
  }
  return entries;
}

async function extract(zip: Buffer, entry: ZipEntry): Promise<Buffer> {
  if (entry.offset + 30 > zip.length || zip.readUInt32LE(entry.offset) !== LOCAL) throw new UnsafeZipError('invalid');
  const start = entry.offset + 30 + zip.readUInt16LE(entry.offset + 26) + zip.readUInt16LE(entry.offset + 28);
  if (start + entry.compressed > zip.length) throw new UnsafeZipError('invalid');
  const raw = zip.subarray(start, start + entry.compressed);
  let data = raw;
  if (entry.method === 8) {
    try {
      // Para no tamanho declarado, que já coube no teto: índice que mente não descompacta além dele.
      data = await inflate(raw, { maxOutputLength: Math.max(entry.size, 1) });
    } catch (error) {
      throw new UnsafeZipError((error as { code?: string }).code === 'ERR_BUFFER_TOO_LARGE' ? 'size_mismatch' : 'invalid');
    }
  }
  if (data.length !== entry.size) throw new UnsafeZipError('size_mismatch');
  return data;
}

export interface ZipFile {
  name: string;
  data: Buffer;
}

/** Zip sem compressão, com o que a leitura de planilha precisa. */
export const pack = (files: ZipFile[]): Buffer => assemble(files.map((file) => ({ ...file, body: file.data, method: 0 })));

/** Zip comprimido, para o arquivo que a pessoa baixa. */
export const packDeflated = async (files: ZipFile[]): Promise<Buffer> =>
  assemble(await Promise.all(files.map(async (file) => ({ ...file, body: await deflate(file.data), method: 8 }))));

function assemble(files: (ZipFile & { body: Buffer; method: 0 | 8 })[]): Buffer {
  const parts: Buffer[] = [];
  const index: Buffer[] = [];
  let offset = 0;
  for (const { name, data, body, method } of files) {
    const nameBytes = Buffer.from(name);
    // Campos comuns aos dois cabeçalhos: versão, flags (nome em UTF-8), método, data (1980-01-01), CRC, tamanhos e nome.
    const common = Buffer.alloc(26);
    common.writeUInt16LE(20, 0);
    common.writeUInt16LE(0x0800, 2);
    common.writeUInt16LE(method, 4);
    common.writeUInt16LE(0x21, 8);
    common.writeUInt32LE(crc32(data), 10);
    common.writeUInt32LE(body.length, 14);
    common.writeUInt32LE(data.length, 18);
    common.writeUInt16LE(nameBytes.length, 22);
    const local = Buffer.alloc(4);
    local.writeUInt32LE(LOCAL);
    parts.push(local, common, nameBytes, body);
    const head = Buffer.alloc(6);
    head.writeUInt32LE(CENTRAL);
    head.writeUInt16LE(20, 4);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    index.push(head, common, tail, nameBytes);
    offset += 30 + nameBytes.length + body.length;
  }
  const directory = Buffer.concat(index);
  const end = Buffer.alloc(END_SIZE);
  end.writeUInt32LE(END);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, directory, end]);
}

/** Confere os limites e devolve um `.xlsx` limpo. `not_zip` também para zip que não é planilha (ex.: `.docx`). */
export async function sanitizeXlsx(bytes: Uint8Array): Promise<Buffer> {
  return pack(await extractXlsx(bytes));
}

/** Os XML da planilha, já conferidos e descompactados. */
export const extractXlsx = (bytes: Uint8Array): Promise<ZipFile[]> => extractEntries(bytes, (name) => /^xl\/.*\.(xml|rels)$/.test(name));

/** O arquivo inteiro, com imagens e impressão: para o modelo que a API preenche e devolve. */
export const extractWorkbook = (bytes: Uint8Array): Promise<ZipFile[]> => extractEntries(bytes, () => true);

async function extractEntries(bytes: Uint8Array, wanted: (name: string) => boolean): Promise<ZipFile[]> {
  const zip = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const entries = readIndex(zip);
  if (!entries.some((e) => e.name === 'xl/workbook.xml')) throw new UnsafeZipError('not_zip');
  const files: ZipFile[] = [];
  for (const entry of entries) {
    if (wanted(entry.name)) files.push({ name: entry.name, data: await extract(zip, entry) });
  }
  return files;
}
