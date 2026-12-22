import { z } from 'zod';
import type { DbOrTx } from '../../infra/db/client.js';
import { auditLog } from '../../infra/db/schema/index.js';
import { getRequestContext } from '../../infra/observability/request-context.js';
import { Errors } from '../../shared/errors.js';
import { decodeCursor, toPage, type Page } from '../../shared/pagination.js';
import type { Principal, UserPrincipal } from '../access/principal.js';
import type { AuditAction, AuditEntityType } from './audit-actions.js';
import type { AuditRecord, AuditRepository } from './audit.repository.js';
import type { AuditEntryDto, ListAuditQuery } from './audit.schemas.js';

export interface AuditEntry {
  action: AuditAction;
  entityType: AuditEntityType;
  entityId?: string | null;
  organizationId?: string | null;
  before?: unknown;
  after?: unknown;
}

export type AuditActor =
  | Principal
  | { kind: 'system'; name: string; organizationId?: string | null }
  | { kind: 'anonymous'; organizationId?: string | null; userId?: string | null; name?: string | null };

/** Campos que nunca entram em before/after, mesmo que um chamador esqueça de removê-los. */
const SECRET_KEYS = /pass(word)?|hash|token|secret|apikey|api_key|sealed|authorization|cookie/i;

export function redact(value: unknown, depth = 0): unknown {
  if (value == null || depth > 6) return value ?? null;
  if (Array.isArray(value)) return value.map((v) => redact(v, depth + 1));
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, SECRET_KEYS.test(k) ? '[redacted]' : redact(v, depth + 1)]),
    );
  }
  return value;
}

/** Retorna só os campos alterados — mantém a trilha legível e enxuta. */
export function diff(before: Record<string, unknown>, after: Record<string, unknown>) {
  const keys = new Set([...Object.keys(before), ...Object.keys(after)]);
  const b: Record<string, unknown> = {};
  const a: Record<string, unknown> = {};
  for (const k of keys) {
    if (JSON.stringify(before[k]) !== JSON.stringify(after[k])) {
      b[k] = before[k];
      a[k] = after[k];
    }
  }
  return { before: b, after: a };
}

export interface AuditService {
  /** Grave dentro da MESMA transação da alteração (passe o `tx`): se a mudança falhar, o registro também some. */
  record(db: DbOrTx, actor: AuditActor, entry: AuditEntry): Promise<void>;
}

export const auditService: AuditService = {
  async record(db, actor, entry) {
    const ctx = getRequestContext();
    const actorFields =
      actor.kind === 'user'
        ? { actorType: 'user' as const, actorId: actor.userId, actorName: actor.name, org: actor.organizationId }
        : actor.kind === 'service'
          ? { actorType: 'service' as const, actorId: actor.serviceAccountId, actorName: actor.name, org: actor.organizationId }
          : actor.kind === 'system'
            ? { actorType: 'system' as const, actorId: null, actorName: actor.name, org: actor.organizationId ?? null }
            : { actorType: 'anonymous' as const, actorId: actor.userId ?? null, actorName: actor.name ?? null, org: actor.organizationId ?? null };

    await db.insert(auditLog).values({
      organizationId: entry.organizationId ?? actorFields.org ?? null,
      actorType: actorFields.actorType,
      actorId: actorFields.actorId,
      actorName: actorFields.actorName,
      action: entry.action,
      entityType: entry.entityType,
      entityId: entry.entityId ?? null,
      before: entry.before === undefined ? null : redact(entry.before),
      after: entry.after === undefined ? null : redact(entry.after),
      requestId: ctx?.requestId ?? null,
      ip: ctx?.ip ?? null,
      userAgent: ctx?.userAgent?.slice(0, 400) ?? null,
    });
  },
};

// ───────────────────────────── consulta ─────────────────────────────

/** `created_at` com microssegundos, como o repositório gera para o cursor. */
const CURSOR_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z$/;
const uuidSchema = z.uuid();
const INVALID_CURSOR = 'Cursor de paginação inválido. Recomece a listagem.';

export function toAuditEntryDto(row: AuditRecord): AuditEntryDto {
  return {
    id: row.id,
    actorType: row.actorType,
    actorId: row.actorId,
    actorName: row.actorName,
    action: row.action,
    entityType: row.entityType,
    entityId: row.entityId,
    before: row.before ?? null,
    after: row.after ?? null,
    requestId: row.requestId,
    ip: row.ip,
    userAgent: row.userAgent,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Consulta da trilha (SPEC RF-13, §6). Sempre restrita à organização do principal. */
export class AuditQueryService {
  constructor(private readonly repo: AuditRepository) {}

  async list(actor: UserPrincipal, query: ListAuditQuery): Promise<Page<AuditEntryDto>> {
    let before: { at: string; id: string } | undefined;
    if (query.cursor) {
      const [at, id] = decodeCursor(query.cursor, 2) as [string, string];
      if (!CURSOR_AT.test(at) || !uuidSchema.safeParse(id).success) {
        throw Errors.validation(INVALID_CURSOR, { fields: [{ field: 'querystring.cursor', message: 'Cursor inválido.' }] });
      }
      before = { at, id };
    }
    const rows = await this.repo.list(actor.organizationId, {
      action: query.action,
      entityType: query.entityType,
      entityId: query.entityId,
      actorId: query.actorId,
      from: query.from ? new Date(query.from) : undefined,
      to: query.to ? new Date(query.to) : undefined,
      take: query.limit + 1,
      before,
    });
    const page = toPage(rows, query.limit, (r) => [r.cursorAt, r.id]);
    return { items: page.items.map(toAuditEntryDto), nextCursor: page.nextCursor };
  }
}
