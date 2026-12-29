import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { navHref, type NavId } from './nav.ts';

/** Link para a tela de um módulo, pela navegação do React Router (sem recarregar a página). */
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
  return (
    <Link to={navHref(id)} className={className} aria-current={current ? 'page' : undefined} onClick={onClick}>
      {children}
    </Link>
  );
}
