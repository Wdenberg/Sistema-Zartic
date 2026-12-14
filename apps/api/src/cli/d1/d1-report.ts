/**
 * Relatório de validação da migração do D1 (B10) e os CSV que o CLI grava. O relatório vai para o operador
 * (stdout), nunca para o log: não leva link de convite nem segredo, e e-mails saem mascarados.
 */
import { chmod, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { maskEmail } from '../../infra/mail/mailer.js';
import { toCsv } from '../../modules/reports/report.csv.js';
import { Errors } from '../../shared/errors.js';
import type { ImportD1Result } from './d1-import.js';

const pad = (value: string | number, width: number) => String(value).padStart(width);

export function formatReport(r: ImportD1Result): string[] {
  const lines: string[] = [];
  const add = (...l: string[]) => lines.push(...l);

  add(r.dryRun ? '=== Migração D1 → PostgreSQL (SIMULAÇÃO: nada é gravado) ===' : '=== Migração D1 → PostgreSQL ===');
  add(`Organização: ${r.organizationId}${r.organizationCreated ? ' (criada agora)' : ' (já existia)'}${r.organizationId === r.legacyOwnerId ? ', mesmo id do owner_id antigo' : ', id novo (owner_id antigo não é UUID)'}`);
  add('');

  add('Contagem por tabela (origem × destino)');
  add(`${'tabela'.padEnd(20)} ${pad('origem', 7)} ${pad('rejeit.', 7)} ${pad('convert.', 8)} ${pad('inseridos', 9)} ${pad('já havia', 8)} ${pad('destino', 7)} ${pad('diverg.', 7)}`);
  for (const t of r.tables) {
    add(
      `${t.table.padEnd(20)} ${pad(t.origin, 7)} ${pad(t.rejected, 7)} ${pad(t.converted, 8)} ${pad(t.inserted, 9)} ${pad(t.existing, 8)} ${pad(t.destination, 7)} ${pad(t.divergent.length, 7)}`,
    );
  }
  add('');
  add('Checksum por tabela (SHA-256 dos registros convertidos × os mesmos registros relidos do destino)');
  for (const t of r.tables) {
    const ok = t.sourceChecksum === t.destinationChecksum ? 'ok' : 'DIFERENTE';
    add(`  ${t.table.padEnd(20)} ${ok.padEnd(9)} origem ${t.sourceChecksum}`);
    if (ok !== 'ok') add(`  ${''.padEnd(20)} ${''.padEnd(9)} destino ${t.destinationChecksum}`);
  }

  const divergent = r.tables.filter((t) => t.divergent.length);
  if (divergent.length) {
    add('', 'Registros divergentes (já estavam no destino e não batem com o D1, ou faltam)');
    for (const t of divergent) for (const d of t.divergent) add(`  ${t.table}: ${d.key} (${d.problem})`);
  }

  add('', `Registros rejeitados: ${r.rejections.length}`);
  for (const x of r.rejections) add(`  ${x.table}: ${x.key} — ${x.reason}`);

  add('', `Campos descartados ou ajustados: ${r.discards.length}`);
  const groups = new Map<string, string[]>();
  for (const d of r.discards) {
    const g = `${d.table} · ${d.field} — ${d.reason}`;
    groups.set(g, [...(groups.get(g) ?? []), d.key]);
  }
  for (const [g, keys] of [...groups].sort(([a], [b]) => a.localeCompare(b))) add(`  ${g} (${keys.length}): ${keys.join(', ')}`);

  add('', `Amostra de tarefas com cliente vinculado: ${r.taskCheck.sampled} de ${r.taskCheck.required} conferidas, ${r.taskCheck.failures.length} falha(s)`);
  if (r.taskCheck.sampled < r.taskCheck.required) add(`  O D1 tem só ${r.taskCheck.sampled} tarefa(s) com cliente migrado; todas foram conferidas.`);
  for (const f of r.taskCheck.failures) add(`  ${f}`);

  if (r.renamedSelections.length) {
    add('', 'Seleções ativas renomeadas (id fora do padrão; candidatos recalculados com o id novo)');
    for (const s of r.renamedSelections) add(`  ${s.oldId} → ${s.newId}${s.title ? ` (${s.title})` : ''}${s.isNew ? '' : ' [execução anterior]'}`);
  }
  if (r.selections.keptOutOfPattern.length) {
    add('', 'Seleções encerradas com id fora do padrão (mantidas, só leitura): ' + r.selections.keptOutOfPattern.join(', '));
  }
  if (r.selections.undecided.length) {
    add('', 'Seleções com id fora do padrão sem decisão (informe --active-selections <arquivo>):');
    for (const id of r.selections.undecided) add(`  ${id}`);
  }
  if (r.selections.unknownActive.length) {
    add('', 'Ids da lista de seleções ativas que não estão no D1 (ignorados): ' + r.selections.unknownActive.join(', '));
  }

  add('', `Usuários criados como convidados com link: ${r.invitations.length}`);
  if (r.usersWithoutLink.length) {
    add(`Usuários suspensos no D1, criados como convidados SEM link (reenviar ou cancelar o convite pela Administração):`);
    for (const u of r.usersWithoutLink) add(`  ${u.name} <${maskEmail(u.email)}>`);
  }

  const notes = [
    ...r.unmigratedTables.map((t) => `  ${t.table}: ${t.rows} linha(s) não migrada(s) (sem destino no sistema novo)`),
    ...r.otherOwners.map((t) => `  ${t.table}: ${t.rows} linha(s) de outro(s) proprietário(s), ignorada(s)`),
    ...r.ignoredTables.map((t) => `  ${t.table}: ${t.rows} linha(s) de tabela fora da versão Sites, ignorada(s)`),
  ];
  if (notes.length) add('', 'Não migrado', ...notes);

  add('');
  if (r.rollbackReason) add(`FALHA: ${r.rollbackReason}`);
  else if (r.dryRun) add('Simulação concluída: a transação foi desfeita e nenhum link de convite vale.');
  else if (r.committed) add('Migração gravada.');
  add(r.divergent ? 'Resultado: COM DIVERGÊNCIAS (código de saída 1).' : 'Resultado: sem divergências.');
  return lines;
}

/** `convites.csv`: nome, e-mail e link de uso único de cada usuário criado agora. Sensível. */
export const invitationsCsv = (r: ImportD1Result) => `${toCsv([['nome', 'e-mail', 'link'], ...r.invitations.map((i) => [i.name, i.email, i.url])])}\r\n`;

/** `selecoes-renomeadas.csv`: id antigo, id novo e título das seleções ativas renomeadas (D6). */
export const renamedSelectionsCsv = (r: ImportD1Result) =>
  `${toCsv([['id antigo', 'id novo', 'título'], ...r.renamedSelections.map((s) => [s.oldId, s.newId, s.title])])}\r\n`;

export const INVITATIONS_FILE = 'convites.csv';
export const RENAMED_SELECTIONS_FILE = 'selecoes-renomeadas.csv';

/**
 * Grava os CSV da execução em `outDir` (criada com 700), cada um com permissão 600 e sem sobrescrever arquivo
 * existente (uma execução anterior pode ter deixado links que ainda valem). Só grava o que tem linha nova:
 * convites de usuários criados agora e renomeações calculadas agora. Devolve os caminhos gravados.
 */
export async function writeOutputFiles(outDir: string, r: ImportD1Result): Promise<string[]> {
  const files: [string, string][] = [];
  if (r.invitations.length) files.push([INVITATIONS_FILE, invitationsCsv(r)]);
  if (r.renamedSelections.some((s) => s.isNew)) files.push([RENAMED_SELECTIONS_FILE, renamedSelectionsCsv(r)]);
  if (!files.length) return [];
  await mkdir(outDir, { recursive: true, mode: 0o700 });
  const written: string[] = [];
  try {
    for (const [name, content] of files) {
      const path = join(outDir, name);
      await writeFile(path, content, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
      written.push(path);
      await chmod(path, 0o600); // a umask pode ter tirado bits; garante 600 mesmo assim
    }
  } catch (error) {
    await removeFiles(written);
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw Errors.validation(`Já existe ${files.map(([n]) => n).join(' ou ')} na pasta de saída. Use outra pasta em --out-dir (o arquivo antigo pode ter links que ainda valem).`);
    }
    throw error;
  }
  return written;
}

export async function removeFiles(paths: string[]): Promise<void> {
  for (const path of paths) await rm(path, { force: true });
}
