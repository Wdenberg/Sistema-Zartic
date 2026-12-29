import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { pdfPages } from '../../../test/fixtures/pdf-text.js';
import { PdfmakePdfs, type PdfDocument, type PdfNode } from './pdf.js';

const pdfs = new PdfmakePdfs();
const doc = (content: PdfNode[]): PdfDocument => ({ title: 'Teste', footer: 'Rodapé', content, styles: {}, images: {} });

describe('PDF (ADR-020)', () => {
  it('acentos, cedilha e "R$" saem com a fonte embutida', async () => {
    const [page] = pdfPages(await pdfs.render(doc(['Instalação de câmeras à distância: çãõéêíóúü ÇÃÕ R$ 1.234,56'])));
    expect(page).toContain('Instalaçãodecâmerasàdistância:çãõéêíóúüÇÃÕR$1.234,56');
    expect(page).toContain('RodapéPágina1de1');
  });

  it('não lê arquivo do servidor nem busca endereço de fora', async () => {
    const local = fileURLToPath(import.meta.url);
    for (const image of [local, '/etc/hostname', 'http://127.0.0.1:9/x.png']) await expect(pdfs.render(doc([{ image }]))).rejects.toMatchObject({ problem: 'failed' });
  });

  it('para no limite de tempo, recusa o excesso na fila e segue funcionando', async () => {
    await expect(new PdfmakePdfs({ memoryMb: 512, timeoutMs: 1, maxPending: 5 }).render(doc(['x']))).rejects.toMatchObject({ problem: 'too_heavy' });
    const small = new PdfmakePdfs({ memoryMb: 512, timeoutMs: 20_000, maxPending: 1 });
    const first = small.render(doc(['x']));
    await expect(small.render(doc(['x']))).rejects.toMatchObject({ problem: 'busy' });
    await first;
    expect((await small.render(doc(['x']))).subarray(0, 5).toString()).toBe('%PDF-');
  });
});
