import sharp from 'sharp';

type Rgb = { r: number; g: number; b: number };
const RED: Rgb = { r: 220, g: 20, b: 20 };
const BLUE: Rgb = { r: 20, g: 20, b: 220 };

/** Foto fictícia: metade esquerda vermelha, metade direita azul. */
export async function makePhoto(opts: { width?: number; height?: number; format?: 'jpeg' | 'png' | 'webp'; orientation?: number; gps?: boolean; profile?: string } = {}): Promise<Buffer> {
  const { width = 60, height = 40, format = 'jpeg', orientation, gps, profile } = opts;
  const right = await sharp({ create: { width: Math.floor(width / 2), height, channels: 3, background: BLUE } }).png().toBuffer();
  let image = sharp({ create: { width, height, channels: 3, background: RED } }).composite([{ input: right, gravity: 'east' }]);
  if (profile) image = image.withIccProfile(profile);
  if (gps) {
    image = image
      .withExif({ IFD0: { Make: 'CameraFicticia', Copyright: 'Pessoa Ficticia' }, IFD3: { GPSLatitudeRef: 'S', GPSLatitude: '8/1 3/1 0/1', GPSLongitudeRef: 'W', GPSLongitude: '34/1 52/1 0/1' } })
      .withXmp('<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"/></x:xmpmeta><?xpacket end="w"?>');
  }
  if (orientation) image = image.withMetadata({ orientation });
  return image.toFormat(format).toBuffer();
}

/** Todo metadado que a imagem carrega, visto pela biblioteca e pelos bytes. */
export async function metadataIn(bytes: Uint8Array): Promise<string[]> {
  const meta = await sharp(bytes).metadata();
  const text = Buffer.from(bytes).toString('latin1');
  return [
    ...(['exif', 'icc', 'iptc', 'xmp', 'orientation', 'comments'] as const).filter((key) => meta[key] !== undefined),
    ...['Exif', 'CameraFicticia', 'Pessoa Ficticia', 'xmpmeta', 'ICC_PROFILE', 'iCCP', 'eXIf', 'EXIF'].filter((mark) => text.includes(mark)),
  ];
}
