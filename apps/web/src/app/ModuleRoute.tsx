import { Suspense, type ReactNode } from 'react';
import { hasScope } from '../auth/session.ts';
import { Icon } from '../components/Icon.tsx';
import { LoadingState } from '../components/States.tsx';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { ModuleLink } from './ModuleLink.tsx';
import { firstPage, NAV_ITEMS } from './nav.ts';
import type { ModuleId } from './routes.ts';
import { useShell } from './shell-context.ts';

export const NO_ACCESS_TITLE = 'Área sem permissão';

/**
 * Rota de um módulo migrado (`/<módulo>/*`, ADR-013 §2.6): sem `<módulo>:view`, o aviso de área sem permissão e nenhuma
 * chamada à API do módulo. Com ele, o código do módulo, carregado sob demanda (um *chunk* por módulo). Falha ao
 * carregar ou ao desenhar fica no aviso do `ErrorBoundary`, dentro do shell.
 */
export function ModuleRoute({ id, children }: { id: ModuleId; children: ReactNode }) {
  const { me } = useShell();
  if (!hasScope(me.scopes, id)) return <NoAccess scopes={me.scopes} />;
  return (
    <ErrorBoundary key={id}>
      <Suspense fallback={<LoadingState label="Carregando…" />}>{children}</Suspense>
    </ErrorBoundary>
  );
}

/** O mesmo aviso das telas legadas, com o link para a primeira tela liberada (se houver alguma). */
export function NoAccess({ scopes }: { scopes: readonly string[] }) {
  const anyPage = NAV_ITEMS.some((item) => hasScope(scopes, item.id));
  return (
    <section className="no-records">
      <Icon name="lock" size={34} />
      <h2>{NO_ACCESS_TITLE}</h2>
      <p>Solicite ao administrador a liberação desta área.</p>
      {anyPage && (
        <ModuleLink id={firstPage(scopes)} className="button secondary">
          Ir para uma área autorizada
        </ModuleLink>
      )}
    </section>
  );
}
