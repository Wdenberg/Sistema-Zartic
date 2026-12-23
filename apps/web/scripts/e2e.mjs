/**
 * E2E com os serviços descartáveis (F07): sobe e2e/compose.yml do zero, roda o Playwright e derruba tudo, também quando
 * o teste falha. Os argumentos vão para o Playwright: `pnpm --filter web e2e --project=a11y`.
 * Para rodar partes ao mesmo tempo, dê uma vaga a cada uma: `E2E_SLOT=1 pnpm --filter web e2e --project=sessao-firefox`.
 */
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { e2eSlot } from '../e2e/slot.mjs';

const root = resolve(import.meta.dirname, '..');
const { slot, ports } = e2eSlot();
const project = `zartic360-e2e-${slot}`;
const env = { ...process.env, E2E_POSTGRES_PORT: String(ports.postgres), E2E_REDIS_PORT: String(ports.redis), E2E_AUVO_PORT: String(ports.auvo) };
const run = (command, args) => spawnSync(command, args, { cwd: root, stdio: 'inherit', env }).status ?? 1;
const compose = (...args) => run('docker', ['compose', '-p', project, '-f', 'e2e/compose.yml', ...args]);
/** Só o projeto desta vaga, que não guarda nada: os dados ficam em memória. */
const down = () => compose('down', '--volumes', '--timeout', '1');

// Ctrl+C chega também ao Playwright e ao Compose: este processo espera por eles e derruba os serviços no fim.
for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => {});

down();
let status = compose('up', '--detach', '--wait', '--wait-timeout', '120');
if (status === 0) status = run(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', ...process.argv.slice(2)]);
else compose('logs', '--tail', '50');
down();
process.exit(status);
