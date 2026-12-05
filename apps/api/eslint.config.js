// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/**
 * Camadas (AGENTS.md §3): routes → service → repository/ports → infra.
 * Cada bloco abaixo repete os padrões-base porque `no-restricted-imports` não é mesclado entre blocos.
 */
const otherModuleRepository = {
  group: ['../*/*.repository', '../*/*.repository.js', '**/modules/*/*.repository', '**/modules/*/*.repository.js'],
  message: 'Módulos não importam o repository de outro módulo; use o service público dele (AGENTS.md §3).',
};
const infraDb = {
  group: ['**/infra/db', '**/infra/db/**'],
  message: 'Rotas não acessam o banco; chame o service (AGENTS.md §3).',
};
const ownRepositoryFromRoutes = {
  group: ['./*.repository', './*.repository.js'],
  message: 'Rotas chamam o service, nunca o repository (AGENTS.md §3).',
};
const fastifyInService = {
  group: ['fastify', 'fastify-plugin', 'fastify-type-provider-zod', '@fastify/*'],
  message: 'Services não conhecem HTTP: recebem Principal e DTOs validados (AGENTS.md §3).',
};
const modulesFromInfra = {
  group: ['**/modules', '**/modules/**'],
  message: 'infra não importa modules (exceto tipos: use `import type`) (AGENTS.md §3).',
  allowTypeImports: true,
};

export default tseslint.config(
  { ignores: ['dist/**', 'coverage/**', 'migrations/**', 'node_modules/**'] },
  js.configs.recommended,
  {
    files: ['**/*.ts'],
    extends: [...tseslint.configs.recommended],
    languageOptions: {
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    rules: {
      'no-console': 'error',
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { fixStyle: 'inline-type-imports' }],
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/await-thenable': 'error',
      '@typescript-eslint/no-misused-promises': ['error', { checksVoidReturn: { arguments: false } }],
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
    },
  },
  {
    files: ['src/infra/**/*.ts'],
    ignores: ['src/**/*.test.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': ['error', { patterns: [modulesFromInfra] }] },
  },
  {
    files: ['src/modules/**/*.ts'],
    ignores: ['src/**/*.test.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': ['error', { patterns: [otherModuleRepository] }] },
  },
  {
    files: ['src/modules/**/*.routes.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': ['error', { patterns: [otherModuleRepository, infraDb, ownRepositoryFromRoutes] }] },
  },
  {
    files: ['src/modules/**/*.service.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': ['error', { patterns: [otherModuleRepository, fastifyInService] }] },
  },
  {
    files: ['eslint.config.js'],
    languageOptions: { globals: { console: 'readonly' } },
  },
);
