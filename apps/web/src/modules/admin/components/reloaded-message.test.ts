import { describe, expect, it } from 'vitest';
import { reloadedMessage } from './UserFormDialog.tsx';

describe('aviso depois de "Recarregar"', () => {
  it('as duas sessões no mesmo campo, e o ajuste da RN-06', () => {
    expect(
      reloadedMessage({ changedElsewhere: ['Nome', 'Clientes', 'Processos e prazos'], keptMine: ['Nome', 'Clientes'], adjusted: ['Processos e prazos'] }, true),
    ).toBe(
      'Versão atual carregada. Mudaram na outra sessão: Nome, Clientes e Processos e prazos. O que você não alterou mostra a versão atual. ' +
        'Nome e Clientes mudaram nas duas sessões; ficou o que você escolheu. ' +
        'Pela regra de que Processos de DP não passa de Processos e prazos, Processos e prazos foi ajustado. ' +
        'Revise e salve, ou descarte as suas alterações.',
    );
  });

  it('nada mudou na outra sessão', () => {
    expect(reloadedMessage({ changedElsewhere: [], keptMine: [], adjusted: [] }, true)).toBe(
      'Versão atual carregada. O nome e as permissões não mudaram na outra sessão. Revise e salve, ou descarte as suas alterações.',
    );
  });
});
