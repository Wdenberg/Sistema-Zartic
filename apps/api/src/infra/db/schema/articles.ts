import { sql } from 'drizzle-orm';
import { boolean, check, foreignKey, index, integer, jsonb, pgTable, primaryKey, smallint, unique, uuid, varchar } from 'drizzle-orm/pg-core';
import { id, revision, timestamps } from './_columns.js';
import { organizations, users } from './identity.js';

/** Seção do artigo: parágrafo (`text`) ou lista de passos (`items`). */
export type ArticleSectionValue = { title: string; text: string } | { title: string; items: string[] };

/** Artigos 360 da organização (RF-70 a RF-74, ADR-019). Os limites são os do contrato `Article`. */
export const articles = pgTable(
  'articles',
  {
    id: id(),
    organizationId: uuid().notNull(),
    /** Identificador público: é o `id` da API e o endereço `/articles/<slug>`. Não muda depois de criado (RN-80). */
    slug: varchar({ length: 60 }).notNull(),
    title: varchar({ length: 200 }).notNull(),
    category: varchar({ length: 80 }).notNull(),
    icon: varchar({ length: 40 }).notNull(),
    color: varchar({ length: 8 }).$type<'gold' | 'mint'>(),
    minutes: smallint().notNull(),
    summary: varchar({ length: 300 }).notNull(),
    intro: varchar({ length: 1000 }).notNull(),
    sections: jsonb().$type<ArticleSectionValue[]>().notNull(),
    active: boolean().notNull().default(true),
    revision: revision(),
    ...timestamps,
  },
  (t) => [
    primaryKey({ name: 'pk_articles', columns: [t.id] }),
    // Índice da FK: uq_articles__organization_id_slug começa por organization_id.
    foreignKey({ name: 'fk_articles__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    unique('uq_articles__organization_id_id').on(t.organizationId, t.id),
    unique('uq_articles__organization_id_slug').on(t.organizationId, t.slug),
    check('ck_articles__slug', sql`${t.slug} ~ '^[a-z0-9-]{1,60}$'`),
    check('ck_articles__color', sql`${t.color} in ('gold','mint')`),
    check('ck_articles__minutes', sql`${t.minutes} between 1 and 60`),
  ],
);

/** Imagens e PDFs de um artigo (RF-75, RN-84). O arquivo fica na porta ObjectStorage; aqui, o registro. */
export const articleFiles = pgTable(
  'article_files',
  {
    id: id(),
    organizationId: uuid().notNull(),
    articleId: uuid().notNull(),
    /** Chave na porta ObjectStorage: articles/<org>/<artigo>/<id> */
    objectKey: varchar({ length: 300 }).notNull(),
    name: varchar({ length: 180 }).notNull(),
    mime: varchar({ length: 60 }).$type<'application/pdf' | 'image/png' | 'image/jpeg' | 'image/webp'>().notNull(),
    sizeBytes: integer().notNull(),
    uploadedBy: uuid(),
    createdAt: timestamps.createdAt,
  },
  (t) => [
    primaryKey({ name: 'pk_article_files', columns: [t.id] }),
    foreignKey({
      name: 'fk_article_files__organization_id_article_id',
      columns: [t.organizationId, t.articleId],
      foreignColumns: [articles.organizationId, articles.id],
    }).onDelete('cascade'),
    foreignKey({ name: 'fk_article_files__organization_id', columns: [t.organizationId], foreignColumns: [organizations.id] }).onDelete('restrict'),
    // SQL: ON DELETE SET NULL ("uploaded_by").
    foreignKey({
      name: 'fk_article_files__organization_id_uploaded_by',
      columns: [t.organizationId, t.uploadedBy],
      foreignColumns: [users.organizationId, users.id],
    }).onDelete('set null'),
    index('ix_article_files__organization_id_article_id').on(t.organizationId, t.articleId),
    index('ix_article_files__organization_id_uploaded_by').on(t.organizationId, t.uploadedBy),
    check('ck_article_files__size', sql`${t.sizeBytes} > 0 and ${t.sizeBytes} <= 10485760`),
    check('ck_article_files__mime', sql`${t.mime} in ('application/pdf','image/png','image/jpeg','image/webp')`),
  ],
);
