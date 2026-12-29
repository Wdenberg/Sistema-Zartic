import { describe, expect, it } from 'vitest';
import { initials } from './initials.ts';

describe('initials', () => {
  it('as duas primeiras palavras, em maiúsculas', () => {
    expect(initials('Ana Souza Lima')).toBe('AS');
    expect(initials('condomínio residencial')).toBe('CR');
    expect(initials('Édson')).toBe('É');
  });

  it('espaços repetidos, tabulação e nas pontas não contam; vazio fica vazio', () => {
    expect(initials('  Bruno\t  Convidado ')).toBe('BC');
    expect(initials('')).toBe('');
    expect(initials('   ')).toBe('');
  });
});
