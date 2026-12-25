import type { components } from '../../api/schema';

/**
 * Matriz de permissões da tela de Administração (`SPEC.md` §2.1; `docs/spec/identidade.md`, RN-05 e RN-06).
 * O catálogo e os perfis espelham `apps/api/src/modules/access/permissions.ts` (`modules` e `presets`), que não têm
 * rota própria. Os ids e o que é editável são conferidos contra o OpenAPI na compilação (abaixo); os perfis, por teste.
 */

export type Level = 'none' | 'view' | 'edit';

/** Escopos da API (`allScopes`), do OpenAPI: `<módulo>:view`, `<módulo>:edit` dos editáveis e os só de serviço. */
type ApiScope = components['schemas']['CreateServiceAccountRequest']['scopes'][number];
// Genéricos para o condicional distribuir sobre cada escopo da união.
type ModuleOf<Scope> = Scope extends `${infer Module}:${string}` ? Module : never;
type EditableOf<Scope> = Scope extends `${infer Module}:edit` ? Module : never;
export type PermissionModuleId = ModuleOf<ApiScope>;
type EditableModuleId = EditableOf<ApiScope>;

export type PermissionMatrix = Record<PermissionModuleId, Level>;

/** Na ordem da API e da tela legada. */
export const PERMISSION_MODULES = [
  { id: 'recruitment', label: 'Recrutamento', editable: true, description: 'Currículos, seleções e revisão de aderência profissional.' },
  { id: 'home', label: 'Visão geral', editable: false, description: 'Indicadores resumidos da operação.' },
  { id: 'processes', label: 'Processos e prazos', editable: true, description: 'Consultar ou editar processos internos.' },
  {
    id: 'peopleProcesses',
    label: 'Processos de DP',
    editable: true,
    description: 'Documentos e dados restritos do DP. Exige Processos e prazos no mesmo nível ou acima.',
  },
  { id: 'customers', label: 'Clientes', editable: true, description: 'Consultar a carteira. Editar permite cadastrar e importar clientes.' },
  {
    id: 'records',
    label: 'Atendimentos',
    editable: true,
    description: 'Consultar chamados e visitas. Editar permite atualizar a ficha consultada; não altera o Auvo.',
  },
  {
    id: 'reports',
    label: 'Relatórios mensais',
    editable: true,
    description: 'Consultar e exportar. Editar permite revisar fichas, conclusões e planos de ação.',
  },
  { id: 'articles', label: 'Artigos 360', editable: true, description: 'Ler os artigos internos. Editar permite criar, alterar, desativar e excluir.' },
  {
    id: 'catalog',
    label: 'Catálogo',
    editable: true,
    description: 'Consultar produtos e preços. Editar permite cadastrar produtos, fornecedores e categorias.',
  },
  {
    id: 'projects',
    label: 'Projetos',
    editable: true,
    description: 'Consultar projetos e propostas. Editar permite criar, alterar e exportar projetos.',
  },
  {
    id: 'integrations',
    label: 'Integrações',
    editable: true,
    description: 'Consultar a conexão. Editar permite configurar credenciais e sincronizar dados.',
  },
  {
    id: 'admin',
    label: 'Administração',
    editable: true,
    description: 'Consultar usuários e histórico. Editar permite administrar usuários e permissões.',
  },
] as const satisfies readonly { id: PermissionModuleId; label: string; editable: boolean; description: string }[];

// Conferência na compilação: todo módulo do OpenAPI está na lista, e é editável aqui exatamente quando a API tem o
// escopo `<módulo>:edit`. Um módulo novo ou uma mudança de editável na API quebra o typecheck do front.
type Listed = (typeof PERMISSION_MODULES)[number]['id'];
type ListedEditable = Extract<(typeof PERMISSION_MODULES)[number], { editable: true }>['id'];
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export const MODULES_MATCH_API: Same<Listed, PermissionModuleId> & Same<ListedEditable, EditableModuleId> = true;

export const LEVEL_LABELS: Record<Level, string> = { none: 'Sem acesso', view: 'Visualizar', edit: 'Visualizar e editar' };

const MODULE_BY_ID = new Map<string, (typeof PERMISSION_MODULES)[number]>(PERMISSION_MODULES.map((module) => [module.id, module]));

export function moduleLabel(id: string): string {
  return MODULE_BY_ID.get(id)?.label ?? id;
}

