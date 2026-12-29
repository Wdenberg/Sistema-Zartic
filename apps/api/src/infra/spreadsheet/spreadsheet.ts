import writeXlsxFile from 'write-excel-file/node';
import { extractXlsx, pack, sanitizeXlsx, UnsafeZipError, type ZipProblem } from './safe-zip.js';
import { IsolatedError, type IsolatedLimits } from '../isolated.js';
import { readCsvInWorker } from './csv-worker.js';
import { readWorkbookInWorker, readXlsxInWorker, XlsxReadError } from './xlsx-worker.js';

/** Porta de planilhas (ADR-020 §2): nenhuma biblioteca de planilha é importada fora desta pasta. */

/** Número como foi escrito no arquivo (`"1234.5"`, `"7.89E12"`): quem usa decide como arredondar. */
export type SheetCell = string | { number: string } | null;
export interface SheetRow {
  /** Linha no arquivo, a partir de 1. */
  line: number;
  cells: SheetCell[];
}

/** Uma aba. Cada linha traz também as fórmulas, por posição da coluna; a compartilhada vem com o texto da primeira célula. */
export interface Sheet {
  name: string;
  rows: (SheetRow & { formulas: Record<number, string> })[];
  /** Passou do limite de linhas: `rows` vem vazio. */
  truncated: boolean;
}

export const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export type WriteCell =
  | string
  | number
  | {
      value: string | number;
      bold?: boolean;
      /** Número com separador de milhar e duas casas. */
      money?: boolean;
      /** Faixa de alerta. */
      warning?: boolean;
      /** Colunas ocupadas. */
      span?: number;
    };

export interface ReadLimits {
  /** Linhas com algum conteúdo. */
  rows: number;
  /** As colunas depois desta são ignoradas. */
  columns: number;
  /** O texto da célula é cortado neste tamanho. */
  cellChars: number;
}

export type SpreadsheetProblem =
  /** Nem `.xlsx` nem texto. */
  | 'unsupported'
  /** `.xls` antigo ou `.xlsx` com senha. */
  | 'legacy_or_encrypted'
  | 'unreadable'
  | 'too_many_rows'
  /** Passou de um limite de proteção (zip, memória ou tempo). */
  | 'unsafe';
export class SpreadsheetError extends Error {
  constructor(readonly problem: SpreadsheetProblem, options?: ErrorOptions) {
    super(`spreadsheet_${problem}`, options);
    this.name = 'SpreadsheetError';
  }
}

export interface Spreadsheets {
  /** Primeira planilha do `.xlsx`, ou o `.csv`, sem as linhas vazias. O tipo vem do conteúdo, nunca do nome. */
  read(bytes: Uint8Array, limits: ReadLimits): Promise<SheetRow[]>;
  /** Todas as abas do `.xlsx`. */
  readWorkbook(bytes: Uint8Array, limits: ReadLimits): Promise<Sheet[]>;
  /** `.xlsx` de uma planilha. Texto vai como texto, nunca como fórmula. */
  write(sheet: string, rows: WriteCell[][], columnWidths: number[]): Promise<Buffer>;
}

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((byte, i) => bytes[i] === byte);
const ZIP = [0x50, 0x4b, 0x03, 0x04];
/** Formato antigo da Microsoft: `.xls` e também `.xlsx` protegido por senha. */
const OLE = [0xd0, 0xcf, 0x11, 0xe0];
const PDF = [0x25, 0x50, 0x44, 0x46, 0x2d];

const ZIP_PROBLEMS: Partial<Record<ZipProblem, SpreadsheetProblem>> = { not_zip: 'unsupported', invalid: 'unreadable' };

