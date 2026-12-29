import { describe, expect, it } from 'vitest';
import { AUDIT_ACTIONS, AUDIT_ENTITY_TYPES } from './audit-actions.js';

describe('lista de ações da auditoria', () => {
  it('ações no formato <entidade>.<verbo_passado> (AGENTS §4.5), sem repetição', () => {
    for (const action of AUDIT_ACTIONS) expect(action).toMatch(/^[a-z_]+\.[a-z_0-9]+$/);
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
  });

  it('tipos de registro em snake_case, sem repetição', () => {
    for (const type of AUDIT_ENTITY_TYPES) expect(type).toMatch(/^[a-z_]+$/);
    expect(new Set(AUDIT_ENTITY_TYPES).size).toBe(AUDIT_ENTITY_TYPES.length);
  });
});
