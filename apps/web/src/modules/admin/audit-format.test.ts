import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from '../../../../api/src/modules/audit/audit-actions.ts';
import { errorCodes } from '../../../../api/src/shared/errors.ts';
import { actionLabel, actorLabel, describeChanges, entityLabel, ERROR_CODE_LABELS, formatValue } from './audit-format.ts';

// Só no teste: as listas da API (`modules/audit/audit-actions.ts`), que o TypeScript da API impõe a toda gravação da
// trilha. Ação ou tipo de registro novo na API sem rótulo aqui reprova este teste.

describe('rótulos contra o que a API grava', () => {
  it('toda ação tem rótulo em PT-BR', () => {
    expect(AUDIT_ACTIONS.filter((action) => actionLabel(action) === action)).toEqual([]);
  });

  it('todo tipo de registro tem rótulo em PT-BR', () => {
    expect(AUDIT_ENTITY_TYPES.filter((type) => entityLabel({ entityType: type, before: null, after: null }) === type)).toEqual([]);
  });

  it('todo código de erro da API tem descrição; o histórico mostra a descrição e o código', () => {
    expect(errorCodes.filter((code) => !ERROR_CODE_LABELS[code])).toEqual([]);
    expect(formatValue('code', 'UPSTREAM_ERROR')).toBe('Falha no Auvo (UPSTREAM_ERROR)');
    expect(formatValue('code', 'CODIGO_NOVO')).toBe('CODIGO_NOVO');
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
    // Centavos (RN-105) em reais; o Intl separa o símbolo com espaço não separável.
    expect(formatValue('priceCents', 123456)).toBe('R$\u00a01.234,56');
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
