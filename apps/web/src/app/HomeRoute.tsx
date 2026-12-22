import { lazy, Suspense } from 'react';
import { Navigate, useLocation } from 'react-router';
import { hasScope } from '../auth/session.ts';
import { LoadingState } from '../components/States.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { NoAccess } from './ModuleRoute.tsx';
import { firstPage, legacyKey, navHref } from './nav.ts';
import { MODULE_IDS } from './routes.ts';
import { useShell } from './shell-context.ts';

const OverviewPage = lazy(() => import('../modules/overview/pages/OverviewPage.tsx').then((module) => ({ default: module.OverviewPage })));

/**
 * Endereço antigo da versão Sites (`/#/<módulo>`, favorito ou link salvo) → o caminho do módulo (ADR-013 §2.3), e
 * `/#/home` → `/`. Outro fragmento não é endereço antigo e fica como está. `null`: nada a redirecionar.
 */
export function oldAddressTarget(hash: string): string | null {
  const key = legacyKey(hash);
  if ((MODULE_IDS as readonly string[]).includes(key)) return `/${key}`;
  return key === 'home' ? '/' : null;
}

/**
 * Caminho `/`: a visão geral (`home:view`). Sem ela, a primeira área liberada, na ordem do menu, ou o aviso de área sem
 * permissão, se não houver nenhuma.
 */
export function HomeRoute() {
  const { me } = useShell();
  const { hash } = useLocation();
  const target = oldAddressTarget(hash);
  if (target) return <Navigate to={target} replace />;
  if (!hasScope(me.scopes, 'home')) {
    const first = firstPage(me.scopes);
    return first === 'home' ? <NoAccess scopes={me.scopes} /> : <Navigate to={navHref(first)} replace />;
  }
  return (
    <ErrorBoundary key="home">
      <Suspense fallback={<LoadingState label="Carregando…" />}>
        <OverviewPage me={me} />
      </Suspense>
    </ErrorBoundary>
  );
}
