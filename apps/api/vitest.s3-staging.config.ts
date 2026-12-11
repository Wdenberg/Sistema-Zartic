import { defineConfig } from 'vitest/config';

/**
 * Teste opcional contra o R2 de homologação (DEVELOPER.md §6.1). Configuração separada de propósito: o `pnpm test`
 * (vitest.config.ts) não inclui `test/s3-staging/`, então este teste fica fora da suíte padrão e da CI.
 * Uso: `pnpm --filter @zartic360/api test:s3-staging`, com as variáveis `S3_STAGING_*` definidas.
 */
export default defineConfig({
  test: {
    name: 's3-staging',
    environment: 'node',
    include: ['test/s3-staging/**/*.test.ts'],
    // Rede real: mais folga que a suíte local, e um arquivo por vez para não disputar o bucket.
    testTimeout: 60_000,
    hookTimeout: 60_000,
    fileParallelism: false,
  },
});
