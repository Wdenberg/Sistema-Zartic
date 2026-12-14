import { describe, expect, it } from 'vitest';
import { rebaseDraft, type UserDraft } from './draft.ts';
import { presetMatrix, setLevel } from './permissions.ts';

const analyst = presetMatrix('analyst');
const opened: UserDraft = { name: 'Ana Analista', matrix: analyst };

describe('rebaseDraft (409 → Recarregar)', () => {
  it('o que a pessoa não mexeu vem da versão atual: a permissão retirada na outra sessão não volta', () => {
    const theirs = setLevel(setLevel(analyst, 'records', 'view'), 'reports', 'view');
    const result = rebaseDraft(opened, { name: 'Ana Souza', matrix: analyst }, { name: 'Ana Analista', matrix: theirs });

    expect(result.draft).toEqual({ name: 'Ana Souza', matrix: theirs });
    expect(result.changedElsewhere).toEqual(['Atendimentos', 'Relatórios mensais']);
    expect(result.keptMine).toEqual([]);
  });

  it('no sentido inverso: a pessoa mexeu só nas permissões, e o nome novo da outra sessão fica', () => {
    const mine = setLevel(analyst, 'customers', 'edit');
    const result = rebaseDraft(opened, { name: 'Ana Analista', matrix: mine }, { name: 'Ana Souza', matrix: analyst });

    expect(result.draft).toEqual({ name: 'Ana Souza', matrix: mine });
    expect(result.changedElsewhere).toEqual(['Nome']);
  });

  it('as duas sessões mudaram o mesmo campo: fica o da pessoa, e o campo é avisado', () => {
    const result = rebaseDraft(
      opened,
      { name: 'Ana Souza', matrix: setLevel(analyst, 'customers', 'edit') },
      { name: 'Ana da Outra Sessão', matrix: setLevel(analyst, 'customers', 'none') },
    );

    expect(result.draft).toEqual({ name: 'Ana Souza', matrix: setLevel(analyst, 'customers', 'edit') });
    expect(result.changedElsewhere).toEqual(['Nome', 'Clientes']);
    expect(result.keptMine).toEqual(['Nome', 'Clientes']);
  });

  it('a mesma mudança nas duas sessões não é conflito', () => {
    const result = rebaseDraft(opened, { name: 'Ana Souza', matrix: analyst }, { name: 'Ana Souza', matrix: analyst });
    expect(result.keptMine).toEqual([]);
    expect(result.changedElsewhere).toEqual(['Nome']);
  });

  it('RN-06: a pessoa subiu só o DP e a outra sessão baixou Processos → Processos sobe junto com o DP', () => {
    const base = { ...analyst, processes: 'view', peopleProcesses: 'none' } as const;
    const result = rebaseDraft(
      { name: opened.name, matrix: base },
      { name: opened.name, matrix: setLevel(base, 'peopleProcesses', 'view') },
      { name: opened.name, matrix: { ...base, processes: 'none' } },
    );
    expect([result.draft.matrix.peopleProcesses, result.draft.matrix.processes]).toEqual(['view', 'view']);
    expect(result.adjusted).toEqual(['Processos e prazos']);
  });

  it('RN-06: a pessoa só baixou o DP e a outra sessão tirou os dois → Processos não volta', () => {
    const base = { ...analyst, processes: 'edit', peopleProcesses: 'edit' } as const;
    const result = rebaseDraft(
      { name: opened.name, matrix: base },
      { name: opened.name, matrix: setLevel(base, 'peopleProcesses', 'view') },
      { name: opened.name, matrix: { ...base, processes: 'none', peopleProcesses: 'none' } },
    );
    expect([result.draft.matrix.peopleProcesses, result.draft.matrix.processes]).toEqual(['none', 'none']);
    expect(result.adjusted).toEqual(['Processos de DP']);
  });

  it('RN-06: sem conflito entre os dois, nada é ajustado', () => {
    const result = rebaseDraft(opened, { name: 'Ana Souza', matrix: analyst }, { name: 'Ana Analista', matrix: setLevel(analyst, 'records', 'view') });
    expect(result.adjusted).toEqual([]);
  });

  it('RN-06: a pessoa baixou Processos e a outra sessão subiu o DP → o DP baixa até Processos', () => {
    const base = { ...analyst, processes: 'edit', peopleProcesses: 'none' } as const;
    const result = rebaseDraft(
      { name: opened.name, matrix: base },
      { name: opened.name, matrix: setLevel(base, 'processes', 'view') },
      { name: opened.name, matrix: { ...base, peopleProcesses: 'edit' } },
    );
    expect([result.draft.matrix.peopleProcesses, result.draft.matrix.processes]).toEqual(['view', 'view']);
    expect(result.adjusted).toEqual(['Processos de DP']);
  });
});
