import { Redis } from 'ioredis';
import { pino } from 'pino';
import { createApp } from './app.js';
import { EnvValidationError, loadEnv, type Env } from './config/env.js';
import { MemoryCache, RedisCache, type Cache } from './infra/cache/cache.js';
import { createDatabase } from './infra/db/client.js';
import { loggerOptions } from './infra/observability/logger.js';
import { createObjectStorage } from './infra/storage/storage-factory.js';
import { configureZodLocale } from './shared/zod.js';

/** Prazo do desligamento gracioso (RNF-08). Passou disso, o processo encerra à força. */
const SHUTDOWN_TIMEOUT_MS = 10_000;

function loadEnvOrExit(): Env {
  configureZodLocale();
  try {
    return loadEnv();
  } catch (error) {
    // O logger ainda não tem configuração: usa um pino mínimo em JSON.
    const log = pino({ base: { service: 'zartic360-api' } });
    if (error instanceof EnvValidationError) log.fatal({ issues: error.issues }, 'env_invalid');
    else log.fatal({ err: error }, 'env_load_failed');
    process.exit(1);
  }
}

async function main() {
  const env = loadEnvOrExit();
  const log = pino(loggerOptions(env));

  const database = createDatabase(env);
  const redis = env.REDIS_URL ? new Redis(env.REDIS_URL, { lazyConnect: false, maxRetriesPerRequest: 2, enableOfflineQueue: true }) : null;
  redis?.on('error', (err) => log.warn({ err }, 'redis_error'));
  const cache: Cache = redis ? new RedisCache(redis, log) : new MemoryCache();
  if (!redis) log.warn('redis_not_configured_using_memory_cache');

  const closeResources = async () => {
    await Promise.allSettled([database.close(), redis?.quit()]);
  };

  let app;
  try {
    // Driver `local` cria a raiz se faltar; sem permissão ou com disco somente leitura, o boot falha (ADR-015).
    const storage = await createObjectStorage(env);
    log.info({ driver: env.STORAGE_DRIVER }, 'storage_driver_selected');
    app = await createApp({ env, db: database, cache, storage, redis });
    await app.listen({ host: env.HOST, port: env.PORT });
  } catch (error) {
    // Inclui "rota sem declaração de acesso" (fail-closed no boot) e porta ocupada.
    log.fatal({ err: error }, 'boot_failed');
    await closeResources();
    process.exit(1);
  }

  let shuttingDown = false;
  const shutdown = (signal: NodeJS.Signals) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, 'shutdown_started');
    const force = setTimeout(() => {
      app.log.error('shutdown_timeout');
      process.exit(1);
    }, SHUTDOWN_TIMEOUT_MS);
    force.unref();
    // app.close() para de aceitar conexões, drena as requisições em curso e responde 503 às novas.
    app
      .close()
      .then(closeResources)
      .then(() => {
        app.log.info('shutdown_finished');
        process.exit(0);
      })
      .catch((err: unknown) => {
        app.log.error({ err }, 'shutdown_failed');
        process.exit(1);
      });
  };
  process.once('SIGTERM', shutdown);
  process.once('SIGINT', shutdown);
}

void main();
