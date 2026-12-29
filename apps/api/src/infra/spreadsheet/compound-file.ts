/**
 * Arquivo composto da Microsoft ([MS-CFB]), o envelope do `.xlsx` com senha. A leitura serve a qualquer arquivo com os
 * fluxos na raiz; a escrita monta só a árvore de um arquivo cifrado ([MS-OFFCRYPTO] §2.3.4), que é sempre a mesma.
 */
const SIGNATURE = Buffer.from('d0cf11e0a1b11ae1', 'hex');
const SECTOR = 512;
const MINI_SECTOR = 64;
/** Fluxo menor que isto fica nos setores pequenos. */
const MINI_LIMIT = 4096;
const ENTRY = 128;
const HEADER_FAT_SLOTS = 109;
const FREE = -1;
const END_OF_CHAIN = -2;
const FAT_SECTOR = -3;

export const isCompoundFile = (bytes: Uint8Array) => SIGNATURE.every((byte, i) => bytes[i] === byte);

/** Os fluxos do arquivo, pelo nome. Lança `RangeError` ou `Error` se a estrutura estiver quebrada. */
export function readCompoundFile(file: Buffer): Map<string, Buffer> {
  if (!isCompoundFile(file)) throw new Error('compound_file_signature');
  const size = 1 << file.readUInt16LE(30);
  const sector = (n: number) => {
    const start = (n + 1) * size;
    if (n < 0 || start >= file.length) throw new RangeError('compound_file_sector');
    return file.subarray(start, start + size);
  };
  const ints = (data: Buffer) => Array.from({ length: Math.floor(data.length / 4) }, (_, i) => data.readInt32LE(i * 4));
  const follow = (start: number, table: number[], piece: (n: number) => Buffer) => {
    const parts: Buffer[] = [];
    for (let n = start; n >= 0; n = table[n] ?? END_OF_CHAIN) {
      if (parts.length > table.length) throw new RangeError('compound_file_loop');
      parts.push(piece(n));
    }
    return Buffer.concat(parts);
  };

  const fatSectors = ints(file.subarray(76, 76 + HEADER_FAT_SLOTS * 4)).filter((n) => n >= 0);
  for (let next = file.readInt32LE(68), left = file.length / size; next >= 0 && left > 0; left--) {
    const extra = ints(sector(next));
    next = extra.pop() ?? END_OF_CHAIN;
    fatSectors.push(...extra.filter((n) => n >= 0));
  }
  const fat = fatSectors.flatMap((n) => ints(sector(n)));
  const directory = follow(file.readInt32LE(48), fat, sector);
  const miniFat = ints(follow(file.readInt32LE(60), fat, sector));
  // A primeira entrada é a raiz, que guarda os setores pequenos.
  const mini = follow(directory.readInt32LE(116), fat, sector);

  const streams = new Map<string, Buffer>();
  for (let at = 0; at + ENTRY <= directory.length; at += ENTRY) {
    if (directory[at + 66] !== 2) continue;
    const name = directory.toString('utf16le', at, at + Math.max(0, directory.readUInt16LE(at + 64) - 2));
    const start = directory.readInt32LE(at + 116);
    const length = directory.readUInt32LE(at + 120);
    const data = length < MINI_LIMIT ? follow(start, miniFat, (n) => mini.subarray(n * MINI_SECTOR, (n + 1) * MINI_SECTOR)) : follow(start, fat, sector);
    if (data.length < length) throw new RangeError('compound_file_stream');
    streams.set(name, data.subarray(0, length));
  }
  return streams;
}

/** Texto UTF-16 precedido do tamanho em bytes, completado até múltiplo de 4 ([MS-OFFCRYPTO] §2.1.2). */
function lengthPrefixed(text: string): Buffer {
  const data = Buffer.from(text, 'utf16le');
  const out = Buffer.alloc(4 + Math.ceil(data.length / 4) * 4);
  out.writeUInt32LE(data.length);
  data.copy(out, 4);
  return out;
}
const words = (...values: number[]) => {
  const out = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => out.writeUInt32LE(value, i * 4));
  return out;
};
const DATA_SPACE = lengthPrefixed('StrongEncryptionDataSpace');
const TRANSFORM = lengthPrefixed('StrongEncryptionTransform');
const TRANSFORM_ID = lengthPrefixed('{FF9A3F03-56EF-4613-BDD5-5A41C1D07246}');
const mapEntry = Buffer.concat([words(1, 0), lengthPrefixed('EncryptedPackage'), DATA_SPACE]);

