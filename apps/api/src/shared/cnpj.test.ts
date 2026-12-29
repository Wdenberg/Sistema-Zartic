import { describe, expect, it } from 'vitest';
import { isValidCnpj, normalizeCnpj } from './cnpj.js';

describe('CNPJ', () => {
  it('normaliza pontuação, espaços e minúsculas', () => {
    expect(normalizeCnpj(' 12.abc.345/01de-35 ')).toBe('12ABC34501DE35');
  });
  it('aceita dígitos verificadores certos, no numérico e no alfanumérico', () => {
    // 11222333000181 e 12ABC34501DE35 são os exemplos conhecidos de cada formato.
    for (const ok of ['11222333000181', '12345678000195', '12ABC34501DE35']) expect(isValidCnpj(ok), ok).toBe(true);
  });
  it('recusa cada dígito errado, caracteres trocados, repetição e formato', () => {
    const bad = ['11222333000191', '11222333000182', '12ABC34501DE45', '12ABC34501DE36', '12ACB34501DE35', '00000000000000', '1122233300018', '112223330001811', '11222333000 81', '12ABC34501DEA5', '12abc34501de35', ''];
    for (const cnpj of bad) expect(isValidCnpj(cnpj), cnpj).toBe(false);
  });
});
