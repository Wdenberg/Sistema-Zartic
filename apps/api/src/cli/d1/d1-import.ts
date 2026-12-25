/**
 * Migração dos dados da versão Sites (D1 → PostgreSQL, SPEC §11, B10). Roda numa única transação:
 * converte cada tabela, grava, relê o que gravou e confere (contagem, checksum e a amostra de 22 tarefas).
 *
 * - **Idempotente:** os ids novos ficam em `legacy_id_map`; rodar de novo reaproveita os ids e não duplica nada
 *   (`ON CONFLICT DO NOTHING`). O que já estava no destino é comparado com a origem e, se diferir, entra no relatório.
 * - **`dryRun`:** faz tudo e desfaz no fim (rollback). Nenhum link de convite vale.
 * - **Segurança:** a conferência de um registro gravado nesta execução que não bate desfaz tudo (defeito de conversão).
 *   Rejeições e divergências de registros que já existiam não desfazem: entram no relatório e no código de saída.
 * - **Segredos:** o cofre é aberto e fechado só em memória. Links de convite só voltam para quem chamou
 *   (o CLI grava o `convites.csv`); nunca vão para log ou auditoria.
 */
import { createHash, randomUUID } from 'node:crypto';
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import type { Database, Tx } from '../../infra/db/client.js';
import {
  articles,
  categories,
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
  reportNotes,
  syncState,
  userInvitations,
  users,
  type LegacyEntity,
} from '../../infra/db/schema/index.js';
import { unseal } from '../../infra/crypto/vault.js';
import { fullPermissions } from '../../modules/access/permissions.js';
import { initialArticles } from '../../modules/articles/articles.content.js';
import { initialCategories } from '../../modules/catalog/catalog.content.js';
import { auditService, type AuditActor } from '../../modules/audit/audit.service.js';
import { invitationUrl, newInvitation } from '../../modules/users/users.invitations.js';
import { Errors } from '../../shared/errors.js';
import {
  convertAccessAudit,
  convertCustomers,
  convertMembers,
  convertNotes,
  convertOperations,
  convertOwner,
  convertProcessFiles,
  convertProcessRuns,
  convertRecruitment,
  convertReviews,
  convertSecrets,
  convertSyncStates,
  FatalConversionError,
  isUuid,
  legacyCandidateSelection,
  secretDigest,
  type ConvertedUser,
} from './d1-convert.js';
import type { D1Export, D1Row } from './d1-export.js';
import { ConversionLog, isLegacyTable, isRecord, LEGACY_COLUMNS, text, UNMIGRATED_TABLES, type Discard, type LegacyTable, type Rejection } from './d1-legacy.js';
import { planSelectionIds, type SelectionIdPlan } from './d1-selections.js';

/** Tamanho da amostra de tarefas com cliente vinculado (SPEC §11, "mesma checagem da versão atual"). */
export const TASK_SAMPLE_SIZE = 22;
const CHUNK = 500;
const ACTOR: AuditActor = { kind: 'system', name: 'cli:import:d1' };

export interface ImportD1Options {
  export: D1Export;
  /** Nome da organização criada (a versão Sites não tinha). */
  orgName: string;
  /** `owner_id` a migrar; obrigatório se o D1 tiver mais de um `system_workspaces`. */
  ownerId?: string;
  ownerName?: string;
  ownerEmail?: string;
  /** Ids antigos das seleções ativas no corte (D6), ou `null` sem a lista. */
  activeSelections: ReadonlySet<string> | null;
  dryRun: boolean;
  vaultKey: string;
  /** `AUVO_TIMEZONE`: fuso das datas do Auvo gravadas sem fuso. */
  timeZone: string;
  publicAppUrl: string;
  inviteTtlSeconds: number;
  clock?: () => Date;
  /**
   * Chamado dentro da transação, no modo real e com a conferência ok, antes do commit: é onde o CLI grava os CSV.
   * Se lançar, nada é gravado no banco.
   */
  beforeCommit?: (result: ImportD1Result) => Promise<void>;
}

export interface InvitationLink {
  name: string;
  email: string;
  role: 'owner' | 'member';
  url: string;
}

export interface RenamedSelection {
  oldId: string;
  newId: string;
  title: string;
  /** `true` se a renomeação foi calculada nesta execução. */
  isNew: boolean;
}

export interface TableReport {
  /** Tabela no PostgreSQL. */
  table: string;
  /** Tabela(s) de origem no D1. */
  source: string;
  origin: number;
  rejected: number;
  converted: number;
  inserted: number;
  /** Já estavam no destino (execução anterior). */
  existing: number;
  /** Registros convertidos encontrados no destino. */
  destination: number;
  /** Chaves (legíveis) que faltam no destino ou diferem da origem. */
  divergent: { key: string; problem: 'ausente' | 'diferente' }[];
  sourceChecksum: string;
  destinationChecksum: string;
}

export interface TaskCheck {
  required: number;
  sampled: number;
  failures: string[];
}

