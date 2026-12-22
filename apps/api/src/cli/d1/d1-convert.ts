/**
 * Conversão das linhas do D1 (versão Sites) para o modelo do PostgreSQL (SPEC §11, B10). Funções puras: os ids
 * novos chegam por funções de resolução (`*IdOf`), que o importador monta a partir do `legacy_id_map` e do banco.
 *
 * Regras comuns:
 * - `payload` texto → colunas + jsonb conforme o modelo de dados de cada módulo (docs/spec/);
 * - datas texto → instante UTC; sem fuso, hora local de `timeZone` (`AUVO_TIMEZONE`: só as datas do Auvo vêm assim);
 * - inteiros 0/1 → `boolean`;
 * - linha que não converte é **rejeitada** com o motivo; campo que não cabe no formato novo é **descartado** e
 *   listado, e a linha entra sem ele (a leitura da API faria o mesmo em silêncio).
 */
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { unseal, seal } from '../../infra/crypto/vault.js';
import { modules, permissionMatrixSchema, type PermissionMatrix } from '../../modules/access/permissions.js';
import type { AuditAction } from '../../modules/audit/audit-actions.js';
import { emailSchema } from '../../modules/auth/auth.schemas.js';
import type { TechnicalDetail } from '../../modules/integrations/auvo/auvo.operations.js';
import { technicalDetailSchema } from '../../modules/operations/operations.schemas.js';
import { STEP_ID_PATTERN } from '../../modules/processes/process-catalog.js';
import { sanitizeFileName } from '../../modules/processes/process-files.js';
import { PROCESS_FILE_MIMES, storedRunPayloadSchema, type RunPayload as ProcessPayload } from '../../modules/processes/processes.schemas.js';
import { importedCandidateId } from '../../modules/recruitment/recruitment.rules.js';
import {
  ASSESSMENT_ID_PATTERN,
  assessmentPayloadSchema,
  candidatePayloadSchema,
  runPayloadSchema,
  selectionPayloadSchema,
  settingsPayloadSchema,
  type RecruitmentKind,
} from '../../modules/recruitment/recruitment.schemas.js';
import { notesInputSchema, reportDateSchema, reviewInputSchema, type Review, type ReportNotes } from '../../modules/reports/review.schema.js';
import { isValidObjectKey } from '../../infra/storage/object-storage.js';
import { parseZonedDateTime, zonedWallTime } from '../../shared/time-zone.js';
import type { D1Row } from './d1-export.js';
import {
  type ConversionLog,
  containsNul,
  droppedKeys,
  integer,
  InvalidValue,
  isRecord,
  jsonColumn,
  requiredText,
  text,
  type LegacyTable,
} from './d1-legacy.js';

const uuidSchema = z.uuid();
export const isUuid = (v: unknown): v is string => uuidSchema.safeParse(v).success;

const SOURCE_PERIOD = /^20\d{2}-(0[1-9]|1[0-2])$/;
const MAX_FILE_BYTES = 10 * 1024 * 1024;

/** Data obrigatória de uma coluna. */
function instant(row: D1Row, column: string, timeZone: string): Date {
  const value = requiredText(row, column);
  const at = parseZonedDateTime(value, timeZone);
  if (!at) throw new InvalidValue(`data inválida em ${column}`);
  return at;
}

/** Texto aparado; vazio → `null`. Acima do limite → recusa (a versão Sites já cortava nos mesmos limites). */
function optionalText(value: unknown, max: number, field: string): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' && typeof value !== 'number') throw new InvalidValue(`${field} não é texto`);
  const v = String(value).trim();
  if (v.length > max) throw new InvalidValue(`${field} acima de ${max} caracteres`);
  return v || null;
}

/** Executa a conversão de uma linha; erro de valor vira rejeição com o motivo. */
function attempt<T>(log: ConversionLog, table: LegacyTable, key: string, fn: () => T): T | null {
  try {
    const out = fn();
    if (containsNul(out)) {
      log.reject(table, key, 'contém o caractere nulo (U+0000), que o PostgreSQL não aceita');
      return null;
    }
    return out;
  } catch (error) {
    if (error instanceof InvalidValue) {
      log.reject(table, key, error.message);
      return null;
    }
    throw error;
  }
}

/** Primeiros problemas de um Zod, como texto curto e sem valores (só os caminhos). */
function issues(error: z.ZodError): string {
  return error.issues
    .slice(0, 3)
    .map((i) => (i.path.length ? i.path.map(String).join('.') : '(raiz)') + `: ${i.message}`)
    .join('; ');
}

function logDropped(log: ConversionLog, table: LegacyTable, key: string, input: unknown, output: unknown, expected: ReadonlySet<string>) {
  for (const field of droppedKeys(input, output, expected)) log.discard(table, key, field, 'campo fora do formato novo');
}

// ───────────────────────────── usuários ─────────────────────────────

