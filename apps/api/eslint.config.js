// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

/**
 * Camadas (AGENTS.md §3): routes → service → repository/ports → infra. Cada módulo é montado pelo próprio `*.module.ts`,
 * e só `src/modules/index.ts` importa esses arquivos (ADR-017).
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
const moduleFile = {
  group: [
    './*.module', './*.module.js', '../*/*.module', '../*/*.module.js', '../../*/*.module', '../../*/*.module.js',
    '**/modules/**/*.module', '**/modules/**/*.module.js',
  ],
  message: 'Só src/modules/index.ts importa os arquivos *.module.ts (ADR-017).',
};
const otherModuleRoutes = {
  group: ['../*/*.routes', '../*/*.routes.js', '../../*/*.routes', '../../*/*.routes.js', '**/modules/**/*.routes', '**/modules/**/*.routes.js'],
  message: 'Um módulo registra só as próprias rotas; o que ele usa de outro módulo vem por ctx.service() (ADR-017).',
};
const moduleInternalsFromApp = {
  group: ['./modules/**/*.routes', './modules/**/*.routes.js', './modules/**/*.module', './modules/**/*.module.js'],
  message: 'O app.ts monta só o núcleo; rotas entram pelos módulos listados em src/modules/index.ts (ADR-017).',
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
    rules: { '@typescript-eslint/no-restricted-imports': ['error', { patterns: [otherModuleRepository, moduleFile] }] },
  },
  {
    files: ['src/modules/**/*.routes.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': ['error', { patterns: [otherModuleRepository, infraDb, ownRepositoryFromRoutes, moduleFile] }] },
  },
  {
    files: ['src/modules/**/*.service.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': ['error', { patterns: [otherModuleRepository, fastifyInService, moduleFile] }] },
  },
  {
    files: ['src/modules/**/*.module.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': ['error', { patterns: [otherModuleRepository, moduleFile, otherModuleRoutes] }] },
  },
  {
    files: ['src/modules/index.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': ['error', { patterns: [otherModuleRepository] }] },
  },
  {
    files: ['src/app.ts'],
    rules: { '@typescript-eslint/no-restricted-imports': ['error', { patterns: [moduleInternalsFromApp] }] },
  },
  {
    files: ['eslint.config.js'],
    languageOptions: { globals: { console: 'readonly' } },
  },
);
