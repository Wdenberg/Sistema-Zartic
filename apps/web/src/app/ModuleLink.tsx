import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { isMigrated } from './routes.ts';
import { navHref, type NavId } from './nav.ts';

/**
 * Link para a tela de um módulo. Módulo migrado: navegação do React Router, sem recarregar a página. Tela legada:
 * `<a href="/#/<id>">`, porque o legado só troca de página no `hashchange` do navegador (o `pushState` do router não
 * o dispara). Saindo de um módulo migrado para uma tela legada, a página recarrega; isso só existe até o último F04.
 */
export function ModuleLink({
  id,
  className,
  current,
  onClick,
  children,
}: {
  id: NavId;
  className?: string;
  current?: boolean;
  onClick?: () => void;
  children: ReactNode;
}) {
  const ariaCurrent = current ? 'page' : undefined;
  if (isMigrated(id)) {
    return (
      <Link to={navHref(id)} className={className} aria-current={ariaCurrent} onClick={onClick}>
        {children}
      </Link>
    );
  }
  return (
    <a href={navHref(id)} className={className} aria-current={ariaCurrent} onClick={onClick}>
      {children}
    </a>
  );
}
