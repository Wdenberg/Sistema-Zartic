import { Redis } from 'ioredis';

type LoggerLike = { warn: (obj: object, msg: string) => void };

/**
 * Cliente do Redis que falha rápido (ADR-009): fora do ar ou travado, cada comando desiste em até meio segundo e a
 * requisição segue sem cache. Sem isto, os comandos esperam na fila pela reconexão, e a API inteira para junto.
 * A reconexão continua sozinha em segundo plano.
 */
export function createRedis(url: string, log: LoggerLike): Redis {
  const redis = new Redis(url, { maxRetriesPerRequest: 1, enableOfflineQueue: false, connectTimeout: 1_000, commandTimeout: 500 });
  redis.on('error', (err) => log.warn({ err }, 'redis_error'));
  return redis;
}
