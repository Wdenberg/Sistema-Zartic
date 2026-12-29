import { describe, expect, it } from 'vitest';
import { allScopes, fullPermissions, storedPermissions, permissionMatrixSchema, presets, satisfies, scopesFromMatrix, type PermissionMatrix, type Scope } from './permissions.js';

const none: PermissionMatrix = {
  recruitment: 'none', home: 'none', processes: 'none', peopleProcesses: 'none', customers: 'none',
  records: 'none', reports: 'none', articles: 'none', catalog: 'none', projects: 'none', integrations: 'none', admin: 'none',
};

describe('scopesFromMatrix', () => {
  it('editar implica visualizar (RN-05)', () => {
    expect([...scopesFromMatrix({ ...none, customers: 'edit' })].sort()).toEqual(['customers:edit', 'customers:view']);
  });

  it('view gera só :view; none não gera nada', () => {
    expect([...scopesFromMatrix({ ...none, reports: 'view' })]).toEqual(['reports:view']);
    expect(scopesFromMatrix(none).size).toBe(0);
  });

  it('módulos somente leitura nunca geram :edit, mesmo se a matriz vier adulterada', () => {
    const scopes = scopesFromMatrix({ ...none, home: 'edit' });
    expect([...scopes].sort()).toEqual(['home:view']);
  });

  it('matriz completa = todos os escopos de usuário (sem os exclusivos de serviço)', () => {
    expect([...scopesFromMatrix(fullPermissions)].sort()).toEqual(allScopes.filter((s) => s !== 'recruitment:import').sort());
  });
});

describe('permissionMatrixSchema', () => {
  it('aceita matriz válida e preenche os módulos restritos com none', () => {
    const { recruitment: _r, processes: _p, peopleProcesses: _pp, catalog: _ca, projects: _pj, ...rest } = presets.viewer;
    const parsed = permissionMatrixSchema.parse(rest);
    expect(parsed).toEqual(presets.viewer);
  });

  it('rejeita módulo desconhecido, nível inválido e módulo obrigatório ausente', () => {
    expect(permissionMatrixSchema.safeParse({ ...fullPermissions, financeiro: 'view' }).success).toBe(false);
    expect(permissionMatrixSchema.safeParse({ ...fullPermissions, customers: 'admin' }).success).toBe(false);
    const { customers: _c, ...missing } = fullPermissions;
    const result = permissionMatrixSchema.safeParse(missing);
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(['customers']);
  });

  it('rejeita edit em módulo somente leitura (RN-05)', () => {
    const result = permissionMatrixSchema.safeParse({ ...fullPermissions, home: 'edit' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toContain('somente leitura');
  });

  it('peopleProcesses nunca excede processes (RN-06)', () => {
    expect(permissionMatrixSchema.parse({ ...fullPermissions, processes: 'view', peopleProcesses: 'edit' }).peopleProcesses).toBe('view');
    expect(permissionMatrixSchema.parse({ ...fullPermissions, processes: 'none', peopleProcesses: 'edit' }).peopleProcesses).toBe('none');
    expect(permissionMatrixSchema.parse({ ...fullPermissions, processes: 'edit', peopleProcesses: 'view' }).peopleProcesses).toBe('view');
  });

  it('catálogo e projetos nos perfis: só o Administrador edita o catálogo', () => {
    const levels = Object.entries(presets).map(([id, m]) => [id, m.catalog, m.projects]);
    expect(levels).toEqual([['admin', 'edit', 'edit'], ['manager', 'view', 'edit'], ['analyst', 'none', 'none'], ['viewer', 'none', 'none']]);
  });

  it('matriz gravada por outra versão: ausente vira none, desconhecido some, e o resto fica como está', () => {
    const { catalog: _c, projects: _p, ...old } = presets.manager;
    expect(storedPermissions({ ...old, financeiro: 'edit' })).toEqual({ ...presets.manager, catalog: 'none', projects: 'none' });
    expect(storedPermissions(presets.analyst)).toEqual(presets.analyst);
  });

  it('todos os presets são matrizes válidas', () => {
    for (const preset of Object.values(presets)) expect(permissionMatrixSchema.parse(preset)).toEqual(preset);
  });
});

describe('satisfies', () => {
  const granted = new Set<Scope>(['customers:view', 'reports:view']);
  it('allOf exige todos; anyOf exige um', () => {
    expect(satisfies(granted, { allOf: ['customers:view', 'reports:view'] })).toBe(true);
    expect(satisfies(granted, { allOf: ['customers:view', 'customers:edit'] })).toBe(false);
    expect(satisfies(granted, { anyOf: ['customers:edit', 'reports:view'] })).toBe(true);
    expect(satisfies(granted, { anyOf: ['admin:view'] })).toBe(false);
  });
  it('allOf vazio = só autenticação; anyOf vazio nunca passa', () => {
    expect(satisfies(new Set(), { allOf: [] })).toBe(true);
    expect(satisfies(granted, { anyOf: [] })).toBe(false);
  });
});
