// @ts-check
import js from '@eslint/js';
import reactHooks from 'eslint-plugin-react-hooks';
import tseslint from 'typescript-eslint';

/**
 * Lint do front (ADR-013 §2.1): as mesmas regras de TypeScript da API, mais as regras de hooks do React.
 * `public/` (favicon e as páginas estáticas dos questionários) fica de fora; o teste `tests/no-legacy-globals.test.ts`
 * confere nele e no `index.html` que nenhum global `window.Zartic*` voltou (ADR-013 §2.3).
 */
const LEGACY_GLOBAL_MESSAGE = 'As pontes window.Zartic* saíram com o último script legado (ADR-013 §2.3). Use módulos e o cliente de src/api/.';
const FETCH_MESSAGE = 'Chame a API pelas funções de src/modules/<módulo>/api.ts, que usam o cliente de src/api/client.ts.';

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'coverage/**',
      'node_modules/**',
      'public/**',
      'tests/fixtures/**',
      // Gerado do OpenAPI da API (`pnpm --filter web gen:api`).
      'src/api/schema.d.ts',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [...tseslint.configs.recommended],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.app.json', './tsconfig.node.json'],
        tsconfigRootDir: import.meta.dirname,
      },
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
    files: ['src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
  },
  {
    // Sem globais do legado (ADR-013 §2.3): `window.ZarticApi`, `globalThis['ZarticSession']` e afins.
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: 'MemberExpression[property.name=/^Zartic/]', message: LEGACY_GLOBAL_MESSAGE },
        { selector: 'MemberExpression[property.value=/^Zartic/]', message: LEGACY_GLOBAL_MESSAGE },
      ],
    },
  },
  {
    // Só src/api/ chama fetch (ADR-013 §2.4): CSRF, renovação da sessão e erros ficam num lugar só.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/api/**'],
    rules: {
      'no-restricted-globals': ['error', { name: 'fetch', message: FETCH_MESSAGE }],
      'no-restricted-properties': [
        'error',
        ...['window', 'globalThis', 'self'].map((object) => ({ object, property: 'fetch', message: FETCH_MESSAGE })),
      ],
    },
  },
  {
    files: ['eslint.config.js', 'scripts/**/*.mjs'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly', URL: 'readonly' } },
  },
);
