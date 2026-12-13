import react from '@vitejs/plugin-react';
import { defineConfig, type ProxyOptions } from 'vite';

/**
 * Front do Zartic 360° (ADR-013 §2.2).
 * - Dev em :3000, a origem de PUBLIC_APP_URL no .env.example da API. /api e /health vão por proxy para a API local:
 *   mesma origem, como em produção, sem CORS (ADR-005).
 * - Build estático em dist/, com hash nos arquivos de dist/assets/. Em produção, o Caddy serve o dist (deploy/Caddyfile).
 * - public/ é copiado sem build: favicon, questionarios/ e os scripts legados (public/legacy/, scripts clássicos).
 */
const api: Record<string, ProxyOptions> = {
  '^/api/': { target: 'http://localhost:3333' },
  '^/health/': { target: 'http://localhost:3333' },
};

export default defineConfig({
  plugins: [react()],
  server: { port: 3000, strictPort: true, proxy: api },
  preview: { port: 3000, strictPort: true, proxy: api },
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
