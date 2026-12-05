import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from './helpers.js';

/** Regras do AGENTS §4.3 conferidas no banco real gerado pelas migrations. */
describe('constraints do schema (migrations aplicadas)', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;

  beforeAll(async () => {
    db = await createTestDatabase();
  });
  afterAll(async () => db.close());

  it('toda coluna organization_id tem FK fk_<tabela>__organization_id para organizations', async () => {
    const { rows } = await db.client.query<{ table_name: string; fk: string | null; target: string | null }>(`
      select c.table_name,
             tc.constraint_name as fk,
             ccu.table_name as target
        from information_schema.columns c
        left join information_schema.key_column_usage kcu
          on kcu.table_schema = c.table_schema and kcu.table_name = c.table_name and kcu.column_name = c.column_name
        left join information_schema.table_constraints tc
          on tc.constraint_name = kcu.constraint_name and tc.table_schema = kcu.table_schema and tc.constraint_type = 'FOREIGN KEY'
        left join information_schema.constraint_column_usage ccu
          on ccu.constraint_name = tc.constraint_name and ccu.table_schema = tc.table_schema
       where c.table_schema = 'public' and c.column_name = 'organization_id'
       order by c.table_name`);

    const byTable = new Map<string, { fk: string | null; target: string | null }[]>();
    for (const r of rows) byTable.set(r.table_name, [...(byTable.get(r.table_name) ?? []), { fk: r.fk, target: r.target }]);

    expect(byTable.size).toBeGreaterThanOrEqual(12);
    const missing = [...byTable].filter(([table, fks]) => !fks.some((f) => f.fk === `fk_${table}__organization_id` && f.target === 'organizations')).map(([t]) => t);
    expect(missing).toEqual([]);
  });

  it('linha com organization_id inexistente é recusada (record_reviews, report_notes, process_files)', async () => {
    const ghost = '00000000-0000-4000-8000-0000000000ee';
    const { rows: [org] } = await db.client.query<{ id: string }>(`insert into organizations (name) values ('Org Teste') returning id`);
    const { rows: [customer] } = await db.client.query<{ id: string }>(`insert into customers (organization_id, source, name) values ($1, 'manual', 'Cliente Teste') returning id`, [org?.id]);
    const { rows: [operation] } = await db.client.query<{ id: string }>(
      `insert into operations (organization_id, kind, source_id, source_period, payload) values ($1, 'task', '1', '2026-12', '{}') returning id`,
      [org?.id],
    );
    const { rows: [run] } = await db.client.query<{ id: string }>(`insert into process_runs (organization_id, sector, title, payload) values ($1, 'TI', 'Processo', '{}') returning id`, [org?.id]);

    const attempts: [string, string, unknown[]][] = [
      ['record_reviews', `insert into record_reviews (operation_id, organization_id, payload) values ($1, $2, '{}')`, [operation?.id, ghost]],
      ['report_notes', `insert into report_notes (organization_id, customer_id, start_date, end_date, payload) values ($1, $2, '2026-12-01', '2026-12-31', '{}')`, [ghost, customer?.id]],
      [
        'process_files',
        `insert into process_files (organization_id, run_id, step_id, object_key, name, mime, size_bytes) values ($1, $2, 's1', 'k', 'a.pdf', 'application/pdf', 10)`,
        [ghost, run?.id],
      ],
    ];
    for (const [table, query, params] of attempts) {
      const err = await db.client.query(query, params).then(() => null, (e: unknown) => e as { code?: string; constraint?: string });
      expect(err, table).toMatchObject({ code: '23503', constraint: `fk_${table}__organization_id` });
    }
  });
});
