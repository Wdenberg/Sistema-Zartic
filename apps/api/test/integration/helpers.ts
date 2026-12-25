import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import type { LightMyRequestResponse } from 'fastify';
import type { Redis } from 'ioredis';
import type { DestinationStream } from 'pino';
import { inject } from 'vitest';
import { createApp, type App } from '../../src/app.js';
import { loadEnv, type Env } from '../../src/config/env.js';
import { MemoryCache } from '../../src/infra/cache/cache.js';
import type { Database, DatabaseHandle } from '../../src/infra/db/client.js';
import { runMigrations } from '../../src/infra/db/migrate.js';
import * as schema from '../../src/infra/db/schema/index.js';
import type { ObjectStorage } from '../../src/infra/storage/object-storage.js';
import { createBootstrapUnitOfWork } from '../../src/modules/bootstrap/bootstrap.repository.js';
import { BootstrapService } from '../../src/modules/bootstrap/bootstrap.service.js';
import { createServiceAccountsUnitOfWork } from '../../src/modules/service-accounts/service-accounts.repository.js';
import { ServiceAccountsService } from '../../src/modules/service-accounts/service-accounts.service.js';
import { fakeClock, type FakeClock } from '../fakes/clock.js';
import { testPasswordHasher } from '../fakes/hasher.js';

export const ORIGIN = 'http://app.zartic.invalid';

export function testEnv(overrides: Record<string, string> = {}): Env {
  return loadEnv({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    PUBLIC_APP_URL: ORIGIN,
    DATABASE_URL: 'postgres://pglite@memory/test',
    JWT_SECRET: 'segredo-de-teste-com-mais-de-32-caracteres-0123',
    INTEGRATION_VAULT_KEY: Buffer.alloc(32, 9).toString('base64'),
    // Não é usada: `createTestContext` injeta o `fakeStorage` (ou o storage passado em `opts.storage`).
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_ROOT: 'uploads-nao-usado',
    ...overrides,
  });
}

let snapshot: Promise<Blob> | undefined;

/** Banco já migrado gravado pelo `global-setup.ts`, lido uma vez por arquivo de teste. */
function migratedSnapshot(): Promise<Blob> | undefined {
  const file = inject('migratedDatabaseSnapshot');
  if (!file) return undefined;
  snapshot ??= readFile(file).then((bytes) => new Blob([new Uint8Array(bytes)]));
  return snapshot;
}

/**
 * PostgreSQL real em memória com as migrations do repositório aplicadas. Um banco novo por chamada.
 * Copia o snapshot do `global-setup.ts`; sem ele (arquivo rodado fora do projeto `integration`), migra do zero.
 */
export async function createTestDatabase(): Promise<DatabaseHandle & { client: PGlite; failPing: boolean }> {
  const migrated = migratedSnapshot();
  const client = migrated ? new PGlite({ loadDataDir: await migrated }) : new PGlite();
  const db = drizzle(client, { schema, casing: 'snake_case' }) as unknown as Database;
  if (!migrated) await runMigrations(db);
  const handle = {
    db,
    client,
    failPing: false,
    async ping() {
      if (handle.failPing) throw new Error('database down');
      await client.query('select 1');
    },
    close: () => client.close(),
  };
  return handle;
}

export function fakeStorage(): ObjectStorage & { failPing: boolean } {
  const objects = new Map<string, Uint8Array>();
  const storage = {
    failPing: false,
    async put(key: string, body: Uint8Array) {
      objects.set(key, body);
    },
    async get() {
      return null;
    },
    async delete(key: string) {
      objects.delete(key);
    },
    async ping() {
      if (storage.failPing) throw new Error('bucket missing');
    },
  };
  return storage;
}

/** Padrão dos testes: qualquer chamada ao Auvo falha. Nenhum teste fala com a API real. */
export const blockedFetch: typeof fetch = () => Promise.reject(new Error('rede bloqueada nos testes'));

export interface TestContext {
  app: App;
  db: Awaited<ReturnType<typeof createTestDatabase>>;
  cache: MemoryCache;
  /** O `fakeStorage` (padrão) ou o storage passado em `opts.storage` (ex.: driver local numa pasta temporária). */
  storage: ObjectStorage & { failPing?: boolean };
  clock: FakeClock;
  env: Env;
  close(): Promise<void>;
}

/**
 * Monta a aplicação real sobre PGlite. `beforeReady` permite registrar rotas extras (ex.: rota de teste
 * para contas de serviço ou rota sem `config.access`) antes do boot.
 */
export async function createTestContext(
  opts: {
    env?: Record<string, string>;
    beforeReady?: (app: App) => void | Promise<void>;
    auvoFetch?: typeof fetch;
    storage?: ObjectStorage;
    /** Contador do rate limit no Redis. Padrão: em memória. */
    redis?: Redis;
    /** Captura o log da aplicação (varredura de segredos); com ele, use `env.LOG_LEVEL` para o nível. */
    logDestination?: DestinationStream;
  } = {},
): Promise<TestContext> {
  const env = testEnv(opts.env);
  const db = await createTestDatabase();
  const clock = fakeClock();
  const cache = new MemoryCache(() => clock().getTime());
  const storage = opts.storage ?? fakeStorage();
  const app = await createApp({
    env,
    db,
    cache,
    storage,
    clock,
    hasher: testPasswordHasher(),
    auvoFetch: opts.auvoFetch ?? blockedFetch,
    redis: opts.redis ?? null,
    ...(opts.logDestination ? { logDestination: opts.logDestination } : {}),
  });
  await opts.beforeReady?.(app);
  await app.ready();
  return {
    app,
    db,
    cache,
    storage,
    clock,
    env,
    async close() {
      await app.close();
      await db.close();
    },
  };
}

/** Cria organização + proprietário via o mesmo caso de uso do CLI `owner:create` e devolve o token do convite. */
export async function seedOwner(ctx: TestContext, email = 'dona@empresa.invalid') {
  const service = new BootstrapService(createBootstrapUnitOfWork(ctx.db.db), { publicAppUrl: ctx.env.PUBLIC_APP_URL, inviteTtlSeconds: ctx.env.INVITE_TTL_SECONDS }, ctx.clock);
  const owner = await service.createOwner({ organizationName: 'Organização Teste', name: 'Dona Teste', email }, { kind: 'system', name: 'test' });
  const token = new URL(owner.invitationUrl).hash.replace('#token=', '');
  return { ...owner, token, email, service };
}

/** Cria conta de serviço pelo mesmo caso de uso do CLI `service-account:create` e devolve a chave. */
export async function seedServiceAccount(ctx: TestContext, organizationId: string, scopes: string[], name = 'Robô de teste') {
  const service = new ServiceAccountsService(createServiceAccountsUnitOfWork(ctx.db.db), ctx.clock);
  return service.createForOrganization({ organizationId, name, scopes }, { kind: 'system', name: 'test' });
}

export type CookieJar = Record<string, string>;

/** Atualiza o "navegador" com os Set-Cookie da resposta (remoção quando expira). */
export function storeCookies(jar: CookieJar, res: LightMyRequestResponse): CookieJar {
  for (const c of res.cookies as { name: string; value: string; maxAge?: number; expires?: Date }[]) {
    if (c.value === '' || c.maxAge === 0 || (c.expires && c.expires.getTime() <= 0)) delete jar[c.name];
    else jar[c.name] = c.value;
  }
  return jar;
}

export const json = <T = Record<string, unknown>>(res: LightMyRequestResponse) => res.json<T>();
