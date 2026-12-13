import type { ApiClient } from '../api/client.ts';

/**
 * Ponte temporária do legado (ADR-013 §2.3): os `api()` de `internal.js`, `processes.js` e `recruitment.js` chamam
 * `window.ZarticApi.request(...)`, que passa pelo cliente único (CSRF, `X-Request-Id`, renovação da sessão, `ApiError`).
 * Sai com o último script legado.
 *
 * O `main.tsx` instala a ponte antes de os scripts legados rodarem: eles são `defer` e vêm depois do script do app no
 * `index.html`, e scripts `defer` e módulos executam na ordem do documento.
 */
export interface LegacyApi {
  /** Mesmo contrato do `request` do cliente: JSON da resposta (ou `null`), `ApiError` no erro. */
  request(method: string, path: string, body?: unknown): Promise<unknown>;
}

declare global {
  interface Window {
    ZarticApi?: LegacyApi;
  }
}

export function installLegacyApiBridge(target: Window, client: Pick<ApiClient, 'request'>): void {
  const bridge: LegacyApi = { request: (method, path, body) => client.request(method, path, body) };
  target.ZarticApi = Object.freeze(bridge);
}