const rank = (level: Level) => (level === 'edit' ? 2 : level === 'view' ? 1 : 0);

/** `a` dá mais acesso que `b` (edit > view > none). */
export const isAbove = (a: Level, b: Level) => rank(a) > rank(b);

/** Perfis iniciais (`presets` da API), com os rótulos do `SPEC.md` §2.1. Atalhos: a matriz final é o que vale. */
export type PresetId = 'admin' | 'manager' | 'analyst' | 'viewer';

const FULL: PermissionMatrix = Object.fromEntries(
  PERMISSION_MODULES.map((module) => [module.id, module.editable ? 'edit' : 'view']),
) as PermissionMatrix;

export const PRESETS: readonly { id: PresetId; label: string; matrix: PermissionMatrix }[] = [
  { id: 'admin', label: 'Administrador', matrix: FULL },
  { id: 'manager', label: 'Gestor', matrix: { ...FULL, admin: 'view', integrations: 'view', peopleProcesses: 'none', catalog: 'view' } },
  {
    id: 'analyst',
    label: 'Analista de relatórios',
    matrix: {
      recruitment: 'none',
      home: 'view',
      processes: 'none',
      peopleProcesses: 'none',
      customers: 'view',
      records: 'edit',
      reports: 'edit',
      articles: 'view',
      catalog: 'none',
      projects: 'none',
      integrations: 'none',
      admin: 'none',
    },
  },
  {
    id: 'viewer',
    label: 'Somente consulta',
    matrix: {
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
    },
  },
];

export const CUSTOM_PRESET_LABEL = 'Personalizado';

/** Perfil novo: a base do convite, que o administrador ajusta. */
export const DEFAULT_PRESET: PresetId = 'analyst';

export function presetMatrix(id: PresetId): PermissionMatrix {
  const preset = PRESETS.find((item) => item.id === id) ?? PRESETS[0];
  return { ...(preset?.matrix ?? FULL) };
}

/** O perfil que a matriz reproduz, ou `null` (personalizado). */
export function presetOf(matrix: PermissionMatrix): PresetId | null {
  return PRESETS.find((preset) => PERMISSION_MODULES.every((module) => preset.matrix[module.id] === matrix[module.id]))?.id ?? null;
}

/**
 * Matriz da resposta da API (`PermissionLevels`) → matriz completa da tela: módulo ausente fica `none`; nível
 * desconhecido também.
 */
export function toMatrix(levels: Readonly<Record<string, string>>): PermissionMatrix {
  const matrix = {} as PermissionMatrix;
  for (const module of PERMISSION_MODULES) {
    const level = levels[module.id];
    matrix[module.id] = level === 'view' || level === 'edit' ? level : 'none';
  }
  return matrix;
}

/**
 * Muda o nível de um módulo, mantendo as regras da API:
 * - RN-05: módulo somente leitura (Visão geral) não aceita `edit`; fica em `view`;
 * - RN-06: Processos de DP nunca acima de Processos e prazos. A API rebaixa o DP em silêncio; a tela evita a surpresa:
 *   subir o DP sobe Processos junto, e baixar Processos baixa o DP junto.
 */
export function setLevel(matrix: PermissionMatrix, id: PermissionModuleId, level: Level): PermissionMatrix {
  const next = { ...matrix };
  next[id] = level === 'edit' && !MODULE_BY_ID.get(id)?.editable ? 'view' : level;
  if (id === 'peopleProcesses' && rank(next.peopleProcesses) > rank(next.processes)) next.processes = next.peopleProcesses;
  if (id === 'processes' && rank(next.peopleProcesses) > rank(next.processes)) next.peopleProcesses = next.processes;
  return next;
}

/** "5 áreas visíveis · 2 com edição". */
export function matrixSummary(matrix: PermissionMatrix): string {
  const visible = PERMISSION_MODULES.filter((module) => matrix[module.id] !== 'none').length;
  const editable = PERMISSION_MODULES.filter((module) => matrix[module.id] === 'edit').length;
  return `${visible} ${visible === 1 ? 'área visível' : 'áreas visíveis'} · ${editable} com edição`;
}

export function sameMatrix(a: PermissionMatrix, b: PermissionMatrix): boolean {
  return PERMISSION_MODULES.every((module) => a[module.id] === b[module.id]);
}
