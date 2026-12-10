import { describe, expect, it } from 'vitest';
import { EnvValidationError, loadEnv, loadStorageEnv, parseTrustProxy } from './env.js';

const SECRET_VALUE = 'segredo-que-nao-pode-aparecer-no-erro-0123456789';
const valid = {
  PUBLIC_APP_URL: 'http://localhost:3000',
  DATABASE_URL: 'postgres://zartic:zartic@localhost:5432/zartic360',
  JWT_SECRET: SECRET_VALUE,
  INTEGRATION_VAULT_KEY: Buffer.alloc(32, 7).toString('base64'),
  STORAGE_LOCAL_ROOT: './uploads',
};
const s3 = {
  S3_BUCKET: 'zartic360-test',
  S3_ACCESS_KEY_ID: 'test',
  S3_SECRET_ACCESS_KEY: SECRET_VALUE,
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
      STORAGE_DRIVER: 'local',
      STORAGE_LOCAL_ROOT: './uploads',
      RATE_LIMIT_MAX_PER_MINUTE: 300,
      AUVO_TIMEZONE: 'America/Sao_Paulo',
    });
    expect(Object.isFrozen(env)).toBe(true);
  });

  it('AUVO_TIMEZONE aceita só nomes IANA', () => {
    expect(loadEnv({ ...valid, AUVO_TIMEZONE: 'America/Manaus' }).AUVO_TIMEZONE).toBe('America/Manaus');
    expect(issuesOf({ ...valid, AUVO_TIMEZONE: 'GMT-3 Brasília' }).join('\n')).toMatch(/AUVO_TIMEZONE: fuso IANA inválido/);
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

    const prod = loadEnv({
      ...valid,
      NODE_ENV: 'production',
      PUBLIC_APP_URL: 'https://zartic360.empresa.invalid',
      REDIS_URL: 'redis://redis:6379',
      STORAGE_LOCAL_ROOT: '/data/uploads',
    });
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

describe('loadEnv: armazenamento (ADR-015)', () => {
  it('local é o padrão, exige STORAGE_LOCAL_ROOT e dispensa S3_*', () => {
    const env = loadEnv(valid);
    expect(env.STORAGE_DRIVER).toBe('local');
    expect(env).not.toHaveProperty('S3_BUCKET');

    const issues = issuesOf({ ...valid, STORAGE_LOCAL_ROOT: undefined }).join('\n');
    expect(issues).toMatch(/STORAGE_LOCAL_ROOT: obrigatória com STORAGE_DRIVER=local/);
    expect(issues).not.toMatch(/S3_/);
    expect(issuesOf({ ...valid, STORAGE_LOCAL_ROOT: '   ' }).join()).toMatch(/STORAGE_LOCAL_ROOT/);
  });

  it('s3 exige S3_* e dispensa STORAGE_LOCAL_ROOT, sem expor valores', () => {
    const issues = issuesOf({ ...valid, STORAGE_DRIVER: 's3', STORAGE_LOCAL_ROOT: undefined }).join('\n');
    expect(issues).toMatch(/S3_BUCKET: obrigatória com STORAGE_DRIVER=s3/);
    expect(issues).toMatch(/S3_ACCESS_KEY_ID: obrigatória com STORAGE_DRIVER=s3/);
    expect(issues).toMatch(/S3_SECRET_ACCESS_KEY: obrigatória com STORAGE_DRIVER=s3/);
    expect(issues).not.toMatch(/STORAGE_LOCAL_ROOT/);

    const env = loadEnv({ ...valid, ...s3, STORAGE_DRIVER: 's3', STORAGE_LOCAL_ROOT: undefined });
    expect(env).toMatchObject({ STORAGE_DRIVER: 's3', S3_BUCKET: 'zartic360-test', S3_REGION: 'auto', S3_FORCE_PATH_STYLE: false });
    expect(env).not.toHaveProperty('STORAGE_LOCAL_ROOT');

    const bucket = issuesOf({ ...valid, ...s3, STORAGE_DRIVER: 's3', S3_BUCKET: 'ab' }).join('\n');
    expect(bucket).toMatch(/S3_BUCKET/);
    expect(bucket).not.toContain(SECRET_VALUE);
  });

  it('driver desconhecido é recusado junto com os demais erros', () => {
    const issues = issuesOf({ ...valid, STORAGE_DRIVER: 'ftp', DATABASE_URL: undefined }).join('\n');
    expect(issues).toMatch(/STORAGE_DRIVER: use "local" ou "s3"/);
    expect(issues).toMatch(/DATABASE_URL/);
  });

  it('produção exige raiz absoluta no driver local', () => {
    const prod = { ...valid, NODE_ENV: 'production', PUBLIC_APP_URL: 'https://zartic360.empresa.invalid', REDIS_URL: 'redis://redis:6379' };
    expect(issuesOf({ ...prod, STORAGE_LOCAL_ROOT: './uploads' }).join()).toMatch(/STORAGE_LOCAL_ROOT: produção exige caminho absoluto/);
    expect(loadEnv({ ...prod, STORAGE_LOCAL_ROOT: '/data/uploads' })).toMatchObject({ STORAGE_LOCAL_ROOT: '/data/uploads' });
  });

  it('loadStorageEnv lê um driver qualquer que seja o ativo (CLI storage:migrate)', () => {
    const source = { ...valid, ...s3, STORAGE_DRIVER: 'local' };
    expect(loadStorageEnv('local', source)).toEqual({ STORAGE_DRIVER: 'local', STORAGE_LOCAL_ROOT: './uploads' });
    expect(loadStorageEnv('s3', source)).toMatchObject({ STORAGE_DRIVER: 's3', S3_BUCKET: 'zartic360-test' });

    let error: unknown;
    try {
      loadStorageEnv('s3', { ...valid, S3_SECRET_ACCESS_KEY: SECRET_VALUE });
    } catch (e) {
      error = e;
    }
    expect(error).toBeInstanceOf(EnvValidationError);
    const text = (error as EnvValidationError).issues.join('\n');
    expect(text).toMatch(/S3_BUCKET: obrigatória com STORAGE_DRIVER=s3/);
    expect(text).not.toContain(SECRET_VALUE);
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
