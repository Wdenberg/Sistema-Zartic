import { randomBytes } from 'node:crypto';
import { utimes, writeFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { makeQuoteTemplate, writeQuoteTemplate } from '../../../test/fixtures/quote-template.js';
import { makeXlsx } from '../../../test/fixtures/zip.js';
import { readCompoundFile, writeEncryptedCompoundFile } from './compound-file.js';
import { decryptXlsx, encryptXlsx, WrongPasswordError } from './encrypted-xlsx.js';
import { extractWorkbook } from './safe-zip.js';
import { FileWorkbookTemplate, type TemplateCell, type TemplateError } from './workbook-template.js';

const PASSWORD = 'senha-ficticia-1';
const layout = { labels: { A4: 'COTAÇÃO', A15: 'CIRCUITO FECHADO DE TELEVISÃO' } };

describe('arquivo com senha', () => {
  it.each([0, 1, 4096, 5000, 200_000])('fecha e abre %i bytes; a senha errada é recusada', async (size) => {
    const data = randomBytes(size);
    const file = await encryptXlsx(data, PASSWORD);
    expect((await decryptXlsx(file, PASSWORD)).equals(data)).toBe(true);
    if (size === 1) await expect(decryptXlsx(file, 'outra-senha')).rejects.toThrow(WrongPasswordError);
  });

  it('cada arquivo tem chave e sais próprios, e nada do conteúdo aparece', async () => {
    const data = Buffer.from('conteúdo sigiloso '.repeat(500));
    const [a, b] = [await encryptXlsx(data, PASSWORD), await encryptXlsx(data, PASSWORD)];
    expect(a.equals(b)).toBe(false);
    expect(a.includes('sigiloso')).toBe(false);
  });

  it('o envelope guarda fluxos pequenos e grandes, e recusa estrutura quebrada', () => {
    const [info, encrypted] = [randomBytes(1300), randomBytes(3_000_000)];
    const file = writeEncryptedCompoundFile(info, encrypted);
    const streams = readCompoundFile(file);
    expect(streams.get('EncryptionInfo')?.equals(info)).toBe(true);
    expect(streams.get('EncryptedPackage')?.equals(encrypted)).toBe(true);
    expect(() => readCompoundFile(file.subarray(0, 4000))).toThrow();
    expect(() => readCompoundFile(randomBytes(2000))).toThrow();
  });
});

describe('modelo preenchido', () => {
  let file: Awaited<ReturnType<typeof writeQuoteTemplate>>;
  beforeAll(async () => {
    file = await writeQuoteTemplate(PASSWORD);
  });
  afterAll(() => file.remove());

  const open = async (bytes: Buffer) => new Map((await extractWorkbook(await decryptXlsx(bytes, PASSWORD))).map((f) => [f.name, f.data.toString('utf8')]));
  const fill = (cells: Record<string, TemplateCell>, template = new FileWorkbookTemplate(file.path, PASSWORD)) => template.fill(layout, new Map(Object.entries(cells)));
  const problem = (filling: Promise<unknown>) => filling.then(() => 'ok', (e: TemplateError) => e.problem);

  it('troca só o conteúdo das células: estilo, imagem e fórmula ficam; o resultado salvo sai para ser recalculado', async () => {
    const parts = await open(await fill({ A16: '=1+1 <b> & \u0001', F16: 3, H16: { formula: 'G16*F16' }, A387: null, K387: { formula: 'G387*2' } }));
    const sheet = parts.get('xl/worksheets/sheet1.xml')!;
    expect(sheet).toContain('<c r="A16" s="65" t="inlineStr"><is><t xml:space="preserve">=1+1 &lt;b&gt; &amp; </t></is></c>');
    expect(sheet).toContain('<c r="F16" s="70"><v>3</v></c>');
    expect(sheet).toContain('<c r="H16" s="72"><f>G16*F16</f></c>');
    expect(sheet).toContain('<c r="A387"/>');
    expect(sheet).toContain('<c r="K387" s="7"><f t="shared" ref="K387:K389" si="6">G387*2</f></c>');
    expect(sheet).toContain('<c r="E99" s="3"><f>SUM(H14:H48)+SUM(H67:H98)</f></c>');
    expect(sheet).toContain('<c r="A55" s="4" t="str"><f>$A$2</f></c>');
    expect(sheet).toContain('<sheetView workbookViewId="0"><selection activeCell="A1" sqref="A1"/>');
    expect(parts.get('xl/workbook.xml')).toContain('<calcPr fullCalcOnLoad="1" calcId="1"/>');
    expect([...parts.keys()]).not.toContain('xl/calcChain.xml');
    expect(parts.get('xl/_rels/workbook.xml.rels')! + parts.get('[Content_Types].xml')!).not.toContain('calcChain');
    expect(parts.get('xl/media/image1.png')).toBe('\u0001\u0002\u0003');
  });

  it('recusa modelo ausente, com outra senha, ilegível ou com as posições mudadas', async () => {
    expect(await problem(fill({}, new FileWorkbookTemplate(undefined, PASSWORD)))).toBe('not_configured');
    expect(await problem(fill({}, new FileWorkbookTemplate(file.path, '')))).toBe('not_configured');
    expect(await problem(fill({}, new FileWorkbookTemplate(`${file.path}.nao-existe`, PASSWORD)))).toBe('not_configured');
    expect(await problem(fill({}, new FileWorkbookTemplate(file.path, 'outra-senha')))).toBe('wrong_password');
    expect(await problem(fill({ ZZ1: 1 }))).toBe('unexpected_layout');
    expect(await problem(fill({ K387: 5 }))).toBe('unexpected_layout');
    const other = await writeQuoteTemplate(PASSWORD, makeQuoteTemplate({ A4: 'PROPOSTA' }));
    const broken = await writeQuoteTemplate(PASSWORD, makeXlsx('<row r="1"/>'));
    expect(await problem(fill({}, new FileWorkbookTemplate(other.path, PASSWORD)))).toBe('unexpected_layout');
    expect(await problem(fill({}, new FileWorkbookTemplate(broken.path, PASSWORD)))).toBe('unreadable');
    await Promise.all([other.remove(), broken.remove()]);
  });

  it('o modelo trocado no servidor vale na exportação seguinte, e uma falha não fica guardada', async () => {
    const own = await writeQuoteTemplate(PASSWORD);
    const template = new FileWorkbookTemplate(own.path, PASSWORD);
    const put = async (bytes: Buffer, at: number) => {
      await writeFile(own.path, bytes);
      await utimes(own.path, at, at);
    };
    expect(await problem(fill({}, template))).toBe('ok');
    await put(Buffer.from('quebrado'), 1000);
    expect(await problem(fill({}, template))).toBe('unreadable');
    // Sem senha também serve.
    await put(makeQuoteTemplate({ C5: 'Modelo novo' }), 2000);
    expect((await open(await fill({}, template))).get('xl/worksheets/sheet1.xml')).toContain('Modelo novo');
    await own.remove();
  });
});
