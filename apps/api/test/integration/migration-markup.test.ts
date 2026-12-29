import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { migrationsFolder } from '../../src/infra/db/migrate.js';
import { createTestContext, seedOwner, type TestContext } from './helpers.js';

/** Migration 0017: os itens gravados antes do markup ficam com custo = preço de catálogo e markup 1,0. */
let ctx: TestContext;
beforeAll(async () => {
  ctx = await createTestContext();
});
afterAll(async () => ctx.close());

it('itens existentes mantêm preços e totais', async () => {
  const { client } = ctx.db;
  const { organizationId: org } = await seedOwner(ctx);
  await client.exec(`
    alter table project_items drop column unit_cost cascade, drop column markup_millis cascade, drop column markup_group_name;
    alter table products drop column markup_group_id cascade, drop column markup_millis cascade;
    drop table markup_groups;
  `);
  const insert = async (sql: string, params: unknown[]) => (await client.query<{ id: string }>(`${sql} returning id`, params)).rows[0]!.id;
  const category = (await client.query<{ id: string }>(`select id from categories where organization_id = $1 limit 1`, [org])).rows[0]!.id;
  const supplier = await insert(`insert into suppliers (organization_id, name, code_year, code_seq) values ($1, 'Fornecedor', 2026, 1)`, [org]);
  const product = await insert(`insert into products (organization_id, name, primary_category_id) values ($1, 'Produto', $2)`, [org, category]);
  const project = await insert(`insert into projects (organization_id, number_year, number_seq, name, customer_name) values ($1, 2026, 1, 'Projeto', 'Cliente')`, [org]);
  await client.query(
    `insert into project_items (organization_id, project_id, product_id, supplier_id, product_name, category_id, category_name, category_sort, supplier_name, supplier_code,
       quantity, catalog_unit_price, unit_price, price_overridden, included_gold, included_premium, sort_order)
     values ($1, $2, $3, $4, 'Produto', $5, 'CFTV', 1, 'Fornecedor', 'F-1', 3, 1234.56, 1000.10, true, true, false, 0)`,
    [org, project, product, supplier, category],
  );
  for (const statement of readFileSync(path.join(migrationsFolder, '0017_markup_groups.sql'), 'utf8').split('--> statement-breakpoint')) await client.exec(statement);
  const { rows } = await client.query(`select unit_cost, markup_millis, markup_group_name, catalog_unit_price, unit_price, total_gold from project_items`);
  expect(rows).toEqual([{ unit_cost: '1234.56', markup_millis: 1000, markup_group_name: null, catalog_unit_price: '1234.56', unit_price: '1000.10', total_gold: '3000.30' }]);
});
