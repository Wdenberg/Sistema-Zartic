import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { errors as joseErrors, jwtVerify, SignJWT } from 'jose';
import { Errors } from '../../shared/errors.js';

/** Token opaco de 256 bits em base64url (refresh, convite, CSRF, chave de serviço). */
export const randomToken = (bytes = 32) => randomBytes(bytes).toString('base64url');

/** Hash SHA-256 em hex. Suficiente para tokens aleatórios de alta entropia (não use para senhas). */
export const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export interface AccessClaims {
  /** user id */
  sub: string;
  /** organization id */
  org: string;
  /** permission_version no momento da emissão */
  pv: number;
  /** família de refresh (sessão) — permite revogar a sessão inteira */
  sid: string;
}

export interface AccessTokenService {
  sign(claims: AccessClaims): Promise<{ token: string; expiresAt: Date }>;
  verify(token: string): Promise<AccessClaims & { jti: string; exp: number }>;
}

export function createAccessTokenService(opts: {
  secret: string;
  issuer: string;
  ttlSeconds: number;
  clock?: () => Date;
}): AccessTokenService {
  const key = new TextEncoder().encode(opts.secret);
  const audience = 'zartic360-web';
  const now = opts.clock ?? (() => new Date());
  return {
    async sign(claims) {
      const iat = Math.floor(now().getTime() / 1000);
      const exp = iat + opts.ttlSeconds;
      const token = await new SignJWT({ org: claims.org, pv: claims.pv, sid: claims.sid })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject(claims.sub)
        .setIssuer(opts.issuer)
        .setAudience(audience)
        .setIssuedAt(iat)
        .setExpirationTime(exp)
        .setJti(randomToken(12))
        .sign(key);
      return { token, expiresAt: new Date(exp * 1000) };
    },
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, key, {
          issuer: opts.issuer,
          audience,
          algorithms: ['HS256'],
          currentDate: now(),
        });
        if (
          typeof payload.sub !== 'string' ||
          typeof payload.org !== 'string' ||
          typeof payload.pv !== 'number' ||
          typeof payload.sid !== 'string' ||
          typeof payload.jti !== 'string' ||
          typeof payload.exp !== 'number'
        ) {
          throw Errors.unauthenticated();
        }
        return { sub: payload.sub, org: payload.org, pv: payload.pv, sid: payload.sid, jti: payload.jti, exp: payload.exp };
      } catch (error) {
        if (error instanceof joseErrors.JWTExpired) throw Errors.tokenExpired();
        throw Errors.unauthenticated();
      }
    },
  };
}
