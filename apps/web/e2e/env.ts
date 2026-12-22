import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

/**
 * Ambiente do E2E (F03): a API local com um banco descartável, em :3333 (o alvo do proxy do Vite), e o front do Vite
 * em :3100, a origem de PUBLIC_APP_URL. Porta própria para o front: o E2E não disputa a :3000 do desenvolvimento.
 *
 * Os segredos abaixo só existem para o E2E, como os dos testes de integração da API (`test/integration/helpers.ts`):
 * nenhum serve fora de um banco descartável.
 */
export const WEB_PORT = 3100;
export const WEB_URL = `http://localhost:${WEB_PORT}`;
export const API_URL = 'http://localhost:3333';
export const API_DIR = resolve(import.meta.dirname, '../../api');
export const SEED_FILE = resolve(import.meta.dirname, '.seed.json');
/** Executável do tsx do pacote da API, chamado com o próprio Node: sem `npx` (o caminho do projeto tem espaço). */
export const TSX_CLI = 'node_modules/tsx/dist/cli.mjs';

/** O banco precisa ser descartável e vazio: o seed cria a organização e o proprietário. */
export function databaseUrl(): string {
  const url = process.env.E2E_DATABASE_URL;
  if (!url) {
    throw new Error(
      'Defina E2E_DATABASE_URL com um PostgreSQL descartável e vazio (ex.: postgres://postgres:postgres@127.0.0.1:15432/postgres). ' +
        'O E2E cria a organização e os usuários nele. Veja apps/web/README.md.',
    );
  }
  return url;
}

export function apiEnv(): Record<string, string> {
  const storage = join(tmpdir(), 'zartic360-e2e-uploads');
  mkdirSync(storage, { recursive: true });
  return {
    NODE_ENV: 'development',
    // Fixos: o Playwright soma o ambiente do terminal ao da API, e um valor exportado ali mudaria o E2E.
    COOKIE_SECURE: 'false',
    TRUST_PROXY: 'loopback',
    HOST: '127.0.0.1',
    PORT: '3333',
    LOG_LEVEL: 'warn',
    PUBLIC_APP_URL: WEB_URL,
    DATABASE_URL: databaseUrl(),
    JWT_SECRET: 'segredo-do-e2e-com-mais-de-32-caracteres-0123',
    INTEGRATION_VAULT_KEY: Buffer.alloc(32, 7).toString('base64'),
    // O mínimo aceito: a renovação da sessão acontece durante o teste (RNF-03 usa 15 min em produção).
    ACCESS_TOKEN_TTL_SECONDS: '60',
    STORAGE_DRIVER: 'local',
    STORAGE_LOCAL_ROOT: storage,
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
