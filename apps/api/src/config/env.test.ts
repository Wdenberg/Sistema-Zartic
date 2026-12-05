import { describe, expect, it } from 'vitest';
import { EnvValidationError, loadEnv, parseTrustProxy } from './env.js';

const SECRET_VALUE = 'segredo-que-nao-pode-aparecer-no-erro-0123456789';
const valid = {
  PUBLIC_APP_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgres://zartic:zartic@localhost:5432/zartic360',
  JWT_SECRET: SECRET_VALUE,
  INTEGRATION_VAULT_KEY: Buffer.alloc(32, 7).toString('base64'),
  S3_BUCKET: 'zartic360-test',
  S3_ACCESS_KEY_ID: 'test',
  S3_SECRET_ACCESS_KEY: 'test',
};

function issuesOf(source: Record<string, string | undefined>): string[] {
  try {
    loadEnv(source);
  } catch (error) {
    expect(error).toBeInstanceOf(EnvValidationError);
    return (error as EnvValidationError).issues;
  }
  throw new Error('esperava EnvValidationError');
}

describe('loadEnv', () => {
  it('aplica os padrões documentados no DEVELOPER.md §4', () => {
    const env = loadEnv(valid);
    expect(env).toMatchObject({
      NODE_ENV: 'development',
      HOST: '0.0.0.0',
      PORT: 3333,
      LOG_LEVEL: 'info',
      CORS_ORIGINS: [],
      TRUST_PROXY: 'loopback',
      DATABASE_POOL_MAX: 10,
      ACCESS_TOKEN_TTL_SECONDS: 900,
      REFRESH_TOKEN_TTL_SECONDS: 1_209_600,
      SESSION_MAX_TTL_SECONDS: 2_592_000,
      INVITE_TTL_SECONDS: 259_200,
      COOKIE_SECURE: false,
      S3_REGION: 'auto',
      S3_FORCE_PATH_STYLE: false,
      RATE_LIMIT_MAX_PER_MINUTE: 300,
    });
    expect(Object.isFrozen(env)).toBe(true);
  });

  it('lista nomes e motivos, nunca valores', () => {
    const issues = issuesOf({ ...valid, JWT_SECRET: 'curto', PORT: 'abc', INTEGRATION_VAULT_KEY: SECRET_VALUE, DATABASE_URL: undefined });
    const text = issues.join('\n');
    expect(text).toMatch(/JWT_SECRET/);
    expect(text).toMatch(/PORT/);
    expect(text).toMatch(/INTEGRATION_VAULT_KEY: precisa ser base64 de exatamente 32 bytes/);
    expect(text).toMatch(/DATABASE_URL/);
    expect(text).not.toContain(SECRET_VALUE);
    expect(text).not.toContain('curto');
  });

  it('produção exige HTTPS, cookies Secure e Redis', () => {
    const issues = issuesOf({ ...valid, NODE_ENV: 'production', COOKIE_SECURE: 'false' }).join('\n');
    expect(issues).toMatch(/COOKIE_SECURE: obrigatório em produção/);
    expect(issues).toMatch(/PUBLIC_APP_URL: produção exige HTTPS/);
    expect(issues).toMatch(/REDIS_URL/);

    const prod = loadEnv({ ...valid, NODE_ENV: 'production', PUBLIC_APP_URL: 'https://zartic360.empresa.invalid', REDIS_URL: 'redis://redis:6379' });
    expect(prod.COOKIE_SECURE).toBe(true);
  });

  it('CORS_ORIGINS aceita só origens exatas', () => {
    expect(loadEnv({ ...valid, CORS_ORIGINS: 'https://a.empresa.invalid, http://localhost:5173' }).CORS_ORIGINS).toEqual([
      'https://a.empresa.invalid',
      'http://localhost:5173',
    ]);
    for (const bad of ['*', 'https://a.empresa.invalid/caminho', 'ftp://a.empresa.invalid', 'a.empresa.invalid']) {
      expect(issuesOf({ ...valid, CORS_ORIGINS: bad }).join('\n')).toMatch(/CORS_ORIGINS/);
    }
  });

  it('METRICS_TOKEN precisa de 16+ caracteres', () => {
    expect(issuesOf({ ...valid, METRICS_TOKEN: 'curto' }).join()).toMatch(/METRICS_TOKEN/);
  });
});

describe('parseTrustProxy', () => {
  it('converte booleanos, saltos e listas', () => {
    expect(parseTrustProxy('true')).toBe(true);
    expect(parseTrustProxy('false')).toBe(false);
    expect(parseTrustProxy('10.0.0.0/8,127.0.0.1')).toBe('10.0.0.0/8,127.0.0.1');
    const hops = parseTrustProxy('1') as (a: string, i: number) => boolean;
    expect(hops('10.0.0.1', 0)).toBe(true);
    expect(hops('10.0.0.2', 1)).toBe(false);
  });
});
