/**
 * Rotas de primeiro nível do app (ADR-013 §2.6). O id do módulo, a chave do hash legado e o caminho são a mesma palavra
 * (SPEC.md §2.1). A visão geral (`home`) fica em `/`, e Processos de DP ficam dentro de `/processes`.
 *
 * O Caddy entrega o `index.html` só nestas rotas e nas sub-rotas dos módulos (`deploy/Caddyfile`, matcher `@app`);
 * qualquer outro caminho é arquivo ou 404. O teste `tests/caddy-routes.test.ts` confere que as duas listas batem.
 */
export const MODULE_IDS = [
  'customers',
  'records',
  'reports',
  'processes',
  'recruitment',
  'articles',
  'integrations',
  'admin',
] as const;

export type ModuleId = (typeof MODULE_IDS)[number];

/**
 * Módulos já reescritos em React (F04), em `/<módulo>`. Os outros continuam nas telas legadas, em `/#/<módulo>`
 * (ADR-013 §2.3). Cada F04 acrescenta o seu.
 */
export const MIGRATED_MODULE_IDS = ['customers', 'records', 'reports', 'processes', 'recruitment', 'integrations', 'admin'] as const satisfies readonly ModuleId[];

export type MigratedModuleId = (typeof MIGRATED_MODULE_IDS)[number];

export function isMigrated(id: string): id is MigratedModuleId {
  return (MIGRATED_MODULE_IDS as readonly string[]).includes(id);
}

/** Rotas fora dos módulos, sem sub-rotas. */
export const BASE_ROUTES = ['/', '/login', '/convite'] as const;

/** Caminhos que o proxy entrega como o app: as rotas base, cada módulo e tudo abaixo de cada módulo. */
export function appPathPatterns(): string[] {
  return [...BASE_ROUTES, ...MODULE_IDS.flatMap((id) => [`/${id}`, `/${id}/*`])];
}
