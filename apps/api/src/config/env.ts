import { isAbsolute } from 'node:path';
import { z } from 'zod';
import { isValidTimeZone } from '../shared/time-zone.js';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .transform((v) => v === 'true' || v === '1');

const csv = z
  .string()
  .default('')
  .transform((v) =>
    v
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean),
  );

/** Lista de origens exatas (`https://host[:porta]`), sem curinga e sem caminho. */
const originList = csv.superRefine((origins, ctx) => {
  origins.forEach((origin, index) => {
    let parsed: URL | null;
    try {
      parsed = new URL(origin);
    } catch {
      parsed = null;
    }
    if (!parsed || !/^https?:$/.test(parsed.protocol) || parsed.origin !== origin) {
      // Sem o valor na mensagem (regra do loadEnv): só a posição e o formato esperado.
      ctx.addIssue({ code: 'custom', message: `item ${index + 1} inválido: use esquema://host[:porta], sem "*" nem caminho` });
    }
  });
});

/** `TRUST_PROXY` → valor aceito pelo Fastify: booleano, nº de saltos ou lista de IPs/CIDRs. */
export function parseTrustProxy(value: string): boolean | string | ((address: string, hop: number) => boolean) {
  if (value === 'true') return true;
  if (value === 'false') return false;
  if (/^\d+$/.test(value)) {
    // Mesma semântica de "confiar nos N saltos mais próximos" (proxy-addr), com tipo aceito pelo Fastify.
    const hops = Number(value);
    return (_address, hop) => hop < hops;
  }
  return value;
}

const base64Key32 =z.string().refine((v) => {
  try {
    return Buffer.from(v, 'base64').length === 32;
  } catch {
    return false;
  }
}, 'precisa ser base64 de exatamente 32 bytes (openssl rand -base64 32)');

/** "Obrigatória" citando o driver; os demais erros seguem as mensagens padrão (PT-BR). */
const requiredWith = (driver: StorageDriver) =>
  z.string({ error: (issue) => (issue.input === undefined ? `obrigatória com STORAGE_DRIVER=${driver}` : undefined) });

export const storageDrivers = ['local', 's3'] as const;
export type StorageDriver = (typeof storageDrivers)[number];

/**
 * Armazenamento de arquivos (ADR-015). União discriminada por `STORAGE_DRIVER` (padrão `local`):
 * `STORAGE_LOCAL_ROOT` só é exigida com `local`, e `S3_*` só com `s3`. As variáveis do outro driver são ignoradas.
 */
export const storageEnvSchema = z.discriminatedUnion(
  'STORAGE_DRIVER',
  [
    z.object({
      STORAGE_DRIVER: z.literal('local').default('local'),
      /** Raiz dos arquivos. Dev: `./uploads` (relativo ao diretório de trabalho). Produção: `/data/uploads` (volume). */
      STORAGE_LOCAL_ROOT: requiredWith('local').trim().min(1),
    }),
    z.object({
      STORAGE_DRIVER: z.literal('s3'),
      S3_ENDPOINT: z.url().optional(),
      S3_REGION: z.string().default('auto'),
      S3_BUCKET: requiredWith('s3').min(3),
      S3_ACCESS_KEY_ID: requiredWith('s3').min(1),
      S3_SECRET_ACCESS_KEY: requiredWith('s3').min(1),
      S3_FORCE_PATH_STYLE: bool.default(false),
    }),
  ],
  { error: 'use "local" ou "s3"' },
);

export type StorageEnv = z.output<typeof storageEnvSchema>;
export type LocalStorageEnv = Extract<StorageEnv, { STORAGE_DRIVER: 'local' }>;
export type S3StorageEnv = Extract<StorageEnv, { STORAGE_DRIVER: 's3' }>;

const baseEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3333),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),

  /** URL pública do front (mesma origem da API atrás do proxy). Usada em links de convite e na checagem de Origin. */
  PUBLIC_APP_URL: z.url(),
  /** Origens extras permitidas por CORS. Vazio = apenas mesma origem (cenário do servidor da empresa). */
  CORS_ORIGINS: originList,
  /** Proxy reverso confiável (Caddy/Nginx). "true", número de saltos ou lista de IPs/CIDRs. */
  TRUST_PROXY: z.string().default('loopback'),

  DATABASE_URL: z.string().startsWith('postgres'),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  DATABASE_STATEMENT_TIMEOUT_MS: z.coerce.number().int().min(100).default(15_000),

  REDIS_URL: z.string().startsWith('redis').optional(),

  JWT_SECRET: z.string().min(32, 'use pelo menos 32 caracteres aleatórios'),
  JWT_ISSUER: z.string().default('zartic360-api'),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),
  REFRESH_TOKEN_TTL_SECONDS: z.coerce.number().int().min(3600).default(14 * 24 * 3600),
  /** Duração máxima absoluta de uma sessão, mesmo com renovações. */
  SESSION_MAX_TTL_SECONDS: z.coerce.number().int().min(3600).default(30 * 24 * 3600),
  INVITE_TTL_SECONDS: z.coerce.number().int().min(600).default(72 * 3600),
  COOKIE_SECURE: bool.optional(),

  INTEGRATION_VAULT_KEY: base64Key32,
  /** Fuso IANA das datas sem fuso que o Auvo devolve (ex.: `taskDate`). Também é o fuso dos filtros por dia. */
  AUVO_TIMEZONE: z.string().default('America/Sao_Paulo').refine(isValidTimeZone, 'fuso IANA inválido (ex.: America/Sao_Paulo)'),

  /** Modelo do Excel de cotação (ADR-021), com a senha dele. Sem os dois, só essa exportação fica indisponível. */
  QUOTE_TEMPLATE_PATH: z.string().optional(),
  /** Abre o modelo e fecha os arquivos exportados. O Excel aceita até 255 caracteres. */
  QUOTE_PASSWORD: z.union([z.literal(''), z.string().min(8, 'use pelo menos 8 caracteres').max(255)]).optional(),

  RATE_LIMIT_MAX_PER_MINUTE: z.coerce.number().int().min(10).default(300),
  /** Se definido, /metrics exige "Authorization: Bearer <METRICS_TOKEN>". */
  METRICS_TOKEN: z.string().min(16).optional(),
});

export const envSchema = baseEnvSchema
  .and(storageEnvSchema)
  .transform((env) => ({
    ...env,
    COOKIE_SECURE: env.COOKIE_SECURE ?? env.NODE_ENV === 'production',
  }))
  .superRefine((env, ctx) => {
    if (env.NODE_ENV === 'production') {
      if (!env.COOKIE_SECURE) {
        ctx.addIssue({ code: 'custom', path: ['COOKIE_SECURE'], message: 'obrigatório em produção' });
      }
      if (!env.PUBLIC_APP_URL.startsWith('https://')) {
        ctx.addIssue({ code: 'custom', path: ['PUBLIC_APP_URL'], message: 'produção exige HTTPS' });
      }
      if (!env.REDIS_URL) {
        ctx.addIssue({ code: 'custom', path: ['REDIS_URL'], message: 'obrigatório em produção (cache, rate limit e revogação)' });
      }
      if (env.STORAGE_DRIVER === 'local' && !isAbsolute(env.STORAGE_LOCAL_ROOT)) {
        ctx.addIssue({ code: 'custom', path: ['STORAGE_LOCAL_ROOT'], message: 'produção exige caminho absoluto (ex.: /data/uploads)' });
      }
    }
  });

export type Env = z.output<typeof envSchema>;

export class EnvValidationError extends Error {
  constructor(public readonly issues: string[]) {
    super(`Configuração inválida:\n  - ${issues.join('\n  - ')}`);
    this.name = 'EnvValidationError';
  }
}

const describeIssues = (issues: z.core.$ZodIssue[]) => issues.map((i) => `${i.path.join('.') || '(raiz)'}: ${i.message}`);

/** Valida o ambiente uma única vez. Nunca inclui valores no erro, só nomes e motivos. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) throw new EnvValidationError(describeIssues(parsed.error.issues));
  return Object.freeze(parsed.data);
}

/**
 * Lê a configuração de UM driver de armazenamento, qualquer que seja o `STORAGE_DRIVER` ativo.
 * Usado pelo CLI `storage:migrate`, que precisa da origem e do destino ao mesmo tempo.
 */
export function loadStorageEnv<D extends StorageDriver>(driver: D, source: NodeJS.ProcessEnv = process.env): Extract<StorageEnv, { STORAGE_DRIVER: D }> {
  const parsed = storageEnvSchema.safeParse({ ...source, STORAGE_DRIVER: driver });
  if (!parsed.success) throw new EnvValidationError(describeIssues(parsed.error.issues));
  return Object.freeze(parsed.data) as Extract<StorageEnv, { STORAGE_DRIVER: D }>;
}