export interface ImportD1Result {
  dryRun: boolean;
  committed: boolean;
  legacyOwnerId: string;
  organizationId: string;
  organizationCreated: boolean;
  tables: TableReport[];
  /** Linhas de outros proprietários do D1, que esta execução não migra. */
  otherOwners: { table: string; rows: number }[];
  /** Tabelas do export que não são da versão Sites (ex.: `d1_migrations`). */
  ignoredTables: { table: string; rows: number }[];
  /** Tabelas da versão Sites sem destino (ex.: `import_history`). */
  unmigratedTables: { table: string; rows: number }[];
  rejections: Rejection[];
  discards: Discard[];
  /** Links de uso único dos usuários criados agora (sensível: só para o `convites.csv`). */
  invitations: InvitationLink[];
  /** Criados sem link: suspensos no D1. */
  usersWithoutLink: { name: string; email: string }[];
  selections: Pick<SelectionIdPlan, 'undecided' | 'keptOutOfPattern' | 'unknownActive'>;
  renamedSelections: RenamedSelection[];
  taskCheck: TaskCheck;
  /** Há divergência: o CLI sai com código ≠ 0. */
  divergent: boolean;
  /** Preenchido quando a conferência desfez a transação. */
  rollbackReason: string | null;
}

class Rollback extends Error {}

/** JSON com as chaves em ordem: o mesmo registro gera o mesmo texto, venha da conversão ou do banco. */
export function canonical(value: unknown): string {
  const norm = (v: unknown): unknown => {
    if (v instanceof Date) return v.toISOString();
    if (Array.isArray(v)) return v.map(norm);
    if (isRecord(v)) return Object.fromEntries(Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => [k, norm(v[k])]));
    return v;
  };
  return JSON.stringify(norm(value));
}

const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const pick = (row: object, fields: readonly string[]) => Object.fromEntries(fields.map((f) => [f, (row as Record<string, unknown>)[f] ?? null]));

function chunks<T>(items: T[], size = CHUNK): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/** Linha planejada de uma tabela de destino, para a conferência. */
interface Planned {
  key: string;
  legacyKey: string;
  canon: string;
}

