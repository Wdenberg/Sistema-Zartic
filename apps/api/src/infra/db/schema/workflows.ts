import { sql } from 'drizzle-orm';
import { check, foreignKey, index, integer, jsonb, pgTable, primaryKey, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import { id, revision, timestamps } from './_columns.js';
import { organizations, users } from './identity.js';

export const processRuns = pgTable(
  'process_runs',
  {
    id: id(),
    organizationId: uuid().notNull(),
    sector: varchar({ length: 60 }).notNull(),
    templateId: varchar({ length: 80 }),
    title: varchar({ length: 200 }).notNull(),
    payload: jsonb().notNull(),
    revision: revision(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_process_runs', columns: [t.id] }),
    foreignKey({ name: 'fk_process_runs__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    // Alvo da FK composta de process_files (mesma organização; ver operations.ts).
    unique('uq_process_runs__organization_id_id').on(t.organizationId, t.id),
    index('ix_process_runs__organization_id_sector').on(t.organizationId, t.sector),
    // Listagem (GET /api/processes): mais recentes primeiro, com cursor (updated_at, id).
    index('ix_process_runs__organization_id_updated_at_id').on(t.organizationId, t.updatedAt.desc(), t.id.desc()),
  ],
);

export const processFiles = pgTable(
  'process_files',
  {
    id: id(),
    organizationId: uuid().notNull(),
    runId: uuid().notNull(),
    stepId: varchar({ length: 100 }).notNull(),
    /** Chave na porta ObjectStorage (disco local ou S3, ADR-015): processes/<org>/<run>/<id> */
    objectKey: varchar({ length: 300 }).notNull(),
    name: varchar({ length: 180 }).notNull(),
    mime: varchar({ length: 60 }).notNull(),
    sizeBytes: integer().notNull(),
    uploadedBy: uuid(),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    primaryKey({ name: 'pk_process_files', columns: [t.id] }),
    foreignKey({
      name: 'fk_process_files__organization_id_run_id',
      columns: [t.organizationId, t.runId],
      foreignColumns: [processRuns.organizationId, processRuns.id],
    }).onDelete('cascade'),
    foreignKey({ name: 'fk_process_files__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    // SQL: ON DELETE SET NULL ("uploaded_by").
    foreignKey({
      name: 'fk_process_files__organization_id_uploaded_by',
      columns: [t.organizationId, t.uploadedBy],
      foreignColumns: [users.organizationId, users.id],
    }).onDelete('set null'),
    index('ix_process_files__organization_id_run_id_step_id').on(t.organizationId, t.runId, t.stepId),
    index('ix_process_files__organization_id_uploaded_by').on(t.organizationId, t.uploadedBy),
    check('ck_process_files__size', sql`${t.sizeBytes} > 0 and ${t.sizeBytes} <= 10485760`),
    check('ck_process_files__mime', sql`${t.mime} in ('application/pdf','image/png','image/jpeg','image/webp')`),
  ],
);

export const recruitmentItems = pgTable(
  'recruitment_items',
  {
    organizationId: uuid().notNull(),
    kind: varchar({ length: 32 }).notNull(),
    id: varchar({ length: 120 }).notNull(),
    payload: jsonb().notNull(),
    revision: revision(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_recruitment_items', columns: [t.organizationId, t.kind, t.id] }),
    foreignKey({ name: 'fk_recruitment_items__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    index('ix_recruitment_items__organization_id_updated_at').on(t.organizationId, t.updatedAt.desc()),
  ],
);
