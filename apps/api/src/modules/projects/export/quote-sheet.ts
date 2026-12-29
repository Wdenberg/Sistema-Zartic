import type { TemplateCell, TemplateLayout } from '../../../infra/spreadsheet/workbook-template.js';
import { QUOTE_BLOCK_IDS, QUOTE_BLOCKS, type QuoteBlock } from '../../../shared/quote-blocks.js';

/**
 * Onde cada dado do projeto entra no modelo de cotação da empresa (RN-162, ADR-021). As posições são as do modelo; os
 * textos de `QUOTE_LAYOUT` garantem que o arquivo do servidor ainda é esse modelo.
 */

/** Linhas de itens de cada bloco, da primeira à última. O CFTV continua na segunda página. */
const BLOCK_ROWS: Record<QuoteBlock, readonly (readonly [number, number])[]> = {
  cctv: [[16, 46], [69, 86]],
  alarm: [[122, 140]],
  electric_fence: [[175, 193]],
  pedestrian_access: [[228, 247]],
  vehicle_access: [[281, 300]],
  traffic_light: [[334, 353]],
  // As três primeiras linhas trazem um kit de exemplo, que sai quando o projeto tem itens neste bloco.
  guard_tour: [[387, 415]],
};
const SAMPLE_ROWS: Partial<Record<QuoteBlock, readonly number[]>> = { guard_tour: [387, 388, 389] };

export const QUOTE_LAYOUT: TemplateLayout = {
  labels: {
    A4: 'COTAÇÃO',
    A6: 'DATA',
    A7: 'CONSULTOR',
    A8: 'VERSÃO',
    A12: 'Att. Sr.',
    A14: 'Descrição dos itens',
    F14: 'Quant.',
    A15: 'CIRCUITO FECHADO DE TELEVISÃO',
    A68: 'CIRCUITO FECHADO DE TELEVISÃO',
    A87: 'INFRA ESTRUTURA E SERVIÇOS',
    A121: 'SISTEMA DE ALARME',
    A141: 'INFRA ESTRUTURA E SERVIÇOS',
    A174: 'CERCA ELETRICA',
    A194: 'INFRA ESTRUTURA E SERVIÇOS',
    A227: 'CONTROLE DE ACESSO DE PEDESTRES',
    A248: 'INFRA ESTRUTURA E SERVIÇOS',
    A280: 'CONTROLE DE ACESSO DE VEICULOS',
    A301: 'INFRA ESTRUTURA E SERVIÇOS',
    A333: 'SEMÁFORO',
    A354: 'INFRA ESTRUTURA E SERVIÇOS',
    A386: 'BASTÃO DE RONDA',
    J451: 'Unidades',
  },
};

export interface QuoteItem {
  block: QuoteBlock;
  description: string;
  quantity: number;
  unitCostCents: number;
  unitPriceCents: number;
  supplierName: string;
  supplierCode: string | null;
}

export interface QuoteData {
  documentNumber: string;
  date: { year: number; month: number; day: number };
  /** Quem exporta. */
  consultant: string;
  /** O pacote: `Gold` ou `Premium`. */
  version: string;
  customer: { name: string; address: string | null; attention: string | null; apartmentsCount: number | null };
  /** Na ordem em que saem. */
  items: readonly QuoteItem[];
}

/** O projeto não cabe no bloco: a planilha tem páginas fixas, e cortar itens sairia caro. */
export class QuoteBlockFullError extends Error {
  constructor(readonly block: QuoteBlock, readonly rows: number, readonly needed: number) {
    super('quote_block_full');
    this.name = 'QuoteBlockFullError';
  }
}

/** Largura da coluna da descrição, em corpo 9 da Arial, com folga: 1 = a altura da letra. */
const DESCRIPTION_WIDTH = 48;
/** Larguras médias da Arial. */
const charWidth = (char: string) => (/\s/.test(char) ? 0.28 : /[\p{Lu}mw%@]/u.test(char) ? 0.72 : /[.,;:!'|()[\]/-]/.test(char) ? 0.34 : 0.56);
const widthOf = (text: string) => [...text].reduce((sum, char) => sum + charWidth(char), 0);

/** Descrição comprida continua na linha de baixo, como no modelo. */
export function wrapDescription(text: string): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && widthOf(`${line} ${word}`) <= DESCRIPTION_WIDTH) {
      line += ` ${word}`;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    // Palavra maior que a linha inteira: quebra no meio.
    for (const char of word) {
      if (widthOf(line + char) > DESCRIPTION_WIDTH) {
        lines.push(line);
        line = '';
      }
      line += char;
    }
  }
  return line ? [...lines, line] : lines;
}

