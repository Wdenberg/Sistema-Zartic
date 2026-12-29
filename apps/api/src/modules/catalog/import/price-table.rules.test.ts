import { describe, expect, it } from 'vitest';
import { priceTable, type TableLine } from '../../../../test/fixtures/price-table.js';
import { FileSpreadsheets } from '../../../infra/spreadsheet/spreadsheet.js';
import { checkRows, findTableHeader, nameKey, parseDate, parseMarkupFormula, parseTable, similarNames, suggestProducts, type TableOffer } from './price-table.rules.js';

const TODAY = '2026-12-29';
const J = 9;
const sheets = new FileSpreadsheets();
async function parse(lines: TableLine[]) {
  const [sheet] = await sheets.readWorkbook(priceTable(lines), { rows: 100, columns: 50, cellChars: 500 });
  const header = findTableHeader(sheet!.rows)!;
  return { header, ...parseTable(sheet!.rows, header, TODAY) };
}
const item = (patch: TableLine = {}): TableLine => ({ name: 'Câmera', cost: 10, supplier: 'Alfa', date: '01/12/2026', formula: 'J#*$J$7', ...patch });
const product = (id: string, name: string, active = true) => ({ id, name, brand: null, manufacturerCode: null, ean: null, active });
const offer = (patch: Partial<TableOffer> = {}): TableOffer => ({ id: 'o', productId: 'p', supplierId: 'alfa', priceCents: 1000, priceDate: '2026-12-01', priceUpdatedAt: new Date('2026-12-10T12:00:00Z'), active: true, ...patch });

describe('markup da fórmula (RN-159)', () => {
  it('célula, produto de células e valor fixo', () => {
    const of = (formula: string) => parseMarkupFormula(formula, J);
    expect([of('J16*$J$7'), of('(J16*$J$4)*$J$3'), of('J16*1.5'), of('J16*$J$7*1.1')]).toEqual([
      { key: 'J7', millis: 1000 }, { key: 'J3×J4', millis: 1000 }, { key: null, millis: 1500 }, { key: 'J7×1.1', millis: 1100 },
    ]);
  });

  it('qualquer outra conta não é markup', () => {
    for (const formula of ['J16', 'J16*J16', 'J16+$J$7', 'K16*$J$7', 'IF(J16=0,0,J16*$J$7)', 'J16*0.5', 'J16*200', '$J$7*$J$6', undefined]) expect(parseMarkupFormula(formula, J), formula).toBeNull();
  });
});

it('data: célula de data, texto brasileiro e número do Excel; o que não existe é nulo', () => {
  expect([parseDate('2026-11-11'), parseDate('1/2/26'), parseDate({ number: '46337' })]).toEqual(['2026-11-11', '2026-02-01', '2026-11-11']);
  for (const cell of ['31/02/2026', '25/112026', '01?08?24', '', null, { number: '43' }]) expect(parseDate(cell)).toBeNull();
});

