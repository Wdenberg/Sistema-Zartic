import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { inlineCell, makeXlsx, makeZip } from '../../../test/fixtures/zip.js';
import { sanitizeXlsx, ZIP_LIMITS } from './safe-zip.js';
import { detectDelimiter, FileSpreadsheets, type SpreadsheetError } from './spreadsheet.js';

const limits = { rows: 100, columns: 5, cellChars: 50 };
const sheets = new FileSpreadsheets({ memoryMb: 128, timeoutMs: 10_000 });
const read = (bytes: Uint8Array) => sheets.read(bytes, limits);
const problemOf = (bytes: Uint8Array) => read(bytes).then(() => 'ok', (e: SpreadsheetError) => e.problem);
const zipProblem = (bytes: Uint8Array) => sanitizeXlsx(bytes).then(() => 'ok', (e: { problem: string }) => e.problem);
const row = `<row r="1">${inlineCell('A1', 'Código')}</row>`;

describe('leitura de .xlsx', () => {
  it('o que a API escreve, ela lê; texto que parece fórmula continua texto', async () => {
    const bytes = await sheets.write('Preços', [['Código', { value: 'Preço', bold: true }], ['=1+1', { value: 12.5, money: true }]], [10, 10]);
    expect(await read(bytes)).toEqual([{ line: 1, cells: ['Código', 'Preço'] }, { line: 2, cells: ['=1+1', { number: '12.5' }] }]);
  });

  it('número como está no arquivo, fórmula só pelo valor salvo, linhas vazias fora, com a linha de origem', async () => {
    const bytes = makeXlsx(`${row}<row r="4"><c r="A4"><v>7.891234567895E12</v></c><c r="C4"><f>1+1</f><v>1.0049999999999999</v></c><c r="D4" t="e"><v>#REF!</v></c></row>`);
    expect(await read(bytes)).toEqual([{ line: 1, cells: ['Código', null, null] }, { line: 4, cells: [{ number: '7.891234567895E12' }, null, { number: '1.0049999999999999' }] }]);
  });

  it('limita linhas, colunas e texto', async () => {
    const wide = makeXlsx(`<row r="1">${inlineCell('A1', 'x'.repeat(300))}${inlineCell('Z1', 'fora')}</row>`);
    expect(await read(wide)).toEqual([{ line: 1, cells: ['x'.repeat(50), null, null, null, null] }]);
    const rows = (n: number) => makeXlsx(Array.from({ length: n }, (_, i) => `<row r="${i + 1}">${inlineCell(`A${i + 1}`, 'x')}</row>`).join(''));
    expect(await problemOf(rows(100))).toBe('ok');
    expect(await problemOf(rows(101))).toBe('too_many_rows');
  });

  it('macro e link externo são descartados', async () => {
    const bytes = makeXlsx(row, [{ name: 'xl/vbaProject.bin', data: randomBytes(50) }, { name: 'docProps/app.xml', data: '<x/>' }]);
    const clean = (await sanitizeXlsx(bytes)).toString('latin1');
    expect([clean.includes('vbaProject'), clean.includes('docProps')]).toEqual([false, false]);
    expect(await problemOf(bytes)).toBe('ok');
  });
});

describe('leitura de todas as abas', () => {
  it('traz a fórmula de cada célula, inclusive a compartilhada, só dentro do limite de colunas', async () => {
    const cells = '<c r="A1"><f t="shared" ref="A1:A2" si="0">C1*$D$1</f><v>2</v></c><c r="B1" s="1"/><c r="Z1"><f>1+1</f><v>2</v></c>';
    const [sheet, ...rest] = await sheets.readWorkbook(makeXlsx(`<row r="1">${cells}</row><row r="2"><c r="A2"><f t="shared" si="0"/><v>3</v></c></row>`), limits);
    expect(rest).toEqual([]);
    expect(sheet).toMatchObject({ name: 'A', truncated: false, rows: [{ line: 1, formulas: { 0: 'C1*$D$1' } }, { line: 2, cells: [{ number: '3' }, ...Array(4).fill(null)], formulas: { 0: 'C1*$D$1' } }] });
  });

  it('aba acima do limite vem vazia e marcada; .csv e .xls são recusados', async () => {
    const rows = Array.from({ length: 101 }, (_, i) => `<row r="${i + 1}">${inlineCell(`A${i + 1}`, 'x')}</row>`).join('');
    expect(await sheets.readWorkbook(makeXlsx(rows), limits)).toEqual([{ name: 'A', rows: [], truncated: true }]);
    await expect(sheets.readWorkbook(Buffer.from('a;b;c'), limits)).rejects.toMatchObject({ problem: 'unsupported' });
    await expect(sheets.readWorkbook(Buffer.from([0xd0, 0xcf, 0x11, 0xe0]), limits)).rejects.toMatchObject({ problem: 'legacy_or_encrypted' });
  });
});

