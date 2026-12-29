import { describe, expect, it } from 'vitest';
import { blockFullMessage, QuoteBlockFullError, quoteCells, quoteFileName, wrapDescription, type QuoteItem } from './quote-sheet.js';

const item = (patch: Partial<QuoteItem> = {}): QuoteItem => ({ block: 'cctv', description: 'Câmera', quantity: 2, unitCostCents: 10_000, unitPriceCents: 15_100, supplierName: 'Fornecedor', supplierCode: null, ...patch });
const customer = { name: 'Condomínio Fictício', address: null, attention: null, apartmentsCount: null };
const cellsOf = (items: QuoteItem[], patch: Partial<typeof customer> | Record<string, unknown> = {}) =>
  quoteCells({ documentNumber: '2026-001-G', date: { year: 2026, month: 12, day: 29 }, consultant: 'Pessoa', version: 'Gold', customer: { ...customer, ...patch }, items });
const full = (items: QuoteItem[]) => {
  try {
    cellsOf(items);
  } catch (error) {
    if (error instanceof QuoteBlockFullError) return blockFullMessage(error);
    throw error;
  }
  return 'cabe';
};
const LONG = 'CÂMERA BULLET IP COM INFRAVERMELHO DE TRINTA METROS E LENTE VARIFOCAL MOTORIZADA PARA ÁREA EXTERNA';

describe('cotação em Excel', () => {
  it('cabeçalho: número, data do Excel, quem exporta, pacote e cliente; o que falta fica como no modelo', () => {
    const cells = cellsOf([]);
    // 29/12/2026 no calendário do Excel.
    expect([...cells]).toEqual([['C4', '2026-001-G'], ['C6', 46385], ['C7', 'Pessoa'], ['C8', 'Gold'], ['A10', 'Condomínio Fictício']]);
    const complete = cellsOf([], { address: 'Rua Exemplo, 10', attention: 'Pessoa Síndica', apartmentsCount: 48 });
    expect([complete.get('A11'), complete.get('A12'), complete.get('I451')]).toEqual(['Rua Exemplo, 10', 'Att. Sr. Pessoa Síndica', 48]);
  });

  it('cada item entra no bloco dele, com valor, custo, fornecedor e as fórmulas do modelo', () => {
    const cells = cellsOf([item(), item({ block: 'alarm', description: 'Sensor', supplierCode: 'F-1' })]);
    expect(['A16', 'F16', 'G16', 'H16', 'I16', 'J16', 'K16', 'L16'].map((ref) => cells.get(ref))).toEqual([
      'Câmera', 2, 151, { formula: 'G16*F16' }, { formula: 'IF(J16=0,0,G16/J16)' }, 100, { formula: 'IF(G16=0,0,J16*F16)' }, 'Fornecedor',
    ]);
    expect([cells.get('A122'), cells.get('L122'), cells.has('A17')]).toEqual(['Sensor', 'Fornecedor (F-1)', false]);
  });

  it('descrição comprida continua na linha de baixo, com os valores na última', () => {
    const lines = wrapDescription(LONG);
    expect(lines.length).toBe(2);
    expect(lines.join(' ')).toBe(LONG);
    const cells = cellsOf([item({ description: LONG }), item()]);
    expect([cells.get('A16'), cells.get('A17'), cells.has('F16'), cells.get('F17'), cells.get('A18')]).toEqual([...lines, false, 2, 'Câmera']);
    expect(wrapDescription('x'.repeat(250)).join('')).toBe('x'.repeat(250));
  });

  it('o CFTV continua na segunda página, sem dividir um item entre as duas', () => {
    const cells = cellsOf([...Array.from({ length: 30 }, () => item()), item({ description: LONG })]);
    expect([cells.has('A46'), cells.has('A69'), cells.get('F70')]).toEqual([false, true, 2]);
  });

  it('bloco cheio é recusado, com o que falta', () => {
    const many = (n: number, block: QuoteItem['block']) => Array.from({ length: n }, () => item({ block }));
    expect([full(many(49, 'cctv')), full(many(19, 'alarm')), full(many(29, 'guard_tour'))]).toEqual(['cabe', 'cabe', 'cabe']);
    expect(full(many(20, 'alarm'))).toBe('O bloco "Sistema de alarme" do modelo tem 19 linhas, e este projeto precisa de 20. Tire itens ou encurte as descrições.');
    expect(full([...many(30, 'cctv'), item({ description: LONG }), ...many(17, 'cctv')])).toBe('Os itens do bloco "Circuito fechado de televisão" não cabem nas páginas do modelo. Tire itens ou encurte as descrições.');
  });

  it('o kit de exemplo do bastão de ronda sai só quando o projeto tem itens nesse bloco', () => {
    expect(cellsOf([item()]).has('A388')).toBe(false);
    const cells = cellsOf([item({ block: 'guard_tour' })]);
    expect([cells.get('A387'), cells.get('A388'), cells.get('J389'), cells.get('K389')]).toEqual(['Câmera', null, null, { formula: 'IF(G389=0,0,J389*F389)' }]);
  });

  it('nome do arquivo: o do modelo, sem o que o Windows não aceita', () => {
    expect(quoteFileName('2026-001', 'Cond. A/B: "Torre"  <1>', 'Gold')).toBe('_AaCota.2026-001.Cond. A B Torre 1.Gold.PA02.xlsx');
    expect(quoteFileName('2026-001', 'x'.repeat(180), 'Premium')).toBe(`_AaCota.2026-001.${'x'.repeat(100)}.Premium.PA02.xlsx`);
  });
});
