import type { Me } from '../auth/session.ts';

/**
 * Ponte temporária do legado (ADR-013 §2.3): `window.ZarticSession` entrega ao `can()` do `internal.js` a sessão e os
 * escopos do `GET /api/auth/me`, no lugar do antigo `api('access')`. Sai com o último script legado.
 *
 * O `main.tsx` instala a ponte antes de os scripts legados rodarem, e o `LegacyHost` grava a sessão antes de montar as
 * telas legadas. A ponte é fixa no `window` e só tem leitura: o legado não troca a sessão nem os escopos. Os escopos
 * mostram ou ocultam menus e ações; a API continua sendo a autoridade.
 */
export interface LegacySession {
  readonly user: Readonly<Me['user']>;
  readonly scopes: readonly string[];
}

export interface LegacySessionBridge {
  /** A sessão atual, ou `null` antes do bootstrap. Cópia congelada. */
  current(): LegacySession | null;
}

declare global {
  interface Window {
    readonly ZarticSession?: LegacySessionBridge;
  }
}

let current: LegacySession | null = null;

/** Grava a sessão que o legado lê (`null` limpa). */
export function setLegacySession(me: Me | null): void {
  current = me ? Object.freeze({ user: Object.freeze({ ...me.user }), scopes: Object.freeze([...me.scopes]) }) : null;
}

export function installLegacySessionBridge(target: Window): void {
  const bridge: LegacySessionBridge = Object.freeze({ current: () => current });
  Object.defineProperty(target, 'ZarticSession', { value: bridge, enumerable: true, writable: false, configurable: false });
}
