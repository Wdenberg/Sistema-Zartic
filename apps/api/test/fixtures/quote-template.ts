import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { encryptXlsx } from '../../src/infra/spreadsheet/encrypted-xlsx.js';
import { QUOTE_LAYOUT } from '../../src/modules/projects/export/quote-sheet.js';
import { inlineCell, makeZip } from './zip.js';

const NS = 'http://schemas.openxmlformats.org';
const COLUMNS = [...'ABCDEFGHIJKLM'];

/** Modelo fictício, com os mesmos textos e posições do modelo da empresa, que não vai para o repositório. */
export function makeQuoteTemplate(labels: Record<string, string> = {}): Buffer {
  const texts: Record<string, string> = { ...QUOTE_LAYOUT.labels, C5: 'Engenharia Fictícia', A387: 'Kit de exemplo', ...labels };
  const row = (n: number) =>
    `<row r="${n}">${COLUMNS.map((column) => {
      const ref = `${column}${n}`;
      if (ref === 'A15') return `<c r="A15" s="1" t="s"><v>0</v></c>`;
      if (texts[ref]) return inlineCell(ref, texts[ref]);
      if (ref === 'K387') return `<c r="K387" s="7"><f t="shared" ref="K387:K389" si="6">IF(G387=0,0,J387*F387)</f><v>0</v></c>`;
      if (ref === 'K389') return `<c r="K389" s="7"><f t="shared" si="6"/><v>0</v></c>`;
      if (ref === 'E99') return `<c r="E99" s="3" t="e"><f>SUM(H14:H48)+SUM(H67:H98)</f><v>#REF!</v></c>`;
      if (ref === 'A55') return `<c r="A55" s="4" t="str"><f>$A$2</f><v>velho</v></c>`;
      return `<c r="${ref}" s="${column.charCodeAt(0)}"/>`;
    }).join('')}</row>`;
  return makeZip([
    { name: '[Content_Types].xml', data: `<Types xmlns="${NS}/package/2006/content-types"><Override PartName="/xl/calcChain.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.calcChain+xml"/></Types>` },
    { name: 'xl/workbook.xml', data: `<workbook xmlns="${NS}/spreadsheetml/2006/main" xmlns:r="${NS}/officeDocument/2006/relationships"><sheets><sheet name="COTAÇÃO" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="1"/></workbook>` },
    {
      name: 'xl/_rels/workbook.xml.rels',
      data: `<Relationships xmlns="${NS}/package/2006/relationships"><Relationship Id="rId1" Type="${NS}/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${NS}/officeDocument/2006/relationships/calcChain" Target="calcChain.xml"/></Relationships>`,
    },
    { name: 'xl/calcChain.xml', data: '<calcChain/>' },
    { name: 'xl/media/image1.png', data: Buffer.from([1, 2, 3]) },
    { name: 'xl/sharedStrings.xml', data: `<sst xmlns="${NS}/spreadsheetml/2006/main"><si><r><t>CIRCUITO FECHADO</t></r><r><t xml:space="preserve"> DE TELEVISÃO</t></r></si></sst>` },
    { name: 'xl/worksheets/sheet1.xml', data: `<worksheet xmlns="${NS}/spreadsheetml/2006/main"><sheetViews><sheetView topLeftCell="A425" workbookViewId="0"><selection activeCell="C428" sqref="C428"/></sheetView></sheetViews><sheetData>${Array.from({ length: 460 }, (_, i) => row(i + 1)).join('')}</sheetData></worksheet>` },
  ]);
}

/** O modelo com senha, num arquivo temporário. */
export async function writeQuoteTemplate(password: string, template = makeQuoteTemplate()) {
  const folder = await mkdtemp(join(tmpdir(), 'zartic360-modelo-'));
  const path = join(folder, 'modelo.xlsx');
  await writeFile(path, await encryptXlsx(template, password));
  return { path, remove: () => rm(folder, { recursive: true, force: true }) };
}
