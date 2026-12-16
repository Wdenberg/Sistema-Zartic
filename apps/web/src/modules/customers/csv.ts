import type { ImportItem, ImportSource } from './api.ts';

/**
 * Leitura do CSV de clientes no navegador (RF-22), com as regras da versão Sites (o `parseCsv` do antigo
 * `public/legacy/reporting.js`, que esta função substitui): separador `;` ou `,`, aspas com `""`, cabeçalho por apelido (`auvo_id`, `id`, `nome`,
 * `cnpj`…), coluna `auvo_id` (ou `id_auvo`) = clientes do Auvo, senão `csv`. A API valida limites e campos; aqui só o
 * que ela não tem como ver: o arquivo em si.
 */

/** Limites da versão Sites: 1,5 MB e 1000 linhas por arquivo (o limite de uma importação na API). */
export const CSV_MAX_BYTES = 1_500_000;
export const CSV_MAX_ROWS = 1000;

export type CustomersCsv = {
  source: ImportSource;
  customers: ImportItem[];
  /** Linha do arquivo de cada cliente (a primeira linha do arquivo é a 1), para apontar erros da API. */
  lines: number[];
};

/** Arquivo que não dá para importar, com a mensagem para a tela. */
export class CsvError extends Error {
  override readonly name = 'CsvError';
}

/** Cabeçalho comparável: sem acento, sem espaço nem pontuação, minúsculo. */
const fold = (value: string) =>
  value
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');

const ALIASES = {
  sourceId: ['auvoid', 'idauvo', 'id', 'codigo'],
  name: ['nome', 'cliente', 'razaosocial', 'name'],
  document: ['cnpj', 'cpfcnpj', 'documento'],
  address: ['endereco', 'address'],
  city: ['cidade', 'city'],
  contact: ['contato', 'responsavel', 'contact'],
  email: ['email'],
  phone: ['telefone', 'phone'],
  active: ['ativo', 'active'],
} as const;

type Column = keyof typeof ALIASES;

const INACTIVE = new Set(['nao', 'false', '0', 'inativo']);

/** Linhas do arquivo (as em branco saem), cada uma com o número da linha em que começa. */
function readRows(text: string): { cells: string[]; line: number }[] {
  const firstLine = text.split(/\r?\n/)[0] ?? '';
  const delimiter = firstLine.includes(';') ? ';' : ',';
  const rows: { cells: string[]; line: number }[] = [];
  let cells: string[] = [];
  let cell = '';
  let quoted = false;
  let line = 1;
  let rowLine = 1;
  const endRow = () => {
    cells.push(cell);
    if (cells.some((value) => value.trim())) rows.push({ cells, line: rowLine });
    cells = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i += 1) {
    const char = text[i];
    if (char === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else quoted = !quoted;
    } else if (char === delimiter && !quoted) {
      cells.push(cell);
      cell = '';
    } else if ((char === '\n' || char === '\r') && !quoted) {
      if (char === '\r' && text[i + 1] === '\n') i += 1;
      endRow();
      line += 1;
      rowLine = line;
    } else {
      if (char === '\n') line += 1;
      cell += char;
    }
  }
  if (quoted) throw new CsvError('Há aspas sem fechamento no CSV.');
  endRow();
  return rows;
}

/**
 * Texto do arquivo: UTF-8 (com ou sem BOM) ou, se os bytes não forem UTF-8 válido, Windows-1252, o formato do
 * "CSV (separado por vírgulas)" do Excel em português. Sem isso, cada acento viraria o caractere de substituição
 * (U+FFFD), e cabeçalhos como "Endereço" e "Código" deixariam de ser reconhecidos.
 */
export function decodeCsv(bytes: ArrayBuffer | Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export function parseCustomersCsv(input: string): CustomersCsv {
  const rows = readRows(String(input).replace(/^\uFEFF/, ''));
  const header = rows.shift();
  if (!header || rows.length === 0) throw new CsvError('O CSV precisa de cabeçalho e pelo menos um cliente.');
  if (rows.length > CSV_MAX_ROWS) throw new CsvError(`Importe até ${CSV_MAX_ROWS} clientes por arquivo.`);

  const headers = header.cells.map(fold);
  // Pela ordem dos apelidos, não das colunas: com `id` e `auvo_id` no mesmo arquivo, o ID vem do `auvo_id`.
  const columnOf = (aliases: readonly string[]) => aliases.map((alias) => headers.indexOf(alias)).find((i) => i >= 0) ?? -1;
  const index = Object.fromEntries((Object.keys(ALIASES) as Column[]).map((key) => [key, columnOf(ALIASES[key])])) as Record<Column, number>;
  if (index.sourceId < 0 || index.name < 0) throw new CsvError('Inclua as colunas id (ou auvo_id) e nome.');
  const source: ImportSource = headers.includes('auvoid') || headers.includes('idauvo') ? 'auvo' : 'csv';

  const customers: ImportItem[] = [];
  const lines: number[] = [];
  for (const row of rows) {
    const value = (column: Column) => (index[column] < 0 ? '' : (row.cells[index[column]] ?? '').trim());
    const sourceId = value('sourceId');
    const name = value('name');
    if (!sourceId || !name) throw new CsvError(`Linha ${row.line}: ID e nome são obrigatórios.`);
    const item: ImportItem = { sourceId, name, active: !INACTIVE.has(fold(value('active'))) };
    // Coluna vazia não vai: a API grava "sem valor" do mesmo jeito.
    for (const column of ['document', 'address', 'city', 'contact', 'email', 'phone'] as const) {
      const text = value(column);
      if (text) item[column] = text;
    }
    customers.push(item);
    lines.push(row.line);
  }

  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const { sourceId } of customers) (seen.has(sourceId) ? repeated : seen).add(sourceId);
  if (repeated.size) {
    const sample = [...repeated].slice(0, 5).join(', ');
    throw new CsvError(`O arquivo contém IDs repetidos (${sample}${repeated.size > 5 ? '…' : ''}). Corrija antes de importar.`);
  }
  return { source, customers, lines };
}

/**
 * O modelo para baixar: cabeçalho reconhecido pela importação e uma linha fictícia, em `;` com BOM (Excel). Texto fixo,
 * sem dado de ninguém: basta pôr cada célula entre aspas.
 */
export function customersCsvModel(): string {
  const rows = [
    ['auvo_id', 'nome', 'cnpj', 'cidade', 'contato', 'email', 'telefone', 'ativo'],
    ['EXEMPLO-001', 'CLIENTE FICTÍCIO', '', 'Olinda', 'Contato fictício', 'exemplo@exemplo.invalid', '', 'sim'],
  ];
  return '\uFEFF' + rows.map((row) => row.map((cell) => `"${cell}"`).join(';')).join('\r\n');
}
