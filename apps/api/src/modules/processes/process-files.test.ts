import { describe, expect, it } from 'vitest';
import { SAMPLE_FILES, sampleBytes as bytes } from '../../../test/fixtures/processes/files.js';
import { isValidObjectKey } from '../../infra/storage/object-storage.js';
import { attachmentDisposition, detectFileMime, FILE_NAME_MAX, sanitizeFileName } from '../../shared/files.js';
import { processFileKey } from './process-files.js';

describe('anexos de processos', () => {
  describe('RN-46: tipo pelos magic bytes', () => {
    it('reconhece PDF, PNG, JPEG e WebP', () => {
      expect(detectFileMime(SAMPLE_FILES.pdf)).toBe('application/pdf');
      expect(detectFileMime(SAMPLE_FILES.png)).toBe('image/png');
      expect(detectFileMime(SAMPLE_FILES.jpeg)).toBe('image/jpeg');
      expect(detectFileMime(SAMPLE_FILES.webp)).toBe('image/webp');
    });

    it('recusa executável, texto, vazio e assinaturas incompletas', () => {
      for (const sample of [SAMPLE_FILES.exe, bytes('<html><script>'), bytes(), bytes('%PDF'), bytes([0x89, 0x50, 0x4e, 0x47]), bytes([0xff, 0xd8]), bytes('RIFF', [0, 0, 0, 0], 'WAVE')]) {
        expect(detectFileMime(sample)).toBeNull();
      }
    });
  });

  describe('nome do arquivo', () => {
    it('fica só o último segmento, sem controles nem marcas de direção', () => {
      expect(sanitizeFileName('C:\\Users\\ana\\Laudo final.pdf')).toBe('Laudo final.pdf');
      expect(sanitizeFileName('../../etc/passwd')).toBe('passwd');
      expect(sanitizeFileName('fatura\u202Efdp.exe')).toBe('faturafdp.exe');
      expect(sanitizeFileName('a\r\nb\t c\u0000.png')).toBe('ab c.png');
      expect(sanitizeFileName('  nota   fiscal.pdf ')).toBe('nota fiscal.pdf');
    });

    it('vazio vira "Documento"; longo é cortado em 180 caracteres', () => {
      for (const empty of [undefined, null, '', '   ', '/', '\u0000']) expect(sanitizeFileName(empty)).toBe('Documento');
      const long = `${'ã'.repeat(300)}.pdf`;
      expect(Array.from(sanitizeFileName(long))).toHaveLength(FILE_NAME_MAX);
    });

    it('Content-Disposition: sempre anexo, com nome ASCII e UTF-8', () => {
      expect(attachmentDisposition('Relatório "final" (v2).pdf')).toBe(
        `attachment; filename="Relat_rio _final_ (v2).pdf"; filename*=UTF-8''Relat%C3%B3rio%20%22final%22%20%28v2%29.pdf`,
      );
      expect(attachmentDisposition('a\r\nContent-Type: text/html')).not.toMatch(/[\r\n]/);
    });
  });

  it('chave: processes/<org>/<run>/<fileId>, válida para a porta ObjectStorage', () => {
    const key = processFileKey('00000000-0000-4000-a000-00000000000a', '00000000-0000-4000-a000-000000000101', '00000000-0000-4000-a000-000000000201');
    expect(key).toBe('processes/00000000-0000-4000-a000-00000000000a/00000000-0000-4000-a000-000000000101/00000000-0000-4000-a000-000000000201');
    expect(isValidObjectKey(key)).toBe(true);
  });
});
