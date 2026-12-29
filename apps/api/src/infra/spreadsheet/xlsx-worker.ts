import { createRequire } from 'node:module';
import { IsolatedError, runIsolated, type IsolatedLimits } from '../isolated.js';
import type { ReadLimits, Sheet, SheetRow } from './spreadsheet.js';

/**
 * Leitura do `.xlsx` numa thread à parte, com teto de memória e de tempo. A biblioteca preenche os vazios entre as
 * células: um arquivo minúsculo com uma célula na linha 9.999.999.999 a faria alocar sem fim. Na thread, isso derruba só a
 * leitura, e uma planilha grande não para as outras requisições.
 *
 * A thread só recebe os bytes já conferidos por `sanitizeXlsx` e devolve texto: número vem como foi escrito no arquivo, sem passar por ponto flutuante.
 */
const WORKER_CODE = `
const { parentPort, workerData } = require('node:worker_threads');
const { bytes, library, limits, files } = workerData;
const { readSheet, default: readWorkbook } = require(library);
const cell = (value) => {
  if (value === null || value === undefined) return null;
  if (typeof value === 'object' && 'number' in value) return value;
  const text = value instanceof Date ? value.toISOString().slice(0, 10) : String(value);
  // Cópia: um pedaço de um texto enorme manteria o texto inteiro na memória.
  return text.length > limits.cellChars ? Buffer.from(text.slice(0, limits.cellChars)).toString() : text;
};
const options = { parseNumber: (number) => ({ number: number.slice(0, 40) }) };
const tableOf = (data) => {
  const rows = [];
  for (let i = 0; i < data.length; i++) {
    if (!data[i].some((value) => value !== null)) continue;
    if (rows.length >= limits.rows) return { rows: [], truncated: true };
    rows.push({ line: i + 1, cells: data[i].slice(0, limits.columns).map(cell) });
  }
  return { rows, truncated: false };
};
const attribute = (tag, name) => (new RegExp('[ ]' + name + '="([^"]*)"').exec(tag) || [])[1];
const columnOf = (letters) => [...letters].reduce((n, letter) => n * 26 + letter.charCodeAt(0) - 64, 0) - 1;
// A biblioteca devolve só o valor calculado. As fórmulas saem direto do XML da aba: linha → coluna → texto.
const formulasOf = (xml) => {
  const byLine = new Map();
  const shared = new Map();
  for (const [, tag, body] of xml.matchAll(/<c(\\s[^>]*[^/>])>(.*?)<\\/c>/gs)) {
    const formula = /<f(\\s[^>]*?)?(?:\\/>|>([^<]*)<\\/f>)/.exec(body);
    const at = formula && /^([A-Z]{1,3})(\\d{1,7})$/.exec(attribute(tag, 'r') || '');
    if (!at || columnOf(at[1]) >= limits.columns) continue;
    const group = attribute(formula[1] || '', 'si');
    if (group !== undefined && formula[2]) shared.set(group, formula[2].slice(0, 200));
    const text = formula[2] ? formula[2].slice(0, 200) : shared.get(group);
    if (!text) continue;
    const line = Number(at[2]);
    if (!byLine.has(line)) byLine.set(line, {});
    byLine.get(line)[columnOf(at[1])] = text;
  }
  return byLine;
};
/** Os XML das abas, na ordem do arquivo: a mesma em que a biblioteca as devolve. */
const sheetXmls = () => {
  const text = (name) => { const file = files.find((f) => f.name === name); return file ? Buffer.from(file.data).toString() : ''; };
  const targets = new Map([...text('xl/_rels/workbook.xml.rels').matchAll(/<Relationship\\s[^>]*>/g)].map(([tag]) => [attribute(tag, 'Id'), attribute(tag, 'Target') || '']));
  return [...text('xl/workbook.xml').matchAll(/<sheet\\s[^>]*>/g)].map(([tag]) => {
    const target = targets.get(attribute(tag, 'r:id')) || '';
    return text(target.startsWith('/') ? target.slice(1) : 'xl/' + target);
  });
};
if (files) {
  readWorkbook(Buffer.from(bytes), options).then((sheets) => {
    const xmls = sheetXmls();
    parentPort.postMessage(sheets.map(({ sheet, data }, i) => {
      const { rows, truncated } = tableOf(data);
      const formulas = rows.length ? formulasOf(xmls[i] || '') : new Map();
      return { name: sheet, rows: rows.map((row) => ({ ...row, formulas: formulas.get(row.line) || {} })), truncated };
    }));
  });
} else {
  readSheet(Buffer.from(bytes), 1, options).then((data) => parentPort.postMessage(tableOf(data)));
}
`;

const library = createRequire(import.meta.url).resolve('read-excel-file/node');

export class XlsxReadError extends Error {
  constructor(readonly problem: 'unreadable' | 'too_heavy', options?: ErrorOptions) {
    super(`xlsx_${problem}`, options);
    this.name = 'XlsxReadError';
  }
}

export const readXlsxInWorker = (bytes: Buffer, limits: ReadLimits, workerLimits: IsolatedLimits) =>
  run<{ rows: SheetRow[]; truncated: boolean }>({ bytes, library, limits }, workerLimits);

/** `files`: os mesmos XML do zip `bytes`, de onde saem as fórmulas. */
export const readWorkbookInWorker = (bytes: Buffer, files: { name: string; data: Buffer }[], limits: ReadLimits, workerLimits: IsolatedLimits) =>
  run<Sheet[]>({ bytes, library, limits, files: files.filter((f) => /^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|worksheets\/[^/]+\.xml)$/.test(f.name)) }, workerLimits);

async function run<T>(data: Record<string, unknown>, workerLimits: IsolatedLimits): Promise<T> {
  try {
    return await runIsolated<T>(WORKER_CODE, data, workerLimits);
  } catch (error) {
    if (!(error instanceof IsolatedError)) throw error;
    throw new XlsxReadError(error.problem === 'too_heavy' ? 'too_heavy' : 'unreadable', { cause: error });
  }
}
