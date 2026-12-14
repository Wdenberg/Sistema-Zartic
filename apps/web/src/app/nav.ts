import { hasScope } from '../auth/session.ts';
import type { IconName } from '../components/Icon.tsx';
import { isMigrated, MODULE_IDS, type ModuleId } from './routes.ts';

export type NavId = 'home' | ModuleId;

/**
 * Menu principal (SPEC.md §2.1), na ordem do shell legado. O id é o do módulo, a chave do hash legado e o caminho
 * (ADR-013 §2.6). Cada item aparece com o escopo `<id>:view`. Processos de DP ficam dentro de Processos.
 */
export const NAV_ITEMS: readonly { id: NavId; label: string; icon: IconName }[] = [
  { id: 'home', label: 'Visão geral', icon: 'home' },
  { id: 'recruitment', label: 'Recrutamento', icon: 'shield' },
  { id: 'processes', label: 'Processos e prazos', icon: 'grid' },
  { id: 'customers', label: 'Clientes', icon: 'building' },
  { id: 'records', label: 'Atendimentos', icon: 'ticket' },
  { id: 'reports', label: 'Relatórios mensais', icon: 'calendar' },
  { id: 'articles', label: 'Artigos 360', icon: 'book' },
  { id: 'integrations', label: 'Integrações', icon: 'grid' },
  { id: 'admin', label: 'Administração', icon: 'shield' },
];

/** Endereço da tela: módulo migrado em `/<id>`; tela legada em `/#/<id>` (ADR-013 §2.3). */
export function navHref(id: NavId): string {
  return isMigrated(id) ? `/${id}` : `/#/${id}`;
}

/** A primeira tela que o usuário pode ver, na ordem do menu (a mesma regra do `firstPage()` legado). */
export function firstPage(scopes: readonly string[]): NavId {
  return NAV_ITEMS.find((item) => hasScope(scopes, item.id))?.id ?? 'home';
}

/** O módulo do caminho (`/admin/auditoria` → `admin`), ou `null` fora dos módulos. */
export function moduleOfPath(pathname: string): ModuleId | null {
  const top = pathname.split('/')[1] ?? '';
  return (MODULE_IDS as readonly string[]).includes(top) ? (top as ModuleId) : null;
}

/** A chave da rota legada no fragmento (`#/customers`, `#customers/x` → `customers`), como o `route()` legado lê. */
export function legacyKey(hash: string): string {
  return hash.replace(/^#\/?/, '').split('/')[0] ?? '';
}
