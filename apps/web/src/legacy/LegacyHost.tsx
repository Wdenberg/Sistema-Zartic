import { useEffect, useRef } from 'react';
import type { Me } from '../auth/session.ts';
import { Notice } from '../components/ErrorNotice.tsx';
import { setLegacySession } from './session-bridge.ts';

/**
 * Função de montagem do legado (ADR-013 §2.3), definida pelo `public/legacy/internal.js`: desenha a tela legada da rota
 * do fragmento (`/#/<módulo>`) dentro de `container` e avisa a página atual por `onPage`. Devolve a função que desmonta.
 */
export type LegacyMount = (container: HTMLElement, options: { onPage: (page: string) => void }) => () => void;

declare global {
  interface Window {
    readonly ZarticLegacyMount?: LegacyMount;
  }
}

export const LEGACY_MISSING_MESSAGE = 'Não foi possível carregar as telas do sistema. Atualize a página.';

/**
 * Contêiner das telas legadas dentro do shell em React. O React não desenha nada aqui dentro: o conteúdo é do legado
 * até a F04 de cada módulo. A sessão vai para a ponte `window.ZarticSession` antes da montagem (os efeitos rodam na
 * ordem em que foram declarados).
 */
export function LegacyHost({ me, onPageChange }: { me: Me; onPageChange: (page: string) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // O `main.tsx` só desenha o React depois do DOMContentLoaded: os scripts legados (`defer`) já rodaram.
  const mount = window.ZarticLegacyMount;

  useEffect(() => {
    setLegacySession(me);
  }, [me]);

  useEffect(() => {
    const container = ref.current;
    if (!container || !mount) return;
    return mount(container, { onPage: onPageChange });
  }, [mount, onPageChange]);

  if (!mount) return <Notice message={LEGACY_MISSING_MESSAGE} requestId={null} />;
  return <div ref={ref} className="legacy-host" />;
}
