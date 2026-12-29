import { hasScope } from '../auth/session.ts';
import type { IconName } from '../components/Icon.tsx';
import { MODULE_IDS, type ModuleId } from './routes.ts';

export type NavId = 'home' | ModuleId;

/**
 * Menu principal (SPEC.md §2.1), na ordem da versão Sites. O id é o do módulo, o caminho e a chave dos endereços
 * antigos `/#/<id>` (ADR-013 §2.6). Cada item aparece com o escopo `<id>:view`. Processos de DP ficam dentro de Processos.
 */
export const NAV_ITEMS: readonly { id: NavId; label: string; icon: IconName }[] = [
  { id: 'home', label: 'Visão geral', icon: 'home' },
  { id: 'recruitment', label: 'Recrutamento', icon: 'shield' },
  { id: 'processes', label: 'Processos e prazos', icon: 'grid' },
  { id: 'customers', label: 'Clientes', icon: 'building' },
  { id: 'records', label: 'Atendimentos', icon: 'ticket' },
  { id: 'reports', label: 'Relatórios mensais', icon: 'calendar' },
  { id: 'articles', label: 'Artigos 360', icon: 'book' },
  { id: 'catalog', label: 'Catálogo', icon: 'camera' },
  { id: 'projects', label: 'Projetos', icon: 'network' },
  { id: 'integrations', label: 'Integrações', icon: 'grid' },
  { id: 'admin', label: 'Administração', icon: 'shield' },
];

/** Endereço da tela: a visão geral em `/`, cada módulo em `/<id>` (ADR-013 §2.6). */
export function navHref(id: NavId): string {
  return id === 'home' ? '/' : `/${id}`;
}

/** A primeira tela que o usuário pode ver, na ordem do menu (a regra da versão Sites). */
export function firstPage(scopes: readonly string[]): NavId {
  return NAV_ITEMS.find((item) => hasScope(scopes, item.id))?.id ?? 'home';
}

/** O módulo do caminho (`/admin/auditoria` → `admin`), ou `null` fora dos módulos. */
export function moduleOfPath(pathname: string): ModuleId | null {
  const top = pathname.split('/')[1] ?? '';
  return (MODULE_IDS as readonly string[]).includes(top) ? (top as ModuleId) : null;
}

/** A chave de um endereço antigo, no fragmento (`#/customers`, `#customers/x` → `customers`), como a versão Sites lia. */
export function legacyKey(hash: string): string {
  return hash.replace(/^#\/?/, '').split('/')[0] ?? '';
}
