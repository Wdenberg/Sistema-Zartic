import { createHmac } from 'node:crypto';
import { randomToken, safeEqual } from '../crypto/tokens.js';

export const CSRF_HEADER = 'x-csrf-token';
export const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Double-submit "assinado" (OWASP): o token é `nonce.hmac(sessionId.nonce)`.
 * - o front lê o cookie CSRF e o reenvia no header `X-CSRF-Token`;
 * - a API exige header === cookie e, quando há sessão autenticada, que o HMAC confira com a sessão.
 * Um atacante em outro site não lê o cookie (SameSite=Strict + same-origin policy), então não forja o header.
 */
export function createCsrfService(secret: string) {
  const key = createHmac('sha256', secret).update('zartic360:csrf:v1').digest();
  const mac = (sessionId: string, nonce: string) => createHmac('sha256', key).update(`${sessionId}.${nonce}`).digest('base64url');
  return {
    issue(sessionId: string): string {
      const nonce = randomToken(16);
      return `${nonce}.${mac(sessionId, nonce)}`;
    },
    verify(opts: { header: string | undefined; cookie: string | undefined; sessionId?: string }): boolean {
      const { header, cookie, sessionId } = opts;
      if (!header || !cookie || !safeEqual(header, cookie)) return false;
      if (!sessionId) return true;
      const [nonce, signature] = header.split('.');
      return !!nonce && !!signature && safeEqual(signature, mac(sessionId, nonce));
    },
  };
}
export type CsrfService = ReturnType<typeof createCsrfService>;

/** Origin (ou Referer como fallback) precisa ser uma das origens permitidas. */
export function isAllowedOrigin(origin: string | undefined, referer: string | undefined, allowed: ReadonlySet<string>): boolean {
  const candidate = origin ?? (referer ? safeOrigin(referer) : undefined);
  return !!candidate && allowed.has(candidate);
}

function safeOrigin(url: string): string | undefined {
  try {
    return new URL(url).origin;
  } catch {
    return undefined;
  }
}
