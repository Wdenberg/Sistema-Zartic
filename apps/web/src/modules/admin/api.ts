import { infiniteQueryOptions, type InfiniteData } from '@tanstack/react-query';
import { api, unwrap } from '../../api/client.ts';
import type { components } from '../../api/schema';
import type { PermissionMatrix } from './permissions.ts';

/**
 * Chamadas da Administração (`docs/spec/identidade.md`, "Endpoints: administração") e as chaves de consulta do módulo
 * (ADR-013 §2.4 e §2.5). Os componentes usam só o que sai daqui.
 */

export type User = components['schemas']['User'];
export type UserStatus = User['status'];
export type Invitation = components['schemas']['Invitation'];
export type AuditEntry = components['schemas']['AuditEntry'];
export type UserPage = components['schemas']['UserList'];
export type AuditPage = components['schemas']['AuditList'];

/** Filtros da trilha de auditoria (RF-13), no formato da API: `from` inclusivo e `to` exclusivo, em ISO-8601. */
export type AuditFilters = {
  action?: string;
  entityType?: string;
  entityId?: string;
  actorId?: string;
  from?: string;
  to?: string;
};

/** Chaves `[módulo, recurso, parâmetros]`. Toda gravação invalida o prefixo `['admin']`: usuários e trilha. */
export const adminKeys = {
  all: ['admin'] as const,
  users: ['admin', 'users'] as const,
  userList: (status: UserStatus | null) => ['admin', 'users', { status }] as const,
  auditList: (filters: AuditFilters) => ['admin', 'audit', filters] as const,
};

/** `GET /api/admin/users`: uma página, por `(name, id)`, com o filtro de situação na API. */
export function listUsers(params: { status?: UserStatus | null; cursor?: string | null; limit?: number }): Promise<UserPage> {
  const { status, cursor, limit } = params;
  return unwrap(
    api.GET('/api/admin/users', {
      params: { query: { ...(status ? { status } : {}), ...(cursor ? { cursor } : {}), ...(limit ? { limit } : {}) } },
    }),
  );
}

export function usersQuery(status: UserStatus | null) {
  return infiniteQueryOptions({
    queryKey: adminKeys.userList(status),
    queryFn: ({ pageParam }) => listUsers({ status, cursor: pageParam }),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}

/**
 * A versão atual de um usuário, depois de um `409 REVISION_CONFLICT`. A API não tem `GET /users/{id}`: percorre a
 * lista sem filtro, em páginas de 100, até achar (a equipe interna cabe em poucas páginas). `null`: não existe mais.
 */
export async function fetchUser(id: string): Promise<User | null> {
  let cursor: string | null = null;
  do {
    const page: UserPage = await listUsers({ cursor, limit: 100 });
    const user = page.items.find((item) => item.id === id);
    if (user) return user;
    cursor = page.nextCursor;
  } while (cursor);
  return null;
}

/** Os usuários das páginas já carregadas, na ordem da API. */
export function loadedUsers(data: InfiniteData<UserPage> | undefined): User[] {
  return data?.pages.flatMap((page) => page.items) ?? [];
}

/** `POST /api/admin/users/invitations` (RF-05): cria o usuário `invited` e devolve o link de uso único. */
export function inviteUser(input: { name: string; email: string; permissions: PermissionMatrix }) {
  return unwrap(api.POST('/api/admin/users/invitations', { body: input }));
}

/** `POST /api/admin/users/{id}/invitations` (RF-07): novo link para quem ainda é `invited`; o anterior deixa de valer. */
export function resendInvitation(id: string) {
  return unwrap(api.POST('/api/admin/users/{id}/invitations', { params: { path: { id } } }));
}

/** `PATCH /api/admin/users/{id}` (RF-11, RF-12): exige a `revision` lida; divergente → `409 REVISION_CONFLICT`. */
export function updateUser(
  id: string,
  input: { revision: number; name?: string; permissions?: PermissionMatrix; status?: 'active' | 'suspended' },
): Promise<User> {
  return unwrap(api.PATCH('/api/admin/users/{id}', { params: { path: { id } }, body: input }));
}

/** `DELETE /api/admin/users/{id}` (RF-09): cancela o convite de quem ainda é `invited`. */
export async function cancelInvitation(id: string): Promise<void> {
  await unwrap(api.DELETE('/api/admin/users/{id}', { params: { path: { id } } }));
}

/** `GET /api/admin/audit` (RF-13): uma página, da mais nova para a mais antiga. */
export function listAudit(filters: AuditFilters, cursor: string | null): Promise<AuditPage> {
  return unwrap(api.GET('/api/admin/audit', { params: { query: { ...filters, ...(cursor ? { cursor } : {}) } } }));
}

export function auditQuery(filters: AuditFilters) {
  return infiniteQueryOptions({
    queryKey: adminKeys.auditList(filters),
    queryFn: ({ pageParam }) => listAudit(filters, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (page) => page.nextCursor,
  });
}
