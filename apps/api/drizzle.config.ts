import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './src/infra/db/schema/index.ts',
  out: './migrations',
  // Usado só por `drizzle-kit migrate/studio`. `generate` não precisa de banco.
  dbCredentials: { url: process.env.DATABASE_URL ?? 'postgres://zartic:zartic@localhost:5432/zartic360' },
  casing: 'snake_case',
  strict: true,
  verbose: true,
});
