import { callsOf, fakeMe, stubModuleApi } from '../../test/api-stub.ts';
import type { AuditEntry, User } from './api.ts';
import type { PermissionMatrix } from './permissions.ts';

/** Dados fictícios dos testes da Administração. */

export const ME_ID = fakeMe([]).user.id;

export const VIEWER: PermissionMatrix = {
  recruitment: 'none',
  home: 'view',
  processes: 'none',
  peopleProcesses: 'none',
  customers: 'view',
  records: 'view',
  reports: 'view',
  articles: 'view',
  catalog: 'none',
  projects: 'none',
  integrations: 'none',
  admin: 'none',
};

let sequence = 0;
export function fakeUser(overrides: Partial<User> = {}): User {
  sequence += 1;
  const id = `00000000-0000-4000-8000-${String(100 + sequence).padStart(12, '0')}`;
  return {
    id,
    name: `Pessoa ${sequence}`,
    email: `pessoa${sequence}@empresa.invalid`,
    role: 'member',
    status: 'active',
    permissions: { ...VIEWER },
    revision: 1,
    lastLoginAt: null,
    createdAt: '2026-12-01T12:00:00.000Z',
    updatedAt: '2026-12-01T12:00:00.000Z',
    ...overrides,
  };
}

export function fakeAudit(overrides: Partial<AuditEntry> = {}): AuditEntry {
  sequence += 1;
  return {
    id: `00000000-0000-4000-9000-${String(sequence).padStart(12, '0')}`,
    actorType: 'user',
    actorId: ME_ID,
    actorName: 'Pessoa Fictícia',
    action: 'user.updated',
    entityType: 'user',
    entityId: '00000000-0000-4000-8000-000000000999',
    before: null,
    after: null,
    requestId: 'req-auditoria',
    ip: '198.51.100.7',
    userAgent: 'Navegador fictício',
    createdAt: '2026-12-02T20:46:00.000Z',
    ...overrides,
  };
}

/** API falsa da Administração: a de `src/test/api-stub.ts`, com o nome que os testes do módulo usam. */
export const stubAdminApi = stubModuleApi;

export const ADMIN_EDIT = ['admin:edit', 'admin:view', 'home:view'];
export const ADMIN_VIEW = ['admin:view', 'home:view'];

/** As requisições que não são o `/me`, como `MÉTODO caminho?query`. */
export const calls = callsOf;
