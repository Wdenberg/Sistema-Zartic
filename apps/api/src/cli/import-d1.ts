/**
 * Importa o export do D1 (versão Sites) para o PostgreSQL — SPEC §11, B10. Idempotente (`legacy_id_map`).
 * Roda numa transação só; com `--dry-run` faz tudo, imprime o relatório e desfaz.
 *
 *   npx wrangler d1 export <banco> --remote --output d1.sql
 *   pnpm --filter @zartic360/api import:d1 -- --file d1.sql --org-name "Zartic" --dry-run
 *   pnpm --filter @zartic360/api import:d1 -- --file d1.sql --org-name "Zartic" --out-dir ./saida-d1 \
 *     --active-selections ativas.txt
 *
 * Gera em `--out-dir` (permissão 600): `convites.csv` (nome, e-mail, link de uso único) e, se houver,
 * `selecoes-renomeadas.csv`. Código de saída ≠ 0 em qualquer divergência do relatório.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Errors } from '../shared/errors.js';
import { D1ExportError, parseD1Export } from './d1/d1-export.js';
import { importD1, type ImportD1Result } from './d1/d1-import.js';
import { LEGACY_COLUMNS } from './d1/d1-legacy.js';
import { formatReport, INVITATIONS_FILE, removeFiles, writeOutputFiles } from './d1/d1-report.js';
import { parseActiveSelections } from './d1/d1-selections.js';
import { parseCliArgs, runCli } from './_shared.js';

const USAGE =
  'Uso: import:d1 -- --file <export.sql|.json> --org-name "<nome>" [--out-dir <pasta>] [--active-selections <arquivo>] [--owner-id <id>] [--owner-name "<nome>"] [--owner-email <e-mail>] [--dry-run]';

await runCli('import:d1', async ({ env, db, out }) => {
  const values = parseCliArgs(
    {
      file: { type: 'string' },
      'org-name': { type: 'string' },
      'out-dir': { type: 'string' },
      'active-selections': { type: 'string' },
      'owner-id': { type: 'string' },
      'owner-name': { type: 'string' },
      'owner-email': { type: 'string' },
      'dry-run': { type: 'boolean', default: false },
    },
    USAGE,
  );
  const dryRun = values['dry-run'] === true;
  if (!values.file || !values['org-name']) throw Errors.validation(USAGE);
  if (!dryRun && !values['out-dir']) throw Errors.validation(`Informe --out-dir <pasta> para os convites (fora do --dry-run). ${USAGE}`);
  const outDir = values['out-dir'] ? resolve(values['out-dir']) : null;

  const exportText = await readInput(values.file, 'export do D1');
  let parsed;
  try {
    parsed = parseD1Export(exportText, LEGACY_COLUMNS);
  } catch (error) {
    if (error instanceof D1ExportError) throw Errors.validation(error.message);
    throw error;
  }
  const activeSelections = values['active-selections'] ? parseActiveSelections(await readInput(values['active-selections'], 'lista de seleções ativas')) : null;

  let written: string[] = [];
  let result: ImportD1Result;
  try {
    result = await importD1(db.db, {
      export: parsed,
      orgName: values['org-name'],
      ownerId: values['owner-id'],
      ownerName: values['owner-name'],
      ownerEmail: values['owner-email'],
      activeSelections,
      dryRun,
      vaultKey: env.INTEGRATION_VAULT_KEY,
      timeZone: env.AUVO_TIMEZONE,
      publicAppUrl: env.PUBLIC_APP_URL,
      inviteTtlSeconds: env.INVITE_TTL_SECONDS,
      beforeCommit: async (r) => {
        if (outDir) written = await writeOutputFiles(outDir, r);
      },
    });
  } catch (error) {
    // O commit falhou depois de gravar os arquivos: os links não valem, então os arquivos saem.
    await removeFiles(written);
    throw error;
  }

  out(`Export lido: formato ${parsed.format.toUpperCase()}, fuso das datas sem fuso: ${env.AUVO_TIMEZONE}`);
  for (const line of formatReport(result)) out(line);
  if (written.length) {
    out('');
    out('Arquivos gravados (permissão 600):');
    for (const path of written) out(`  ${path}`);
    if (written.some((p) => p.endsWith(INVITATIONS_FILE))) {
      out('');
      out(`ATENÇÃO: ${INVITATIONS_FILE} contém links de acesso de uso único: quem tiver o link entra na conta.`);
      out('Envie cada link só à própria pessoa, por canal seguro, e apague o arquivo depois.');
      out('Link vencido ou perdido: pnpm --filter @zartic360/api user:reinvite -- --email <e-mail>.');
    }
  }
  if (result.divergent || result.rollbackReason) process.exitCode = 1;
});

async function readInput(path: string, what: string): Promise<string> {
  try {
    return await readFile(resolve(path), 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'EISDIR' || code === 'EACCES') throw Errors.validation(`Não foi possível ler o arquivo de ${what}: ${path}.`);
    throw error;
  }
}