/** UTF-8 estrito e, se falhar, Windows-1252 (o "CSV" do Excel em português). */
function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** `;` se a maioria das primeiras linhas tiver ao menos dois fora de aspas (três colunas); senão, `,`. */
export function detectDelimiter(text: string): ';' | ',' {
  const lines = text.slice(0, 64 * 1024).split(/\r?\n|\r/).filter((l) => l.trim()).slice(0, 30);
  const withSemicolons = lines.filter((l) => l.replace(/"[^"]*"/g, '').split(';').length > 2).length;
  return withSemicolons * 2 > lines.length ? ';' : ',';
}

export const DEFAULT_WORKER_LIMITS: IsolatedLimits = { memoryMb: 512, timeoutMs: 20_000 };

export class FileSpreadsheets implements Spreadsheets {
  /** Uma leitura por vez: o pico de memória não se multiplica pelos envios simultâneos. */
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly workerLimits: IsolatedLimits = DEFAULT_WORKER_LIMITS) {}

  async read(bytes: Uint8Array, limits: ReadLimits): Promise<SheetRow[]> {
    if (startsWith(bytes, OLE)) throw new SpreadsheetError('legacy_or_encrypted');
    const reading = this.queue.then(() => (startsWith(bytes, ZIP) ? this.readXlsx(bytes, limits) : this.readCsv(bytes, limits)));
    this.queue = reading.catch(() => undefined);
    return reading;
  }

  async readWorkbook(bytes: Uint8Array, limits: ReadLimits): Promise<Sheet[]> {
    if (startsWith(bytes, OLE)) throw new SpreadsheetError('legacy_or_encrypted');
    if (!startsWith(bytes, ZIP)) throw new SpreadsheetError('unsupported');
    const reading = this.queue.then(() => xlsxErrors(async () => {
      const files = await extractXlsx(bytes);
      return readWorkbookInWorker(pack(files), files, limits, this.workerLimits);
    }));
    this.queue = reading.catch(() => undefined);
    return reading;
  }

  async write(sheet: string, rows: WriteCell[][], columnWidths: number[]): Promise<Buffer> {
    const data = rows.map((row) =>
      row.flatMap((cell) => {
        const { value, bold, money, warning, span = 1 } = typeof cell === 'object' ? cell : { value: cell };
        const style = {
          ...(bold ? { fontWeight: 'bold' as const } : {}),
          ...(warning ? { backgroundColor: '#C00000' as const, textColor: '#FFFFFF' as const, align: 'center' as const } : {}),
          ...(span > 1 ? { columnSpan: span } : {}),
        };
        const written = typeof value === 'number' ? { value, type: Number, ...(money ? { format: '#,##0.00' } : {}), ...style } : { value, type: String, ...style };
        // A biblioteca pede as células cobertas pela mesclagem, vazias.
        return [written, ...Array.from({ length: span - 1 }, () => null)];
      }),
    );
    return writeXlsxFile(data, { sheet, stickyRowsCount: 1, columns: columnWidths.map((width) => ({ width })) }).toBuffer();
  }

  private async readCsv(bytes: Uint8Array, limits: ReadLimits): Promise<SheetRow[]> {
    if (startsWith(bytes, PDF) || bytes.includes(0)) throw new SpreadsheetError('unsupported');
    const text = decodeText(bytes);
    try {
      const { rows, truncated } = await readCsvInWorker(text, detectDelimiter(text), limits, this.workerLimits);
      if (truncated) throw new SpreadsheetError('too_many_rows');
      return rows;
    } catch (error) {
      if (error instanceof IsolatedError) throw new SpreadsheetError(error.problem === 'too_heavy' ? 'unsafe' : 'unreadable', { cause: error });
      throw error;
    }
  }

  private async readXlsx(bytes: Uint8Array, limits: ReadLimits): Promise<SheetRow[]> {
    const { rows, truncated } = await xlsxErrors(async () => readXlsxInWorker(await sanitizeXlsx(bytes), limits, this.workerLimits));
    if (truncated) throw new SpreadsheetError('too_many_rows');
    return rows;
  }
}

async function xlsxErrors<T>(read: () => Promise<T>): Promise<T> {
  try {
    return await read();
  } catch (error) {
    if (error instanceof UnsafeZipError) throw new SpreadsheetError(ZIP_PROBLEMS[error.problem] ?? 'unsafe', { cause: error });
    if (error instanceof XlsxReadError) throw new SpreadsheetError(error.problem === 'too_heavy' ? 'unsafe' : 'unreadable', { cause: error });
    throw error;
  }
}
