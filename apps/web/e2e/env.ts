import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { e2eSlot } from './slot.mjs';

/**
 * Ambiente do E2E (F03, F07): a API local com os serviços descartáveis de `compose.yml`, em :3333, e o front do Vite
 * em :3100, a origem de PUBLIC_APP_URL. Porta própria para o front: o E2E não disputa a :3000 do desenvolvimento.
 *
 * Os segredos abaixo só existem para o E2E, como os dos testes de integração da API (`test/integration/helpers.ts`):
 * nenhum serve fora de um banco descartável.
 */
const { slot: SLOT, ports } = e2eSlot();
export const WEB_PORT = ports.web;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = `http://localhost:${ports.api}`;
export const API_DIR = resolve(import.meta.dirname, '../../api');
export const SEED_FILE = resolve(import.meta.dirname, `.seed-${SLOT}.json`);
/** Build e saídas próprios: o E2E não mexe no `dist/`, e duas execuções ao mesmo tempo não se misturam. */
export const WEB_DIST = `node_modules/.e2e/dist-${SLOT}`;
export const OUTPUT_DIR = `test-results/${SLOT}`;
/** Executável do tsx do pacote da API, chamado com o próprio Node: sem `npx` (o caminho do projeto tem espaço). */
export const TSX_CLI = 'node_modules/tsx/dist/cli.mjs';

/** Serviços de `e2e/compose.yml`, que `pnpm --filter web e2e` sobe do zero e derruba no fim. Só em 127.0.0.1. */
const DATABASE_URL = `postgres://e2e:e2e@127.0.0.1:${ports.postgres}/zartic360_e2e`;
const REDIS_URL = `redis://127.0.0.1:${ports.redis}`;
export const AUVO_URL = `http://127.0.0.1:${ports.auvo}`;
/** A credencial que o Auvo simulado aceita (`auvo/server.mjs`). */
export const AUVO_CREDENTIALS = { apiKey: 'chave-e2e', apiToken: 'token-e2e' };

/**
 * Ambiente completo da API. O Playwright soma o ambiente do terminal ao da API: tudo o que muda o comportamento dela é
 * fixado aqui, para um valor exportado no terminal não mudar o E2E. (O METRICS_TOKEN, que não aceita vazio, sai no
 * `playwright.config.ts`.)
 */
export function apiEnv(): Record<string, string> {
  const storage = join(tmpdir(), `zartic360-e2e-uploads-${SLOT}`);
  mkdirSync(storage, { recursive: true });
  return {
    NODE_ENV: 'development',
    COOKIE_SECURE: 'false',
    TRUST_PROXY: 'loopback',
    HOST: '127.0.0.1',
    PORT: String(ports.api),
    LOG_LEVEL: 'warn',
    PUBLIC_APP_URL: WEB_URL,
    CORS_ORIGINS: '',
    DATABASE_URL,
    DATABASE_POOL_MAX: '10',
    DATABASE_STATEMENT_TIMEOUT_MS: '15000',
    REDIS_URL,
    JWT_SECRET: 'segredo-do-e2e-com-mais-de-32-caracteres-0123',
    JWT_ISSUER: 'zartic360-api',
    INTEGRATION_VAULT_KEY: Buffer.alloc(32, 7).toString('base64'),
    // O mínimo aceito: a renovação da sessão acontece durante o teste (RNF-03 usa 15 min em produção).
    ACCESS_TOKEN_TTL_SECONDS: '60',
    REFRESH_TOKEN_TTL_SECONDS: String(14 * 24 * 3600),
    SESSION_MAX_TTL_SECONDS: String(30 * 24 * 3600),
    INVITE_TTL_SECONDS: String(72 * 3600),
    RATE_LIMIT_MAX_PER_MINUTE: '300',
    AUVO_TIMEZONE: 'America/Sao_Paulo',
    QUOTE_TEMPLATE_PATH: '',
    QUOTE_PASSWORD: '',
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_ROOT: storage,
    // O Auvo de verdade nunca é chamado: as chamadas vão para o simulado.
    E2E_AUVO_URL: AUVO_URL,
    NODE_OPTIONS: `--import=${pathToFileURL(resolve(import.meta.dirname, 'auvo/redirect.mjs')).href}`,
  };
}

/** Dados criados pelo seed (`seed.setup.ts`). Fictícios; o arquivo fica fora do git. */
export interface Seed {
  owner: { email: string; password: string };
  member: { email: string; password: string; name: string };
  adminViewer: { email: string; password: string; name: string };
  recordsViewer: { email: string; password: string; name: string };
  reportsViewer: { email: string; password: string; name: string };
  processesViewer: { email: string; password: string; name: string };
  recruitmentViewer: { email: string; password: string; name: string };
  expiredInviteToken: string;
  freshInviteToken: string;
}
