import type { IconName } from '../components/Icon.tsx';
import type { ModuleId } from './routes.ts';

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

/** Endereço da tela: todas ainda são legadas, em `/#/<id>` (ADR-013 §2.3). A F04 de cada módulo troca para `/<id>`. */
export function navHref(id: NavId): string {
  return `/#/${id}`;
}
