import type { DbOrTx } from '../../infra/db/client.js';
import { auditLog } from '../../infra/db/schema/index.js';
import { getRequestContext } from '../../infra/observability/request-context.js';
import type { Principal } from '../access/principal.js';

export interface AuditEntry {
  action: string;
  entityType: string;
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
