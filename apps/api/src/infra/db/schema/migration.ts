import { sql } from 'drizzle-orm';
import { check, foreignKey, pgTable, primaryKey, uuid, varchar } from 'drizzle-orm/pg-core';
import { timestamps } from './_columns.js';
import { organizations } from './identity.js';

/** Entidades cujo id muda na migração da versão Sites (D1 → PostgreSQL, SPEC §11). */
export const legacyEntities = ['organization', 'user', 'customer', 'operation', 'process_run', 'process_file', 'recruitment_selection'] as const;
export type LegacyEntity = (typeof legacyEntities)[number];

/**
 * Correspondência id antigo (D1) → id novo, gravada pelo CLI `import:d1` (B10). Torna a migração idempotente:
 * rodar de novo reaproveita o id já gerado em vez de duplicar o registro. Só a migração usa esta tabela.
 * Removível depois do aceite (D1 desligado), por uma migration que a apaga junto com este arquivo.
 */
export const legacyIdMap = pgTable(
  'legacy_id_map',
  {
    organizationId: uuid().notNull(),
    entity: varchar({ length: 32 }).$type<LegacyEntity>().notNull(),
    legacyId: varchar({ length: 300 }).notNull(),
    /** UUID novo; na seleção do recrutamento (D6), o id novo dentro do padrão. */
    newId: varchar({ length: 120 }).notNull(),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    primaryKey({ name: 'pk_legacy_id_map', columns: [t.organizationId, t.entity, t.legacyId] }),
    foreignKey({ name: 'fk_legacy_id_map__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('cascade'),
    check('ck_legacy_id_map__entity', sql`${t.entity} in ('organization','user','customer','operation','process_run','process_file','recruitment_selection')`),
  ],
);