describe('leitura da tabela (RN-150, RN-153, RN-154, RN-157)', () => {
  it('acha o cabeçalho e, sem título, a data, a observação e a fórmula pelo conteúdo', async () => {
    const { header, rows } = await parse([item({ note: 'NÃO COTAR' }), item({ formula: 'J#*1.5' })]);
    expect(header.mapping).toEqual({ name: 'Descrição dos itens', cost: 'CUSTO', supplier: 'EMPRESAS', type: 'TIPO', date: 'Coluna 13', note: 'COD SISTEMA', sale: 'Unidade' });
    expect(rows.map((r) => [r.line, r.costCents, r.date, r.markupKey, r.ownMarkupMillis])).toEqual([[15, 1000, '2026-12-01', 'J7', null], [16, 1000, '2026-12-01', null, 1500]]);
  });

  it('fórmula compartilhada vale para todas as células do grupo', async () => {
    const { rows } = await parse([item({ shared: '<f t="shared" ref="G15:G16" si="0">J15*$J$7</f>' }), item({ shared: '<f t="shared" si="0"/>' })]);
    expect(rows.map((r) => r.markupKey)).toEqual(['J7', 'J7']);
  });

  it('título abre trecho; ficam fora sem custo, sem fornecedor e "NÃO COTAR"; "saiu de linha" só avisa', async () => {
    const { rows, sections } = await parse([
      { name: 'ALARMES', date: '01/12/2026' }, item(), item({ cost: 0 }), { name: 'Sensor', supplier: 'Alfa' }, { name: 'Sirene', cost: 5 },
      item({ note: 'não cotar' }), item({ note: 'Saiu de linha' }), item({ cost: 'a combinar' }), item({ date: '01/12/2030' }),
    ]);
    expect(sections).toEqual([{ line: 15, title: 'ALARMES' }]);
    expect(rows.map((r) => r.excluded ?? r.error)).toEqual([null, 'Sem custo.', 'Sem custo.', 'Sem fornecedor.', 'Marcado como "NÃO COTAR".', null, 'Preço ilegível.', null]);
    expect(rows[5]?.warnings).toEqual(['A planilha diz que saiu de linha.']);
    expect(rows[7]).toMatchObject({ date: null, warnings: ['Data da cotação inválida ou no futuro: foi ignorada.'] });
  });

  it('descrição em várias linhas junta-se ao nome da próxima com custo; interrompida, fica de fora', async () => {
    const long = `Estação de trabalho ${'x'.repeat(50)}`;
    const { rows } = await parse([{ name: long }, { name: long }, item({ name: 'com monitor' }), { name: long }, {}, item(), { name: 'n'.repeat(200) }, item({ name: 'n'.repeat(60) })]);
    expect(rows.map((r) => [r.line, r.name.length, r.excluded ?? r.error])).toEqual([[17, 153, null], [18, 70, 'Sem custo.'], [20, 6, null], [22, 250, 'Nome com mais de 250 caracteres.']]);
    expect(rows[0]?.warnings).toEqual(['Nome montado com 3 linhas da planilha. Confira.']);
  });
});

describe('conferência com o catálogo (RN-152, RN-155, RN-156, RN-158)', () => {
  const alfa = (key: string) => ({ alfa: 'alfa', beta: 'beta', 'alfa ltda': 'alfa' })[key] ?? null;
  const check = async (lines: TableLine[], offers: TableOffer[] = [], products = [product('p', 'CAMERA ')]) => checkRows((await parse(lines)).rows, alfa, { products, offers });

  it('mesmo nome e fornecedor: vale a cotação mais recente e, no empate, a última; também com dois nomes do mesmo fornecedor', async () => {
    const rows = await check([item({ date: '02/12/2026' }), item(), item({ name: 'câmera', supplier: 'ALFA  LTDA', date: '02/12/2026' }), item({ supplier: 'Beta' }), item({ supplier: 'Outro' })]);
    expect(rows.map((r) => [r.status, r.reason])).toEqual([
      ['duplicate', 'Repetido: vale a linha 17.'], ['duplicate', 'Repetido: vale a linha 17.'], ['new_offer', null], ['new_offer', null], ['excluded', 'Fornecedor ignorado.'],
    ]);
  });

  it('cotação mais antiga não substitui; sem data na oferta, vale o dia em que o custo foi gravado', async () => {
    const status = async (line: TableLine, current: TableOffer) => (await check([line], [current]))[0]?.status;
    expect(await status(item({ cost: 12 }), offer())).toBe('price_changed');
    expect(await status(item({ cost: 12, date: '30/11/2026' }), offer())).toBe('older_quote');
    expect(await status(item({ cost: 12, date: '09/12/2026' }), offer({ priceDate: null }))).toBe('older_quote');
    expect(await status(item({ cost: 12, date: '10/12/2026' }), offer({ priceDate: null }))).toBe('price_changed');
    expect(await status(item({ date: '30/11/2020' }), offer())).toBe('unchanged');
  });

  it('entre produtos de mesmo nome, o ativo; sem produto, sugere os parecidos', async () => {
    const products = [product('velho', 'Câmera', false), product('p', 'Câmera'), product('dome', 'Câmera Dome VIP')];
    expect((await check([item()], [], products))[0]).toMatchObject({ productId: 'p', warnings: [] });
    const [row] = await suggestProducts(await check([item({ name: 'Câmera dome externa' })], [], products), products);
    expect([row?.status, row?.suggestions[0]?.productId]).toEqual(['new_product', 'dome']);
  });
});

it('nomes: iguais sem acento, maiúsculas e espaços; parecidos só são sugeridos', () => {
  expect(nameKey('  Armazém   CORAL ')).toBe('armazem coral');
  expect(similarNames('Securicenter', [{ name: 'Securi Center' }, { name: 'Beta' }, { name: 'Security Center' }]).map((s) => s.name)).toEqual(['Securi Center', 'Security Center']);
});
