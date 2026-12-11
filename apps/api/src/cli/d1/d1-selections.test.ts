import { describe, expect, it } from 'vitest';
import { SELECTION_ID_PATTERN } from '../../modules/recruitment/recruitment.schemas.js';
import { parseActiveSelections, planSelectionIds, slugSelectionId } from './d1-selections.js';

describe('slugSelectionId', () => {
  it('remove acentos e troca cada trecho inválido por um hífen', () => {
    expect(slugSelectionId('Seleção Técnico / Olinda')).toBe('Selecao-Tecnico-Olinda');
    expect(slugSelectionId('  -Vaga #1 (2026)- ')).toBe('Vaga-1-2026');
    expect(slugSelectionId('!!!')).toBe('selecao');
    const long = slugSelectionId('á'.repeat(150));
    expect(long).toHaveLength(100);
    expect(long).toMatch(SELECTION_ID_PATTERN);
  });
});

describe('planSelectionIds (D6)', () => {
  const active = new Set(['Ativa Um', 'Ativa  Um', 'ativa-no-padrao', 'nao-existe']);
  const legacyIds = ['Ativa Um', 'Ativa  Um', 'Encerrada Antiga', 'ativa-no-padrao', 'encerrada-no-padrao'];

  it('renomeia só as ativas fora do padrão, com sufixo na colisão; encerradas mantêm o id', () => {
    const plan = planSelectionIds({ legacyIds, active, previous: new Map(), existingIds: [] });
    expect([...plan.renamed]).toEqual([
      ['Ativa  Um', 'Ativa-Um'],
      ['Ativa Um', 'Ativa-Um-2'],
    ]);
    expect([...plan.newRenames].sort()).toEqual(['Ativa  Um', 'Ativa Um']);
    expect(plan.keptOutOfPattern).toEqual(['Encerrada Antiga']);
    expect(plan.undecided).toEqual([]);
    expect(plan.unknownActive).toEqual(['nao-existe']);
  });

  it('não colide com seleção que já existe no destino', () => {
    const plan = planSelectionIds({ legacyIds: ['Ativa Um'], active: new Set(['Ativa Um']), previous: new Map(), existingIds: ['Ativa-Um', 'Ativa-Um-2'] });
    expect(plan.renamed.get('Ativa Um')).toBe('Ativa-Um-3');
  });

  it('o sufixo corta a base para caber em 100 caracteres', () => {
    const id = `${'x'.repeat(100)} y`;
    const plan = planSelectionIds({ legacyIds: [id], active: new Set([id]), previous: new Map(), existingIds: ['x'.repeat(100)] });
    const next = plan.renamed.get(id) as string;
    expect(next).toBe(`${'x'.repeat(98)}-2`);
    expect(next).toMatch(SELECTION_ID_PATTERN);
  });

  it('sem a lista: as fora do padrão ficam sem decisão, exceto as já decididas numa execução anterior', () => {
    const plan = planSelectionIds({
      legacyIds,
      active: null,
      previous: new Map([['Ativa Um', 'Ativa-Um']]),
      existingIds: ['Ativa-Um', 'Encerrada Antiga'],
    });
    expect([...plan.renamed]).toEqual([['Ativa Um', 'Ativa-Um']]);
    expect(plan.newRenames.size).toBe(0);
    expect(plan.keptOutOfPattern).toEqual(['Encerrada Antiga']);
    expect(plan.undecided).toEqual(['Ativa  Um']);
  });
});

describe('parseActiveSelections', () => {
  it('um id por linha, sem BOM, espaços nas pontas e linhas vazias', () => {
    expect([...parseActiveSelections('﻿Seleção A \r\n\r\n  b\n')]).toEqual(['Seleção A', 'b']);
  });
});
