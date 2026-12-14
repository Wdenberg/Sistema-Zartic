import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import type { TestProject } from 'vitest/node';
import type { Database } from '../../src/infra/db/client.js';
import { runMigrations } from '../../src/infra/db/migrate.js';
import * as schema from '../../src/infra/db/schema/index.js';

declare module 'vitest' {
  export interface ProvidedContext {
    /** Arquivo .tar com o diretório de dados de um PGlite com todas as migrations aplicadas. */
    migratedDatabaseSnapshot: string;
  }
}

/**
 * Aplica as migrations reais uma vez por execução e grava o banco resultante como snapshot.
 * `createTestDatabase` (helpers.ts) carrega uma cópia dele em vez de rodar o initdb e as migrations a cada
 * arquivo: medido nesta máquina, ~0,6 s contra ~3–5,5 s por banco, o que estourava o timeout de 10 s dos
 * hooks com vários workers em paralelo. Uma migration quebrada falha aqui e derruba a execução inteira.
 */
export default async function setup(project: TestProject): Promise<() => Promise<void>> {
  const client = new PGlite();
  await runMigrations(drizzle(client, { schema, casing: 'snake_case' }) as unknown as Database);
  const dump = await client.dumpDataDir('none');
  await client.close();

  const dir = await mkdtemp(path.join(tmpdir(), 'zartic360-pglite-'));
  const file = path.join(dir, 'migrated.tar');
  await writeFile(file, new Uint8Array(await dump.arrayBuffer()));
  project.provide('migratedDatabaseSnapshot', file);

  return async () => {
    await rm(dir, { recursive: true, force: true });
  };
}
