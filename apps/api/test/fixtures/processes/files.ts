/** Amostras fictícias de arquivo: só os primeiros bytes importam para a detecção de tipo (RN-46). */
const bytes = (...parts: (string | number[])[]) => new Uint8Array(parts.flatMap((p) => (typeof p === 'string' ? [...Buffer.from(p, 'latin1')] : p)));

export const sampleBytes = bytes;

export const SAMPLE_FILES = {
  pdf: bytes('%PDF-1.7\n%\xe2\xe3\xcf\xd3\n1 0 obj\n<<>>\nendobj\n%%EOF\n'),
  png: bytes([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], [0, 0, 0, 13], 'IHDR'),
  jpeg: bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10], 'JFIF'),
  webp: bytes('RIFF', [0x24, 0, 0, 0], 'WEBPVP8 '),
  /** Executável do Windows (cabeçalho MZ): nunca é aceito, qualquer que seja a extensão. */
  exe: bytes('MZ', [0x90, 0x00, 0x03], 'This program cannot be run in DOS mode'),
} as const;
