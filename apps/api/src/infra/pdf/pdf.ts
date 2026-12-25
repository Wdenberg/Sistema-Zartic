import { createRequire } from 'node:module';
import path from 'node:path';
import { IsolatedError, runIsolated, type IsolatedLimits } from '../isolated.js';

/** Porta de PDF (ADR-020 §2): o pdfmake não é importado fora desta pasta. */

/** Conteúdo no formato do pdfmake, só com dados (sem funções: ele atravessa a thread). */
export type PdfNode = string | PdfNode[] | { [key: string]: unknown };

export interface PdfDocument {
  /** Metadado do arquivo, visível a quem o recebe. */
  title: string;
  content: PdfNode[];
  styles: Record<string, Record<string, unknown>>;
  /** Rodapé de todas as páginas, com "Página X de Y" à direita. */
  footer: string;
  /** JPEG ou PNG, usados no conteúdo como `{ image: '<nome>' }`. */
  images: Record<string, Uint8Array>;
}

export class PdfError extends Error {
  constructor(readonly problem: 'busy' | 'too_heavy' | 'failed', options?: ErrorOptions) {
    super(`pdf_${problem}`, options);
    this.name = 'PdfError';
  }
}

export interface Pdfs {
  render(document: PdfDocument): Promise<Buffer>;
}

/** Margens em pontos; a página é A4 (595 × 842). */
export const PDF_MARGIN = 40;

// `doc`, e não `document`: com um global `document`, o pdfkit acha que está num navegador.
const WORKER_CODE = `
const { parentPort, workerData } = require('node:worker_threads');
const { library, fontsDir, margin, doc } = workerData;
const pdfmake = require(library);
const font = (name) => fontsDir + '/Roboto-' + name + '.ttf';
const Roboto = { normal: font('Regular'), bold: font('Medium'), italics: font('Italic'), bolditalics: font('MediumItalic') };
const files = new Set(Object.values(Roboto));
pdfmake.setFonts({ Roboto });
// Nada de fora: nem rede, nem outro arquivo do servidor.
pdfmake.setUrlAccessPolicy(() => false);
pdfmake.setLocalAccessPolicy((file) => files.has(file));
const images = Object.fromEntries(Object.entries(doc.images).map(([name, bytes]) => [name, 'data:image/jpeg;base64,' + Buffer.from(bytes).toString('base64')]));
pdfmake.createPdf({
  pageSize: 'A4',
  pageMargins: [margin, margin, margin, margin + 15],
  info: { title: doc.title, creator: 'Zartic', producer: 'Zartic' },
  defaultStyle: { font: 'Roboto', fontSize: 9.5, lineHeight: 1.15 },
  content: doc.content,
  styles: doc.styles,
  images,
  footer: (page, pages) => ({
    margin: [margin, 15, margin, 0],
    fontSize: 8,
    color: '#5d6e86',
    columns: [{ text: doc.footer }, { text: 'Página ' + page + ' de ' + pages, alignment: 'right', width: 90 }],
  }),
}).getBuffer().then((bytes) => parentPort.postMessage(new Uint8Array(bytes)));
`;

const library = createRequire(import.meta.url).resolve('pdfmake');
const fontsDir = path.join(path.dirname(library), '..', 'fonts', 'Roboto');

export class PdfmakePdfs implements Pdfs {
  /** Um PDF por vez: o pico de memória não se multiplica pelas exportações simultâneas. */
  private queue: Promise<unknown> = Promise.resolve();
  private pending = 0;

  constructor(private readonly opts: IsolatedLimits & { maxPending: number } = { memoryMb: 512, timeoutMs: 20_000, maxPending: 10 }) {}

  async render(document: PdfDocument): Promise<Buffer> {
    if (this.pending >= this.opts.maxPending) throw new PdfError('busy');
    this.pending++;
    const rendering = this.queue.then(() => runIsolated<Uint8Array>(WORKER_CODE, { library, fontsDir, margin: PDF_MARGIN, doc: document }, this.opts));
    this.queue = rendering.catch(() => undefined);
    try {
      return Buffer.from(await rendering);
    } catch (error) {
      throw new PdfError(error instanceof IsolatedError ? error.problem : 'failed', { cause: error });
    } finally {
      this.pending--;
    }
  }
}
