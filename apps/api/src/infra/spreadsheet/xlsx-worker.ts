import { createRequire } from 'node:module';
import { IsolatedError, runIsolated, type IsolatedLimits } from '../isolated.js';
import type { ReadLimits, SheetRow } from './spreadsheet.js';

/**
 * Leitura do `.xlsx` numa thread à parte, com teto de memória e de tempo. A biblioteca preenche os vazios entre as
 * células: um arquivo minúsculo com uma célula na linha 9.999.999.999 a faria alocar sem fim. Na thread, isso derruba só a
 * leitura, e uma planilha grande não para as outras requisições.
 *
 * A thread só recebe os bytes já conferidos por `sanitizeXlsx` e devolve texto: número vem como foi escrito no arquivo, sem passar por ponto flutuante.
 */
const WORKER_CODE = `
const { parentPort, workerData } = require('node:worker_threads');
const { bytes, library, limits } = workerData;
const { readSheet } = require(library);
const cell = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object' && 'number' in value) return value;
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
  // Cópia: um pedaço de um texto enorme manteria o texto inteiro na memória.
  return text.length > limits.cellChars ? Buffer.from(text.slice(0, limits.cellChars)).toString() : text;
};
readSheet(Buffer.from(bytes), 1, { parseNumber: (number) => ({ number: number.slice(0, 40) }) }).then((data) => {
  const rows = [];
  for (let i = 0; i < data.length; i++) {
    if (!data[i].some((value) => value !== null)) continue;
    if (rows.length >= limits.rows) return parentPort.postMessage({ rows: [], truncated: true });
    rows.push({ line: i + 1, cells: data[i].slice(0, limits.columns).map(cell) });
  }
  parentPort.postMessage({ rows, truncated: false });
});
`;

const library = createRequire(import.meta.url).resolve('read-excel-file/node');

export class XlsxReadError extends Error {
  constructor(readonly problem: 'unreadable' | 'too_heavy', options?: ErrorOptions) {
    super(`xlsx_${problem}`, options);
    this.name = 'XlsxReadError';
  }
}

export async function readXlsxInWorker(bytes: Buffer, limits: ReadLimits, workerLimits: IsolatedLimits): Promise<{ rows: SheetRow[]; truncated: boolean }> {
  try {
    return await runIsolated(WORKER_CODE, { bytes, library, limits }, workerLimits);
  } catch (error) {
    if (!(error instanceof IsolatedError)) throw error;
    throw new XlsxReadError(error.problem === 'too_heavy' ? 'too_heavy' : 'unreadable', { cause: error });
  }
}
