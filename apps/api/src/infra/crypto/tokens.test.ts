import { decodeJwt, decodeProtectedHeader } from 'jose';
import { describe, expect, it } from 'vitest';
import { fakeClock } from '../../../test/fakes/clock.js';
import { AppError } from '../../shared/errors.js';
import { createAccessTokenService, randomToken, safeEqual, sha256 } from './tokens.js';

const claims = { sub: '00000000-0000-4000-8000-000000000001', org: '00000000-0000-4000-8000-00000000000a', pv: 3, sid: '00000000-0000-4000-8000-0000000000f1' };

async function errorCode(promise: Promise<unknown>) {
  const e = await promise.then(() => null, (err: unknown) => err);
  expect(e).toBeInstanceOf(AppError);
  return (e as AppError).code;
}

describe('tokens opacos', () => {
  it('randomToken gera 256 bits em base64url por padrão, sempre diferentes', () => {
    const a = randomToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(randomToken()).not.toBe(a);
    expect(randomToken(16)).toHaveLength(22);
  });

  it('sha256 em hex', () => {
    expect(sha256('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it('safeEqual compara em tempo constante e trata tamanhos diferentes', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

describe('access token (JWT HS256)', () => {
  const clock = fakeClock();
  const service = createAccessTokenService({ secret: 's'.repeat(48), issuer: 'zartic360-api', ttlSeconds: 900, clock });

  it('emite com claims sub/org/pv/sid/jti/iss/aud e validade de 15 min', async () => {
    const { token, expiresAt } = await service.sign(claims);
    expect(decodeProtectedHeader(token)).toMatchObject({ alg: 'HS256', typ: 'JWT' });
    const payload = decodeJwt(token);
    expect(payload).toMatchObject({ ...claims, iss: 'zartic360-api', aud: 'zartic360-web' });
    expect(typeof payload.jti).toBe('string');
    expect(expiresAt.getTime() - clock().getTime()).toBe(900_000);
    await expect(service.verify(token)).resolves.toMatchObject(claims);
  });

  it('expirado → TOKEN_EXPIRED', async () => {
    const local = fakeClock();
    const s = createAccessTokenService({ secret: 's'.repeat(48), issuer: 'zartic360-api', ttlSeconds: 900, clock: local });
    const { token } = await s.sign(claims);
    local.advanceSeconds(901);
    expect(await errorCode(s.verify(token))).toBe('TOKEN_EXPIRED');
  });

  it('assinatura de outro segredo, outro emissor ou lixo → UNAUTHENTICATED', async () => {
    const other = createAccessTokenService({ secret: 'o'.repeat(48), issuer: 'zartic360-api', ttlSeconds: 900, clock });
    const otherIssuer = createAccessTokenService({ secret: 's'.repeat(48), issuer: 'outro', ttlSeconds: 900, clock });
    const { token } = await other.sign(claims);
    const { token: wrongIss } = await otherIssuer.sign(claims);
    expect(await errorCode(service.verify(token))).toBe('UNAUTHENTICATED');
    expect(await errorCode(service.verify(wrongIss))).toBe('UNAUTHENTICATED');
    expect(await errorCode(service.verify('a.b.c'))).toBe('UNAUTHENTICATED');
  });

  it('recusa alg "none"', async () => {
    const header = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
    const body = Buffer.from(JSON.stringify({ ...claims, iss: 'zartic360-api', aud: 'zartic360-web', exp: 9_999_999_999 })).toString('base64url');
    expect(await errorCode(service.verify(`${header}.${body}.`))).toBe('UNAUTHENTICATED');
  });
});
