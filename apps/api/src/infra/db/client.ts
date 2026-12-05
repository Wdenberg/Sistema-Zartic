import { sql } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import pg from 'pg';
import type { Env } from '../../config/env.js';
import * as schema from './schema/index.js';

export type Schema = typeof schema;
/** Tipo comum ao driver node-postgres (produção) e ao PGlite (testes de integração). */
// motivo: o 3º parâmetro (relações) difere entre node-postgres e PGlite; `any` é a forma usada pelos tipos do próprio Drizzle.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type Database = PgDatabase<PgQueryResultHKT, Schema, any>;
export type Tx = Parameters<Parameters<Database['transaction']>[0]>[0];
/** Repositórios aceitam tanto a conexão quanto uma transação aberta. */
export type DbOrTx = Database | Tx;

export interface DatabaseHandle {
  db: Database;
  ping(): Promise<void>;
  close(): Promise<void>;
}

export function createDatabase(env: Pick<Env, 'DATABASE_URL' | 'DATABASE_POOL_MAX' | 'DATABASE_STATEMENT_TIMEOUT_MS'>): DatabaseHandle {
  const pool = new pg.Pool({
    connectionString: env.DATABASE_URL,
    max: env.DATABASE_POOL_MAX,
    statement_timeout: env.DATABASE_STATEMENT_TIMEOUT_MS,
    idle_in_transaction_session_timeout: env.DATABASE_STATEMENT_TIMEOUT_MS * 2,
    application_name: 'zartic360-api',
  });
  const db = drizzle(pool, { schema, casing: 'snake_case' }) as unknown as Database;
  return {
    db,
    async ping() {
      await db.execute(sql`select 1`);
    },
    async close() {
      await pool.end();
    },
  };
}