export async function importD1(db: Database, opts: ImportD1Options): Promise<ImportD1Result> {
  const clock = opts.clock ?? (() => new Date());
  const tz = opts.timeZone;
  const log = new ConversionLog();
  const all = (table: LegacyTable): D1Row[] => opts.export.tables.get(table) ?? [];

  // ── proprietário e organização (validados antes de abrir a transação) ──
  const orgName = opts.orgName.trim();
  if (!orgName || orgName.length > 160) throw Errors.validation('Informe o nome da organização com --org-name (1 a 160 caracteres).');
  const workspaces = all('system_workspaces');
  const found = opts.ownerId ? workspaces.find((w) => text(w, 'owner_id') === opts.ownerId) : workspaces.length === 1 ? workspaces[0] : undefined;
  if (!found) {
    if (opts.ownerId) throw Errors.validation('O --owner-id informado não está em system_workspaces do export.');
    if (!workspaces.length) throw Errors.validation('O export não tem system_workspaces: não há proprietário para criar a organização.');
    throw Errors.validation(`O export tem ${workspaces.length} proprietários em system_workspaces. Escolha um com --owner-id <id>.`);
  }
  const workspace: D1Row = found;
  let owner: ConvertedUser;
  try {
    owner = convertOwner(workspace, { name: opts.ownerName, email: opts.ownerEmail }, fullPermissions, tz);
  } catch (error) {
    if (error instanceof FatalConversionError) throw Errors.validation(error.message);
    throw error;
  }
  const legacyOwnerId = owner.legacyId;
  const own = (table: LegacyTable) => all(table).filter((r) => text(r, 'owner_id') === legacyOwnerId);

  const otherOwners = (Object.keys(LEGACY_COLUMNS) as LegacyTable[])
    .map((table) => ({ table, rows: all(table).length - own(table).length }))
    .filter((t) => t.rows > 0);
  const ignoredTables = [...opts.export.tables].filter(([name]) => !isLegacyTable(name)).map(([table, rows]) => ({ table, rows: rows.length }));
  const unmigratedTables = UNMIGRATED_TABLES.map((table) => ({ table, rows: own(table).length })).filter((t) => t.rows > 0);

  const now = clock();
  let result: ImportD1Result | undefined;
  try {
    await db.transaction(async (tx) => {
      result = await run(tx);
      if (opts.dryRun || result.rollbackReason) throw new Rollback();
      await opts.beforeCommit?.(result);
    });
    if (result) result.committed = true;
  } catch (error) {
    if (!(error instanceof Rollback) || !result) throw error;
  }
  if (!result) throw new Error('import_without_result');
  return result;

  async function run(tx: Tx): Promise<ImportD1Result> {
    // ── organização ──
    const [mappedOrg] = await tx
      .select({ newId: legacyIdMap.newId })
      .from(legacyIdMap)
      .where(and(eq(legacyIdMap.entity, 'organization'), eq(legacyIdMap.legacyId, legacyOwnerId)))
      .limit(1);
    const organizationId = isUuid(legacyOwnerId) ? legacyOwnerId : (mappedOrg?.newId ?? randomUUID());
    const [existingOrg] = await tx.select({ id: organizations.id }).from(organizations).where(eq(organizations.id, organizationId)).limit(1);
    const organizationCreated = !existingOrg;
    if (organizationCreated) {
      await tx.insert(organizations).values({ id: organizationId, name: orgName, createdAt: owner.createdAt, updatedAt: owner.createdAt });
      // RN-83: organização nova começa com os artigos do content/articles.json.
      await tx.insert(articles).values(initialArticles(organizationId, owner.createdAt).map(({ at, ...row }) => ({ ...row, createdAt: at, updatedAt: at })));
      // RF-102: e com as categorias iniciais do catálogo.
      await tx.insert(categories).values(initialCategories(organizationId, owner.createdAt).map(({ at, ...row }) => ({ ...row, createdAt: at, updatedAt: at })));
    }

    const mapRows = await tx
      .select({ entity: legacyIdMap.entity, legacyId: legacyIdMap.legacyId, newId: legacyIdMap.newId })
      .from(legacyIdMap)
      .where(eq(legacyIdMap.organizationId, organizationId));
    const previous = new Map<LegacyEntity, Map<string, string>>();
    for (const r of mapRows) previous.set(r.entity, (previous.get(r.entity) ?? new Map<string, string>()).set(r.legacyId, r.newId));
    const prev = (entity: LegacyEntity, legacyId: string) => previous.get(entity)?.get(legacyId);
    const mapEntries: { entity: LegacyEntity; legacyId: string; newId: string }[] = [];
    if (!isUuid(legacyOwnerId)) mapEntries.push({ entity: 'organization', legacyId: legacyOwnerId, newId: organizationId });

    // ── D6: ids das seleções (antes de gravar qualquer coisa) ──
    const recruitmentRows = own('recruitment_items');
    const legacySelectionIds = recruitmentRows.flatMap((r) => {
      if (text(r, 'kind') === 'selection') return [text(r, 'id') ?? ''];
      if (text(r, 'kind') === 'candidate') return [legacyCandidateSelection(r) ?? ''];
      return [];
    }).filter(Boolean);
    const existingSelections = await tx
      .select({ id: recruitmentItems.id })
      .from(recruitmentItems)
      .where(and(eq(recruitmentItems.organizationId, organizationId), eq(recruitmentItems.kind, 'selection')));
    const selectionPlan = planSelectionIds({
      legacyIds: legacySelectionIds,
      active: opts.activeSelections,
      previous: previous.get('recruitment_selection') ?? new Map(),
      existingIds: existingSelections.map((s) => s.id),
    });
    if (selectionPlan.undecided.length && !opts.dryRun) {
      throw Errors.validation(
        `Há ${selectionPlan.undecided.length} seleção(ões) do recrutamento com id fora do padrão. Informe a lista das seleções ativas no corte com --active-selections <arquivo> (um id antigo por linha). Rode com --dry-run para ver quais são.`,
      );
    }

    const tables: TableReport[] = [];
    const insertedByTable = new Map<string, Set<string>>();
    const planned = new Map<string, Planned[]>();

    // ── usuários ──
    const members = convertMembers(own('system_members'), owner.email, tz, log);
    const candidates = [owner, ...members];
    const existingByEmail = new Map(
      (
        await tx
          .select({ id: users.id, email: users.email, organizationId: users.organizationId })
          .from(users)
          .where(inArray(users.email, candidates.map((u) => u.email)))
      ).map((u) => [u.email, u]),
    );
    const accepted: (ConvertedUser & { id: string })[] = [];
    for (const u of candidates) {
      const mapped = prev('user', u.legacyId);
      const byEmail = existingByEmail.get(u.email);
      let id = mapped;
      if (byEmail && byEmail.id !== mapped) {
        if (byEmail.organizationId === organizationId && !mapped) id = byEmail.id;
        else {
          if (u.role === 'owner') throw Errors.validation('O e-mail do proprietário já está cadastrado em outro usuário. Informe outro com --owner-email.');
          log.reject('system_members', u.legacyId, 'e-mail já cadastrado em outro usuário');
          continue;
        }
      }
      id ??= randomUUID();
      accepted.push({ ...u, id });
      mapEntries.push({ entity: 'user', legacyId: u.legacyId, newId: id });
    }
    const userIds = new Map(accepted.map((u) => [u.legacyId, u.id]));
    const ownerUserId = userIds.get(legacyOwnerId) as string;

    const insertedUsers = await insertReturning(
      accepted.map((u) => ({
        id: u.id,
        organizationId,
        name: u.name,
        email: u.email,
        role: u.role,
        status: 'invited' as const,
        permissions: u.permissions,
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
      })),
      (rows) => tx.insert(users).values(rows).onConflictDoNothing().returning({ id: users.id }),
      (r) => r.id,
    );
    const invitations: InvitationLink[] = [];
    const usersWithoutLink: { name: string; email: string }[] = [];
    for (const u of accepted.filter((x) => insertedUsers.has(x.id))) {
      let expiresAt: Date | null = null;
      if (u.invite) {
        const inv = newInvitation(now, opts.inviteTtlSeconds);
        expiresAt = inv.expiresAt;
        await tx.insert(userInvitations).values({ userId: u.id, tokenHash: inv.tokenHash, expiresAt: inv.expiresAt, createdAt: now });
        invitations.push({ name: u.name, email: u.email, role: u.role, url: invitationUrl(opts.publicAppUrl, inv.token) });
      } else {
        usersWithoutLink.push({ name: u.name, email: u.email });
      }
      await auditService.record(tx, ACTOR, {
        action: 'user.invited',
        entityType: 'user',
        entityId: u.id,
        organizationId,
        after: { name: u.name, email: u.email, role: u.role, status: 'invited', invitationExpiresAt: expiresAt, source: 'd1' },
      });
    }
    insertedByTable.set('users', insertedUsers);
    planned.set(
      'users',
      accepted.map((u) => ({ key: u.id, legacyKey: u.role === 'owner' ? 'proprietário' : u.legacyId, canon: canonical({ name: u.name, email: u.email, role: u.role, permissions: u.permissions }) })),
    );

    // ── clientes ──
    const convertedCustomers = convertCustomers(own('customers'), tz, log);
    const existingCustomers = new Map(
      (
        await tx
          .select({ id: customers.id, source: customers.source, sourceId: customers.sourceId })
          .from(customers)
          .where(and(eq(customers.organizationId, organizationId), isNotNull(customers.sourceId)))
      ).map((c) => [`${c.source}\u0000${c.sourceId}`, c.id]),
    );
    const customerRows = convertedCustomers.map((c) => {
      const id = prev('customer', c.legacyId) ?? (c.sourceId ? existingCustomers.get(`${c.source}\u0000${c.sourceId}`) : undefined) ?? randomUUID();
      mapEntries.push({ entity: 'customer', legacyId: c.legacyId, newId: id });
      const { legacyId: _legacy, ...rest } = c;
      return { legacyId: c.legacyId, row: { id, organizationId, ...rest } };
    });
    const customerIds = new Map(customerRows.map((c) => [c.legacyId, c.row.id]));
    const customerSourceIds = new Map(customerRows.map((c) => [c.row.id, c.row.sourceId]));
    const customerFields = ['source', 'sourceId', 'name', 'document', 'active', 'address', 'city', 'contact', 'email', 'phone', 'attributes', 'createdAt', 'updatedAt'];
    insertedByTable.set(
      'customers',
      await insertReturning(
        customerRows.map((c) => c.row),
        (rows) => tx.insert(customers).values(rows).onConflictDoNothing().returning({ id: customers.id }),
        (r) => r.id,
      ),
    );
    planned.set(
      'customers',
      customerRows.map((c) => ({ key: c.row.id, legacyKey: c.legacyId, canon: canonical(pick(c.row, customerFields)) })),
    );
    const customerIdOf = (legacy: string) =>
      customerIds.get(legacy) ?? (legacy.startsWith('auvo:') ? (existingCustomers.get(`auvo\u0000${legacy.slice(5)}`) ?? null) : null);

    // ── atendimentos ──
    const convertedOps = convertOperations(own('integration_records'), { timeZone: tz, customerIdOf }, log);
    const existingOps = new Map(
      (
        await tx
          .select({ id: operations.id, kind: operations.kind, source: operations.source, sourceId: operations.sourceId })
          .from(operations)
          .where(eq(operations.organizationId, organizationId))
      ).map((o) => [`${o.kind}\u0000${o.source}\u0000${o.sourceId}`, o.id]),
    );
    const opRows = convertedOps.map((o) => {
      const id = prev('operation', o.legacyKey) ?? existingOps.get(`${o.kind}\u0000${o.source}\u0000${o.sourceId}`) ?? randomUUID();
      mapEntries.push({ entity: 'operation', legacyId: o.legacyKey, newId: id });
      return {
        legacyKey: o.legacyKey,
        legacyCustomerId: o.legacyCustomerId,
        row: {
          id,
          organizationId,
          customerId: o.customerId,
          kind: o.kind,
          source: o.source,
          sourceId: o.sourceId,
          sourcePeriod: o.sourcePeriod,
          status: o.status,
          owner: o.owner,
          scheduledAt: o.scheduledAt,
          closedAt: o.closedAt,
          payload: o.payload,
          technicalDetail: o.technicalDetail,
          createdAt: o.createdAt,
          updatedAt: o.updatedAt,
        },
      };
    });
    const operationIds = new Map(opRows.map((o) => [o.legacyKey, o.row.id]));
    const opFields = ['kind', 'source', 'sourceId', 'sourcePeriod', 'customerId', 'status', 'owner', 'scheduledAt', 'closedAt', 'payload', 'technicalDetail', 'createdAt', 'updatedAt'];
    insertedByTable.set(
      'operations',
      await insertReturning(
        opRows.map((o) => o.row),
        (rows) => tx.insert(operations).values(rows).onConflictDoNothing().returning({ id: operations.id }),
        (r) => r.id,
      ),
    );
    planned.set(
      'operations',
      opRows.map((o) => ({ key: o.row.id, legacyKey: o.legacyKey, canon: canonical(pick(o.row, opFields)) })),
    );

    // ── estado da sincronização ──
    const states = convertSyncStates(own('sync_state'), tz, log);
    const stateFields = ['status', 'count', 'upstreamStatus', 'errorMessage', 'finishedAt', 'updatedAt'];
    insertedByTable.set(
      'sync_state',
      await insertReturning(
        states.map((s) => ({ organizationId, ...s, startedAt: null })),
        (rows) => tx.insert(syncState).values(rows).onConflictDoNothing().returning({ resource: syncState.resource, period: syncState.period }),
        (r) => `${r.resource}:${r.period}`,
      ),
    );
    planned.set(
      'sync_state',
      states.map((s) => ({ key: `${s.resource}:${s.period}`, legacyKey: `${s.resource}:${s.period}`, canon: canonical(pick(s, stateFields)) })),
    );

    // ── credenciais (recriptografadas com o id novo) ──
    const secrets = await convertSecrets(own('connection_secrets'), { vaultKey: opts.vaultKey, legacyOwnerId, organizationId, timeZone: tz }, log);
    insertedByTable.set(
      'connection_secrets',
      await insertReturning(
        secrets.map((s) => ({ organizationId, provider: s.provider, sealed: s.sealed, keyVersion: 1, testedAt: s.testedAt, createdAt: s.updatedAt, updatedAt: s.updatedAt })),
        (rows) => tx.insert(connectionSecrets).values(rows).onConflictDoNothing().returning({ provider: connectionSecrets.provider }),
        (r) => r.provider,
      ),
    );
    planned.set(
      'connection_secrets',
      secrets.map((s) => ({ key: s.provider, legacyKey: s.provider, canon: canonical({ digest: s.digest, testedAt: s.testedAt }) })),
    );

    // ── revisões e notas dos relatórios ──
    const reviews = convertReviews(own('record_reviews'), { timeZone: tz, operationIdOf: (k) => operationIds.get(k) ?? null }, log);
    insertedByTable.set(
      'record_reviews',
      await insertReturning(
        reviews.map((r) => ({ operationId: r.operationId, organizationId, payload: r.payload, reviewedBy: null, revision: 1, createdAt: r.createdAt, updatedAt: r.updatedAt })),
        (rows) => tx.insert(recordReviews).values(rows).onConflictDoNothing().returning({ operationId: recordReviews.operationId }),
        (r) => r.operationId,
      ),
    );
    planned.set(
      'record_reviews',
      reviews.map((r) => ({ key: r.operationId, legacyKey: r.legacyKey, canon: canonical({ payload: r.payload, createdAt: r.createdAt, updatedAt: r.updatedAt }) })),
    );

    const notes = convertNotes(own('report_notes'), { timeZone: tz, customerIdOf: (k) => customerIds.get(k) ?? null }, log);
    const notesKey = (r: { customerId: string; startDate: string; endDate: string }) => `${r.customerId}:${r.startDate}:${r.endDate}`;
    insertedByTable.set(
      'report_notes',
      await insertReturning(
        notes.map((n) => ({ organizationId, customerId: n.customerId, startDate: n.startDate, endDate: n.endDate, payload: n.payload, revision: 1, createdAt: n.createdAt, updatedAt: n.updatedAt })),
        (rows) =>
          tx
            .insert(reportNotes)
            .values(rows)
            .onConflictDoNothing()
            .returning({ customerId: reportNotes.customerId, startDate: reportNotes.startDate, endDate: reportNotes.endDate }),
        notesKey,
      ),
    );
    planned.set(
      'report_notes',
      notes.map((n) => ({ key: notesKey(n), legacyKey: n.legacyKey, canon: canonical({ payload: n.payload, createdAt: n.createdAt, updatedAt: n.updatedAt }) })),
    );

    // ── processos e anexos ──
    const userIdOf = (legacy: string) => (legacy === 'owner' ? ownerUserId : (userIds.get(legacy) ?? null));
    const runs = convertProcessRuns(own('process_runs'), { timeZone: tz, userIdOf }, log);
    const runRows = runs.map((r) => {
      const id = isUuid(r.legacyId) ? r.legacyId : (prev('process_run', r.legacyId) ?? randomUUID());
      if (id !== r.legacyId) mapEntries.push({ entity: 'process_run', legacyId: r.legacyId, newId: id });
      return {
        legacyId: r.legacyId,
        stepIds: new Set(r.payload.steps.map((s) => s.id)),
        row: { id, organizationId, sector: r.sector, templateId: r.templateId, title: r.title, payload: r.payload, revision: r.revision, createdAt: r.createdAt, updatedAt: r.updatedAt },
      };
    });
    const runFields = ['sector', 'templateId', 'title', 'payload', 'revision', 'createdAt', 'updatedAt'];
    insertedByTable.set(
      'process_runs',
      await insertReturning(
        runRows.map((r) => r.row),
        (rows) => tx.insert(processRuns).values(rows).onConflictDoNothing().returning({ id: processRuns.id }),
        (r) => r.id,
      ),
    );
    planned.set(
      'process_runs',
      runRows.map((r) => ({ key: r.row.id, legacyKey: r.legacyId, canon: canonical(pick(r.row, runFields)) })),
    );

    const runsByLegacy = new Map(runRows.map((r) => [r.legacyId, { id: r.row.id, stepIds: r.stepIds }]));
    const uploaders = new Map<string, Set<string>>();
    const addName = (name: string | null, id: string) => {
      if (name) uploaders.set(name, (uploaders.get(name) ?? new Set()).add(id));
    };
    addName(text(workspace, 'name'), ownerUserId);
    addName('Proprietário Zartic', ownerUserId); // nome fixo do proprietário na versão Sites
    addName(owner.name, ownerUserId);
    for (const m of accepted.filter((u) => u.role === 'member')) addName(m.name, m.id);
    const files = convertProcessFiles(
      own('process_files'),
      {
        timeZone: tz,
        runOf: (legacy) => runsByLegacy.get(legacy) ?? null,
        uploaderOf: (name) => {
          const ids = uploaders.get(name);
          return ids?.size === 1 ? ([...ids][0] ?? null) : null;
        },
      },
      log,
    );
    const fileRows = files.map((f) => {
      const id = isUuid(f.legacyId) ? f.legacyId : (prev('process_file', f.legacyId) ?? randomUUID());
      if (id !== f.legacyId) mapEntries.push({ entity: 'process_file', legacyId: f.legacyId, newId: id });
      return {
        legacyId: f.legacyId,
        row: { id, organizationId, runId: f.runId, stepId: f.stepId, objectKey: f.objectKey, name: f.name, mime: f.mime, sizeBytes: f.sizeBytes, uploadedBy: f.uploadedBy, createdAt: f.createdAt },
      };
    });
    const fileFields = ['runId', 'stepId', 'objectKey', 'name', 'mime', 'sizeBytes', 'uploadedBy', 'createdAt'];
    insertedByTable.set(
      'process_files',
      await insertReturning(
        fileRows.map((f) => f.row),
        (rows) => tx.insert(processFiles).values(rows).onConflictDoNothing().returning({ id: processFiles.id }),
        (r) => r.id,
      ),
    );
    planned.set(
      'process_files',
      fileRows.map((f) => ({ key: f.row.id, legacyKey: f.legacyId, canon: canonical(pick(f.row, fileFields)) })),
    );

    // ── recrutamento ──
    const selectionIdOf = (legacy: string) => selectionPlan.renamed.get(legacy) ?? legacy;
    const items = convertRecruitment(recruitmentRows, { timeZone: tz, organizationId, selectionIdOf }, log);
    const itemKey = (r: { kind: string; id: string }) => `${r.kind}:${r.id}`;
    insertedByTable.set(
      'recruitment_items',
      await insertReturning(
        items.map((i) => ({ organizationId, kind: i.kind, id: i.id, payload: i.payload, revision: i.revision, createdAt: i.createdAt, updatedAt: i.updatedAt })),
        (rows) => tx.insert(recruitmentItems).values(rows).onConflictDoNothing().returning({ kind: recruitmentItems.kind, id: recruitmentItems.id }),
        itemKey,
      ),
    );
    planned.set(
      'recruitment_items',
      items.map((i) => ({ key: itemKey(i), legacyKey: i.legacyKey, canon: canonical({ payload: i.payload, revision: i.revision, createdAt: i.createdAt, updatedAt: i.updatedAt }) })),
    );
    for (const oldId of selectionPlan.newRenames) mapEntries.push({ entity: 'recruitment_selection', legacyId: oldId, newId: selectionIdOf(oldId) });
    const selectionTitles = new Map(items.filter((i) => i.kind === 'selection').map((i) => [i.id, (i.payload as { title: string }).title]));
    const renamedSelections: RenamedSelection[] = [...selectionPlan.renamed]
      .map(([oldId, newId]) => ({ oldId, newId, title: selectionTitles.get(newId) ?? '', isNew: selectionPlan.newRenames.has(oldId) }))
      .sort((a, b) => a.oldId.localeCompare(b.oldId));

    // ── trilha de acesso antiga → audit_log ──
    const userByEmail = new Map(accepted.map((u) => [u.email, u.id]));
    const userBySubject = new Map(accepted.filter((u) => u.subjectId).map((u) => [u.subjectId as string, u.id]));
    const auditEntries = convertAccessAudit(
      own('system_access_audit'),
      { timeZone: tz, userIdOfEmail: (e) => userByEmail.get(e) ?? null, userIdOfSubject: (s) => userBySubject.get(s) ?? null },
      log,
    );
    const auditFields = ['actorId', 'actorName', 'action', 'entityType', 'entityId', 'before', 'after', 'createdAt'];
    const auditRows = auditEntries.map((a) => ({ ...a, organizationId, actorType: 'user' as const, entityType: 'user' }));
    insertedByTable.set(
      'audit_log',
      await insertReturning(
        auditRows,
        (rows) => tx.insert(auditLog).values(rows).onConflictDoNothing().returning({ id: auditLog.id }),
        (r) => r.id,
      ),
    );
    planned.set(
      'audit_log',
      auditRows.map((a) => ({ key: a.id, legacyKey: a.id, canon: canonical(pick(a, auditFields)) })),
    );

    // ── correspondência de ids ──
    for (const part of chunks(mapEntries)) {
      await tx
        .insert(legacyIdMap)
        .values(part.map((m) => ({ organizationId, ...m, createdAt: now })))
        .onConflictDoNothing();
    }

    // ── conferência: relê o destino e compara com a origem ──
    const actual = await readDestination(tx, organizationId, opts.vaultKey, planned.get('audit_log')?.map((p) => p.key) ?? []);
    const projections: Record<string, (row: Record<string, unknown>) => { key: string; canon: string }> = {
      users: (r) => ({ key: String(r.id), canon: canonical(pick(r, ['name', 'email', 'role', 'permissions'])) }),
      customers: (r) => ({ key: String(r.id), canon: canonical(pick(r, customerFields)) }),
      operations: (r) => ({ key: String(r.id), canon: canonical(pick(r, opFields)) }),
      sync_state: (r) => ({ key: `${String(r.resource)}:${String(r.period)}`, canon: canonical(pick(r, stateFields)) }),
      connection_secrets: (r) => ({ key: String(r.provider), canon: canonical({ digest: r.digest, testedAt: r.testedAt }) }),
      record_reviews: (r) => ({ key: String(r.operationId), canon: canonical(pick(r, ['payload', 'createdAt', 'updatedAt'])) }),
      report_notes: (r) => ({ key: `${String(r.customerId)}:${String(r.startDate)}:${String(r.endDate)}`, canon: canonical(pick(r, ['payload', 'createdAt', 'updatedAt'])) }),
      process_runs: (r) => ({ key: String(r.id), canon: canonical(pick(r, runFields)) }),
      process_files: (r) => ({ key: String(r.id), canon: canonical(pick(r, fileFields)) }),
      recruitment_items: (r) => ({ key: `${String(r.kind)}:${String(r.id)}`, canon: canonical(pick(r, ['payload', 'revision', 'createdAt', 'updatedAt'])) }),
      audit_log: (r) => ({ key: String(r.id), canon: canonical(pick(r, auditFields)) }),
    };
    const sources: Record<string, { source: string; origin: number; rejectedFrom: LegacyTable[] }> = {
      users: { source: 'system_workspaces + system_members', origin: 1 + own('system_members').length, rejectedFrom: ['system_members'] },
      customers: { source: 'customers', origin: own('customers').length, rejectedFrom: ['customers'] },
      operations: { source: 'integration_records', origin: own('integration_records').length, rejectedFrom: ['integration_records'] },
      sync_state: { source: 'sync_state', origin: own('sync_state').length, rejectedFrom: ['sync_state'] },
      connection_secrets: { source: 'connection_secrets', origin: own('connection_secrets').length, rejectedFrom: ['connection_secrets'] },
      record_reviews: { source: 'record_reviews', origin: own('record_reviews').length, rejectedFrom: ['record_reviews'] },
      report_notes: { source: 'report_notes', origin: own('report_notes').length, rejectedFrom: ['report_notes'] },
      process_runs: { source: 'process_runs', origin: own('process_runs').length, rejectedFrom: ['process_runs'] },
      process_files: { source: 'process_files', origin: own('process_files').length, rejectedFrom: ['process_files'] },
      recruitment_items: { source: 'recruitment_items', origin: recruitmentRows.length, rejectedFrom: ['recruitment_items'] },
      audit_log: { source: 'system_access_audit', origin: own('system_access_audit').length, rejectedFrom: ['system_access_audit'] },
    };

    const brokenInserts: string[] = [];
    for (const [table, info] of Object.entries(sources)) {
      const plan = planned.get(table) ?? [];
      const project = projections[table] as (row: Record<string, unknown>) => { key: string; canon: string };
      const dest = new Map((actual.get(table) ?? []).map((row) => {
        const p = project(row);
        return [p.key, p.canon] as const;
      }));
      const inserted = insertedByTable.get(table) ?? new Set<string>();
      const divergent: TableReport['divergent'] = [];
      const destLines: string[] = [];
      for (const p of plan) {
        const got = dest.get(p.key);
        if (got === undefined) divergent.push({ key: p.legacyKey, problem: 'ausente' });
        else {
          destLines.push(`${p.key}\t${got}`);
          if (got !== p.canon) divergent.push({ key: p.legacyKey, problem: 'diferente' });
        }
        if (inserted.has(p.key) && got !== p.canon) brokenInserts.push(table);
      }
      const rejected = info.rejectedFrom.reduce((n, t) => n + log.rejectedCount(t), 0);
      tables.push({
        table,
        source: info.source,
        origin: info.origin,
        rejected,
        converted: plan.length,
        inserted: inserted.size,
        existing: plan.length - plan.filter((p) => inserted.has(p.key)).length,
        destination: destLines.length,
        divergent,
        sourceChecksum: sha256(plan.map((p) => `${p.key}\t${p.canon}`).sort().join('\n')),
        destinationChecksum: sha256(destLines.sort().join('\n')),
      });
    }

    // ── amostra de 22 tarefas com cliente vinculado ──
    const destOps = new Map((actual.get('operations') ?? []).map((r) => [String(r.id), r]));
    const eligible = opRows
      .filter((o) => o.row.kind === 'task' && o.legacyCustomerId && customerIds.has(o.legacyCustomerId))
      .sort((a, b) => sha256(a.legacyKey).localeCompare(sha256(b.legacyKey)))
      .slice(0, TASK_SAMPLE_SIZE);
    const taskFailures = eligible.flatMap((o) => {
      const expected = customerIds.get(o.legacyCustomerId as string);
      const got = destOps.get(o.row.id);
      if (!got) return [`${o.legacyKey}: tarefa ausente no destino`];
      if (got.customerId !== expected) return [`${o.legacyKey}: cliente vinculado diferente do D1`];
      const p = isRecord(got.payload) ? got.payload : {};
      const sourceId = customerSourceIds.get(expected as string);
      if (sourceId && p.customerSourceId !== sourceId) return [`${o.legacyKey}: customerSourceId não confere com o cliente`];
      return [];
    });
    const taskCheck: TaskCheck = { required: TASK_SAMPLE_SIZE, sampled: eligible.length, failures: taskFailures };

    const rollbackReason = brokenInserts.length
      ? `A conferência falhou em registros gravados nesta execução (${[...new Set(brokenInserts)].join(', ')}). Nada foi gravado.`
      : null;
    const divergent =
      log.rejections.length > 0 ||
      tables.some((t) => t.divergent.length > 0) ||
      taskFailures.length > 0 ||
      selectionPlan.undecided.length > 0 ||
      rollbackReason !== null;

    // ── auditoria da migração (mesma transação) ──
    if (organizationCreated) {
      await auditService.record(tx, ACTOR, { action: 'organization.created', entityType: 'organization', entityId: organizationId, organizationId, after: { name: orgName, source: 'd1' } });
    }
    await auditService.record(tx, ACTOR, {
      action: 'migration.d1_imported',
      entityType: 'migration',
      entityId: 'd1',
      organizationId,
      after: {
        tables: Object.fromEntries(tables.map((t) => [t.table, { origin: t.origin, rejected: t.rejected, inserted: t.inserted, existing: t.existing, divergent: t.divergent.length }])),
        discarded: log.discards.length,
        renamedSelections: renamedSelections.length,
        taskCheck: { sampled: taskCheck.sampled, failures: taskCheck.failures.length },
      },
    });

    return {
      dryRun: opts.dryRun,
      committed: false,
      legacyOwnerId,
      organizationId,
      organizationCreated,
      tables,
      otherOwners,
      ignoredTables,
      unmigratedTables,
      rejections: log.rejections,
      discards: log.discards,
      invitations,
      usersWithoutLink,
      selections: { undecided: selectionPlan.undecided, keptOutOfPattern: selectionPlan.keptOutOfPattern, unknownActive: selectionPlan.unknownActive },
      renamedSelections,
      taskCheck,
      divergent,
      rollbackReason,
    };
  }
}

