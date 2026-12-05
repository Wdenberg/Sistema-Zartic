import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Database } from './client.js';

/** Pasta `migrations/` na raiz do pacote (funciona a partir de src/ com tsx e de dist/ compilado). */
export const migrationsFolder = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../migrations');

export async function runMigrations(db: Database): Promise<void> {
  await migrate(db as unknown as NodePgDatabase, { migrationsFolder, migrationsTable: '__drizzle_migrations', migrationsSchema: 'public' });
}
