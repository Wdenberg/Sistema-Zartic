import { sql } from 'drizzle-orm';
import { integer, timestamp, uuid } from 'drizzle-orm/pg-core';

/**
 * Convenções (valem para todas as tabelas):
 * - tabelas em snake_case no plural; colunas em snake_case (drizzle `casing: 'snake_case'`)
 * - PK `id uuid` gerado no banco; tenant em `organization_id`
 * - datas sempre `timestamptz`; `updated_at` mantido pela aplicação
 * - `revision` para concorrência otimista onde há edição por mais de uma pessoa
 * - nomes de constraints: pk_<tabela>, fk_<tabela>__<coluna>, uq_<tabela>__<cols>, ix_<tabela>__<cols>, ck_<tabela>__<regra>
 */
export const id = () => uuid().default(sql`gen_random_uuid()`).notNull();

export const timestamps = {
  createdAt: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull(),
  updatedAt: timestamp({ withTimezone: true, mode: 'date' }).defaultNow().notNull(),
};

export const revision = () => integer().default(1).notNull();

export const tstz = () => timestamp({ withTimezone: true, mode: 'date' });
