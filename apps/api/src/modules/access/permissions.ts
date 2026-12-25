import { z } from 'zod';

/**
 * Catálogo de módulos portado de `lib/access.ts` (versão Sites).
 * A matriz por usuário continua sendo none/view/edit; internamente ela vira um conjunto
 * de escopos `<módulo>:view` / `<módulo>:edit`, que é o que as rotas declaram e checam.
 */
export const modules = [
  { id: 'recruitment', label: 'Recrutamento', editable: true, defaultNone: true },
  { id: 'home', label: 'Visão geral', editable: false },
  { id: 'processes', label: 'Processos e prazos', editable: true, defaultNone: true },
  { id: 'peopleProcesses', label: 'Processos de DP', editable: true, defaultNone: true },
  { id: 'customers', label: 'Clientes', editable: true },
  { id: 'records', label: 'Atendimentos', editable: true },
  { id: 'reports', label: 'Relatórios mensais', editable: true },
  { id: 'articles', label: 'Artigos 360', editable: true },
  { id: 'catalog', label: 'Catálogo', editable: true, defaultNone: true },
  { id: 'projects', label: 'Projetos', editable: true, defaultNone: true },
  { id: 'integrations', label: 'Integrações', editable: true },
  { id: 'admin', label: 'Administração', editable: true },
] as const satisfies ReadonlyArray<{ id: string; label: string; editable: boolean; defaultNone?: boolean }>;

export type ModuleId = (typeof modules)[number]['id'];
export const moduleIds = modules.map((m) => m.id) as [ModuleId, ...ModuleId[]];
export type Level = 'none' | 'view' | 'edit';
export type PermissionMatrix = Record<ModuleId, Level>;

/** Escopos de usuário derivados da matriz. */
export type ModuleScope = `${ModuleId}:${'view' | 'edit'}`;
/** Escopos extras, concedidos apenas a contas de serviço (integrações máquina-a-máquina). */
export const serviceOnlyScopes = ['recruitment:import'] as const;
export type ServiceScope = (typeof serviceOnlyScopes)[number];
export type Scope = ModuleScope | ServiceScope;

export const allScopes: Scope[] = [
  ...modules.flatMap((m) => (m.editable ? [`${m.id}:view`, `${m.id}:edit`] : [`${m.id}:view`]) as ModuleScope[]),
  ...serviceOnlyScopes,
];
export const scopeSchema = z.enum(allScopes as [Scope, ...Scope[]]);

export const fullPermissions = Object.fromEntries(
  modules.map((m) => [m.id, m.editable ? 'edit' : 'view']),
) as PermissionMatrix;

const levelSchema = z.enum(['none', 'view', 'edit']);

/**
 * Valida a matriz recebida do cliente: chaves desconhecidas são rejeitadas, módulos somente
 * leitura não aceitam `edit` e os módulos restritos (DP, Processos, Recrutamento, Catálogo, Projetos) assumem `none`.
 */
export const permissionMatrixSchema = z
  .record(z.string(), levelSchema)
  .superRefine((value, ctx) => {
    for (const key of Object.keys(value)) {
      if (!moduleIds.includes(key as ModuleId)) ctx.addIssue({ code: 'custom', path: [key], message: 'Módulo desconhecido.' });
    }
    for (const m of modules) {
      const level = value[m.id] ?? ('defaultNone' in m && m.defaultNone ? 'none' : undefined);
      if (level === undefined) ctx.addIssue({ code: 'custom', path: [m.id], message: `Informe a permissão de ${m.label}.` });
      else if (!m.editable && level === 'edit') ctx.addIssue({ code: 'custom', path: [m.id], message: `${m.label} é somente leitura.` });
    }
  })
  .transform((value) => {
    const out = {} as PermissionMatrix;
    for (const m of modules) out[m.id] = (value[m.id] as Level | undefined) ?? 'none';
    // Processos de DP exige também acesso a Processos no mesmo nível ou superior.
    if (out.peopleProcesses !== 'none' && rank(out.processes) < rank(out.peopleProcesses)) out.peopleProcesses = out.processes;
    return out;
  })
  .meta({ id: 'PermissionMatrix' });

/** Formato de saída (respostas da API): todas as chaves presentes. */
export const permissionLevelsSchema = z.record(z.enum(moduleIds), levelSchema).meta({ id: 'PermissionLevels' });

const rank = (l: Level) => (l === 'edit' ? 2 : l === 'view' ? 1 : 0);

/**
 * Matriz lida do banco: módulo ausente vira `none` (nunca dá acesso) e módulo desconhecido some. Quem foi gravado por
 * outra versão da API, no deploy ou num rollback, continua legível: o formato de saída exige exatamente estes módulos.
 */
export function storedPermissions(stored: Partial<Record<string, Level>>): PermissionMatrix {
  return Object.fromEntries(moduleIds.map((id) => [id, stored[id] ?? 'none'])) as PermissionMatrix;
}

/** Linha de `users` com a matriz normalizada. */
export const withStoredPermissions = <T extends { permissions: PermissionMatrix }>(row: T): T => ({ ...row, permissions: storedPermissions(row.permissions) });

/** "Editar implica visualizar." */
export function scopesFromMatrix(matrix: PermissionMatrix): Set<Scope> {
  const scopes = new Set<Scope>();
  for (const m of modules) {
    const level = matrix[m.id];
    if (level === 'view' || level === 'edit') scopes.add(`${m.id}:view`);
    if (level === 'edit' && m.editable) scopes.add(`${m.id}:edit`);
  }
  return scopes;
}

export type ScopeRequirement = { anyOf: Scope[] } | { allOf: Scope[] };

export function satisfies(granted: ReadonlySet<Scope>, requirement: ScopeRequirement): boolean {
  if ('allOf' in requirement) return requirement.allOf.every((s) => granted.has(s));
  return requirement.anyOf.some((s) => granted.has(s));
}

/** Perfis iniciais da tela de administração (podem ser ajustados depois na matriz). */
export const presets: Record<'admin' | 'manager' | 'analyst' | 'viewer', PermissionMatrix> = {
  admin: fullPermissions,
  manager: { ...fullPermissions, admin: 'view', integrations: 'view', peopleProcesses: 'none', catalog: 'view' },
  analyst: {
    recruitment: 'none', home: 'view', processes: 'none', peopleProcesses: 'none', customers: 'view',
    records: 'edit', reports: 'edit', articles: 'view', catalog: 'none', projects: 'none', integrations: 'none', admin: 'none',
  },
  viewer: {
    recruitment: 'none', home: 'view', processes: 'none', peopleProcesses: 'none', customers: 'view',
    records: 'view', reports: 'view', articles: 'view', catalog: 'none', projects: 'none', integrations: 'none', admin: 'none',
  },
};