/** Insere em blocos e devolve as chaves das linhas inseridas agora (as que já existiam não voltam). */
async function insertReturning<R, K>(rows: R[], insert: (rows: R[]) => Promise<K[]>, keyOf: (k: K) => string): Promise<Set<string>> {
  const inserted = new Set<string>();
  for (const part of chunks(rows)) for (const k of await insert(part)) inserted.add(keyOf(k));
  return inserted;
}

/** Relê as tabelas de destino da organização, no formato do Drizzle (o mesmo das linhas planejadas). */
async function readDestination(tx: Tx, organizationId: string, vaultKey: string, auditIds: string[]): Promise<Map<string, Record<string, unknown>[]>> {
  const out = new Map<string, Record<string, unknown>[]>();
  out.set('users', await tx.select().from(users).where(eq(users.organizationId, organizationId)));
  out.set('customers', await tx.select().from(customers).where(eq(customers.organizationId, organizationId)));
  out.set('operations', await tx.select().from(operations).where(eq(operations.organizationId, organizationId)));
  out.set('sync_state', await tx.select().from(syncState).where(eq(syncState.organizationId, organizationId)));
  out.set('record_reviews', await tx.select().from(recordReviews).where(eq(recordReviews.organizationId, organizationId)));
  out.set('report_notes', await tx.select().from(reportNotes).where(eq(reportNotes.organizationId, organizationId)));
  out.set('process_runs', await tx.select().from(processRuns).where(eq(processRuns.organizationId, organizationId)));
  out.set('process_files', await tx.select().from(processFiles).where(eq(processFiles.organizationId, organizationId)));
  out.set('recruitment_items', await tx.select().from(recruitmentItems).where(eq(recruitmentItems.organizationId, organizationId)));

  // Credenciais: confere abrindo com o id novo; o conteúdo vira só um SHA-256.
  const secrets = await tx.select().from(connectionSecrets).where(eq(connectionSecrets.organizationId, organizationId));
  const opened: Record<string, unknown>[] = [];
  for (const s of secrets) {
    let digest: string;
    try {
      digest = secretDigest(await unseal<unknown>(vaultKey, organizationId, s.provider, s.sealed));
    } catch {
      digest = 'ilegível';
    }
    opened.push({ provider: s.provider, digest, testedAt: s.testedAt });
  }
  out.set('connection_secrets', opened);

  const audit: Record<string, unknown>[] = [];
  for (const part of chunks(auditIds)) {
    audit.push(...(await tx.select().from(auditLog).where(and(eq(auditLog.organizationId, organizationId), inArray(auditLog.id, part)))));
  }
  out.set('audit_log', audit);
  return out;
}
