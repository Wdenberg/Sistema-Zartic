import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, count, eq } from 'drizzle-orm';
import { afterAll, afterEach, beforeEach, describe, expect, it } from 'vitest';
import { parseD1Export, type D1Export } from '../../src/cli/d1/d1-export.js';
import { importD1, type ImportD1Options, type ImportD1Result } from '../../src/cli/d1/d1-import.js';
import { LEGACY_COLUMNS } from '../../src/cli/d1/d1-legacy.js';
import { formatReport, INVITATIONS_FILE, RENAMED_SELECTIONS_FILE, writeOutputFiles } from '../../src/cli/d1/d1-report.js';
import { unseal } from '../../src/infra/crypto/vault.js';
import {
  auditLog,
  connectionSecrets,
  customers,
  legacyIdMap,
  operations,
  organizations,
  processFiles,
  processRuns,
  recordReviews,
  recruitmentItems,
  userInvitations,
  users,
} from '../../src/infra/db/schema/index.js';
import type { RunPayload } from '../../src/modules/processes/processes.schemas.js';
import { importedCandidateId } from '../../src/modules/recruitment/recruitment.rules.js';
import { AppError } from '../../src/shared/errors.js';
import {
  ACTIVE_IN_PATTERN,
  ACTIVE_OUT_OF_PATTERN,
  AUDIT_ID,
  buildFixture,
  CLOSED_OUT_OF_PATTERN,
  FILE_ID,
  LEGACY_OWNER,
  RENAMED_ID,
  RUN_ID,
  RUN_UUID,
  SECRET,
  SELECTION_CREATED_AT,
  toSqlDump,
} from '../fixtures/d1-export.js';
import { createTestContext, json, seedServiceAccount, type TestContext } from './helpers.js';

const TZ = 'America/Fortaleza';
const NOW = new Date('2026-12-01T12:00:00.000Z');

