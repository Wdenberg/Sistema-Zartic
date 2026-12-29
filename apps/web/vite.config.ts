import react from '@vitejs/plugin-react';
import { defineConfig, type ProxyOptions } from 'vite';
import { CONTENT_SECURITY_POLICY } from './csp.ts';

/**
 * Front do Zartic 360° (ADR-013 §2.2).
 * - Dev em :3000, a origem de PUBLIC_APP_URL no .env.example da API. /api e /health vão por proxy para a API local:
 *   mesma origem, como em produção, sem CORS (ADR-005).
 * - Build estático em dist/, com hash nos arquivos de dist/assets/. Em produção, o Caddy serve o dist (deploy/Caddyfile).
 * - public/ é copiado sem build: o favicon e as páginas estáticas dos questionários (questionarios/).
 * - O preview (build servido localmente; é o que o E2E usa) manda a CSP de produção (csp.ts). O dev não: o Vite injeta
 *   scripts e estilos inline para o recarregamento a quente.
 */
// O E2E roda a API noutra porta quando há mais de uma execução ao mesmo tempo (e2e/slot.mjs).
const apiTarget = process.env.E2E_API_URL ?? 'http://localhost:3333';
const api: Record<string, ProxyOptions> = {
  '^/api/': { target: apiTarget },
  '^/health/': { target: apiTarget },
};

export default defineConfig({
  plugins: [react()],
  // O Vite recusa dois previews com o mesmo cache: cada execução do E2E tem o seu.
  cacheDir: process.env.E2E_CACHE_DIR ?? 'node_modules/.vite',
  server: { port: 3000, strictPort: true, proxy: api },
  preview: { port: 3000, strictPort: true, proxy: api, headers: { 'Content-Security-Policy': CONTENT_SECURITY_POLICY } },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    // Lido por scripts/check-bundle.mjs (orçamento, ADR-013 §2.12). O deploy tira dist/.vite antes de publicar.
    manifest: true,
    rolldownOptions: {
      output: {
        // Bibliotecas num chunk próprio: tem orçamento separado e muda menos que o código do app.
        codeSplitting: { groups: [{ name: 'vendor', test: /[\\/]node_modules[\\/]/ }] },
      },
    },
  },
});
