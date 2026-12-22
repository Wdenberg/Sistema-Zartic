import { describe, expect, it } from 'vitest';
import { ACCENTED, escapeLike, foldAccents, PLAIN } from './search.js';

describe('busca sem acento', () => {
  it('foldAccents tira acentos e cedilha e mantém o resto', () => {
    expect(foldAccents('José Antônio Conceição Ñandú')).toBe('Jose Antonio Conceicao Nandu');
    expect(foldAccents('50% _x\\')).toBe('50% _x\\');
  });

  it('o translate() troca cada letra acentuada pela mesma letra sem acento, posição a posição', () => {
    expect([...PLAIN]).toHaveLength([...ACCENTED].length);
    expect(PLAIN).toMatch(/^[A-Za-z]+$/);
    expect([...ACCENTED].every((c, i) => foldAccents(c) === PLAIN[i])).toBe(true);
  });

  it('escapeLike neutraliza curingas e a barra invertida', () => {
    expect(escapeLike('50%_off\\x')).toBe('50\\%\\_off\\\\x');
  });
});
