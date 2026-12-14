import { Navigate, useLocation } from 'react-router';
import { LegacyHost } from '../legacy/LegacyHost.tsx';
import { firstPage, legacyKey, NAV_ITEMS } from './nav.ts';
import { isMigrated } from './routes.ts';
import { useShell } from './shell-context.ts';

/** Telas que ainda são do legado: as do menu menos as migradas. */
const LEGACY_PAGES: readonly string[] = NAV_ITEMS.map((item) => item.id).filter((id) => !isMigrated(id));

/**
 * Para onde o `/` com este fragmento vai, quando não é tela legada (ADR-013 §2.3):
 * - `/#/<módulo migrado>` (favorito antigo, ou link do próprio legado, como o "Ir para uma área autorizada") →
 *   `/<módulo>`;
 * - fragmento vazio ou desconhecido → a primeira tela liberada, se ela já for migrada. Senão, o legado escolhe (ele
 *   segue a mesma ordem).
 * `null`: fica no legado.
 */
export function migratedTarget(hash: string, scopes: readonly string[]): string | null {
  const key = legacyKey(hash);
  if (isMigrated(key)) return `/${key}`;
  if (LEGACY_PAGES.includes(key)) return null;
  const first = firstPage(scopes);
  return isMigrated(first) ? `/${first}` : null;
}

/**
 * Caminho `/`: as telas legadas, que decidem a página pelo fragmento (`/#/<módulo>`). O fragmento também muda por
 * links do legado; o React Router vê a mudança (o navegador dispara `popstate`) e redireciona para o módulo migrado.
 * O legado também ouve o `hashchange` e pode desenhar a primeira área liberada por um instante, até o React trocar a
 * tela.
 */
export function LegacyRoute() {
  const { me, setLegacyPage } = useShell();
  const { hash } = useLocation();
  const target = migratedTarget(hash, me.scopes);
  if (target) return <Navigate to={target} replace />;
  return <LegacyHost me={me} onPageChange={setLegacyPage} />;
}
