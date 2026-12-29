import { PDF_MARGIN, type PdfDocument, type PdfNode } from '../../../../infra/pdf/pdf.js';
import { formatBrl } from '../../../../shared/money.js';
import { ZARTIC_LOGO } from './zartic-logo.js';

/**
 * Proposta comercial em PDF (RN-160). Só o visual: os dados chegam prontos, e o tipo não tem campo para o fornecedor nem
 * para o preço de catálogo (RN-161). Os textos da empresa (validade, pagamento, garantia) entram aqui.
 */
export interface Proposal {
  tier: 'gold' | 'premium';
  documentNumber: string;
  /** `dd/mm/aaaa`. */
  date: string;
  projectName: string;
  customer: { name: string; address: string | null; contact: string | null; attention: string | null; email: string | null; apartmentsCount: number | null };
  groups: { categoryName: string; items: { description: string; quantity: number; unitPriceCents: number; totalCents: number }[] }[];
  totalCents: number;
  /** JPEG, na ordem definida. */
  photos: Uint8Array[];
}

/** O azul da logo. */
const NAVY = '#142a74';
const LINE = '#dfe5ee';
const TIERS = { gold: { label: 'GOLD', color: '#ffd34f', text: NAVY }, premium: { label: 'PREMIUM', color: NAVY, text: '#ffffff' } };
const CONTENT_WIDTH = 595 - 2 * PDF_MARGIN;
const PHOTOS_PER_PAGE = 2;

const bottomLine = { border: [false, false, false, true], borderColor: [LINE, LINE, LINE, LINE] };
const filled = (fillColor: string) => ({ border: [false, false, false, false], fillColor });
/** Uma palavra maior que a coluna alargaria a tabela para fora da página: só nesse caso, quebra em qualquer letra. */
const typed = (text: string) => ({ text, ...(/\S{25}/.test(text) ? { wordBreak: 'break-all' } : {}) });
const right = { alignment: 'right', noWrap: true };

export function proposalTemplate(p: Proposal): PdfDocument {
  return {
    title: `Proposta ${p.documentNumber}`,
    footer: `Proposta ${p.documentNumber}`,
    styles: {
      title: { fontSize: 18, bold: true, color: NAVY },
      heading: { fontSize: 12, bold: true, color: NAVY },
      muted: { color: '#5d6e86' },
    },
    images: { logo: ZARTIC_LOGO, ...Object.fromEntries(p.photos.map((bytes, i) => [`photo${i}`, bytes])) },
    content: [header(p), customer(p), items(p), ...photos(p.photos.length)],
  };
}

function header({ tier, documentNumber, date, projectName }: Proposal): PdfNode {
  const { label, color, text } = TIERS[tier];
  return {
    margin: [0, 0, 0, 18],
    columns: [
      { width: 108, image: 'logo', fit: [92, 80] },
      { width: '*', margin: [0, 14, 0, 0], stack: [{ text: 'Proposta comercial', style: 'title' }, { ...typed(projectName), fontSize: 11, margin: [0, 2, 12, 0] }] },
      {
        width: 150,
        stack: [
          { table: { widths: ['*'], body: [[{ text: label, bold: true, fontSize: 16, color: text, alignment: 'center', margin: [0, 5, 0, 4], ...filled(color) }]] } },
          { text: `Nº ${documentNumber}`, bold: true, alignment: 'right', margin: [0, 6, 0, 0] },
          { text: `Data: ${date}`, style: 'muted', alignment: 'right' },
        ],
      },
    ],
  };
}

function customer({ customer: c }: Proposal): PdfNode {
  const fields: [string, string | null][] = [
    ['Cliente', c.name],
    ['Endereço', c.address],
    ['Aos cuidados de', c.attention],
    ['Contato', c.contact],
    ['E-mail', c.email],
    ['Apartamentos', c.apartmentsCount === null ? null : c.apartmentsCount.toLocaleString('pt-BR')],
  ];
  const body = fields.flatMap(([label, value]) => (value ? [[{ text: label, style: 'muted', ...filled('#f5f7fa') }, { ...typed(value), ...filled('#f5f7fa') }]] : []));
  return { margin: [0, 0, 0, 18], table: { widths: [90, '*'], body } };
}

function items({ groups, totalCents, tier }: Proposal): PdfNode {
  const head = ['Descrição', 'Quantidade', 'Valor unitário', 'Valor total'].map((text, i) => ({ text, bold: true, color: '#ffffff', ...filled(NAVY), ...(i ? right : {}) }));
  const rows = groups.flatMap((group) => [
    [{ ...typed(group.categoryName), bold: true, color: NAVY, colSpan: 4, ...filled('#eef1f5') }, '', '', ''],
    ...group.items.map((item) => [
      { ...typed(item.description), ...bottomLine },
      { text: item.quantity.toLocaleString('pt-BR'), ...right, ...bottomLine },
      { text: formatBrl(item.unitPriceCents), ...right, ...bottomLine },
      { text: formatBrl(item.totalCents), ...right, ...bottomLine },
    ]),
  ]);
  return [
    { table: { headerRows: 1, dontBreakRows: true, keepWithHeaderRows: 2, widths: ['*', 58, 98, 108], body: [head, ...rows] } },
    {
      margin: [0, 10, 0, 0],
      unbreakable: true,
      table: { widths: ['*', 160], body: [[{ text: `Total ${TIERS[tier].label}`, bold: true, fontSize: 12, color: NAVY, ...filled('#eef1f5') }, { text: formatBrl(totalCents), bold: true, fontSize: 12, color: NAVY, ...right, ...filled('#eef1f5') }]] },
    },
  ];
}

/** P1: duas por página, a partir de uma página nova. */
function photos(count: number): PdfNode[] {
  return Array.from({ length: count }, (_, i) => ({
    unbreakable: true,
    ...(i % PHOTOS_PER_PAGE === 0 ? { pageBreak: 'before' } : {}),
    stack: [
      ...(i === 0 ? [{ text: 'Fotos', style: 'heading', margin: [0, 0, 0, 8] }] : []),
      { image: `photo${i}`, fit: [CONTENT_WIDTH, 320], alignment: 'center' },
      { text: `Foto ${i + 1}`, style: 'muted', fontSize: 8, alignment: 'center', margin: [0, 4, 0, 12] },
    ],
  }));
}