/** Dia no calendário do Excel, que conta a partir de 30/12/1899. */
const excelDate = ({ year, month, day }: QuoteData['date']) => Date.UTC(year, month - 1, day) / 86_400_000 + 25_569;

function placeBlock(cells: Map<string, TemplateCell>, block: QuoteBlock, items: readonly QuoteItem[]) {
  if (!items.length) return;
  const formulas = (at: number) => {
    cells.set(`H${at}`, { formula: `G${at}*F${at}` });
    cells.set(`I${at}`, { formula: `IF(J${at}=0,0,G${at}/J${at})` });
    cells.set(`K${at}`, { formula: `IF(G${at}=0,0,J${at}*F${at})` });
  };
  for (const at of SAMPLE_ROWS[block] ?? []) {
    for (const column of ['A', 'F', 'G', 'J', 'L', 'M']) cells.set(`${column}${at}`, null);
    formulas(at);
  }
  const ranges = BLOCK_ROWS[block];
  const wrapped = items.map((item) => ({ item, lines: wrapDescription(item.description) }));
  const full = () => new QuoteBlockFullError(block, ranges.reduce((sum, [first, last]) => sum + last - first + 1, 0), wrapped.reduce((sum, { lines }) => sum + lines.length, 0));
  let range = 0;
  let row = ranges[0]![0];
  for (const { item, lines } of wrapped) {
    // Um item não se divide entre duas páginas.
    while (row + lines.length - 1 > ranges[range]![1]) {
      const next = ranges[++range];
      if (!next) throw full();
      row = next[0];
    }
    lines.forEach((line, i) => cells.set(`A${row + i}`, line));
    row += lines.length;
    // Quantidade e valores na última linha da descrição, como no modelo. As fórmulas são as dele.
    const at = row - 1;
    cells.set(`F${at}`, item.quantity);
    cells.set(`G${at}`, item.unitPriceCents / 100);
    cells.set(`J${at}`, item.unitCostCents / 100);
    formulas(at);
    cells.set(`L${at}`, item.supplierCode ? `${item.supplierName} (${item.supplierCode})` : item.supplierName);
  }
}

export function quoteCells(quote: QuoteData): Map<string, TemplateCell> {
  const { customer } = quote;
  const cells = new Map<string, TemplateCell>([
    ['C4', quote.documentNumber],
    ['C6', excelDate(quote.date)],
    ['C7', quote.consultant],
    ['C8', quote.version],
    ['A10', customer.name],
  ]);
  if (customer.address) cells.set('A11', customer.address);
  if (customer.attention) cells.set('A12', `Att. Sr. ${customer.attention}`);
  // Divide a parcela por apartamento.
  if (customer.apartmentsCount) cells.set('I451', customer.apartmentsCount);
  for (const block of QUOTE_BLOCK_IDS) placeBlock(cells, block, quote.items.filter((item) => item.block === block));
  return cells;
}

export const blockFullMessage = ({ block, rows, needed }: QuoteBlockFullError) =>
  needed > rows
    ? `O bloco "${QUOTE_BLOCKS[block]}" do modelo tem ${rows} linhas, e este projeto precisa de ${needed}. Tire itens ou encurte as descrições.`
    : `Os itens do bloco "${QUOTE_BLOCKS[block]}" não cabem nas páginas do modelo. Tire itens ou encurte as descrições.`;

/** RN-163: o nome do modelo, com o número e o cliente no lugar de "Modelo". */
export function quoteFileName(number: string, customerName: string, version: string): string {
  const customer = customerName.replace(/[\\/:*?"<>|\p{Cc}]/gu, ' ').replace(/\s+/g, ' ').trim();
  return `_AaCota.${number}.${[...customer].slice(0, 100).join('').trimEnd()}.${version}.PA02.xlsx`;
}
