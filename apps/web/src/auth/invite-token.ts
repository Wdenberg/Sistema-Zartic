/**
 * Token do link de convite (`/convite#token=<token>`, `docs/spec/identidade.md`). Ele vem no fragmento, que o navegador
 * não manda ao servidor nem aos logs do proxy, e sai da barra assim que o app carrega (ADR-013 §2.3): não fica no
 * histórico, não vai para um favorito e não é lido como rota do legado. Fica só em memória, até o aceite.
 */

let captured: string | null = null;

/** Mesmos limites do corpo do aceite na API (`token`: 20 a 200 caracteres). */
const TOKEN_LENGTH = { min: 20, max: 200 };

/**
 * Lê o token do fragmento e o tira da barra com `history.replaceState`. Só em `/convite`: em `/`, o fragmento é a rota
 * do legado. Chamado no `main.tsx`, antes do router e dos scripts legados.
 */
export function captureInviteToken(location: Pick<Location, 'pathname' | 'search' | 'hash'>, history: Pick<History, 'replaceState' | 'state'>): void {
  if (location.pathname !== '/convite') return;
  const token = new URLSearchParams(location.hash.slice(1)).get('token');
  captured = token && token.length >= TOKEN_LENGTH.min && token.length <= TOKEN_LENGTH.max ? token : null;
  if (location.hash) history.replaceState(history.state, '', `${location.pathname}${location.search}`);
}

/** O token lido no carregamento, ou `null` (link sem token ou incompleto). */
export function inviteToken(): string | null {
  return captured;
}
