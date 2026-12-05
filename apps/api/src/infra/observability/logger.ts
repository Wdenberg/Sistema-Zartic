import { createRequire } from 'node:module';
import type { LoggerOptions } from 'pino';
import type { Env } from '../../config/env.js';

/**
 * Caminhos redigidos em todo log (SPEC §10): credenciais em headers e campos sensíveis
 * em objetos de contexto, em até três níveis de profundidade.
 */
const SENSITIVE_KEYS = ['password', 'currentPassword', 'newPassword', 'token', 'apiKey', 'apiToken', 'secret', 'sealed', 'authorization', 'cookie'];

export const redactPaths: string[] = [
  'req.headers.authorization',
  'req.headers.cookie',
  'req.headers["x-csrf-token"]',
  'res.headers["set-cookie"]',
  'headers.authorization',
  'headers.cookie',
  'headers["set-cookie"]',
  ...SENSITIVE_KEYS,
  ...SENSITIVE_KEYS.map((k) => `*.${k}`),
  ...SENSITIVE_KEYS.map((k) => `*.*.${k}`),
];

/** `pino-pretty` é dependência de desenvolvimento: na imagem de produção ele não existe. */
function prettyAvailable(): boolean {
  try {
    createRequire(import.meta.url).resolve('pino-pretty');
    return true;
  } catch {
    return false;
  }
}

/**
 * Opções do pino para o Fastify e para os CLIs. JSON em stdout; `pino-pretty` só em desenvolvimento,
 * num terminal interativo e quando o pacote está instalado.
 */
export function loggerOptions(env: Pick<Env, 'LOG_LEVEL' | 'NODE_ENV'>, opts: { pretty?: boolean } = {}): LoggerOptions {
  const pretty = opts.pretty ?? (env.NODE_ENV === 'development' && process.stdout.isTTY === true && prettyAvailable());
  return {
    level: env.LOG_LEVEL,
    redact: { paths: redactPaths, censor: '[redacted]' },
    base: { service: 'zartic360-api' },
    timestamp: () => `,"time":"${new Date().toISOString()}"`,
    formatters: { level: (label) => ({ level: label }) },
    ...(pretty ? { transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss.l', ignore: 'pid,hostname,service' } } } : {}),
  };
}
