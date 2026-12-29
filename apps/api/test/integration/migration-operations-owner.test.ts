import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrationsFolder } from '../../src/infra/db/migrate.js';
import { createTestDatabase } from './helpers.js';

/**
 * Migration 0007 (D10, aceita pelo mantenedor em 2026-12-21): a coluna `owner` recebe o responsável já gravado no
 * `payload`, para a busca achar também os atendimentos sincronizados antes dela. O banco de teste já vem migrado;
 * o teste tira a coluna, grava linhas como antes da 0007 e roda o SQL do arquivo.
 */
const ORG = '00000000-0000-4000-a000-000000000001';

describe('migration 0007_operations_owner', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;

  beforeAll(async () => {
    db = await createTestDatabase();
    await db.client.exec(`
      ALTER TABLE operations DROP COLUMN owner;
      INSERT INTO organizations (id, name) VALUES ('${ORG}', 'Organização fictícia');
    `);
    const rows: [string, string][] = [
      ['1', `{"owner": "José Antônio"}`],
      ['2', `{"owner": "  Maria  "}`],
      ['3', `{"owner": "Não informado"}`],
      ['4', `{"owner": ""}`],
      ['5', `{"title": "sem responsável"}`],
      ['6', `{"owner": 42}`],
      ['7', `{"owner": "${'x'.repeat(260)}"}`],
    ];
    for (const [sourceId, payload] of rows) {
      await db.client.query(
        `INSERT INTO operations (organization_id, kind, source, source_id, source_period, payload) VALUES ($1, 'task', 'auvo', $2, '2025-07', $3::jsonb)`,
        [ORG, sourceId, payload],
      );
    }
    const file = readFileSync(path.join(migrationsFolder, '0007_operations_owner.sql'), 'utf8');
    for (const statement of file.split('--> statement-breakpoint')) await db.client.exec(statement);
  });
  afterAll(async () => db.close());

  it('copia o responsável do payload, aparado; vazio, "Não informado", ausente e não texto ficam NULL', async () => {
    const { rows } = await db.client.query<{ source_id: string; owner: string | null }>('SELECT source_id, owner FROM operations ORDER BY source_id');
    expect(rows.map((r) => [r.source_id, r.owner])).toEqual([
      ['1', 'José Antônio'],
      ['2', 'Maria'],
      ['3', null],
      ['4', null],
      ['5', null],
      ['6', null],
      ['7', 'x'.repeat(250)],
    ]);
  });

  it('o payload não muda', async () => {
    const { rows } = await db.client.query<{ payload: { owner?: unknown } }>(`SELECT payload FROM operations WHERE source_id = '3'`);
    expect(rows[0]?.payload).toEqual({ owner: 'Não informado' });
  });
});
