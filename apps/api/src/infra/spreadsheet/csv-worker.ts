import { createRequire } from 'node:module';
import { runIsolated, type IsolatedLimits } from '../isolated.js';
import type { ReadLimits, SheetRow } from './spreadsheet.js';

/** Leitura do `.csv` numa thread à parte: 5 MB só de separadores ocupam mais de um segundo, e a API não pode parar. */
const WORKER_CODE = `
const { parentPort, workerData } = require('node:worker_threads');
const { text, delimiter, library, limits } = workerData;
const { parse } = require(library);
const rows = [];
const tooMany = new Error('too_many_rows');
let truncated = false;
try {
  // Por posição, sem a opção "columns" (ADR-020 §2).
  parse(text, {
    delimiter,
    bom: true,
    relax_quotes: true,
    relax_column_count: true,
    skip_empty_lines: true,
    // As linhas saem por aqui, já conferidas; null descarta o registro da resposta da biblioteca.
    on_record: (record, { lines }) => {
      const cells = record.slice(0, limits.columns).map((value) => value.trim().slice(0, limits.cellChars) || null);
      if (!cells.some((value) => value !== null)) return null;
      if (rows.length >= limits.rows) throw tooMany;
      rows.push({ line: lines, cells });
      return null;
    },
  });
} catch (error) {
  if (error !== tooMany) throw error;
  truncated = true;
}
parentPort.postMessage(truncated ? { rows: [], truncated } : { rows, truncated });
`;

const library = createRequire(import.meta.url).resolve('csv-parse/sync');

export const readCsvInWorker = (text: string, delimiter: string, limits: ReadLimits, workerLimits: IsolatedLimits) =>
  runIsolated<{ rows: SheetRow[]; truncated: boolean }>(WORKER_CODE, { text, delimiter, library, limits }, workerLimits);
