import { defineConfig } from '@playwright/test';
import { API_DIR, API_URL, apiEnv, OUTPUT_DIR, TSX_CLI, WEB_DIST, WEB_PORT, WEB_URL } from './e2e/env.ts';

/**
 * E2E do front (ADR-013 §2.8; F07): a API local e o build do front, com o PostgreSQL, o Redis e o Auvo simulado de
 * `e2e/compose.yml`. Rode por `pnpm --filter web e2e`, que sobe e derruba esses serviços (`scripts/e2e.mjs`).
 * Um worker: os cenários dividem o banco. O Chromium é o do Playwright ou, com `E2E_BROWSER_CHANNEL` (chrome, msedge), um
 * já instalado.
 *
 * Projetos, nesta ordem:
 * - `setup`: o seed;
 * - `a11y`: axe nas telas principais;
 * - `chromium`: os cenários de cada módulo;
 * - `sessao-*`: sessão nos três motores (renovação, duas abas, corrida, suspensão);
 * - `auvo`: por último, porque grava a credencial do Auvo e atendimentos, e os outros contam com a integração sem credencial.
 */
const channel = process.env.E2E_BROWSER_CHANNEL || undefined;
const chromium = { browserName: 'chromium' as const, channel };

// O único valor opcional da API que não pode ser fixado vazio (e2e/env.ts).
delete process.env.METRICS_TOKEN;

const SESSION = /session\.spec\.ts/;
const AUVO = /auvo\.spec\.ts/;
const A11Y = /a11y\.spec\.ts/;

export default defineConfig({
  testDir: './e2e',
  outputDir: OUTPUT_DIR,
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : [['list']],
  // Idioma e fuso da equipe: datas e números aparecem como na tela dela, em qualquer máquina.
  use: { baseURL: WEB_URL, trace: 'retain-on-failure', locale: 'pt-BR', timezoneId: 'America/Recife' },
  projects: [
    { name: 'setup', testMatch: /seed\.setup\.ts/ },
    { name: 'a11y', testMatch: A11Y, dependencies: ['setup'], use: chromium },
    { name: 'chromium', testMatch: /\.spec\.ts/, testIgnore: [SESSION, AUVO, A11Y], dependencies: ['setup'], use: chromium },
    { name: 'sessao-chromium', testMatch: SESSION, dependencies: ['setup'], use: chromium },
    { name: 'sessao-firefox', testMatch: SESSION, dependencies: ['setup'], use: { browserName: 'firefox' } },
    { name: 'sessao-webkit', testMatch: SESSION, dependencies: ['setup'], use: { browserName: 'webkit' } },
    { name: 'auvo', testMatch: AUVO, dependencies: ['setup'], use: chromium },
  ],
  webServer: [
    {
      // Migrations e depois a API. Nunca reaproveita um servidor que já esteja de pé (seria o de desenvolvimento).
      command: `node ${TSX_CLI} src/cli/migrate.ts && node ${TSX_CLI} src/main.ts`,
      cwd: API_DIR,
      url: `${API_URL}/health/live`,
      env: apiEnv(),
      reuseExistingServer: false,
      timeout: 120_000,
    },
    {
      // O build de produção, servido pelo `vite preview` com a CSP de produção (csp.ts): o E2E é o modo de teste da
      // política, e a guarda de e2e/fixtures.ts reprova qualquer violação (F05). O dev do Vite não serve: ele injeta
      // scripts e estilos inline.
      command: `node node_modules/vite/bin/vite.js build --outDir ${WEB_DIST} && node node_modules/vite/bin/vite.js preview --outDir ${WEB_DIST} --port ${WEB_PORT} --strictPort`,
      url: WEB_URL,
      env: { E2E_API_URL: API_URL, E2E_CACHE_DIR: `${WEB_DIST}-cache` },
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
