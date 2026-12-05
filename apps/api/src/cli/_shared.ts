import { parseArgs, type ParseArgsConfig } from 'node:util';
import { pino, type Logger } from 'pino';
import { EnvValidationError, loadEnv, type Env } from '../config/env.js';
import { createDatabase, type DatabaseHandle } from '../infra/db/client.js';
import { mapPgError } from '../infra/db/pg-errors.js';
import { loggerOptions } from '../infra/observability/logger.js';
import { AppError, Errors } from '../shared/errors.js';
import { configureZodLocale } from '../shared/zod.js';

export interface CliContext {
  env: Env;
  db: DatabaseHandle;
  log: Logger;
  out: (line: string) => void;
}

/** `parseArgs` do Node com erro de uso legível (ex.: opção desconhecida como `--password`). */
export function parseCliArgs<T extends ParseArgsConfig['options']>(options: T, usage: string) {
  try {
    return parseArgs({ options, strict: true, allowPositionals: false }).values;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw Errors.validation(`${message}. ${usage}`);
  }
}

const CONNECTION_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND', 'ETIMEDOUT', 'EAI_AGAIN', 'ECONNRESET']);
function isConnectionError(error: unknown, depth = 0): boolean {
  if (!error || typeof error !== 'object' || depth > 5) return false;
  const e = error as { code?: unknown; cause?: unknown; errors?: unknown };
  if (typeof e.code === 'string' && CONNECTION_CODES.has(e.code)) return true;
  if (Array.isArray(e.errors) && e.errors.some((x) => isConnectionError(x, depth + 1))) return true;
  return isConnectionError(e.cause, depth + 1);
}

/** Saída do CLI para o operador (stdout). Logs estruturados vão para o logger. */
export const writeLine = (line: string) => process.stdout.write(`${line}\n`);
const writeError = (line: string) => process.stderr.write(`${line}\n`);

/**
 * Executa um comando: valida o ambiente, abre o banco, traduz erros conhecidos em mensagem
 * legível (sem detalhe técnico) e sempre fecha o pool. Código de saída 1 em qualquer falha.
 */
export async function runCli(name: string, fn: (ctx: CliContext) => Promise<void>): Promise<void> {
  configureZodLocale();
  let env: Env;
  try {
    env = loadEnv();
  } catch (error) {
    if (error instanceof EnvValidationError) writeError(error.message);
    else writeError('Falha ao ler a configuração.');
    process.exitCode = 1;
    return;
  }
  const log = pino({ ...loggerOptions(env, { pretty: false }), base: { service: 'zartic360-cli', command: name } });
  const db = createDatabase(env);
  try {
    await fn({ env, db, log, out: writeLine });
  } catch (error) {
    const known = error instanceof AppError ? error : mapPgError(error);
    if (known && known.statusCode < 500) {
      writeError(`Erro: ${known.message}`);
      const fields = (known.details as { fields?: { field: string; message: string }[] } | undefined)?.fields;
      for (const f of fields ?? []) writeError(`  - ${f.field || '(entrada)'}: ${f.message}`);
    } else if (isConnectionError(error)) {
      writeError('Erro: não foi possível conectar ao banco. Confira DATABASE_URL e se o PostgreSQL está no ar (docker compose ps).');
    } else {
      log.error({ err: error }, 'cli_failed');
      writeError('Erro inesperado. Veja o log acima.');
    }
    process.exitCode = 1;
  } finally {
    await db.close();
  }
}
