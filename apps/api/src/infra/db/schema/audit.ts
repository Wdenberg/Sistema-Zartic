import { sql } from 'drizzle-orm';
import { check, foreignKey, index, jsonb, pgTable, primaryKey, uuid, varchar, inet } from 'drizzle-orm/pg-core';
import { id, timestamps } from './_columns.js';
import { organizations } from './identity.js';

/** Trilha de auditoria append-only: quem fez, o quê mudou, quando e em que contexto. */
export const auditLog = pgTable(
  'audit_log',
  {
    id: id(),
    organizationId: uuid(),
    actorType: varchar({ length: 16 }).$type<'user' | 'service' | 'system' | 'anonymous'>().notNull(),
    actorId: uuid(),
    actorName: varchar({ length: 160 }),
    action: varchar({ length: 80 }).notNull(),
    entityType: varchar({ length: 60 }).notNull(),
    entityId: varchar({ length: 120 }),
    before: jsonb(),
    after: jsonb(),
    requestId: varchar({ length: 64 }),
    ip: inet(),
    userAgent: varchar({ length: 400 }),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    primaryKey({ name: 'pk_audit_log', columns: [t.id] }),
    foreignKey({ name: 'fk_audit_log__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    index('ix_audit_log__organization_id_created_at').on(t.organizationId, t.createdAt.desc()),
    index('ix_audit_log__entity').on(t.entityType, t.entityId),
    index('ix_audit_log__actor_id').on(t.actorId),
    check('ck_audit_log__actor_type', sql`${t.actorType} in ('user','service','system','anonymous')`),
  ],
);
