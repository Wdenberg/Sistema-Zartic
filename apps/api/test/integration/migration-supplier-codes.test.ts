import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { migrationsFolder } from '../../src/infra/db/migrate.js';
import { createTestContext, seedOwner, type TestContext } from './helpers.js';

/** Migration 0019: os fornecedores já cadastrados são numerados por ano e organização, na ordem do cadastro (RN-139). */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(async () => ctx.close());

it('numera pela ordem do cadastro, no ano local, e o contador continua dali', async () => {
  const { client } = ctx.db;
  const { organizationId: a } = await seedOwner(ctx);
  const { organizationId: b } = await seedOwner(ctx, 'dono.b@empresa.invalid');
  await client.exec('drop table supplier_code_counters; alter table suppliers drop column code_year cascade, drop column code_seq cascade;');
  // 1º de janeiro às 01h UTC ainda é 31 de dezembro no Brasil.
  for (const [org, name, at] of [[a, 'Segundo', '2026-12-02T12:00:00Z'], [a, 'Primeiro', '2026-12-01T12:00:00Z'], [a, 'Virada', '2027-01-01T01:00:00Z'], [a, 'Novo ano', '2027-01-02T12:00:00Z'], [b, 'Outra', '2026-12-03T12:00:00Z']]) {
    await client.query('insert into suppliers (organization_id, name, created_at) values ($1, $2, $3)', [org, name, at]);
  }
  for (const statement of readFileSync(path.join(migrationsFolder, '0019_supplier_codes.sql'), 'utf8').split('--> statement-breakpoint')) await client.exec(statement);
  const { rows } = await client.query<{ name: string; year: number; seq: number }>('select name, code_year as year, code_seq as seq from suppliers where organization_id = $1 order by 2, 3', [a]);
  expect(rows.map((r) => [r.name, r.year, r.seq])).toEqual([['Primeiro', 2026, 1], ['Segundo', 2026, 2], ['Virada', 2026, 3], ['Novo ano', 2027, 1]]);
  expect((await client.query('select year, last_seq from supplier_code_counters where organization_id = $1 order by 1', [a])).rows).toEqual([{ year: 2026, last_seq: 3 }, { year: 2027, last_seq: 1 }]);
  expect((await client.query('select code_seq from suppliers where organization_id = $1', [b])).rows).toEqual([{ code_seq: 1 }]);
});