const NONE = -1;
/** A árvore do Excel: vizinhos e filho são posições nesta lista, e `red` é a cor na árvore rubro-negra. */
const treeOf = (info: Buffer, encrypted: Buffer) =>
  [
    { name: 'Root Entry', type: 5, red: true, left: NONE, right: NONE, child: 10 },
    { name: 'EncryptedPackage', type: 2, red: true, left: NONE, right: NONE, child: NONE, data: encrypted },
    { name: '\u0006DataSpaces', type: 1, red: true, left: NONE, right: NONE, child: 4 },
    { name: 'Version', type: 2, red: false, left: NONE, right: NONE, child: NONE, data: Buffer.concat([lengthPrefixed('Microsoft.Container.DataSpaces'), words(1, 1, 1)]) },
    { name: 'DataSpaceMap', type: 2, red: false, left: 3, right: 5, child: NONE, data: Buffer.concat([words(8, 1, mapEntry.length + 4), mapEntry]) },
    { name: 'DataSpaceInfo', type: 1, red: false, left: NONE, right: 7, child: 6 },
    { name: 'StrongEncryptionDataSpace', type: 2, red: false, left: NONE, right: NONE, child: NONE, data: Buffer.concat([words(8, 1), TRANSFORM]) },
    { name: 'TransformInfo', type: 1, red: true, left: NONE, right: NONE, child: 8 },
    { name: 'StrongEncryptionTransform', type: 1, red: false, left: NONE, right: NONE, child: 9 },
    {
      name: '\u0006Primary',
      type: 2,
      red: false,
      left: NONE,
      right: NONE,
      child: NONE,
      data: Buffer.concat([words(8 + TRANSFORM_ID.length, 1), TRANSFORM_ID, lengthPrefixed('Microsoft.Container.EncryptionTransform'), words(1, 1, 1, 0, 0, 0, 4)]),
    },
    { name: 'EncryptionInfo', type: 2, red: false, left: 2, right: 1, child: NONE, data: info },
  ] as { name: string; type: number; red: boolean; left: number; right: number; child: number; data?: Buffer }[];

/** Envelope do `.xlsx` cifrado, com os dois fluxos informados e os que descrevem a cifra. */
export function writeEncryptedCompoundFile(info: Buffer, encrypted: Buffer): Buffer {
  const tree = treeOf(info, encrypted);
  const fat: number[] = [];
  const body: Buffer[] = [];
  const padded = (data: Buffer, unit: number) => Buffer.concat([data, Buffer.alloc((unit - (data.length % unit)) % unit)]);
  const chain = (table: number[], length: number) => {
    const first = table.length;
    for (let i = 1; i <= length; i++) table.push(i === length ? END_OF_CHAIN : first + i);
    return first;
  };
  const place = (data: Buffer) => {
    const sectors = padded(data, SECTOR);
    body.push(sectors);
    return chain(fat, sectors.length / SECTOR);
  };
  const toBytes = (values: number[]) => {
    const out = Buffer.alloc(Math.ceil(values.length / (SECTOR / 4)) * SECTOR, 0xff);
    values.forEach((value, i) => out.writeInt32LE(value, i * 4));
    return out;
  };

  const miniFat: number[] = [];
  const mini: Buffer[] = [];
  const starts = tree.map(({ data }) => {
    if (!data) return 0;
    if (data.length >= MINI_LIMIT) return place(data);
    const sectors = padded(data, MINI_SECTOR);
    mini.push(sectors);
    return chain(miniFat, sectors.length / MINI_SECTOR);
  });
  const miniStream = Buffer.concat(mini);
  starts[0] = place(miniStream);
  const miniFatBytes = toBytes(miniFat);
  const miniFatStart = place(miniFatBytes);

  const directory = Buffer.alloc(Math.ceil(tree.length / (SECTOR / ENTRY)) * SECTOR);
  for (let at = 0; at < directory.length; at += ENTRY) {
    const i = at / ENTRY;
    const entry = tree[i];
    if (entry) {
      directory.write(entry.name, at, 'utf16le');
      directory.writeUInt16LE((entry.name.length + 1) * 2, at + 64);
      directory[at + 66] = entry.type;
      directory[at + 67] = entry.red ? 0 : 1;
      directory.writeInt32LE(starts[i] ?? 0, at + 116);
      directory.writeUInt32LE(i === 0 ? miniStream.length : (entry.data?.length ?? 0), at + 120);
    }
    directory.writeInt32LE(entry?.left ?? NONE, at + 68);
    directory.writeInt32LE(entry?.right ?? NONE, at + 72);
    directory.writeInt32LE(entry?.child ?? NONE, at + 76);
  }
  const directoryStart = place(directory);

  // A tabela de setores também ocupa setores, que ela mesma registra.
  const perSector = SECTOR / 4;
  let fatCount = 0;
  while (fatCount * perSector < fat.length + fatCount) fatCount++;
  if (fatCount > HEADER_FAT_SLOTS) throw new RangeError('compound_file_too_large');
  const fatStart = fat.length;
  for (let i = 0; i < fatCount; i++) fat.push(FAT_SECTOR);

  const header = Buffer.alloc(SECTOR);
  SIGNATURE.copy(header);
  header.writeUInt16LE(0x3e, 24);
  header.writeUInt16LE(3, 26);
  header.writeUInt16LE(0xfffe, 28);
  header.writeUInt16LE(9, 30);
  header.writeUInt16LE(6, 32);
  header.writeUInt32LE(fatCount, 44);
  header.writeInt32LE(directoryStart, 48);
  header.writeUInt32LE(MINI_LIMIT, 56);
  header.writeInt32LE(miniFatStart, 60);
  header.writeUInt32LE(miniFatBytes.length / SECTOR, 64);
  header.writeInt32LE(END_OF_CHAIN, 68);
  for (let i = 0; i < HEADER_FAT_SLOTS; i++) header.writeInt32LE(i < fatCount ? fatStart + i : FREE, 76 + i * 4);
  return Buffer.concat([header, ...body, toBytes(fat)]);
}
