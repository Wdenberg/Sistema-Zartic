import { parseArgs, type ParseArgsConfig } from 'node:util';
import { pino, type Logger } from 'pino';
import { EnvValidationError, loadEnv, type Env } from '../config/env.js';
import { createDatabase, type DatabaseHandle } from '../infra/db/client.js';
import { mapPgError } from '../infra/db/pg-errors.js';
import { loggerOptions } from '../infra/observability/logger.js';
import { AppError, Errors } from '../shared/errors.js';
import { configureZodLocale } from '../shared/zod.js';

export interface CliBaseContext {
  env: Env;
  log: Logger;
  out: (line: string) => void;
}

export interface CliContext extends CliBaseContext {
  db: DatabaseHandle;
}

/**
 * `parseArgs` do Node com erro de uso legível (ex.: opção desconhecida como `--password`).
 * Ignora um `--` inicial: o pnpm 12 repassa o separador de `pnpm <script> -- --opção` ao script.
 */
export function parseCliArgs<T extends ParseArgsConfig['options']>(options: T, usage: string, argv: string[] = process.argv.slice(2)) {
  const args = argv[0] === '--' ? argv.slice(1) : argv;
  try {
    return parseArgs({ args, options, strict: true, allowPositionals: false }).values;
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

const DATABASE_HINT = 'não foi possível conectar ao banco. Confira DATABASE_URL e se o PostgreSQL está no ar (docker compose ps).';

/** Executa um comando que usa o banco: abre o pool e sempre o fecha no final. */
export async function runCli(name: string, fn: (ctx: CliContext) => Promise<void>): Promise<void> {
  await runCommand(
    name,
    async (ctx) => {
      const db = createDatabase(ctx.env);
      try {
        await fn({ ...ctx, db });
      } finally {
        await db.close();
      }
    },
    { connectionHint: DATABASE_HINT },
  );
}

/**
 * Executa um comando: valida o ambiente e traduz erros conhecidos em mensagem legível (sem detalhe técnico).
 * Código de saída 1 em qualquer falha. `connectionHint` orienta o operador quando a dependência não responde.
 * Erros de configuração (`EnvValidationError`) e `AppError` de validação ou indisponibilidade viram mensagem;
 * o resto vai para o log. `envSource` é o ambiente a validar: `process.env`, salvo nos testes.
 */
export async function runCommand(
  name: string,
  fn: (ctx: CliBaseContext) => Promise<void>,
  opts: { connectionHint: string; envSource?: NodeJS.ProcessEnv },
): Promise<void> {
  configureZodLocale();
  let env: Env;
  try {
    env = loadEnv(opts.envSource);
  } catch (error) {
    if (error instanceof EnvValidationError) writeError(error.message);
    else writeError('Falha ao ler a configuração.');
    process.exitCode = 1;
    return;
  }
  const log = pino({ ...loggerOptions(env, { pretty: false }), base: { service: 'zartic360-cli', command: name } });
  try {
    await fn({ env, log, out: writeLine });
  } catch (error) {
    reportCliError(error, { log, writeError, connectionHint: opts.connectionHint });
    process.exitCode = 1;
  }
}

/**
 * Traduz a falha de um comando em mensagem ao operador (stderr), sem detalhe técnico:
 * - configuração inválida, ou `AppError` de entrada (4xx), indisponibilidade (`SERVICE_UNAVAILABLE`) ou recusa de um
 *   serviço externo como o Auvo (`UPSTREAM_ERROR`): a mensagem do erro; a causa dos 5xx vai para o log;
 * - dependência que não responde: `connectionHint`;
 * - o resto: "Erro inesperado", com o erro completo no log.
 */
export function reportCliError(
  error: unknown,
  deps: { log: Pick<Logger, 'warn' | 'error'>; writeError: (line: string) => void; connectionHint: string },
): void {
  const { log, writeError } = deps;
  const known = error instanceof AppError ? error : mapPgError(error);
  if (error instanceof EnvValidationError) {
    writeError(error.message);
  } else if (known && (known.statusCode < 500 || known.code === 'SERVICE_UNAVAILABLE' || known.code === 'UPSTREAM_ERROR')) {
    if (known.statusCode >= 500) log.warn({ err: error }, 'cli_dependency_unavailable');
    writeError(`Erro: ${known.message}`);
    const fields = (known.details as { fields?: { field: string; message: string }[] } | undefined)?.fields;
    for (const f of fields ?? []) writeError(`  - ${f.field || '(entrada)'}: ${f.message}`);
  } else if (isConnectionError(error)) {
    writeError(`Erro: ${deps.connectionHint}`);
  } else {
    log.error({ err: error }, 'cli_failed');
    writeError('Erro inesperado. Veja o log acima.');
  }
}
