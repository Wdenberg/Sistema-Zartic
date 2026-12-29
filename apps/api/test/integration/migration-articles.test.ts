import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrationsFolder } from '../../src/infra/db/migrate.js';
import { loadArticles } from '../../src/modules/articles/articles.content.js';
import { createTestDatabase } from './helpers.js';

/**
 * Migration 0009 (decisão do mantenedor em 2026-12-24): cada organização existente recebe os 8 artigos que vinham no
 * `content/articles.json`. O banco de teste já vem migrado; o teste apaga a tabela, cria as organizações e roda o arquivo.
 */
const ORGS = ['00000000-0000-4000-a000-000000000001', '00000000-0000-4000-a000-000000000002'];

describe('migration 0009_articles', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.client.exec('DROP TABLE article_files, articles');
    for (const org of ORGS) await db.client.query('INSERT INTO organizations (id, name) VALUES ($1, $2)', [org, 'Organização fictícia']);
    const file = readFileSync(path.join(migrationsFolder, '0009_articles.sql'), 'utf8');
    for (const statement of file.split('--> statement-breakpoint')) await db.client.exec(statement);
  });
  afterAll(async () => db.close());

  it('copia os artigos para cada organização, com o mesmo texto, endereço e ordem, ativos', async () => {
    for (const org of ORGS) {
      const { rows } = await db.client.query<Record<string, unknown>>(
        `SELECT slug AS id, title, category, icon, color, minutes, summary, intro, sections FROM articles WHERE organization_id = $1 AND active AND revision = 1 ORDER BY created_at, id`,
        [org],
      );
      expect(rows).toEqual(loadArticles());
    }
  });
});
