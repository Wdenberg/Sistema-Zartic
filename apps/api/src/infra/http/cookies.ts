import type { CookieSerializeOptions } from '@fastify/cookie';
import type { FastifyReply } from 'fastify';

/**
 * Nomes com prefixo `__Host-`/`__Secure-` em HTTPS: o navegador só aceita esses cookies com
 * `Secure`, e `__Host-` ainda exige `Path=/` e proíbe `Domain` (não vaza para subdomínios).
 * Em desenvolvimento local (HTTP) os prefixos são removidos, porque o navegador os rejeitaria.
 */
export function cookieNames(secure: boolean) {
  return secure
    ? { access: '__Host-zartic_at', refresh: '__Secure-zartic_rt', csrf: '__Host-zartic_csrf' }
    : { access: 'zartic_at', refresh: 'zartic_rt', csrf: 'zartic_csrf' };
}
export type CookieNames = ReturnType<typeof cookieNames>;

export const REFRESH_COOKIE_PATH = '/api/auth';

export interface SessionCookies {
  accessToken: string;
  accessExpiresAt: Date;
  refreshToken: string;
  refreshExpiresAt: Date;
  csrfToken: string;
}

export function setSessionCookies(reply: FastifyReply, names: CookieNames, secure: boolean, s: SessionCookies, now = new Date()) {
  const base: CookieSerializeOptions = { secure, sameSite: 'strict', path: '/' };
  const seconds = (d: Date) => Math.max(0, Math.floor((d.getTime() - now.getTime()) / 1000));
  reply.setCookie(names.access, s.accessToken, { ...base, httpOnly: true, maxAge: seconds(s.accessExpiresAt) });
  // O refresh só trafega para /api/auth/* — nunca em chamadas de negócio.
  reply.setCookie(names.refresh, s.refreshToken, { ...base, httpOnly: true, path: REFRESH_COOKIE_PATH, maxAge: seconds(s.refreshExpiresAt) });
  // Legível pelo JavaScript do front, que o devolve no header X-CSRF-Token.
  reply.setCookie(names.csrf, s.csrfToken, { ...base, httpOnly: false, maxAge: seconds(s.refreshExpiresAt) });
}

export function clearSessionCookies(reply: FastifyReply, names: CookieNames, secure: boolean) {
  const base: CookieSerializeOptions = { secure, sameSite: 'strict', path: '/' };
  reply.clearCookie(names.access, { ...base, httpOnly: true });
  reply.clearCookie(names.refresh, { ...base, httpOnly: true, path: REFRESH_COOKIE_PATH });
  reply.clearCookie(names.csrf, { ...base, httpOnly: false });
}