export interface ConvertedUser {
  /** Proprietário: o `owner_id` antigo. Membro: o `id` de `system_members`. */
  legacyId: string;
  role: 'owner' | 'member';
  name: string;
  email: string;
  permissions: PermissionMatrix;
  /** Membro suspenso no D1 entra como convidado, mas sem link (decisão do B10). */
  invite: boolean;
  /** Identidade antiga (ChatGPT) que agia em nome do usuário: liga a trilha antiga ao usuário novo. */
  subjectId: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export class FatalConversionError extends Error {}

/** Proprietário a partir de `system_workspaces`. Nome e e-mail podem ser trocados por parâmetro do CLI. */
export function convertOwner(
  workspace: D1Row,
  overrides: { name?: string; email?: string },
  permissions: PermissionMatrix,
  timeZone: string,
): ConvertedUser {
  const ownerId = requiredText(workspace, 'owner_id');
  const name = (overrides.name ?? text(workspace, 'name') ?? '').trim();
  if (!name || name.length > 120) throw new FatalConversionError('Nome do proprietário inválido (1 a 120 caracteres). Informe --owner-name.');
  const email = emailSchema.safeParse(overrides.email ?? text(workspace, 'email') ?? '');
  if (!email.success) throw new FatalConversionError('O e-mail do proprietário no D1 está vazio ou é inválido. Informe --owner-email.');
  const createdAt = parseZonedDateTime(text(workspace, 'created_at') ?? '', timeZone);
  if (!createdAt) throw new FatalConversionError('Data de criação do proprietário (system_workspaces.created_at) inválida.');
  return { legacyId: ownerId, role: 'owner', name, email: email.data, permissions, invite: true, subjectId: ownerId, createdAt, updatedAt: createdAt };
}

export function convertMembers(rows: D1Row[], ownerEmail: string, timeZone: string, log: ConversionLog): ConvertedUser[] {
  const out: ConvertedUser[] = [];
  const emails = new Set([ownerEmail]);
  for (const row of rows) {
    const key = text(row, 'id') ?? '(sem id)';
    const user = attempt(log, 'system_members', key, () => {
      const legacyId = requiredText(row, 'id');
      const name = (text(row, 'name') ?? '').trim();
      if (!name || name.length > 120) throw new InvalidValue('nome vazio ou acima de 120 caracteres');
      const email = emailSchema.safeParse(text(row, 'email') ?? '');
      if (!email.success) throw new InvalidValue('e-mail inválido');
      if (email.data === ownerEmail) throw new InvalidValue('mesmo e-mail do proprietário');
      if (emails.has(email.data)) throw new InvalidValue('e-mail repetido no D1');
      const status = text(row, 'status');
      if (status !== 'active' && status !== 'paused') throw new InvalidValue('situação desconhecida (esperado active ou paused)');
      const raw = jsonColumn(row, 'permissions');
      const parsed = permissionMatrixSchema.safeParse(raw);
      if (!parsed.success) throw new InvalidValue(`matriz de permissões inválida (${issues(parsed.error)})`);
      if (isRecord(raw) && raw.peopleProcesses !== undefined && raw.peopleProcesses !== parsed.data.peopleProcesses) {
        log.discard('system_members', legacyId, 'permissions.peopleProcesses', 'reduzido ao nível de Processos (RN-06)');
      }
      const createdAt = instant(row, 'created_at', timeZone);
      const updatedAt = instant(row, 'updated_at', timeZone);
      emails.add(email.data);
      return {
        legacyId,
        role: 'member' as const,
        name,
        email: email.data,
        permissions: parsed.data,
        invite: status === 'active',
        subjectId: text(row, 'subject_id'),
        createdAt,
        updatedAt,
      };
    });
    if (user) out.push(user);
  }
  return out;
}

// ───────────────────────────── trilha de acesso (system_access_audit → audit_log) ─────────────────────────────

const LEGACY_ACCESS_ACTIONS: Record<string, Extract<AuditAction, 'user.invited' | 'user.suspended' | 'user.reactivated' | 'user.updated'>> = {
  'Usuário cadastrado': 'user.invited',
  'Usuário suspenso': 'user.suspended',
  'Usuário reativado': 'user.reactivated',
  'Permissões / cadastro atualizados': 'user.updated',
};
const LEGACY_STATUS: Record<string, string> = { active: 'active', paused: 'suspended' };

export interface ConvertedAuditEntry {
  id: string;
  actorId: string | null;
  actorName: string;
  action: AuditAction;
  entityId: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown>;
  createdAt: Date;
}

export function convertAccessAudit(
  rows: D1Row[],
  ctx: { timeZone: string; userIdOfEmail: (email: string) => string | null; userIdOfSubject: (subject: string) => string | null },
  log: ConversionLog,
): ConvertedAuditEntry[] {
  const moduleIdOf = (label: unknown) => modules.find((m) => m.label === label)?.id ?? (typeof label === 'string' ? label : '?');
  const out: ConvertedAuditEntry[] = [];
  for (const row of rows) {
    const key = text(row, 'id') ?? '(sem id)';
    const entry = attempt(log, 'system_access_audit', key, () => {
      const id = requiredText(row, 'id');
      if (!isUuid(id)) throw new InvalidValue('id não é UUID');
      const legacyAction = requiredText(row, 'action');
      const action = LEGACY_ACCESS_ACTIONS[legacyAction];
      if (!action) throw new InvalidValue('ação desconhecida');
      const details = jsonColumn(row, 'details');
      if (!isRecord(details)) throw new InvalidValue('details não é um objeto');
      const email = typeof details.email === 'string' ? details.email.trim().toLowerCase() : null;
      const entityId = email ? ctx.userIdOfEmail(email) : null;
      if (email && !entityId) log.discard('system_access_audit', id, 'entityId', 'usuário do registro não foi migrado');
      const actor = text(row, 'actor_id');
      const actorId = actor ? ctx.userIdOfSubject(actor) : null;
      const changes = Array.isArray(details.changes) ? details.changes.filter(isRecord) : [];
      const permsBefore = Object.fromEntries(changes.map((c) => [moduleIdOf(c.module), c.before ?? null]));
      const permsAfter = Object.fromEntries(changes.map((c) => [moduleIdOf(c.module), c.after ?? null]));
      const status = typeof details.status === 'string' ? (LEGACY_STATUS[details.status] ?? details.status) : null;

      const before: Record<string, unknown> = {};
      if (action === 'user.suspended') before.status = 'active';
      if (action === 'user.reactivated') before.status = 'suspended';
      if (action !== 'user.invited' && changes.length) before.permissions = permsBefore;
      const after: Record<string, unknown> = { name: text(row, 'target_name') ?? '', email, status, source: 'd1' };
      if (changes.length) after.permissions = permsAfter;

      return {
        id,
        actorId,
        actorName: (text(row, 'actor_name') ?? '').slice(0, 160),
        action,
        entityId,
        before: Object.keys(before).length ? before : null,
        after,
        createdAt: instant(row, 'created_at', ctx.timeZone),
      };
    });
    if (entry) out.push(entry);
  }
  return out;
}

// ───────────────────────────── clientes ─────────────────────────────

export interface ConvertedCustomer {
  legacyId: string;
  source: 'manual' | 'csv' | 'auvo';
  sourceId: string | null;
  name: string;
  document: string;
  active: boolean;
  address: string | null;
  city: string | null;
  contact: string | null;
  email: string | null;
  phone: string | null;
  attributes: Record<string, string>;
  createdAt: Date;
  updatedAt: Date;
}

const CUSTOMER_PAYLOAD_KEYS = new Set(['id', 'sourceId', 'source', 'name', 'document', 'active', 'address', 'city', 'contact', 'email', 'phone', 'externalId', 'updatedAt']);

function bool(value: unknown, field: string): boolean {
  if (value === 1 || value === true || value === '1') return true;
  if (value === 0 || value === false || value === '0') return false;
  throw new InvalidValue(`${field} não é 0/1`);
}

export function convertCustomers(rows: D1Row[], timeZone: string, log: ConversionLog): ConvertedCustomer[] {
  const out: ConvertedCustomer[] = [];
  const naturalKeys = new Set<string>();
  for (const row of rows) {
    const key = text(row, 'id') ?? '(sem id)';
    const customer = attempt(log, 'customers', key, (): ConvertedCustomer => {
      const legacyId = requiredText(row, 'id');
      const source = text(row, 'source');
      if (source !== 'manual' && source !== 'csv' && source !== 'auvo') throw new InvalidValue('origem desconhecida');
      const sourceId = source === 'manual' ? null : optionalText(text(row, 'source_id'), 80, 'source_id');
      if (source !== 'manual' && !sourceId) throw new InvalidValue('cliente importado sem source_id');
      if (sourceId) {
        const natural = `${source}\u0000${sourceId}`;
        if (naturalKeys.has(natural)) throw new InvalidValue('source + source_id repetidos no D1');
        naturalKeys.add(natural);
      }
      const name = optionalText(text(row, 'name'), 250, 'name');
      if (!name) throw new InvalidValue('cliente sem nome');
      const payload = jsonColumn(row, 'payload');
      if (!isRecord(payload)) throw new InvalidValue('payload não é um objeto');
      for (const k of Object.keys(payload)) if (!CUSTOMER_PAYLOAD_KEYS.has(k)) log.discard('customers', legacyId, k, 'campo fora do formato novo');
      const externalId = optionalText(payload.externalId, 250, 'externalId');
      const updatedAt = instant(row, 'updated_at', timeZone);
      return {
        legacyId,
        source,
        sourceId,
        name,
        document: optionalText(text(row, 'document'), 30, 'document') ?? '',
        active: bool(row.active ?? 1, 'active'),
        address: optionalText(payload.address, 250, 'address'),
        city: optionalText(payload.city, 250, 'city'),
        contact: optionalText(payload.contact, 250, 'contact'),
        email: optionalText(payload.email, 254, 'email'),
        phone: optionalText(payload.phone, 250, 'phone'),
        attributes: externalId ? { externalId } : {},
        createdAt: updatedAt,
        updatedAt,
      };
    });
    if (customer) out.push(customer);
  }
  return out;
}

// ───────────────────────────── atendimentos (integration_records → operations) ─────────────────────────────

export interface ConvertedOperation {
  /** `{kind}:{id}` do D1 (a PK antiga é dono + tipo + id). */
  legacyKey: string;
  kind: 'task' | 'ticket';
  source: string;
  sourceId: string;
  sourcePeriod: string;
  customerId: string | null;
  status: string | null;
  /** Responsável, na coluna da busca (D10): o `owner` do payload, até 250 caracteres; `null` sem responsável. */
  owner: string | null;
  scheduledAt: Date | null;
  closedAt: Date | null;
  payload: Record<string, unknown>;
  technicalDetail: TechnicalDetail | null;
  createdAt: Date;
  updatedAt: Date;
  /** `customer_id` antigo (`auvo:123`), para a checagem das 22 tarefas. */
  legacyCustomerId: string | null;
}

const OPERATION_PAYLOAD_KEYS = new Set([
  'id', 'sourceId', 'kind', 'customerId', 'customerSourceId', 'source', 'title', 'openedAt', 'scheduledAt', 'owner', 'finished',
  'sourceStatus', 'status', 'firstAt', 'closedAt', 'slaDue', 'priority', 'system', 'auvoDetail', 'technicalDetail', 'linkedTaskIds',
  'ticketId', 'needsMapping', 'updatedAt', 'sourcePeriod',
]);

const stripAuvo = (v: string) => v.replace(/^auvo:/, '');

export function convertOperations(
  rows: D1Row[],
  ctx: { timeZone: string; customerIdOf: (legacyCustomerId: string) => string | null },
  log: ConversionLog,
): ConvertedOperation[] {
  const out: ConvertedOperation[] = [];
  const naturalKeys = new Set<string>();
  for (const row of rows) {
    const legacyKey = `${text(row, 'kind') ?? '?'}:${text(row, 'id') ?? '?'}`;
    const discard = (field: string, reason: string) => log.discard('integration_records', legacyKey, field, reason);
    const isoOf = (value: unknown, field: string): string | null => {
      if (value === null || value === undefined || value === '') return null;
      const at = typeof value === 'string' ? parseZonedDateTime(value, ctx.timeZone) : null;
      if (!at) discard(field, 'data em formato desconhecido');
      return at?.toISOString() ?? null;
    };

    const operation = attempt(log, 'integration_records', legacyKey, (): ConvertedOperation => {
      const kind = text(row, 'kind');
      if (kind !== 'task' && kind !== 'ticket') throw new InvalidValue('tipo desconhecido (esperado task ou ticket)');
      const legacyId = requiredText(row, 'id');
      const p = jsonColumn(row, 'payload');
      if (!isRecord(p)) throw new InvalidValue('payload não é um objeto');
      for (const k of Object.keys(p)) if (!OPERATION_PAYLOAD_KEYS.has(k)) discard(k, 'campo fora do formato novo');

      const sourceId = (typeof p.sourceId === 'string' || typeof p.sourceId === 'number' ? String(p.sourceId) : stripAuvo(legacyId)).trim();
      if (!sourceId || sourceId.length > 80) throw new InvalidValue('id do Auvo vazio ou acima de 80 caracteres');
      const source = typeof p.source === 'string' && p.source && p.source.length <= 16 ? p.source : 'auvo';
      const natural = `${kind}\u0000${source}\u0000${sourceId}`;
      if (naturalKeys.has(natural)) throw new InvalidValue('tipo + origem + id do Auvo repetidos no D1');

      const openedAt = isoOf(p.openedAt, 'openedAt');
      const scheduled = kind === 'task' ? isoOf(p.scheduledAt, 'scheduledAt') : openedAt;
      const updatedAt = instant(row, 'updated_at', ctx.timeZone);

      let sourcePeriod = typeof p.sourcePeriod === 'string' && SOURCE_PERIOD.test(p.sourcePeriod) ? p.sourcePeriod : null;
      if (!sourcePeriod) {
        if (!scheduled) throw new InvalidValue('sem competência (sourcePeriod) e sem data para deduzi-la');
        const wall = zonedWallTime(Date.parse(scheduled), ctx.timeZone);
        sourcePeriod = `${wall.year}-${String(wall.month).padStart(2, '0')}`;
        if (!SOURCE_PERIOD.test(sourcePeriod)) throw new InvalidValue('competência fora de 20AA-MM');
        discard('sourcePeriod', 'ausente ou inválida; deduzida da data de referência');
      }

      let status = typeof (p.sourceStatus ?? p.status) === 'string' ? String(p.sourceStatus ?? p.status).trim() : '';
      if (status.length > 60) {
        status = status.slice(0, 60);
        discard('sourceStatus', 'cortado em 60 caracteres (limite da coluna status)');
      }

      const legacyCustomer = text(row, 'customer_id') ?? (typeof p.customerId === 'string' ? p.customerId : null);
      const customerId = legacyCustomer ? ctx.customerIdOf(legacyCustomer) : null;
      if (legacyCustomer && !customerId) discard('customerId', 'cliente não migrado; fica em customerSourceId para a próxima sincronização vincular');
      const customerSourceId =
        typeof p.customerSourceId === 'string' && p.customerSourceId ? p.customerSourceId : legacyCustomer ? stripAuvo(legacyCustomer).slice(0, 80) || null : null;

      const strOrNull = (v: unknown, field: string): string | null => {
        if (v === null || v === undefined || v === '') return null;
        if (typeof v === 'string' || typeof v === 'number') return String(v);
        discard(field, 'valor fora do formato');
        return null;
      };
      const linked = Array.isArray(p.linkedTaskIds) ? p.linkedTaskIds : [];
      const linkedTaskIds = linked.filter((v): v is string | number => typeof v === 'string' || typeof v === 'number').map(String);
      if (linkedTaskIds.length !== linked.length || (p.linkedTaskIds !== undefined && !Array.isArray(p.linkedTaskIds))) discard('linkedTaskIds', 'itens fora do formato');
      if (p.finished !== undefined && p.finished !== null && typeof p.finished !== 'boolean') discard('finished', 'valor fora do formato');

      const ownerText = typeof p.owner === 'string' && p.owner.trim() && p.owner.trim() !== 'Não informado' ? p.owner.trim() : null;
      if (ownerText && ownerText.length > 250) discard('owner', 'cortado em 250 caracteres na coluna da busca (o payload guarda o texto inteiro)');
      const payload: Record<string, unknown> = {
        title: typeof p.title === 'string' && p.title.trim() ? p.title.trim() : `${kind === 'task' ? 'Tarefa' : 'Ticket'} Auvo ${sourceId}`,
        openedAt,
        owner: typeof p.owner === 'string' && p.owner.trim() ? p.owner.trim() : 'Não informado',
        finished: typeof p.finished === 'boolean' ? p.finished : null,
        firstAt: isoOf(p.firstAt, 'firstAt'),
        slaDue: isoOf(p.slaDue, 'slaDue'),
        priority: strOrNull(p.priority, 'priority'),
        system: typeof p.system === 'string' && p.system.trim() ? p.system.trim() : 'A classificar',
        linkedTaskIds,
        ticketId: strOrNull(p.ticketId, 'ticketId'),
        customerSourceId,
        needsMapping: p.needsMapping !== false,
      };

      naturalKeys.add(natural);
      return {
        legacyKey,
        kind,
        source,
        sourceId,
        sourcePeriod,
        customerId,
        status: status || null,
        owner: ownerText ? ownerText.slice(0, 250) : null,
        scheduledAt: scheduled ? new Date(scheduled) : null,
        closedAt: (() => {
          const closed = isoOf(p.closedAt, 'closedAt');
          return closed ? new Date(closed) : null;
        })(),
        payload,
        technicalDetail: convertTechnicalDetail(p.auvoDetail ?? p.technicalDetail, updatedAt, ctx.timeZone, discard),
        createdAt: updatedAt,
        updatedAt,
        legacyCustomerId: legacyCustomer,
      };
    });
    if (operation) out.push(operation);
  }
  return out;
}

/** `auvoDetail` antigo → `technical_detail`. Horários sem fuso são do Auvo (`timeZone`). */
function convertTechnicalDetail(raw: unknown, fallback: Date, timeZone: string, discard: (field: string, reason: string) => void): TechnicalDetail | null {
  if (raw === null || raw === undefined) return null;
  if (!isRecord(raw)) {
    discard('auvoDetail', 'ficha técnica fora do formato');
    return null;
  }
  let collectedAt = typeof raw.collectedAt === 'string' ? parseZonedDateTime(raw.collectedAt, timeZone) : null;
  if (!collectedAt) {
    discard('auvoDetail.collectedAt', 'data ilegível; usada a data do registro');
    collectedAt = fallback;
  }
  const answersIn = Array.isArray(raw.answers) ? raw.answers : [];
  const answers = answersIn.filter(
    (a): a is { question: string; answer: string } => isRecord(a) && typeof a.question === 'string' && typeof a.answer === 'string',
  );
  if (answers.length !== answersIn.length) discard('auvoDetail.answers', 'respostas fora do formato');
  const timesIn = Array.isArray(raw.times) ? raw.times : [];
  const times = timesIn.flatMap((t) => {
    if (!isRecord(t) || typeof t.label !== 'string' || typeof t.value !== 'string') return [];
    const at = parseZonedDateTime(t.value, timeZone);
    return at ? [{ label: t.label, value: at.toISOString() }] : [];
  });
  if (times.length !== timesIn.length) discard('auvoDetail.times', 'horário em formato desconhecido');
  const detail = technicalDetailSchema.safeParse({
    collectedAt: collectedAt.toISOString(),
    report: typeof raw.report === 'string' ? raw.report : '',
    answers: answers.map((a) => ({ question: a.question, answer: a.answer })),
    times,
  });
  if (!detail.success) {
    discard('auvoDetail', 'ficha técnica fora do formato');
    return null;
  }
  return detail.data;
}

// ───────────────────────────── estado da sincronização ─────────────────────────────

export interface ConvertedSyncState {
  resource: 'tasks' | 'tickets';
  period: string;
  status: 'pending' | 'running' | 'succeeded' | 'failed';
  count: number | null;
  upstreamStatus: number | null;
  errorMessage: string | null;
  finishedAt: Date | null;
  updatedAt: Date;
}

export function convertSyncStates(rows: D1Row[], timeZone: string, log: ConversionLog): ConvertedSyncState[] {
  const out: ConvertedSyncState[] = [];
  for (const row of rows) {
    const key = `${text(row, 'resource') ?? '?'}:${text(row, 'period') ?? '?'}`;
    const state = attempt(log, 'sync_state', key, (): ConvertedSyncState => {
      const resource = text(row, 'resource');
      if (resource !== 'tasks' && resource !== 'tickets') throw new InvalidValue('recurso desconhecido');
      const period = requiredText(row, 'period');
      if (!SOURCE_PERIOD.test(period)) throw new InvalidValue('competência fora de 20AA-MM');
      const status = text(row, 'status');
      if (status !== 'pending' && status !== 'running' && status !== 'succeeded' && status !== 'failed') throw new InvalidValue('situação desconhecida');
      const upstream = integer(row, 'upstream_status');
      if (upstream !== null && (upstream < 0 || upstream > 32767)) throw new InvalidValue('upstream_status fora do intervalo');
      let errorMessage = text(row, 'error_message');
      if (errorMessage && errorMessage.length > 500) {
        errorMessage = errorMessage.slice(0, 500);
        log.discard('sync_state', key, 'error_message', 'cortada em 500 caracteres');
      }
      const updatedAt = instant(row, 'updated_at', timeZone);
      return {
        resource,
        period,
        status,
        count: integer(row, 'count'),
        upstreamStatus: upstream,
        errorMessage: errorMessage || null,
        finishedAt: status === 'succeeded' || status === 'failed' ? updatedAt : null,
        updatedAt,
      };
    });
    if (state) out.push(state);
  }
  return out;
}

// ───────────────────────────── credenciais (connection_secrets) ─────────────────────────────

export interface ConvertedSecret {
  provider: string;
  /** Envelope com o AAD da organização nova. */
  sealed: string;
  /** SHA-256 do conteúdo aberto: confere a recriptografia sem expor a credencial. */
  digest: string;
  testedAt: Date;
  updatedAt: Date;
}

export const secretDigest = (value: unknown) => createHash('sha256').update(JSON.stringify(value), 'utf8').digest('hex');

/**
 * Abre cada envelope com o AAD antigo (`<owner_id>:<provider>:v1`) e, se o id da organização mudou, fecha de novo
 * com o novo. O conteúdo aberto só existe em memória: nunca vai para log, relatório ou disco.
 */
export async function convertSecrets(
  rows: D1Row[],
  ctx: { vaultKey: string; legacyOwnerId: string; organizationId: string; timeZone: string },
  log: ConversionLog,
): Promise<ConvertedSecret[]> {
  const out: ConvertedSecret[] = [];
  for (const row of rows) {
    const provider = text(row, 'provider') ?? '';
    const meta = attempt(log, 'connection_secrets', provider || '(sem provedor)', () => {
      if (!provider || provider.length > 32) throw new InvalidValue('provedor vazio ou acima de 32 caracteres');
      return { sealed: requiredText(row, 'sealed'), updatedAt: instant(row, 'updated_at', ctx.timeZone) };
    });
    if (!meta) continue;
    let value: unknown;
    try {
      value = await unseal<unknown>(ctx.vaultKey, ctx.legacyOwnerId, provider, meta.sealed);
    } catch {
      log.reject('connection_secrets', provider, 'não abre com a INTEGRATION_VAULT_KEY atual e o owner_id antigo (configure a credencial de novo pela tela)');
      continue;
    }
    if (provider === 'auvo' && (!isRecord(value) || typeof value.apiKey !== 'string' || typeof value.apiToken !== 'string')) {
      log.reject('connection_secrets', provider, 'conteúdo fora do formato { apiKey, apiToken }');
      continue;
    }
    const sealed = ctx.organizationId === ctx.legacyOwnerId ? meta.sealed : await seal(ctx.vaultKey, ctx.organizationId, provider, value);
    out.push({ provider, sealed, digest: secretDigest(value), testedAt: meta.updatedAt, updatedAt: meta.updatedAt });
  }
  return out;
}

// ───────────────────────────── relatórios: revisões e notas ─────────────────────────────

export interface ConvertedReview {
  legacyKey: string;
  operationId: string;
  payload: Review;
  createdAt: Date;
  updatedAt: Date;
}

export function convertReviews(rows: D1Row[], ctx: { timeZone: string; operationIdOf: (legacyKey: string) => string | null }, log: ConversionLog): ConvertedReview[] {
  const out: ConvertedReview[] = [];
  for (const row of rows) {
    const legacyKey = `${text(row, 'kind') ?? '?'}:${text(row, 'record_id') ?? '?'}`;
    const review = attempt(log, 'record_reviews', legacyKey, () => {
      const operationId = ctx.operationIdOf(legacyKey);
      if (!operationId) throw new InvalidValue('atendimento não migrado');
      const raw = jsonColumn(row, 'payload');
      const parsed = reviewInputSchema.safeParse(raw);
      if (!parsed.success) throw new InvalidValue(`revisão fora do formato (${issues(parsed.error)})`);
      logDropped(log, 'record_reviews', legacyKey, raw, parsed.data, new Set(['updatedAt']));
      const updatedAt = instant(row, 'updated_at', ctx.timeZone);
      return { legacyKey, operationId, payload: parsed.data, createdAt: updatedAt, updatedAt };
    });
    if (review) out.push(review);
  }
  return out;
}

export interface ConvertedNotes {
  legacyKey: string;
  customerId: string;
  startDate: string;
  endDate: string;
  payload: ReportNotes;
  createdAt: Date;
  updatedAt: Date;
}

export function convertNotes(rows: D1Row[], ctx: { timeZone: string; customerIdOf: (legacyId: string) => string | null }, log: ConversionLog): ConvertedNotes[] {
  const out: ConvertedNotes[] = [];
  for (const row of rows) {
    const legacyKey = `${text(row, 'customer_id') ?? '?'}:${text(row, 'start_date') ?? '?'}:${text(row, 'end_date') ?? '?'}`;
    const notes = attempt(log, 'report_notes', legacyKey, () => {
      const customerId = ctx.customerIdOf(requiredText(row, 'customer_id'));
      if (!customerId) throw new InvalidValue('cliente não migrado');
      const startDate = reportDateSchema.safeParse(text(row, 'start_date'));
      const endDate = reportDateSchema.safeParse(text(row, 'end_date'));
      if (!startDate.success || !endDate.success) throw new InvalidValue('período inválido');
      if (endDate.data < startDate.data) throw new InvalidValue('fim do período antes do início');
      const raw = jsonColumn(row, 'payload');
      const parsed = notesInputSchema.safeParse(raw);
      if (!parsed.success) throw new InvalidValue(`notas fora do formato (${issues(parsed.error)})`);
      logDropped(log, 'report_notes', legacyKey, raw, parsed.data, new Set(['startDate', 'endDate', 'updatedAt']));
      const updatedAt = instant(row, 'updated_at', ctx.timeZone);
      return { legacyKey, customerId, startDate: startDate.data, endDate: endDate.data, payload: parsed.data, createdAt: updatedAt, updatedAt };
    });
    if (notes) out.push(notes);
  }
  return out;
}

// ───────────────────────────── processos ─────────────────────────────

export interface ConvertedProcessRun {
  legacyId: string;
  sector: string;
  templateId: string | null;
  title: string;
  payload: ProcessPayload;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

const PROCESS_TOP_LEVEL_ELSEWHERE = new Set(['id', 'templateId', 'sector', 'title', 'createdAt', 'updatedAt', 'revision', 'history[].actor']);

/**
 * @param userIdOf responsável antigo (`owner` ou id de `system_members`) → UUID do usuário novo
 */
export function convertProcessRuns(rows: D1Row[], ctx: { timeZone: string; userIdOf: (legacyAssignee: string) => string | null }, log: ConversionLog): ConvertedProcessRun[] {
  const out: ConvertedProcessRun[] = [];
  for (const row of rows) {
    const key = text(row, 'id') ?? '(sem id)';
    const run = attempt(log, 'process_runs', key, () => {
      const legacyId = requiredText(row, 'id');
      const sector = optionalText(text(row, 'sector'), 60, 'sector');
      if (!sector) throw new InvalidValue('setor vazio');
      const p = jsonColumn(row, 'payload');
      if (!isRecord(p)) throw new InvalidValue('payload não é um objeto');
      const title = optionalText(p.title, 200, 'title');
      if (!title) throw new InvalidValue('processo sem título');
      const templateId = optionalText(p.templateId, 80, 'templateId');

      let unmapped = 0;
      const assignee = (value: unknown, count: boolean): string | null => {
        if (value === null || value === undefined || value === '') return null;
        const id = typeof value === 'string' ? ctx.userIdOf(value) : null;
        if (!id && count) unmapped++;
        return id;
      };
      const steps = Array.isArray(p.steps)
        ? p.steps.map((s) => {
            if (!isRecord(s)) return s;
            const mapped = assignee(s.assignee, true);
            return { ...s, assignee: mapped, assigneeName: mapped ? (s.assigneeName ?? null) : null, reason: s.reason ?? '' };
          })
        : p.steps;
      const stepTitles = new Map<string, string[]>();
      for (const s of Array.isArray(p.steps) ? p.steps : []) {
        if (isRecord(s) && typeof s.title === 'string' && typeof s.id === 'string') stepTitles.set(s.title, [...(stepTitles.get(s.title) ?? []), s.id]);
      }
      const snapshot = (x: unknown) =>
        isRecord(x)
          ? { status: x.status, due: x.due ?? null, assignee: assignee(x.assignee, false), assigneeName: x.assigneeName ?? null, hours: typeof x.hours === 'number' ? x.hours : Number(x.hours ?? 0) }
          : null;
      const history = Array.isArray(p.history)
        ? p.history.map((e) => {
            if (!isRecord(e)) return e;
            const ids = typeof e.action === 'string' ? stepTitles.get(e.action) : undefined;
            const isStepChange = e.before !== undefined || e.after !== undefined;
            return {
              ...e,
              actorId: null,
              actorName: typeof e.actor === 'string' ? e.actor : (e.actorName ?? ''),
              stepId: isStepChange && ids?.length === 1 ? ids[0] : null,
              before: snapshot(e.before),
              after: snapshot(e.after),
              reason: typeof e.reason === 'string' && e.reason ? e.reason : null,
            };
          })
        : [];
      const input = { ...p, reference: typeof p.reference === 'string' && p.reference.trim() ? p.reference.trim() : null, steps, history };
      const parsed = storedRunPayloadSchema.safeParse(input);
      if (!parsed.success) throw new InvalidValue(`payload fora do formato (${issues(parsed.error)})`);
      logDropped(log, 'process_runs', legacyId, input, parsed.data, PROCESS_TOP_LEVEL_ELSEWHERE);
      if (unmapped) log.discard('process_runs', legacyId, 'steps[].assignee', `${unmapped} responsável(is) não migrado(s); etapa fica em aberto`);
      const revision = integer(row, 'revision') ?? 1;
      if (revision < 1) throw new InvalidValue('revision menor que 1');
      return {
        legacyId,
        sector,
        templateId,
        title,
        payload: parsed.data,
        revision,
        createdAt: instant(row, 'created_at', ctx.timeZone),
        updatedAt: instant(row, 'updated_at', ctx.timeZone),
      };
    });
    if (run) out.push(run);
  }
  return out;
}

export interface ConvertedProcessFile {
  legacyId: string;
  legacyRunId: string;
  runId: string;
  stepId: string;
  objectKey: string;
  name: string;
  mime: string;
  sizeBytes: number;
  uploadedBy: string | null;
  createdAt: Date;
}

/**
 * A chave do objeto é mantida (`processes/<owner_id antigo>/<run>/<id>`): os arquivos são copiados do R2 para o
 * armazenamento novo com as mesmas chaves (`storage:migrate`), sem reescrever o banco.
 * @param runOf processo antigo → id novo e etapas
 * @param uploaderOf nome de quem anexou (a versão Sites guardava só o nome) → usuário, se o nome for único
 */
export function convertProcessFiles(
  rows: D1Row[],
  ctx: {
    timeZone: string;
    runOf: (legacyRunId: string) => { id: string; stepIds: ReadonlySet<string> } | null;
    uploaderOf: (actorName: string) => string | null;
  },
  log: ConversionLog,
): ConvertedProcessFile[] {
  const out: ConvertedProcessFile[] = [];
  for (const row of rows) {
    const key = text(row, 'id') ?? '(sem id)';
    const file = attempt(log, 'process_files', key, () => {
      const legacyId = requiredText(row, 'id');
      const legacyRunId = requiredText(row, 'run_id');
      const run = ctx.runOf(legacyRunId);
      if (!run) throw new InvalidValue('processo não migrado');
      const stepId = requiredText(row, 'step_id');
      if (!STEP_ID_PATTERN.test(stepId) || stepId.length > 100 || !run.stepIds.has(stepId)) throw new InvalidValue('etapa inexistente no processo');
      const objectKey = requiredText(row, 'object_key');
      if (!isValidObjectKey(objectKey) || objectKey.length > 300) throw new InvalidValue('chave do arquivo fora do formato aceito pelo armazenamento');
      const mime = requiredText(row, 'mime');
      if (!(PROCESS_FILE_MIMES as readonly string[]).includes(mime)) throw new InvalidValue('tipo de arquivo não aceito');
      const size = integer(row, 'size');
      if (size === null || size < 1 || size > MAX_FILE_BYTES) throw new InvalidValue('tamanho fora de 1 B a 10 MB');
      const name = sanitizeFileName(text(row, 'name'));
      const actor = text(row, 'actor');
      const uploadedBy = actor ? ctx.uploaderOf(actor) : null;
      if (actor && !uploadedBy) log.discard('process_files', legacyId, 'actor', 'autor não identificado por um nome único; anexo fica sem autor');
      return { legacyId, legacyRunId, runId: run.id, stepId, objectKey, name, mime, sizeBytes: size, uploadedBy, createdAt: instant(row, 'created_at', ctx.timeZone) };
    });
    if (file) out.push(file);
  }
  return out;
}

// ───────────────────────────── recrutamento ─────────────────────────────

export interface ConvertedRecruitmentItem {
  legacyKey: string;
  kind: RecruitmentKind;
  id: string;
  payload: unknown;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Seleção de um candidato antigo, cujo id é `{seleção}:{id externo}`. */
export function legacyCandidateSelection(row: D1Row): string | null {
  try {
    const p = jsonColumn(row, 'payload');
    return isRecord(p) && typeof p.selection === 'string' ? p.selection : null;
  } catch {
    return null;
  }
}

/**
 * Itens do recrutamento, com o tipo e o payload convertidos aos schemas de `recruitment.schemas.ts`
 * (docs/spec/recrutamento.md, "Migração (B10)"). Candidato: `origin = import`, `externalId` = parte do id antigo
 * depois de `{seleção}:`, id = UUID derivado com o id (novo) da seleção. Seleção: `selectionIdOf` aplica o D6.
 */
export function convertRecruitment(
  rows: D1Row[],
  ctx: { timeZone: string; organizationId: string; selectionIdOf: (legacySelectionId: string) => string },
  log: ConversionLog,
): ConvertedRecruitmentItem[] {
  const out: ConvertedRecruitmentItem[] = [];
  for (const row of rows) {
    const legacyKey = `${text(row, 'kind') ?? '?'}:${text(row, 'id') ?? '?'}`;
    const item = attempt(log, 'recruitment_items', legacyKey, (): ConvertedRecruitmentItem => {
      const kind = text(row, 'kind');
      const legacyId = requiredText(row, 'id');
      const p = jsonColumn(row, 'payload');
      if (!isRecord(p)) throw new InvalidValue('payload não é um objeto');
      const revision = integer(row, 'revision') ?? 1;
      if (revision < 1) throw new InvalidValue('revision menor que 1');
      const updatedAt = instant(row, 'updated_at', ctx.timeZone);
      const base = { legacyKey, revision, createdAt: updatedAt, updatedAt };
      const parse = <S extends z.ZodType>(schema: S, input: unknown, expected: string[]) => {
        const parsed = schema.safeParse(input);
        if (!parsed.success) throw new InvalidValue(`payload fora do formato (${issues(parsed.error)})`);
        logDropped(log, 'recruitment_items', legacyKey, input, parsed.data, new Set(expected));
        return parsed.data as z.output<S>;
      };

      switch (kind) {
        case 'selection': {
          const input = { ...p, periodLabel: p.periodLabel ?? '', messageCount: p.messageCount ?? null, notes: p.notes ?? '' };
          const id = ctx.selectionIdOf(legacyId);
          if (id.length > 120) throw new InvalidValue('id da seleção acima de 120 caracteres');
          // A versão Sites guardava a criação da seleção no payload; vira a coluna created_at.
          const createdAt = (typeof p.createdAt === 'string' ? parseZonedDateTime(p.createdAt, ctx.timeZone) : null) ?? updatedAt;
          return { ...base, createdAt, kind, id, payload: parse(selectionPayloadSchema, input, ['id', 'createdAt']) };
        }
        case 'candidate': {
          const selection = typeof p.selection === 'string' ? p.selection : null;
          if (!selection || !legacyId.startsWith(`${selection}:`) || legacyId.length === selection.length + 1) {
            throw new InvalidValue('id fora do formato {seleção}:{id externo}');
          }
          const externalId = legacyId.slice(selection.length + 1);
          const newSelection = ctx.selectionIdOf(selection);
          const sources = Array.isArray(p.sources)
            ? p.sources.map((s) => (isRecord(s) ? { ...s, subject: s.subject ?? '', received: s.received ?? '', files: s.files ?? [] } : s))
            : p.sources;
          const input = {
            ...p,
            origin: 'import',
            externalId,
            selection: newSelection,
            email: p.email ?? '',
            location: p.location ?? '',
            summary: p.summary ?? '',
            text: p.text ?? '',
            preference: p.preference ?? '',
            reviewStatus: p.reviewStatus ?? 'A revisar',
            notes: p.notes ?? '',
            distance: p.distance ?? { Olinda: null, Paiva: null },
            distanceEvidence: p.distanceEvidence ?? { Olinda: '', Paiva: '' },
            sources,
            history: p.history ?? [],
          };
          const payload = parse(candidatePayloadSchema, input, []);
          return { ...base, kind, id: importedCandidateId(ctx.organizationId, newSelection, externalId), payload };
        }
        case 'assessment':
          if (!ASSESSMENT_ID_PATTERN.test(legacyId)) throw new InvalidValue('id da avaliação não é SHA-256');
          return { ...base, kind, id: legacyId, payload: parse(assessmentPayloadSchema, p, []) };
        case 'run': {
          if (!isUuid(legacyId)) throw new InvalidValue('id da execução não é UUID');
          const input = { ...p, selection: typeof p.selection === 'string' ? ctx.selectionIdOf(p.selection) : p.selection };
          return { ...base, kind, id: legacyId, payload: parse(runPayloadSchema, input, []) };
        }
        case 'settings':
          if (legacyId !== 'bases') throw new InvalidValue('configuração desconhecida (esperado "bases")');
          return { ...base, kind, id: legacyId, payload: parse(settingsPayloadSchema, { ...p, Olinda: p.Olinda ?? '', Paiva: p.Paiva ?? '' }, ['radius']) };
        default:
          throw new InvalidValue('tipo desconhecido');
      }
    });
    if (item) out.push(item);
  }
  return out;
}
