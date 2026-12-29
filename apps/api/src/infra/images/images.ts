import sharp from 'sharp';
import { MAX_FILE_BYTES, type UploadMime } from '../../shared/files.js';

/**
 * Tratamento de fotos enviadas (ADR-020 §2, RN-141). A imagem é sempre decodificada e regravada: a rotação do EXIF vira
 * pixel, a cor vai para sRGB e nenhum metadado (EXIF, GPS, XMP, IPTC, ICC) passa para o arquivo gravado.
 */
export type ImageMime = Exclude<UploadMime, 'application/pdf'>;

export interface ProcessedImage {
  bytes: Uint8Array;
  width: number;
  height: number;
  /** WebP, até `THUMB_SIDE` no maior lado. */
  thumb: Uint8Array;
}

export interface Images {
  process(bytes: Uint8Array, mime: ImageMime): Promise<ProcessedImage>;
  /** Cópia reduzida em JPEG, para o PDF. Transparência vira branco. */
  toJpeg(bytes: Uint8Array, maxSide: number): Promise<Uint8Array>;
}

export type ImageErrorCode = 'unreadable' | 'too_many_pixels' | 'busy';
export class ImageError extends Error {
  constructor(readonly code: ImageErrorCode, options?: ErrorOptions) {
    super(code, options);
    this.name = 'ImageError';
  }
}

/** Cabe foto de celular de 50 MP (8160 × 6120). Um arquivo pequeno pode declarar muito mais que isso. */
export const MAX_IMAGE_PIXELS = 50_000_000;
/** Acima disto a foto é tratada sozinha: decodificada, uma de 48 MP ocupa centenas de MB. */
const LARGE_IMAGE_PIXELS = 20_000_000;
export const THUMB_SIDE = 400;
const TIMEOUT_SECONDS = 30;

// O sharp usa a `libvips` inteira, que lê dezenas de formatos. Só os três aceitos ficam ligados, e só a partir da memória.
sharp.block({ operation: ['VipsForeignLoad'] });
sharp.unblock({ operation: ['VipsForeignLoadJpegBuffer', 'VipsForeignLoadPngBuffer', 'VipsForeignLoadWebpBuffer'] });
// Cada foto é única: o cache só seguraria memória. Uma thread por foto; quantas fotos por vez é o `SharpImages` que decide.
sharp.cache(false);
sharp.concurrency(1);

export class SharpImages implements Images {
  private used = 0;
  private readonly waiting: { weight: number; start: () => void }[] = [];

  constructor(private readonly opts: { concurrency: number; maxWaiting: number } = { concurrency: 2, maxWaiting: 20 }) {}

  process(bytes: Uint8Array, mime: ImageMime): Promise<ProcessedImage> {
    return this.run(bytes, () => convert(bytes, mime));
  }

  toJpeg(bytes: Uint8Array, maxSide: number): Promise<Uint8Array> {
    return this.run(bytes, () =>
      upright(bytes).resize(maxSide, maxSide, { fit: 'inside', withoutEnlargement: true }).flatten({ background: '#ffffff' }).jpeg({ quality: 72 }).toBuffer(),
    );
  }

  private async run<T>(bytes: Uint8Array, work: () => Promise<T>): Promise<T> {
    // Só o cabeçalho: barato, fora da fila.
    const pixels = await readPixels(bytes);
    const weight = pixels > LARGE_IMAGE_PIXELS ? this.opts.concurrency : 1;
    await this.acquire(weight);
    try {
      return await work();
    } catch (error) {
      throw toImageError(error);
    } finally {
      this.used -= weight;
      this.startNext();
    }
  }

  private async acquire(weight: number): Promise<void> {
    // Cada espera segura até 10 MB na memória.
    if (this.waiting.length >= this.opts.maxWaiting) throw new ImageError('busy');
    await new Promise<void>((start) => {
      this.waiting.push({ weight, start });
      this.startNext();
    });
  }

  /** Na ordem de chegada: uma foto grande espera as da frente e não é ultrapassada. */
  private startNext(): void {
    for (let next = this.waiting[0]; next && this.used + next.weight <= this.opts.concurrency; next = this.waiting[0]) {
      this.waiting.shift();
      this.used += next.weight;
      next.start();
    }
  }
}

// `failOn: 'error'`: recusa arquivo corrompido ou cortado, mas aceita os avisos comuns em JPEG de celular.
const open = (bytes: Uint8Array) => sharp(bytes, { limitInputPixels: MAX_IMAGE_PIXELS, failOn: 'error' });

const upright = (bytes: Uint8Array) => open(bytes).autoOrient().toColourspace('srgb').timeout({ seconds: TIMEOUT_SECONDS });

async function readPixels(bytes: Uint8Array): Promise<number> {
  try {
    const { width, height } = await open(bytes).metadata();
    if (width * height > MAX_IMAGE_PIXELS) throw new ImageError('too_many_pixels');
    return width * height;
  } catch (error) {
    throw toImageError(error);
  }
}

async function convert(bytes: Uint8Array, mime: ImageMime): Promise<ProcessedImage> {
  const thumb = await upright(bytes).resize(THUMB_SIDE, THUMB_SIDE, { fit: 'inside', withoutEnlargement: true }).webp({ quality: 75 }).toBuffer();
  const encode = (quality: number) => {
    const image = upright(bytes);
    const encoded = mime === 'image/jpeg' ? image.jpeg({ quality }) : mime === 'image/webp' ? image.webp({ quality }) : image.png();
    return encoded.toBuffer({ resolveWithObject: true });
  };
  let full = await encode(90);
  // Uma foto já bem comprimida pode crescer ao ser regravada. PNG não tem qualidade a baixar.
  if (full.data.length > MAX_FILE_BYTES && mime !== 'image/png') full = await encode(75);
  return { bytes: full.data, width: full.info.width, height: full.info.height, thumb };
}

function toImageError(error: unknown): ImageError {
  if (error instanceof ImageError) return error;
  const tooMany = error instanceof Error && /pixel limit/i.test(error.message);
  return new ImageError(tooMany ? 'too_many_pixels' : 'unreadable', { cause: error });
}
