import { describe, expect, it } from 'vitest';
import { safeExternalUrl } from './safe-url.ts';

describe('safeExternalUrl (ADR-013 §2.7)', () => {
  it('endereço https absoluto vira link, normalizado', () => {
    expect(safeExternalUrl('https://arquivos.exemplo.invalid/foto 1.jpg')).toBe('https://arquivos.exemplo.invalid/foto%201.jpg');
    expect(safeExternalUrl('  https://exemplo.invalid  ')).toBe('https://exemplo.invalid/');
  });

  it.each([
    ['javascript:alert(1)'],
    ['JaVaScRiPt:alert(1)'],
    ['data:text/html,<script>alert(1)</script>'],
    ['http://exemplo.invalid/foto.jpg'],
    ['//exemplo.invalid/foto.jpg'],
    ['/relativo/foto.jpg'],
    ['ftp://exemplo.invalid/foto.jpg'],
    ['foto.jpg'],
    [''],
    [null],
    [undefined],
  ])('%s → sem link', (value) => {
    expect(safeExternalUrl(value)).toBeNull();
  });
});
