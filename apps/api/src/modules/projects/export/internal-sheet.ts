import type { WriteCell } from '../../../infra/spreadsheet/spreadsheet.js';
import { neutralizeFormula } from '../../../shared/csv.js';
import type { ItemRecord, ProjectRecord } from '../projects.repository.js';
import { groupByCategory, isOverridden } from '../projects.rules.js';

/** Excel de uso interno (RN-162): fornecedor, custo, markup e preço usado. Nunca vai para o cliente. */
export const INTERNAL_NOTICE = 'Documento interno, não enviar ao cliente';

const HEADERS = ['Categoria', 'Produto', 'Marca', 'Fornecedor', 'Código no fornecedor', 'Quantidade', 'Custo', 'Markup', 'Preço calculado', 'Preço usado', 'Preço editado', 'Total Gold', 'Total Premium'];
export const INTERNAL_WIDTHS = [20, 44, 16, 24, 20, 12, 18, 10, 18, 18, 14, 20, 20];

const text = (value: string | null): string => (value === null ? '' : neutralizeFormula(value));
const bold = (value: string): WriteCell => ({ value, bold: true });
/** Em reais: na planilha o valor é um número, com o formato de moeda. */
const money = (cents: number, isBold = false): WriteCell => ({ value: cents / 100, money: true, bold: isBold });

export function internalSheet(project: ProjectRecord, items: ItemRecord[], documentNumber: string, date: string): WriteCell[][] {
  const fields: [string, string | number | null][] = [
    ['Documento', documentNumber],
    ['Data', date],
    ['Projeto', project.name],
    ['Cliente', project.customerName],
    ['Endereço', project.customerAddress],
    ['Aos cuidados de', project.customerAttention],
    ['Contato', project.customerContact],
    ['E-mail', project.customerEmail],
    ['Apartamentos', project.apartmentsCount],
  ];
  const sum = (key: 'totalGoldCents' | 'totalPremiumCents') => items.reduce((total, i) => total + i[key], 0);
  return [
    [{ value: INTERNAL_NOTICE, bold: true, warning: true, span: HEADERS.length }],
    ...fields.map(([label, value]) => [bold(label), typeof value === 'number' ? value : text(value)]),
    [],
    HEADERS.map(bold),
    ...groupByCategory(items).flatMap((group) =>
      group.items.map((i) => [
        text(group.categoryName),
        text(i.productName),
        text(i.brand),
        text(i.supplierName),
        text(i.supplierCode),
        i.quantity,
        money(i.unitCostCents),
        i.markupMillis / 1000,
        money(i.catalogUnitPriceCents),
        money(i.unitPriceCents),
        isOverridden(i) ? 'Sim' : 'Não',
        money(i.totalGoldCents),
        money(i.totalPremiumCents),
      ]),
    ),
    [bold('Subtotal'), '', '', '', '', '', '', '', '', '', '', money(sum('totalGoldCents'), true), money(sum('totalPremiumCents'), true)],
  ];
}
