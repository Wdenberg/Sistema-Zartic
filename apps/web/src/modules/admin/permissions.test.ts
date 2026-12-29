import { describe, expect, it } from 'vitest';
// Só no teste: o catálogo e os perfis da API, que a tela espelha (não há rota para eles).
import * as apiPermissions from '../../../../api/src/modules/access/permissions.ts';
import {
  matrixSummary,
  PERMISSION_MODULES,
  PRESETS,
  presetMatrix,
  presetOf,
  setLevel,
  toMatrix,
  type PermissionMatrix,
} from './permissions.ts';

const NONE = Object.fromEntries(PERMISSION_MODULES.map((module) => [module.id, 'none'])) as PermissionMatrix;

describe('espelho da API (apps/api/src/modules/access/permissions.ts)', () => {
  it('mesmos módulos, na mesma ordem, com os mesmos rótulos e o mesmo "editável"', () => {
    expect(PERMISSION_MODULES.map(({ id, label, editable }) => ({ id, label, editable }))).toEqual(
      apiPermissions.modules.map(({ id, label, editable }) => ({ id, label, editable })),
    );
  });

  it('mesmos perfis iniciais', () => {
    expect(Object.fromEntries(PRESETS.map((preset) => [preset.id, preset.matrix]))).toEqual({
      admin: apiPermissions.presets.admin,
      manager: apiPermissions.presets.manager,
      analyst: apiPermissions.presets.analyst,
      viewer: apiPermissions.presets.viewer,
    });
  });

  it('a matriz que a tela monta passa na validação da API sem ajuste', () => {
    let matrix = presetMatrix('viewer');
    matrix = setLevel(matrix, 'peopleProcesses', 'edit');
    matrix = setLevel(matrix, 'home', 'edit');
    expect(apiPermissions.permissionMatrixSchema.parse(matrix)).toEqual(matrix);
  });
});

describe('setLevel', () => {
  it('RN-05: módulo somente leitura não aceita edit (fica view)', () => {
    expect(setLevel(NONE, 'home', 'edit').home).toBe('view');
    expect(setLevel(NONE, 'articles', 'edit').articles).toBe('edit');
    expect(setLevel(NONE, 'customers', 'edit').customers).toBe('edit');
  });

  it('RN-06: subir Processos de DP sobe Processos e prazos junto; baixar Processos baixa o DP', () => {
    const dp = setLevel(NONE, 'peopleProcesses', 'edit');
    expect([dp.peopleProcesses, dp.processes]).toEqual(['edit', 'edit']);
    const lowered = setLevel(dp, 'processes', 'view');
    expect([lowered.peopleProcesses, lowered.processes]).toEqual(['view', 'view']);
    expect(setLevel(lowered, 'processes', 'none').peopleProcesses).toBe('none');
    // Subir Processos não mexe no DP.
    expect(setLevel(NONE, 'processes', 'edit').peopleProcesses).toBe('none');
  });

  it('não altera a matriz recebida', () => {
    const matrix = { ...NONE };
    setLevel(matrix, 'customers', 'view');
    expect(matrix.customers).toBe('none');
  });
});

describe('perfis e resumo', () => {
  it('presetOf reconhece o perfil; matriz ajustada é personalizada (null)', () => {
    expect(presetOf(presetMatrix('analyst'))).toBe('analyst');
    expect(presetOf(setLevel(presetMatrix('analyst'), 'customers', 'edit'))).toBeNull();
  });

  it('toMatrix completa os módulos ausentes e recusa nível desconhecido', () => {
    expect(toMatrix({ customers: 'edit', home: 'view', admin: 'superuser' })).toEqual({ ...NONE, customers: 'edit', home: 'view' });
  });

  it('matrixSummary conta áreas visíveis e com edição', () => {
    expect(matrixSummary(presetMatrix('viewer'))).toBe('5 áreas visíveis · 0 com edição');
    expect(matrixSummary(setLevel(NONE, 'customers', 'edit'))).toBe('1 área visível · 1 com edição');
  });
});
