import { useOutletContext } from 'react-router';
import type { Me } from '../auth/session.ts';

/** O que o shell entrega às telas (o `Outlet` da área de conteúdo): a sessão e o aviso da página legada atual. */
export type ShellContext = {
  me: Me;
  /** O legado avisa a página do fragmento (`/#/<módulo>`) para o menu e a trilha. */
  setLegacyPage: (page: string) => void;
};

export function useShell(): ShellContext {
  return useOutletContext<ShellContext>();
}
