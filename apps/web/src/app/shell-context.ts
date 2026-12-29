import { useOutletContext } from 'react-router';
import type { Me } from '../auth/session.ts';

/** O que o shell entrega às telas (o `Outlet` da área de conteúdo): a sessão. */
export type ShellContext = { me: Me };

export function useShell(): ShellContext {
  return useOutletContext<ShellContext>();
}
