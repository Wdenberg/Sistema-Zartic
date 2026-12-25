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
const XSS_MESSAGE = 'Sem HTML montado em string (ADR-013 §2.7): use JSX, que escapa o texto, ou textContent.';

/** XSS (ADR-013 §2.7, F05): propriedades que interpretam HTML, em qualquer objeto. */
const XSS_PROPERTIES = [
  ...['innerHTML', 'outerHTML', 'insertAdjacentHTML'].map((property) => ({ property, message: XSS_MESSAGE })),
  ...['write', 'writeln'].map((property) => ({ object: 'document', property, message: XSS_MESSAGE })),
];

/**
 * `dangerouslySetInnerHTML` só com `// eslint-disable-next-line no-restricted-syntax -- <justificativa>` e conteúdo
 * constante ou sanitizado (ADR-013 §2.7). Hoje nenhum uso.
 */
const XSS_SYNTAX = [
  {
    selector: "JSXAttribute[name.name='dangerouslySetInnerHTML']",
    message: 'dangerouslySetInnerHTML só com desativação pontual da regra, justificativa e conteúdo constante ou sanitizado (ADR-013 §2.7).',
  },
];

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'coverage/**',
      'node_modules/**',
      // Saídas locais do Playwright (fora do git).
      'playwright-report/**',
      'test-results/**',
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
      // XSS e CSP (ADR-013 §2.7): nada de código montado em string; a CSP também recusa eval e afins.
      'no-eval': 'error',
      'no-implied-eval': 'off',
      '@typescript-eslint/no-implied-eval': 'error',
      'no-new-func': 'error',
      'no-script-url': 'error',
      'no-restricted-properties': ['error', ...XSS_PROPERTIES],
    },
  },
  {
    files: ['src/**/*.{ts,tsx}'],
    extends: [reactHooks.configs.flat.recommended],
  },
  {
    // Os testes mandam `javascript:` como entrada que o app precisa recusar (safeExternalUrl, next do login).
    files: ['**/*.test.{ts,tsx}', 'e2e/**/*.ts'],
    rules: { 'no-script-url': 'off' },
  },
  {
    // Sem globais do legado (ADR-013 §2.3): `window.ZarticApi`, `globalThis['ZarticSession']` e afins.
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        { selector: 'MemberExpression[property.name=/^Zartic/]', message: LEGACY_GLOBAL_MESSAGE },
        { selector: 'MemberExpression[property.value=/^Zartic/]', message: LEGACY_GLOBAL_MESSAGE },
        ...XSS_SYNTAX,
      ],
    },
  },
  {
    // Só src/api/ chama fetch (ADR-013 §2.4): CSRF, renovação da sessão e erros ficam num lugar só.
    files: ['src/**/*.{ts,tsx}'],
    ignores: ['src/api/**'],
    rules: {
      'no-restricted-globals': ['error', ...['fetch', 'XMLHttpRequest'].map((name) => ({ name, message: FETCH_MESSAGE }))],
      // A regra repetida substitui a anterior nestes arquivos: as propriedades de XSS entram de novo.
      'no-restricted-properties': [
        'error',
        ...XSS_PROPERTIES,
        ...['window', 'globalThis', 'self'].flatMap((object) => ['fetch', 'XMLHttpRequest'].map((property) => ({ object, property, message: FETCH_MESSAGE }))),
      ],
    },
  },
  {
    files: ['eslint.config.js', 'scripts/**/*.mjs', 'e2e/**/*.mjs'],
    languageOptions: { globals: { console: 'readonly', process: 'readonly', URL: 'readonly', Request: 'readonly' } },
  },
);