describe('proteção contra .xlsx hostil (ADR-020 §2)', () => {
  it('mais de 1.000 entradas', async () => {
    const files = (n: number) => Array.from({ length: n }, (_, i) => ({ name: `f${i}`, data: 'x' }));
    expect(await zipProblem(makeXlsx(row, files(ZIP_LIMITS.entries - 3)))).toBe('ok');
    expect(await zipProblem(makeXlsx(row, files(ZIP_LIMITS.entries - 2)))).toBe('too_many_entries');
  });

  it('compressão acima de 100:1 em qualquer entrada', async () => {
    expect(await zipProblem(makeXlsx(row, [{ name: 'media/a', data: Buffer.alloc(1024 * 1024) }]))).toBe('ratio');
    expect(await problemOf(makeXlsx(row, [{ name: 'media/a', data: Buffer.alloc(1024 * 1024) }]))).toBe('unsafe');
  });

  it('mais de 50 MB descompactados na soma das entradas', async () => {
    // Abaixo de 100:1: passa na taxa e estoura só o total.
    const block = Buffer.alloc(13 * 1024 * 1024);
    for (let i = 0; i < block.length; i += 200) randomBytes(3).copy(block, i);
    const part = (n: number) => ({ name: `media/${n}`, data: block });
    expect(await zipProblem(makeXlsx(row, [part(1), part(2), part(3)]))).toBe('ok');
    expect(await zipProblem(makeXlsx(row, [part(1), part(2), part(3), part(4)]))).toBe('too_large');
  });

  it('índice que declara menos, ou mais, do que descompacta', async () => {
    for (const declaredSize of [100, 20_000]) {
      expect(await zipProblem(makeXlsx(row, [{ name: 'xl/a.xml', data: randomBytes(5000).toString('hex'), declaredSize }]))).toBe('size_mismatch');
    }
  });

  it('entrada fora do índice nunca chega à biblioteca', async () => {
    const hidden = makeZip([{ name: 'xl/escondido.xml', data: 'segredo' }]);
    const original = makeXlsx(row);
    const end = original.length - 22;
    const start = original.readUInt32LE(end + 16);
    const smuggled = Buffer.concat([original.subarray(0, start), hidden.subarray(0, 30 + 16 + 9), original.subarray(start)]);
    smuggled.writeUInt32LE(start + 55, smuggled.length - 6);
    expect((await sanitizeXlsx(smuggled)).includes('escondido')).toBe(false);
  });

  it('zip truncado, com senha ou com nome repetido', async () => {
    const good = makeXlsx(row);
    expect(await zipProblem(good.subarray(0, good.length - 30))).toBe('invalid');
    expect(await zipProblem(makeXlsx(row, [{ name: 'a', data: 'x', flags: 1 }]))).toBe('invalid');
    expect(await zipProblem(makeXlsx(row, [{ name: 'xl/workbook.xml', data: 'x' }]))).toBe('invalid');
  });

  it('célula ou linha em posição absurda derruba só a leitura', async () => {
    for (const bomb of [`<row r="9999999999">${inlineCell('A9999999999', 'x')}</row>`, `<row r="1">${inlineCell('ZZZZZZZ1', 'x')}</row>`]) {
      expect(await problemOf(makeXlsx(bomb))).toBe('unsafe');
    }
    expect(await problemOf(makeXlsx(row))).toBe('ok');
  }, 30_000);

  it('XML quebrado ou planilha sem os arquivos certos', async () => {
    expect(await problemOf(makeXlsx('<row r="x">'))).toBe('unreadable');
    expect(await problemOf(makeZip([{ name: 'xl/workbook.xml', data: '<workbook/>' }]))).toBe('unreadable');
  });
});

describe('tipo pelo conteúdo', () => {
  it('recusa o que não é planilha, qualquer que seja o nome', async () => {
    expect(await problemOf(makeZip([{ name: 'word/document.xml', data: '<x/>' }]))).toBe('unsupported');
    expect(await problemOf(Buffer.from('%PDF-1.7\n1 0 obj'))).toBe('unsupported');
    expect(await problemOf(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 1]))).toBe('unsupported');
    expect(await problemOf(Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1]))).toBe('legacy_or_encrypted');
  });
});

describe('leitura de .csv', () => {
  it('lê fora da thread principal: a API segue atendendo durante um CSV pesado', async () => {
    let turns = 0;
    const timer = setInterval(() => turns++, 5);
    const rows = await read(Buffer.from(`a${','.repeat(2_000_000)}`));
    clearInterval(timer);
    expect(rows).toEqual([{ line: 1, cells: ['a', null, null, null, null] }]);
    expect(turns).toBeGreaterThan(3);
  });

  it('Windows-1252 com ; e UTF-8 com BOM e vírgula', async () => {
    const expected = [{ line: 1, cells: ['Código', 'Descrição', 'Preço'] }, { line: 3, cells: ['1', 'Câmera; "dome"', '12,50'] }];
    expect(await read(Buffer.from('Código;Descrição;Preço\r\n;;\r\n1;"Câmera; ""dome""";12,50\r\n', 'latin1'))).toEqual(expected);
    expect(await read(Buffer.from('\uFEFFCódigo,Descrição,Preço\n\n1,"Câmera; ""dome""","12,50"\n'))).toEqual(expected);
  });

  it('separador pela maioria das linhas, fora das aspas', () => {
    expect(detectDelimiter('Lista de preços\na;b;c\n1;2;3,5\n4;5;6,5')).toBe(';');
    expect(detectDelimiter('a,b,c\n"x;y;z",2,3')).toBe(',');
  });

  it('limite de linhas, sem contar as vazias', async () => {
    expect(await problemOf(Buffer.from('a,b,c\n'.repeat(100) + ',,\n'.repeat(500)))).toBe('ok');
    expect(await problemOf(Buffer.from('a,b,c\n'.repeat(101)))).toBe('too_many_rows');
  });
});
