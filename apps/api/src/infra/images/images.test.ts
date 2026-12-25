import { randomBytes } from 'node:crypto';
import { deflateSync, crc32 } from 'node:zlib';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { makePhoto, metadataIn } from '../../../test/fixtures/photo.js';
import { MAX_FILE_BYTES } from '../../shared/files.js';
import { MAX_IMAGE_PIXELS, SharpImages, type ImageErrorCode, type ImageMime } from './images.js';

const images = new SharpImages();
const FORMATS = [['jpeg', 'image/jpeg'], ['png', 'image/png'], ['webp', 'image/webp']] as const;

const pixel = async (bytes: Uint8Array, left: number, top: number) => [...(await sharp(bytes).removeAlpha().extract({ left, top, width: 1, height: 1 }).raw().toBuffer())];
const isRed = ([r = 0, , b = 0]: number[]) => r > 150 && b < 100;
const isBlue = ([r = 0, , b = 0]: number[]) => b > 150 && r < 100;
const codeOf = (bytes: Uint8Array, mime: ImageMime = 'image/jpeg', from = images): Promise<ImageErrorCode | 'ok'> => from.process(bytes, mime).then(() => 'ok' as const, (e: { code: ImageErrorCode }) => e.code);

/** PNG de poucos bytes que declara o tamanho pedido. */
function hugePng(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 0, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.alloc(1000))), chunk('IEND', Buffer.alloc(0))]);
}

describe('tratamento de fotos (RN-141)', () => {
  it.each(FORMATS)('%s com GPS, XMP e perfil de cor: nenhum metadado na foto nem na miniatura', async (format, mime) => {
    const source = await makePhoto({ format, gps: true, profile: 'p3', width: 900, height: 600 });
    expect(await metadataIn(source)).toEqual(expect.arrayContaining(['exif', 'icc', 'xmp', 'CameraFicticia']));
    const out = await images.process(source, mime);
    expect(await metadataIn(out.bytes)).toEqual([]);
    expect(await metadataIn(out.thumb)).toEqual([]);
    expect(await sharp(out.bytes).metadata()).toMatchObject({ format, space: 'srgb', width: 900, height: 600 });
    expect(await sharp(out.thumb).metadata()).toMatchObject({ format: 'webp', width: 400, height: 267 });
  });

  it('a rotação do EXIF vira pixel, na foto e na miniatura', async () => {
    // Orientação 6: girar 90° no sentido horário. A esquerda (vermelha) vai para cima.
    const out = await images.process(await makePhoto({ orientation: 6 }), 'image/jpeg');
    expect([out.width, out.height]).toEqual([40, 60]);
    for (const bytes of [out.bytes, out.thumb]) {
      expect(isRed(await pixel(bytes, 20, 5))).toBe(true);
      expect(isBlue(await pixel(bytes, 20, 55))).toBe(true);
    }
  });

  it('perfil Display P3 é convertido para sRGB: a cor muda de número para continuar igual na tela', async () => {
    const source = await sharp({ create: { width: 20, height: 20, channels: 3, background: { r: 200, g: 80, b: 60 } } }).withIccProfile('p3').png().toBuffer();
    const raw = [...(await sharp(source, { ignoreIcc: true }).extract({ left: 5, top: 5, width: 1, height: 1 }).raw().toBuffer())];
    const converted = await pixel((await images.process(source, 'image/png')).bytes, 5, 5);
    expect(raw).not.toEqual(converted);
    [200, 80, 60].forEach((value, i) => expect(Math.abs((converted[i] ?? 0) - value)).toBeLessThanOrEqual(3));
  });

  it('cópia para o PDF: JPEG reduzido, sem metadado e com a transparência em branco', async () => {
    const clear = await sharp({ create: { width: 900, height: 300, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } }).png().toBuffer();
    const jpeg = await images.toJpeg(clear, 300);
    expect(await sharp(jpeg).metadata()).toMatchObject({ format: 'jpeg', width: 300, height: 100 });
    expect(await pixel(jpeg, 150, 50)).toEqual([255, 255, 255]);
    expect(await metadataIn(await images.toJpeg(await makePhoto({ gps: true, profile: 'p3', format: 'webp' }), 300))).toEqual([]);
  });

  it('foto pequena não é ampliada na miniatura', async () => {
    const { thumb } = await images.process(await makePhoto(), 'image/jpeg');
    expect(await sharp(thumb).metadata()).toMatchObject({ width: 60, height: 40 });
  });

  it('arquivo de poucos bytes que declara pixels demais é recusado sem decodificar', async () => {
    const side = Math.ceil(Math.sqrt(MAX_IMAGE_PIXELS)) + 1;
    const bomb = hugePng(side, side);
    expect(bomb.length).toBeLessThan(200);
    expect(await codeOf(bomb, 'image/png')).toBe('too_many_pixels');
  });

  it('corrompido, cortado ou de outro formato é recusado', async () => {
    const photo = await makePhoto({ width: 800, height: 600 });
    expect(await codeOf(Buffer.from([0xff, 0xd8, 0xff, 0, 1, 2, 3]))).toBe('unreadable');
    expect(await codeOf(photo.subarray(0, photo.length / 2))).toBe('unreadable');
    // SVG e GIF são lidos pela libvips, mas ficam desligados.
    expect(await codeOf(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>'))).toBe('unreadable');
    expect(await codeOf(Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64'))).toBe('unreadable');
  });

  it('foto grande que cresce ao ser regravada baixa a qualidade para caber em 10 MB', async () => {
    const [width, height] = [4800, 3752];
    const noise = randomBytes((width / 2) * (height / 2) * 3);
    const source = await sharp(noise, { raw: { width: width / 2, height: height / 2, channels: 3 } }).resize(width, height, { kernel: 'nearest' }).jpeg({ quality: 70 }).toBuffer();
    const at90 = await sharp(source).jpeg({ quality: 90 }).toBuffer();
    expect([source.length <= MAX_FILE_BYTES, at90.length > MAX_FILE_BYTES]).toEqual([true, true]);
    const out = await images.process(source, 'image/jpeg');
    expect(out.bytes.length).toBeLessThanOrEqual(MAX_FILE_BYTES);
    expect([out.width, out.height]).toEqual([width, height]);
  });

  it('fila limitada: o excedente é recusado, e um erro no tratamento devolve a vaga', async () => {
    const small = new SharpImages({ concurrency: 1, maxWaiting: 1 });
    const photo = await makePhoto({ width: 1600, height: 1200 });
    const results = await Promise.all([1, 2, 3, 4].map(() => codeOf(photo, 'image/jpeg', small)));
    expect(results.sort()).toEqual(['busy', 'busy', 'ok', 'ok']);
    // O cabeçalho é válido; o erro só aparece ao decodificar, já com a vaga ocupada.
    for (let i = 0; i < 3; i++) expect(await codeOf(photo.subarray(0, photo.length / 2), 'image/jpeg', small)).toBe('unreadable');
    expect(await codeOf(photo, 'image/jpeg', small)).toBe('ok');
  });
});
