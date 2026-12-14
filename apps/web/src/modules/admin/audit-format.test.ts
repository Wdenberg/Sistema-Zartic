import { describe, expect, it } from 'vitest';
import { actionLabel, actorLabel, describeChanges, entityLabel, formatValue } from './audit-format.ts';

// Só no teste: o código da API, para conferir que toda ação e todo tipo de registro gravados na trilha têm rótulo.
const apiSources = Object.entries(
  import.meta.glob<string>(['../../../../api/src/**/*.ts', '!../../../../api/src/**/*.test.ts'], { query: '?raw', import: 'default', eager: true }),
);

describe('rótulos contra o que a API grava', () => {
  const lines = apiSources.flatMap(([, source]) => source.split('\n'));
  const actions = new Set(lines.filter((line) => /\baction\b/.test(line)).flatMap((line) => [...line.matchAll(/'([a-z_]+\.[a-z_0-9]+)'/g)].map((match) => match[1]!)));
  const entityTypes = new Set(lines.flatMap((line) => [...line.matchAll(/entityType: '([a-z_]+)'/g)].map((match) => match[1]!)));

  it('achou o código da API', () => {
    expect(apiSources.length).toBeGreaterThan(50);
    expect(actions.has('user.invited')).toBe(true);
    expect(entityTypes.has('user')).toBe(true);
  });

  it('toda ação tem rótulo em PT-BR', () => {
    expect([...actions].filter((action) => actionLabel(action) === action)).toEqual([]);
  });

  it('todo tipo de registro tem rótulo em PT-BR', () => {
    expect([...entityTypes].filter((type) => entityLabel({ entityType: type, before: null, after: null }) === type)).toEqual([]);
  });
});

describe('rótulos da trilha', () => {
  it('ação conhecida em PT-BR; desconhecida com o código', () => {
    expect(actionLabel('user.suspended')).toBe('Usuário suspenso');
    expect(actionLabel('modulo.novo')).toBe('modulo.novo');
  });

  it('ator: o nome gravado; sem nome, o tipo', () => {
    expect(actorLabel({ actorType: 'user', actorName: 'Ana' })).toBe('Ana');
    expect(actorLabel({ actorType: 'service', actorName: 'Importador' })).toBe('Importador (conta de serviço)');
    expect(actorLabel({ actorType: 'system', actorName: null })).toBe('Sistema');
    expect(actorLabel({ actorType: 'user', actorName: null })).toBe('Usuário');
    expect(actorLabel({ actorType: 'anonymous', actorName: null })).toBe('Sem sessão');
  });

  it('registro: o nome do after, depois o do before, depois o tipo', () => {
    expect(entityLabel({ entityType: 'user', before: { name: 'Antes' }, after: { name: 'Depois' } })).toBe('Depois');
    expect(entityLabel({ entityType: 'user', before: { name: 'Antes' }, after: null })).toBe('Antes');
    expect(entityLabel({ entityType: 'customer', before: null, after: { count: 3 } })).toBe('Cliente');
    expect(entityLabel({ entityType: 'session', before: null, after: null })).toBe('Sessão');
    expect(entityLabel({ entityType: 'outro', before: null, after: null })).toBe('outro');
  });
});

describe('describeChanges', () => {
  it('só os campos que mudaram; permissões módulo a módulo, com os rótulos de nível', () => {
    const changes = describeChanges(
      { name: 'Ana', status: 'active', permissions: { customers: 'view', reports: 'none', home: 'view' } },
      { name: 'Ana Souza', status: 'suspended', permissions: { customers: 'edit', reports: 'view', home: 'view' } },
    );
    expect(changes).toEqual([
      { label: 'Nome', before: 'Ana', after: 'Ana Souza' },
      { label: 'Situação', before: 'Ativo', after: 'Suspenso' },
      { label: 'Clientes', before: 'Visualizar', after: 'Visualizar e editar' },
      { label: 'Relatórios mensais', before: 'Sem acesso', after: 'Visualizar' },
    ]);
  });

  it('criação (sem before) e remoção (sem o campo no after)', () => {
    expect(describeChanges(null, { name: 'Novo', scopes: ['recruitment:import'] })).toEqual([
      { label: 'Nome', before: null, after: 'Novo' },
      { label: 'Escopos', before: null, after: 'recruitment:import' },
    ]);
    expect(describeChanges({ email: 'a@empresa.invalid' }, { removed: true })).toEqual([
      { label: 'E-mail', before: 'a@empresa.invalid', after: null },
      { label: 'Removido', before: null, after: 'Sim' },
    ]);
  });

  it('valores: vazio vira —, objeto vira JSON curto, sem montar HTML', () => {
    expect(formatValue('x', null)).toBe('—');
    expect(formatValue('x', '')).toBe('—');
    expect(formatValue('x', 3)).toBe('3');
    expect(formatValue('reason', 'unknown_email')).toBe('E-mail não cadastrado');
    expect(describeChanges(null, { code: 'AUVO_UNAVAILABLE', testedAt: '2026-12-05T20:46:00.000Z' })).toEqual([
      { label: 'Código do erro', before: null, after: 'AUVO_UNAVAILABLE' },
      { label: 'Testado em', before: null, after: '05/12/2026, 17:46' },
    ]);
    expect(formatValue('invitationExpiresAt', '2026-12-17T12:50:17.397Z')).toBe('17/12/2026, 09:50');
    expect(formatValue('createdAt', 'ontem')).toBe('ontem');
    expect(formatValue('x', { a: '<img src=x onerror=alert(1)>' })).toBe('{"a":"<img src=x onerror=alert(1)>"}');
    expect(formatValue('x', { a: 'y'.repeat(300) })).toHaveLength(200);
  });
});
