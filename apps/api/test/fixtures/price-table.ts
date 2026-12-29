import { inlineCell, makeXlsx } from './zip.js';

export type TableLine = { name?: string; cost?: number | string; supplier?: string; date?: number | string; note?: string; type?: string; formula?: string; shared?: string };

const text = (ref: string, value: string | undefined) => (value === undefined ? '' : inlineCell(ref, value));
const value = (ref: string, v: number | string | undefined) => (typeof v === 'number' ? `<c r="${ref}"><v>${v}</v></c>` : text(ref, v));

/** Tabela fictícia no formato da planilha da empresa: título antes do cabeçalho, data sem título e markup numa célula. */
export function priceTable(lines: TableLine[], { markup }: { markup?: number } = {}): Buffer {
  const rows = [
    ...(markup === undefined ? [] : [`<row r="7"><c r="J7"><v>${markup}</v></c></row>`]),
    `<row r="13">${inlineCell('A13', 'TABELA')}</row>`,
    `<row r="14">${inlineCell('A14', 'Descrição dos itens')}${inlineCell('G14', 'Unidade')}${inlineCell('J14', 'CUSTO')}${inlineCell('L14', 'EMPRESAS')}${inlineCell('N14', 'COD SISTEMA')}${inlineCell('O14', 'TIPO')}</row>`,
    ...lines.map((l, i) => {
      const r = 15 + i;
      const formula = l.shared !== undefined ? `<c r="G${r}">${l.shared}<v>0</v></c>` : l.formula ? `<c r="G${r}"><f>${l.formula.replaceAll('#', String(r))}</f><v>0</v></c>` : '';
      return `<row r="${r}">${text(`A${r}`, l.name)}${formula}${value(`J${r}`, l.cost)}${text(`L${r}`, l.supplier)}${value(`M${r}`, l.date)}${text(`N${r}`, l.note)}${text(`O${r}`, l.type)}</row>`;
    }),
  ];
  return makeXlsx(rows.join(''));
}