describe('import:d1 (B10, integração)', () => {
  let ctx: TestContext;
  let exported: D1Export;
  const dirs: string[] = [];

  const options = (overrides: Partial<ImportD1Options> = {}): ImportD1Options => ({
    export: exported,
    orgName: 'Zartic Fictícia',
    activeSelections: new Set([ACTIVE_OUT_OF_PATTERN, ACTIVE_IN_PATTERN]),
    dryRun: false,
    vaultKey: ctx.env.INTEGRATION_VAULT_KEY,
    timeZone: TZ,
    publicAppUrl: ctx.env.PUBLIC_APP_URL,
    inviteTtlSeconds: ctx.env.INVITE_TTL_SECONDS,
    clock: () => NOW,
    ...overrides,
  });
  const run = (overrides: Partial<ImportD1Options> = {}) => importD1(ctx.db.db, options(overrides));
  const tableReport = (r: ImportD1Result, table: string) => r.tables.find((t) => t.table === table);
  const tmp = async () => {
    const dir = await mkdtemp(join(tmpdir(), 'zartic-d1-'));
    dirs.push(dir);
    return dir;
  };

  beforeEach(async () => {
    ctx = await createTestContext();
    exported = parseD1Export(toSqlDump(await buildFixture(ctx.env.INTEGRATION_VAULT_KEY)), LEGACY_COLUMNS);
  });
  afterEach(async () => {
    await ctx.close();
  });
  afterAll(async () => {
    for (const dir of dirs) await rm(dir, { recursive: true, force: true });
  });

  async function countRows(table: typeof users | typeof customers | typeof operations | typeof recruitmentItems | typeof organizations) {
    const [row] = await ctx.db.db.select({ n: count() }).from(table);
    return row?.n ?? 0;
  }

  it('--dry-run sem a lista de seleções ativas: lista as seleções fora do padrão e não grava nada', async () => {
    const result = await run({ dryRun: true, activeSelections: null });
    expect(result.committed).toBe(false);
    expect(result.selections.undecided.sort()).toEqual([ACTIVE_OUT_OF_PATTERN, CLOSED_OUT_OF_PATTERN].sort());
    expect(result.divergent).toBe(true);
    expect(formatReport(result).join('\n')).toContain('--active-selections');
    expect(await countRows(organizations)).toBe(0);
    expect(await countRows(users)).toBe(0);
  });

  it('modo real sem a lista: para com erro pedindo --active-selections, sem gravar', async () => {
    const error = await run({ activeSelections: null }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(AppError);
    expect((error as AppError).message).toContain('--active-selections');
    expect(await countRows(organizations)).toBe(0);
  });

  it('migra tudo, recriptografa a credencial, lista os rejeitados e é idempotente ao rodar de novo', async () => {
    const outDir = await tmp();
    let written: string[] = [];
    const first = await run({ beforeCommit: async (r) => void (written = await writeOutputFiles(outDir, r)) });
    expect(first.committed).toBe(true);
    expect(first.rollbackReason).toBeNull();

    // Organização: owner_id antigo não é UUID → id novo, registrado no legacy_id_map.
    const orgId = first.organizationId;
    expect(orgId).not.toBe(LEGACY_OWNER);
    expect(first.organizationCreated).toBe(true);
    const [orgMap] = await ctx.db.db.select().from(legacyIdMap).where(and(eq(legacyIdMap.entity, 'organization'), eq(legacyIdMap.legacyId, LEGACY_OWNER)));
    expect(orgMap?.newId).toBe(orgId);

    // Credencial: abre com o id novo e não abre mais com o antigo; nunca aparece no relatório.
    const [secret] = await ctx.db.db.select().from(connectionSecrets).where(eq(connectionSecrets.organizationId, orgId));
    expect(await unseal(ctx.env.INTEGRATION_VAULT_KEY, orgId, 'auvo', secret?.sealed as string)).toEqual(SECRET);
    await expect(unseal(ctx.env.INTEGRATION_VAULT_KEY, LEGACY_OWNER, 'auvo', secret?.sealed as string)).rejects.toThrow();
    const report = formatReport(first).join('\n');
    expect(report).not.toContain(SECRET.apiKey);
    expect(report).not.toContain(SECRET.apiToken);
    expect(report).not.toContain(secret?.sealed as string);

    // Usuários: todos convidados com a mesma matriz; suspenso sem link; links só no convites.csv.
    const migratedUsers = await ctx.db.db.select().from(users).where(eq(users.organizationId, orgId));
    expect(migratedUsers.map((u) => [u.email, u.role, u.status]).sort()).toEqual([
      ['ativo@empresa.invalid', 'member', 'invited'],
      ['dona@empresa.invalid', 'owner', 'invited'],
      ['suspenso@empresa.invalid', 'member', 'invited'],
    ]);
    const owner = migratedUsers.find((u) => u.role === 'owner');
    const active = migratedUsers.find((u) => u.email === 'ativo@empresa.invalid');
    expect(active?.permissions).toMatchObject({ customers: 'edit', peopleProcesses: 'view', recruitment: 'edit' });
    expect(first.invitations.map((i) => i.email).sort()).toEqual(['ativo@empresa.invalid', 'dona@empresa.invalid']);
    expect(first.usersWithoutLink.map((u) => u.email)).toEqual(['suspenso@empresa.invalid']);
    const [{ n: invitations } = { n: 0 }] = await ctx.db.db.select({ n: count() }).from(userInvitations);
    expect(invitations).toBe(2);
    expect(report).not.toContain('#token=');
    expect(report).not.toContain('ativo@empresa.invalid');

    // Rejeitados: cada registro inválido aparece com o motivo, e a execução sai com divergência.
    expect(first.rejections.map((r) => r.table).sort()).toEqual(['customers', 'integration_records', 'recruitment_items', 'system_access_audit', 'system_members']);
    expect(first.rejections.find((r) => r.table === 'system_members')?.reason).toBe('e-mail inválido');
    expect(first.divergent).toBe(true);
    expect(first.unmigratedTables).toEqual([{ table: 'import_history', rows: 1 }]);
    expect(first.otherOwners).toEqual([{ table: 'customers', rows: 1 }]);
    expect(first.ignoredTables).toEqual([{ table: 'd1_migrations', rows: 1 }]);

    // Contagem e checksum por tabela.
    for (const t of first.tables) {
      expect(t.divergent, t.table).toEqual([]);
      expect(t.sourceChecksum, t.table).toBe(t.destinationChecksum);
      expect(t.destination, t.table).toBe(t.converted);
      expect(t.origin, t.table).toBe(t.converted + t.rejected);
    }
    expect(tableReport(first, 'operations')).toMatchObject({ origin: 25, rejected: 1, inserted: 24 });

    // Atendimentos: datas sem fuso no AUVO_TIMEZONE; cliente não migrado fica nulo com o id de origem.
    const [task] = await ctx.db.db.select().from(operations).where(and(eq(operations.organizationId, orgId), eq(operations.sourceId, '5001')));
    expect(task?.scheduledAt?.toISOString()).toBe('2026-11-03T11:30:00.000Z');
    expect(task?.technicalDetail).toMatchObject({ collectedAt: '2026-11-03T21:00:00.000Z', times: [{ label: 'Check-in', value: '2026-11-03T11:31:00.000Z' }] });
    expect(task?.payload).toMatchObject({ openedAt: '2026-11-03T11:30:00.000Z', firstAt: null, customerSourceId: '100' });
    const [ticket] = await ctx.db.db.select().from(operations).where(and(eq(operations.organizationId, orgId), eq(operations.kind, 'ticket')));
    expect(ticket).toMatchObject({ customerId: null, owner: 'Atendente', payload: expect.objectContaining({ customerSourceId: '999', owner: 'Atendente' }) });
    expect(first.taskCheck).toEqual({ required: 22, sampled: 22, failures: [] });

    // Revisão ligada ao UUID do atendimento.
    const [review] = await ctx.db.db.select().from(recordReviews).where(eq(recordReviews.organizationId, orgId));
    expect(review?.operationId).toBe(task?.id);
    expect(review?.payload).not.toHaveProperty('updatedAt');

    // Processos: responsável "owner" → UUID do proprietário; membro → UUID do membro; desconhecido → sem responsável.
    const [processRun] = await ctx.db.db.select().from(processRuns).where(eq(processRuns.id, RUN_ID));
    const runPayload = processRun?.payload as RunPayload;
    expect(runPayload.steps.map((s) => s.assignee)).toEqual([owner?.id, active?.id, null]);
    expect(runPayload.history[1]).toMatchObject({ actorName: 'Dona Fictícia', stepId: 'docs', after: { assignee: owner?.id } });
    expect(processRun?.revision).toBe(3);
    const [file] = await ctx.db.db.select().from(processFiles).where(eq(processFiles.id, FILE_ID));
    expect(file).toMatchObject({ runId: RUN_ID, objectKey: `processes/${LEGACY_OWNER}/${RUN_ID}/${FILE_ID}`, uploadedBy: owner?.id });

    // Trilha de acesso antiga → audit_log, com a data e o autor originais.
    const [legacyAudit] = await ctx.db.db.select().from(auditLog).where(eq(auditLog.id, AUDIT_ID));
    expect(legacyAudit).toMatchObject({ action: 'user.invited', actorId: owner?.id, actorName: 'Dona Fictícia', entityId: active?.id, organizationId: orgId });
    expect(legacyAudit?.createdAt.toISOString()).toBe('2026-02-01T10:00:00.000Z');
    const [migrationAudit] = await ctx.db.db.select().from(auditLog).where(eq(auditLog.action, 'migration.d1_imported'));
    expect(JSON.stringify(migrationAudit)).not.toContain('token');

    // CSV: convites e seleções renomeadas, com permissão 600.
    expect(written.map((p) => p.slice(outDir.length + 1)).sort()).toEqual([INVITATIONS_FILE, RENAMED_SELECTIONS_FILE]);
    const invitesCsv = await readFile(join(outDir, INVITATIONS_FILE), 'utf8');
    expect(invitesCsv).toContain('"nome";"e-mail";"link"');
    expect(invitesCsv).toContain(`${ctx.env.PUBLIC_APP_URL}/convite#token=`);
    expect(invitesCsv).not.toContain('suspenso@empresa.invalid');
    if (process.platform !== 'win32') {
      for (const name of [INVITATIONS_FILE, RENAMED_SELECTIONS_FILE]) expect((await stat(join(outDir, name))).mode & 0o777).toBe(0o600);
    }

    // Segunda execução: mesmos ids, nada inserido, nenhum convite novo, nenhum arquivo novo.
    const counts = { users: await countRows(users), customers: await countRows(customers), operations: await countRows(operations), items: await countRows(recruitmentItems) };
    let writtenAgain: string[] = ['não chamado'];
    const second = await run({ beforeCommit: async (r) => void (writtenAgain = await writeOutputFiles(outDir, r)) });
    expect(second.organizationId).toBe(orgId);
    expect(second.organizationCreated).toBe(false);
    expect(second.invitations).toEqual([]);
    expect(writtenAgain).toEqual([]);
    for (const t of second.tables) {
      expect(t.inserted, t.table).toBe(0);
      expect(t.existing, t.table).toBe(t.converted);
      expect(t.divergent, t.table).toEqual([]);
      expect(t.sourceChecksum, t.table).toBe(first.tables.find((x) => x.table === t.table)?.sourceChecksum);
    }
    expect({ users: await countRows(users), customers: await countRows(customers), operations: await countRows(operations), items: await countRows(recruitmentItems) }).toEqual(counts);
    const [{ n: invitationsAfter } = { n: 0 }] = await ctx.db.db.select({ n: count() }).from(userInvitations);
    expect(invitationsAfter).toBe(2);
    expect(await countRows(organizations)).toBe(1);
  });

  it('registro já migrado que mudou no destino aparece como divergente', async () => {
    const first = await run();
    await ctx.db.db.update(customers).set({ name: 'Nome alterado depois' }).where(and(eq(customers.organizationId, first.organizationId), eq(customers.sourceId, '100')));
    const second = await run();
    expect(tableReport(second, 'customers')?.divergent).toEqual([{ key: 'auvo:100', problem: 'diferente' }]);
    expect(tableReport(second, 'customers')?.sourceChecksum).not.toBe(tableReport(second, 'customers')?.destinationChecksum);
    expect(second.divergent).toBe(true);
  });

  it('D1 sem registros inválidos: relatório sem divergências', async () => {
    exported = parseD1Export(toSqlDump(await buildFixture(ctx.env.INTEGRATION_VAULT_KEY, { invalid: false })), LEGACY_COLUMNS);
    const result = await run();
    expect(result.rejections).toEqual([]);
    expect(result.divergent).toBe(false);
    expect(formatReport(result).at(-1)).toBe('Resultado: sem divergências.');
  });

  it('--dry-run com a lista: mostra o resultado completo e desfaz', async () => {
    const result = await run({ dryRun: true });
    expect(result.committed).toBe(false);
    expect(tableReport(result, 'operations')?.inserted).toBe(24);
    expect(result.renamedSelections).toEqual([{ oldId: ACTIVE_OUT_OF_PATTERN, newId: RENAMED_ID, title: 'Técnico de manutenção', isNew: true }]);
    expect(await countRows(organizations)).toBe(0);
    expect(await countRows(operations)).toBe(0);
  });

  describe('recrutamento: ids das seleções (D6)', () => {
    let result: ImportD1Result;
    let orgId: string;
    const item = async (kind: string, id: string) =>
      (await ctx.db.db.select().from(recruitmentItems).where(and(eq(recruitmentItems.organizationId, orgId), eq(recruitmentItems.kind, kind), eq(recruitmentItems.id, id))))[0];

    beforeEach(async () => {
      result = await run();
      orgId = result.organizationId;
    });

    it('seleção encerrada fora do padrão mantém o id antigo, e o candidato o UUID calculado com ele', async () => {
      expect(await item('selection', CLOSED_OUT_OF_PATTERN)).toBeDefined();
      expect(result.selections.keptOutOfPattern).toEqual([CLOSED_OUT_OF_PATTERN]);
      const c = await item('candidate', importedCandidateId(orgId, CLOSED_OUT_OF_PATTERN, 'c3'));
      expect(c?.payload).toMatchObject({ selection: CLOSED_OUT_OF_PATTERN, externalId: 'c3', origin: 'import' });
    });

    it('seleção ativa fora do padrão ganha id novo, no legacy_id_map, no CSV e nos candidatos', async () => {
      expect(await item('selection', ACTIVE_OUT_OF_PATTERN)).toBeUndefined();
      const renamed = await item('selection', RENAMED_ID);
      expect(renamed?.payload).toEqual({ title: 'Técnico de manutenção', since: '2026-10-01', periodLabel: 'Outubro', messageCount: 10, notes: '' });
      expect(renamed?.createdAt.toISOString()).toBe(SELECTION_CREATED_AT);
      const [map] = await ctx.db.db
        .select()
        .from(legacyIdMap)
        .where(and(eq(legacyIdMap.organizationId, orgId), eq(legacyIdMap.entity, 'recruitment_selection')));
      expect(map).toMatchObject({ legacyId: ACTIVE_OUT_OF_PATTERN, newId: RENAMED_ID });
      expect(formatReport(result).join('\n')).toContain(`${ACTIVE_OUT_OF_PATTERN} → ${RENAMED_ID}`);

      const outDir = await tmp();
      await writeOutputFiles(outDir, result);
      const csv = await readFile(join(outDir, RENAMED_SELECTIONS_FILE), 'utf8');
      expect(csv).toContain(`"${ACTIVE_OUT_OF_PATTERN}";"${RENAMED_ID}";"Técnico de manutenção"`);

      const c = await item('candidate', importedCandidateId(orgId, RENAMED_ID, 'c1@lista'));
      expect(c?.payload).toMatchObject({ selection: RENAMED_ID, externalId: 'c1@lista' });
      expect((await item('run', RUN_UUID))?.payload).toMatchObject({ selection: RENAMED_ID });
      // O e-mail do id externo não aparece no relatório.
      expect(formatReport(result).join('\n')).not.toContain('c1@lista');
    });

    it('seleção ativa já no padrão não muda', async () => {
      expect(await item('selection', ACTIVE_IN_PATTERN)).toBeDefined();
      expect(result.renamedSelections.map((s) => s.oldId)).not.toContain(ACTIVE_IN_PATTERN);
      expect(await item('candidate', importedCandidateId(orgId, ACTIVE_IN_PATTERN, 'c2'))).toBeDefined();
    });

    it('reimportação do robô com o id novo não duplica candidatos', async () => {
      const robot = await seedServiceAccount(ctx, orgId, ['recruitment:import'], 'Robô de recrutamento');
      const before = await ctx.db.db.select({ n: count() }).from(recruitmentItems).where(and(eq(recruitmentItems.organizationId, orgId), eq(recruitmentItems.kind, 'candidate')));
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/recruitment/import',
        headers: { authorization: `Bearer ${robot.key}` },
        payload: {
          selection: { id: RENAMED_ID, title: 'Técnico de manutenção', since: '2026-10-01', periodLabel: 'Outubro', messageCount: 10 },
          candidates: [
            {
              id: 'c1@lista',
              name: 'Candidato fictício c1@lista',
              email: 'c1@exemplo.invalid',
              location: 'Bairro Fictício',
              summary: 'Resumo fictício.',
              stability: 1,
              operations: 2,
              education: null,
              sources: [{ url: 'https://mail.google.com/mail/u/0/#inbox/c1', subject: 'Currículo', received: '2026-10-03', files: ['cv.pdf'] }],
            },
          ],
        },
      });
      expect(res.statusCode, res.body).toBe(200);
      expect(json(res)).toMatchObject({ selection: RENAMED_ID, selectionCreated: false, added: 0, existing: 1 });
      const after = await ctx.db.db.select({ n: count() }).from(recruitmentItems).where(and(eq(recruitmentItems.organizationId, orgId), eq(recruitmentItems.kind, 'candidate')));
      expect(after).toEqual(before);
    });

    it('nova execução reaproveita a renomeação gravada, mesmo sem a lista', async () => {
      const again = await run({ activeSelections: null });
      expect(again.selections.undecided).toEqual([]);
      expect(again.renamedSelections).toEqual([{ oldId: ACTIVE_OUT_OF_PATTERN, newId: RENAMED_ID, title: 'Técnico de manutenção', isNew: false }]);
      expect(tableReport(again, 'recruitment_items')?.inserted).toBe(0);
    });
  });
});
