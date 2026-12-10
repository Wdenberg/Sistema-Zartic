import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      include: ['src/**/*.ts'],
      exclude: ['src/main.ts', 'src/cli/**', 'src/**/*.test.ts'],
    },
    projects: [
      {
        extends: true,
        // Unitários primeiro, com todos os workers; a integração roda depois, sem disputar a máquina com eles.
        test: { name: 'unit', include: ['src/**/*.test.ts', 'test/contracts/**/*.test.ts'], sequence: { groupOrder: 0 } },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['test/integration/**/*.test.ts'],
          sequence: { groupOrder: 1 },
          // Migra uma vez por execução e entrega o banco como snapshot aos arquivos (ver o próprio arquivo).
          globalSetup: ['test/integration/global-setup.ts'],
          // Cada arquivo sobe um PGlite (Postgres em WASM, ~128 MiB) e a aplicação: um worker ocupa ~0,5 GB.
          // Com um worker por núcleo, numa máquina de 8 GB, o beforeAll passou de 10 s e até de 20 s por
          // paginação e disputa de CPU. Com 3 workers a suíte passa no timeout padrão, no mesmo tempo total.
          maxWorkers: 3,
        },
      },
    ],
  },
});
