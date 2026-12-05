import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  date,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  smallint,
  text,
  uniqueIndex,
  uuid,
  varchar,
} from 'drizzle-orm/pg-core';
import { id, revision, timestamps, tstz } from './_columns.js';
import { organizations, users } from './identity.js';

/**
 * Tabelas de domínio herdadas da versão D1. O que era `payload` em texto vira jsonb,
 * e os campos usados em filtros/joins passam a ser colunas próprias com índice.
 */
export const customers = pgTable(
  'customers',
  {
    id: id(),
    organizationId: uuid().notNull(),
    source: varchar({ length: 16 }).$type<'manual' | 'csv' | 'auvo'>().notNull(),
    sourceId: varchar({ length: 80 }),
    name: varchar({ length: 250 }).notNull(),
    document: varchar({ length: 30 }).notNull().default(''),
    active: boolean().notNull().default(true),
    address: varchar({ length: 250 }),
    city: varchar({ length: 120 }),
    contact: varchar({ length: 250 }),
    email: varchar({ length: 254 }),
    phone: varchar({ length: 60 }),
    attributes: jsonb().notNull().default({}),
    revision: revision(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_customers', columns: [t.id] }),
    foreignKey({ name: 'fk_customers__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    uniqueIndex('uq_customers__organization_id_source_source_id').on(t.organizationId, t.source, t.sourceId).where(sql`${t.sourceId} is not null`),
    index('ix_customers__organization_id_name').on(t.organizationId, t.name),
    check('ck_customers__source', sql`${t.source} in ('manual','csv','auvo')`),
    check('ck_customers__imported_has_source_id', sql`${t.source} = 'manual' or ${t.sourceId} is not null`),
  ],
);

export const operations = pgTable(
  'operations',
  {
    id: id(),
    organizationId: uuid().notNull(),
    customerId: uuid(),
    kind: varchar({ length: 8 }).$type<'task' | 'ticket'>().notNull(),
    source: varchar({ length: 16 }).notNull().default('auvo'),
    sourceId: varchar({ length: 80 }).notNull(),
    sourcePeriod: char({ length: 7 }).notNull(),
    status: varchar({ length: 60 }),
    scheduledAt: tstz(),
    closedAt: tstz(),
    payload: jsonb().notNull(),
    technicalDetail: jsonb(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_operations', columns: [t.id] }),
    foreignKey({ name: 'fk_operations__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    foreignKey({ name: 'fk_operations__customer_id', columns: [t.customerId], foreignColumns: [customers.id] }).onDelete('set null'),
    uniqueIndex('uq_operations__organization_id_kind_source_source_id').on(t.organizationId, t.kind, t.source, t.sourceId),
    index('ix_operations__organization_id_customer_id_scheduled_at').on(t.organizationId, t.customerId, t.scheduledAt),
    index('ix_operations__organization_id_source_period').on(t.organizationId, t.sourcePeriod),
    index('ix_operations__customer_id').on(t.customerId),
    check('ck_operations__kind', sql`${t.kind} in ('task','ticket')`),
    check('ck_operations__source_period', sql`${t.sourcePeriod} ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'`),
  ],
);

export const syncState = pgTable(
  'sync_state',
  {
    organizationId: uuid().notNull(),
    resource: varchar({ length: 16 }).$type<'tickets' | 'tasks' | 'customers'>().notNull(),
    period: char({ length: 7 }).notNull(),
    status: varchar({ length: 16 }).$type<'pending' | 'running' | 'succeeded' | 'failed'>().notNull(),
    count: integer(),
    upstreamStatus: smallint(),
    errorMessage: varchar({ length: 500 }),
    startedAt: tstz(),
    finishedAt: tstz(),
    updatedAt: timestamps.updatedAt,
  },
  (t) => [
    primaryKey({ name: 'pk_sync_state', columns: [t.organizationId, t.resource, t.period] }),
    foreignKey({ name: 'fk_sync_state__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('cascade'),
    check('ck_sync_state__status', sql`${t.status} in ('pending','running','succeeded','failed')`),
  ],
);

export const recordReviews = pgTable(
  'record_reviews',
  {
    operationId: uuid().notNull(),
    organizationId: uuid().notNull(),
    payload: jsonb().notNull(),
    reviewedBy: uuid(),
    revision: revision(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_record_reviews', columns: [t.operationId] }),
    foreignKey({ name: 'fk_record_reviews__operation_id', columns: [t.operationId], foreignColumns: [operations.id] }).onDelete('cascade'),
    foreignKey({ name: 'fk_record_reviews__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    foreignKey({ name: 'fk_record_reviews__reviewed_by', columns: [t.reviewedBy], foreignColumns: [users.id] }).onDelete('set null'),
    index('ix_record_reviews__organization_id').on(t.organizationId),
    index('ix_record_reviews__reviewed_by').on(t.reviewedBy),
  ],
);

export const reportNotes = pgTable(
  'report_notes',
  {
    id: id(),
    organizationId: uuid().notNull(),
    customerId: uuid().notNull(),
    startDate: date({ mode: 'string' }).notNull(),
    endDate: date({ mode: 'string' }).notNull(),
    payload: jsonb().notNull(),
    revision: revision(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_report_notes', columns: [t.id] }),
    foreignKey({ name: 'fk_report_notes__customer_id', columns: [t.customerId], foreignColumns: [customers.id] }).onDelete('cascade'),
    // Índice da FK: uq_report_notes__organization_id_customer_id_period começa por organization_id.
    foreignKey({ name: 'fk_report_notes__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    uniqueIndex('uq_report_notes__organization_id_customer_id_period').on(t.organizationId, t.customerId, t.startDate, t.endDate),
    index('ix_report_notes__customer_id').on(t.customerId),
    check('ck_report_notes__period', sql`${t.startDate} <= ${t.endDate}`),
  ],
);

export const connectionSecrets = pgTable(
  'connection_secrets',
  {
    organizationId: uuid().notNull(),
    provider: varchar({ length: 32 }).notNull(),
    /** Envelope AES-256-GCM (mesmo formato do cofre atual). Nunca retornado pela API. */
    sealed: text().notNull(),
    keyVersion: smallint().notNull().default(1),
    testedAt: tstz(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_connection_secrets', columns: [t.organizationId, t.provider] }),
    foreignKey({ name: 'fk_connection_secrets__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('cascade'),
  ],
);
