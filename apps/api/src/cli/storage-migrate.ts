/**
 * Copia todos os arquivos de um driver de armazenamento para outro, com as MESMAS chaves, e confere tamanho e SHA-256
 * de cada um (ADR-015). É o caminho documentado da migração para a nuvem (`--from local --to s3`).
 *
 *   dev:      pnpm --filter @zartic360/api storage:migrate -- --from local --to s3 [--dry-run]
 *   produção: docker compose -f docker-compose.yml --profile app run --rm api node dist/cli/storage-migrate.js --from local --to s3 --dry-run
 *
 * Lê `STORAGE_LOCAL_ROOT` e `S3_*` do ambiente, qualquer que seja o `STORAGE_DRIVER` ativo. Nunca apaga a origem nem
 * sobrescreve no destino um arquivo diferente: relata a divergência e termina com código 1. Pode ser repetido:
 * o que já está idêntico no destino é pulado.
 */
import { stat } from 'node:fs/promises';
import { loadStorageEnv, storageDrivers, type StorageDriver } from '../config/env.js';
import type { ManagedObjectStorage } from '../infra/storage/object-storage.js';
import { createObjectStorage } from '../infra/storage/storage-factory.js';
import { migrateObjects, type MigrationEntry } from '../infra/storage/storage-migration.js';
import { Errors } from '../shared/errors.js';
import { parseCliArgs, runCommand } from './_shared.js';

const USAGE = 'Uso: storage:migrate -- --from local|s3 --to local|s3 [--dry-run]';

const isDriver = (value: string | undefined): value is StorageDriver => storageDrivers.some((d) => d === value);

const CHECK_HINT: Record<StorageDriver, string> = {
  local: 'Confira STORAGE_LOCAL_ROOT e as permissões da pasta.',
  s3: 'Confira S3_ENDPOINT, S3_BUCKET e as credenciais S3_ACCESS_KEY_ID/S3_SECRET_ACCESS_KEY.',
};

/** Abre e testa (`ping`) um driver. A origem local precisa existir: criar uma pasta vazia mascararia um caminho errado. */
async function openStorage(driver: StorageDriver, side: 'origem' | 'destino'): Promise<ManagedObjectStorage> {
  const env = loadStorageEnv(driver);
  if (env.STORAGE_DRIVER === 'local' && side === 'origem') {
    const info = await stat(env.STORAGE_LOCAL_ROOT).catch(() => null);
    if (!info?.isDirectory()) throw Errors.validation(`A origem STORAGE_LOCAL_ROOT (${env.STORAGE_LOCAL_ROOT}) não existe ou não é uma pasta.`);
  }
  try {
    const storage = await createObjectStorage(env);
    await storage.ping();
    return storage;
  } catch (error) {
    // O runner registra o erro com a causa (`cli_dependency_unavailable`) e mostra só a mensagem ao operador.
    throw Object.assign(Errors.unavailable(`Não foi possível acessar o armazenamento de ${side} (${driver}). ${CHECK_HINT[driver]}`), { cause: error });
  }
}

function describeEntry(entry: MigrationEntry): string | null {
  // JSON.stringify: uma chave inválida vinda de um bucket pode ter espaço ou caractere de controle.
  const key = JSON.stringify(entry.key);
  switch (entry.outcome) {
    case 'identical':
      return null;
    case 'copied':
      return `copiado      ${key}`;
    case 'would_copy':
      return `copiaria     ${key}`;
    case 'failed':
      return `ERRO         ${key}: ${entry.detail ?? ''}`;
    default:
      return `DIVERGÊNCIA  ${key}: ${entry.detail ?? entry.outcome}`;
  }
}

await runCommand(
  'storage:migrate',
  async ({ log, out }) => {
    const values = parseCliArgs({ from: { type: 'string' }, to: { type: 'string' }, 'dry-run': { type: 'boolean' } }, USAGE);
    const { from, to } = values;
    if (!isDriver(from) || !isDriver(to)) throw Errors.validation(USAGE);
    if (from === to) throw Errors.validation('--from e --to precisam ser drivers diferentes.');
    const dryRun = values['dry-run'] === true;

    const source = await openStorage(from, 'origem');
    const target = await openStorage(to, 'destino');

    out(`${dryRun ? 'Simulação (--dry-run, nada é gravado)' : 'Cópia'}: ${from} → ${to}`);
    const startedAt = Date.now();
    const report = await migrateObjects({
      source,
      target,
      dryRun,
      onEntry: (entry) => {
        const line = describeEntry(entry);
        if (line) out(line);
      },
    });
    log.info({ from, to, dryRun, total: report.total, ...report.counts, durationMs: Date.now() - startedAt }, 'storage_migration_finished');

    const { counts } = report;
    out('');
    out(`Chaves na origem:        ${report.total}`);
    out(dryRun ? `Seriam copiadas:         ${counts.would_copy}` : `Copiadas e conferidas:   ${counts.copied}`);
    out(`Já idênticas no destino: ${counts.identical}`);
    out(`Divergências:            ${report.divergences.length}`);
    if (!report.ok) {
      out('');
      out('Há divergências (listadas acima). Nada foi sobrescrito nem apagado. Corrija e rode de novo.');
      process.exitCode = 1;
    }
  },
  { connectionHint: 'não foi possível conectar ao armazenamento S3. Confira S3_ENDPOINT e se o serviço está no ar.' },
);
