import { defineConfig } from 'vitest/config';

// Testes unitários e de componente do código novo (ADR-013 §2.8). Os testes dos scripts legados (tests/*.cjs, tests/*.mjs)
// rodam com `node --test` no script `test` do pacote, até o script legado sair.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.test.{ts,tsx}', 'tests/**/*.test.ts'],
  },
});
