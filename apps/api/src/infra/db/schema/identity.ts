import { sql } from 'drizzle-orm';
import {
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  unique,
  uniqueIndex,
  uuid,
  varchar,
  inet,
} from 'drizzle-orm/pg-core';
import type { PermissionMatrix } from '../../../modules/access/permissions.js';
import { id, revision, timestamps, tstz } from './_columns.js';

export const organizations = pgTable(
  'organizations',
  {
    id: id(),
    name: varchar({ length: 160 }).notNull(),
    ...timestamps,
  },
  (t) => [primaryKey({ name: 'pk_organizations', columns: [t.id] })],
);

export const userStatuses = ['invited', 'active', 'suspended'] as const;
export type UserStatus = (typeof userStatuses)[number];
export const userRoles = ['owner', 'member'] as const;
export type UserRole = (typeof userRoles)[number];

export const users = pgTable(
  'users',
  {
    id: id(),
    organizationId: uuid().notNull(),
    name: varchar({ length: 120 }).notNull(),
    /** Sempre minúsculo (normalizado na aplicação); único em todo o sistema porque o login é só por e-mail. */
    email: varchar({ length: 254 }).notNull(),
    /** argon2id (PHC string). Nulo enquanto o convite não for aceito. */
    passwordHash: text(),
    role: varchar({ length: 16 }).$type<UserRole>().notNull().default('member'),
    status: varchar({ length: 16 }).$type<UserStatus>().notNull().default('invited'),
    permissions: jsonb().$type<PermissionMatrix>().notNull(),
    /** Incrementado a cada mudança de permissão/status: invalida access tokens já emitidos. */
    permissionVersion: integer().notNull().default(1),
    failedLoginCount: integer().notNull().default(0),
    lockedUntil: tstz(),
    lastLoginAt: tstz(),
    revision: revision(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_users', columns: [t.id] }),
    foreignKey({ name: 'fk_users__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    uniqueIndex('uq_users__email').on(t.email),
    // Alvo das FKs compostas (organization_id, <coluna>) das tabelas filhas: garante a mesma organização (AGENTS §4.3).
    unique('uq_users__organization_id_id').on(t.organizationId, t.id),
    index('ix_users__organization_id_name').on(t.organizationId, t.name),
    check('ck_users__email_lowercase', sql`${t.email} = lower(${t.email})`),
    check('ck_users__status', sql`${t.status} in ('invited','active','suspended')`),
    check('ck_users__role', sql`${t.role} in ('owner','member')`),
    check('ck_users__active_has_password', sql`${t.status} <> 'active' or ${t.passwordHash} is not null`),
  ],
);

export const userInvitations = pgTable(
  'user_invitations',
  {
    id: id(),
    userId: uuid().notNull(),
    /** SHA-256 do token enviado no link. O token em claro nunca é persistido. */
    tokenHash: varchar({ length: 64 }).notNull(),
    expiresAt: tstz().notNull(),
    acceptedAt: tstz(),
    revokedAt: tstz(),
    createdBy: uuid(),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    primaryKey({ name: 'pk_user_invitations', columns: [t.id] }),
    foreignKey({ name: 'fk_user_invitations__user_id', columns: [t.userId], foreignColumns: [users.id] }).onDelete('cascade'),
    uniqueIndex('uq_user_invitations__token_hash').on(t.tokenHash),
    index('ix_user_invitations__user_id').on(t.userId),
  ],
);

export const refreshTokens = pgTable(
  'refresh_tokens',
  {
    id: id(),
    userId: uuid().notNull(),
    /** Todas as rotações de uma mesma sessão compartilham a família; reuso detectado revoga a família. */
    familyId: uuid().notNull(),
    tokenHash: varchar({ length: 64 }).notNull(),
    expiresAt: tstz().notNull(),
    sessionExpiresAt: tstz().notNull(),
    revokedAt: tstz(),
    revokedReason: varchar({ length: 32 }),
    replacedById: uuid(),
    ip: inet(),
    userAgent: varchar({ length: 400 }),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    primaryKey({ name: 'pk_refresh_tokens', columns: [t.id] }),
    foreignKey({ name: 'fk_refresh_tokens__user_id', columns: [t.userId], foreignColumns: [users.id] }).onDelete('cascade'),
    uniqueIndex('uq_refresh_tokens__token_hash').on(t.tokenHash),
    index('ix_refresh_tokens__family_id').on(t.familyId),
    index('ix_refresh_tokens__user_id_active').on(t.userId).where(sql`${t.revokedAt} is null`),
  ],
);

export const serviceAccounts = pgTable(
  'service_accounts',
  {
    id: id(),
    organizationId: uuid().notNull(),
    name: varchar({ length: 120 }).notNull(),
    /** Parte pública da chave (zsk_<prefix>_<secret>) usada para localizar o registro. */
    keyPrefix: varchar({ length: 16 }).notNull(),
    keyHash: varchar({ length: 64 }).notNull(),
    scopes: text().array().notNull(),
    status: varchar({ length: 16 }).$type<'active' | 'revoked'>().notNull().default('active'),
    expiresAt: tstz(),
    lastUsedAt: tstz(),
    createdBy: uuid(),
    revokedAt: tstz(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_service_accounts', columns: [t.id] }),
    foreignKey({ name: 'fk_service_accounts__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('cascade'),
    uniqueIndex('uq_service_accounts__key_prefix').on(t.keyPrefix),
    index('ix_service_accounts__organization_id').on(t.organizationId),
    check('ck_service_accounts__status', sql`${t.status} in ('active','revoked')`),
    check('ck_service_accounts__has_scopes', sql`cardinality(${t.scopes}) > 0`),
  ],
);
