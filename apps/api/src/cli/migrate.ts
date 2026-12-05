/**
 * Aplica as migrations pendentes. Roda ANTES de subir uma nova versão, nunca no boot da API (ADR-002).
 *   dev:      pnpm --filter @zartic360/api db:migrate:dev
 *   produção: node dist/cli/migrate.js
 */
import { runMigrations } from '../infra/db/migrate.js';
import { runCli } from './_shared.js';

await runCli('migrate', async ({ db, log, out }) => {
  const startedAt = Date.now();
  await runMigrations(db.db);
  log.info({ durationMs: Date.now() - startedAt }, 'migrations_applied');
  out('Migrations aplicadas.');
});
