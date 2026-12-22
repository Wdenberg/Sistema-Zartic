import { defineConfig } from '@playwright/test';
import { API_DIR, API_URL, apiEnv, TSX_CLI, WEB_PORT, WEB_URL } from './e2e/env.ts';

/**
 * E2E do front (ADR-013 §2.8): a API local com um banco descartável (`E2E_DATABASE_URL`) e o build do front, com o seed no
 * projeto `setup`. Um worker: os cenários dividem o banco. Como rodar: `apps/web/README.md`.
 * O navegador é o Chromium do Playwright ou, com `E2E_BROWSER_CHANNEL` (chrome, msedge), um navegador já instalado.
 */
const channel = process.env.E2E_BROWSER_CHANNEL || undefined;

// O E2E usa o cache e o limite de requisições em memória: um REDIS_URL exportado no terminal ligaria a API a um Redis de
// verdade, que o Playwright repassaria (ele soma o ambiente do terminal ao do `webServer`).
delete process.env.REDIS_URL;

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: 0,
  reporter: [['list']],
  use: { baseURL: WEB_URL, trace: 'retain-on-failure' },
  projects: [
    { name: 'setup', testMatch: /seed\.setup\.ts/ },
    { name: 'chromium', testMatch: /\.spec\.ts/, dependencies: ['setup'], use: { browserName: 'chromium', channel } },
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
      command: `node node_modules/vite/bin/vite.js build && node node_modules/vite/bin/vite.js preview --port ${WEB_PORT} --strictPort`,
      url: WEB_URL,
      reuseExistingServer: false,
      timeout: 120_000,
    },
  ],
});
