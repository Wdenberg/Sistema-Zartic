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
  'catalog',
  'projects',
  'integrations',
  'admin',
] as const;

export type ModuleId = (typeof MODULE_IDS)[number];

/** Rotas fora dos módulos, sem sub-rotas. */
export const BASE_ROUTES = ['/', '/login', '/convite'] as const;

/** Caminhos que o proxy entrega como o app: as rotas base, cada módulo e tudo abaixo de cada módulo. */
export function appPathPatterns(): string[] {
  return [...BASE_ROUTES, ...MODULE_IDS.flatMap((id) => [`/${id}`, `/${id}/*`])];
}
