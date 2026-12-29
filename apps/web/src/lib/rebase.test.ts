import { describe, expect, it } from 'vitest';
import { rebaseParts, reloadedMessage } from './rebase.ts';

describe('409: reaplicar o rascunho sobre a versão atual', () => {
  type Form = { a: number; list: number[]; text: string; nested: { p: number; q: number } };
  const parts = [
    ['a', 'Campo A'],
    ['list', 'Lista'],
    ['text', 'Texto'],
    ['nested', 'Grupo'],
  ] as const;

  it('o que a pessoa não mexeu vira o atual; o que ela mexeu fica; mudança nas duas sessões é avisada', () => {
    const opened: Form = { a: 1, list: [1], text: 'x', nested: { p: 1, q: 2 } };
    const mine: Form = { a: 2, list: [1], text: 'minha', nested: { p: 1, q: 2 } };
    const current: Form = { a: 1, list: [1, 2], text: 'deles', nested: { q: 2, p: 1 } };

    const result = rebaseParts(opened, mine, current, parts);

    expect(result.draft).toEqual({ a: 2, list: [1, 2], text: 'minha', nested: { p: 1, q: 2 } });
    // A ordem das chaves não conta como mudança.
    expect(result.changedElsewhere).toEqual(['Lista', 'Texto']);
    expect(result.keptMine).toEqual(['Texto']);
  });

  it('as duas sessões com o mesmo valor: não é conflito', () => {
    const opened: Form = { a: 1, list: [], text: 'x', nested: { p: 1, q: 1 } };
    const same: Form = { ...opened, text: 'igual' };
    expect(rebaseParts(opened, same, same, parts)).toMatchObject({ changedElsewhere: ['Texto'], keptMine: [] });
  });

  it('o aviso depois de "Recarregar"', () => {
    expect(reloadedMessage({ changedElsewhere: [], keptMine: [] })).toBe(
      'Versão atual carregada. Nada do que o formulário mostra mudou na outra sessão. Revise e salve de novo.',
    );
    expect(reloadedMessage({ changedElsewhere: ['Lista', 'Texto'], keptMine: ['Texto'] })).toBe(
      'Versão atual carregada. Mudou na outra sessão: Lista e Texto. O que você não alterou mostra a versão atual. ' +
        'Texto: mudou nas duas sessões; ficou o que você escreveu. Revise e salve de novo.',
    );
  });
});
