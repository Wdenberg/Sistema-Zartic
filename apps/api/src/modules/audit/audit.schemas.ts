import { z } from 'zod';
import { cursorSchema, limitSchema } from '../../shared/pagination.js';

export const auditActorTypes = ['user', 'service', 'system', 'anonymous'] as const;

/** `AuditEntry` de docs/spec/identidade.md. `before`/`after` já foram redigidos na gravação. */
export const auditEntrySchema = z
  .object({
    id: z.uuid(),
    actorType: z.enum(auditActorTypes),
    actorId: z.uuid().nullable(),
    actorName: z.string().nullable(),
    action: z.string(),
    entityType: z.string(),
    entityId: z.string().nullable(),
    before: z.unknown().nullable(),
    after: z.unknown().nullable(),
    requestId: z.string().nullable(),
    ip: z.string().nullable(),
    userAgent: z.string().nullable(),
    createdAt: z.iso.datetime(),
  })
  .meta({ id: 'AuditEntry' });
export type AuditEntryDto = z.infer<typeof auditEntrySchema>;

export const auditListSchema = z.object({ items: z.array(auditEntrySchema), nextCursor: z.string().nullable() }).meta({ id: 'AuditList' });

const isoDateTime = z.iso.datetime({ offset: true });

export const listAuditQuerySchema = z
  .object({
    action: z.string().trim().min(1).max(80).optional(),
    entityType: z.string().trim().min(1).max(60).optional(),
    entityId: z.string().trim().min(1).max(120).optional(),
    actorId: z.uuid().optional(),
    /** Inclusivo (`created_at >= from`). */
    from: isoDateTime.optional(),
    /** Exclusivo (`created_at < to`). */
    to: isoDateTime.optional(),
    limit: limitSchema,
    cursor: cursorSchema.optional(),
  })
  .refine((q) => !q.from || !q.to || new Date(q.from).getTime() < new Date(q.to).getTime(), {
    message: 'O início do período precisa ser anterior ao fim.',
    path: ['from'],
  });
export type ListAuditQuery = z.infer<typeof listAuditQuerySchema>;
