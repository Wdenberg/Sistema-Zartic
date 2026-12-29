import { randomBytes } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';

/** Um PNG de verdade, de uma cor só: a API lê e regrava cada foto. */
export const png = (name: string, color: readonly [number, number, number]) => encode(name, (width) => Buffer.alloc(width * 3, Buffer.from(color)), 320, 240);
/** Ruído, que não comprime: cerca de 9 MB, para a API demorar a preparar. */
export const noise = (name: string) => encode(name, (width) => randomBytes(width * 3), 2000, 1500);

function encode(name: string, row: (width: number) => Buffer, width: number, height: number) {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const size = Buffer.alloc(4);
    size.writeUInt32BE(data.length);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc32(body));
    return Buffer.concat([size, body, sum]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  const pixels = Buffer.alloc(height * (1 + width * 3));
  for (let y = 0; y < height; y++) pixels.set(row(width), y * (1 + width * 3) + 1);
  const buffer = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(pixels, { level: 1 })), chunk('IEND', Buffer.alloc(0))]);
  return { name, mimeType: 'image/png', buffer };
}
