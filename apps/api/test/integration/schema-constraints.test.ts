import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { recordReviews } from '../../src/infra/db/schema/operations.js';
import { createTestContext, createTestDatabase, json, ORIGIN, type TestContext } from './helpers.js';

type TestDb = Awaited<ReturnType<typeof createTestDatabase>>;
interface OrgSeed {
  org: string;
  user: string;
  customer: string;
  operation: string;
  run: string;
}

/** Organização com um registro de cada tabela pai (dados fictícios). */
async function seedOrg(db: TestDb, label: string): Promise<OrgSeed> {
  const one = async (query: string, params: unknown[] = []) => {
    const { rows } = await db.client.query<{ id: string }>(query, params);
    if (!rows[0]) throw new Error(`seed vazio: ${query}`);
    return rows[0].id;
  };
  const org = await one(`insert into organizations (name) values ($1) returning id`, [`Org ${label}`]);
  const user = await one(`insert into users (organization_id, name, email, permissions) values ($1, $2, $3, '{}') returning id`, [
    org,
    `Pessoa ${label}`,
    `pessoa.${label.toLowerCase()}@empresa.invalid`,
  ]);
  const customer = await one(`insert into customers (organization_id, source, name) values ($1, 'manual', $2) returning id`, [org, `Cliente ${label}`]);
  const operation = await one(
    `insert into operations (organization_id, customer_id, kind, source_id, source_period, payload) values ($1, $2, 'task', $3, '2026-12', '{}') returning id`,
    [org, customer, `op-${label}`],
  );
  const run = await one(`insert into process_runs (organization_id, sector, title, payload) values ($1, 'TI', 'Processo', '{}') returning id`, [org]);
  return { org, user, customer, operation, run };
}

const errorOf = (p: Promise<unknown>) => p.then(() => null, (e: unknown) => e as { code?: string; constraint?: string });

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
      const err = await errorOf(db.client.query(query, params));
      expect(err, table).toMatchObject({ code: '23503', constraint: `fk_${table}__organization_id` });
    }
  });
});

describe('FK de tabela filha multi-tenant é composta com organization_id (AGENTS §4.3)', () => {
  let db: TestDb;
  let a: OrgSeed;
  let b: OrgSeed;

  beforeAll(async () => {
    db = await createTestDatabase();
    a = await seedOrg(db, 'A');
    b = await seedOrg(db, 'B');
  });
  afterAll(async () => db.close());

  it('toda FK entre tabelas com organization_id inclui organization_id; SET NULL só na coluna da FK', async () => {
    const { rows } = await db.client.query<{ name: string; has_org: boolean; on_delete: string; set_null_keeps_org: boolean | null }>(`
      select c.conname as name,
             exists (select 1 from pg_attribute a where a.attrelid = c.conrelid and a.attname = 'organization_id' and a.attnum = any (c.conkey)) as has_org,
             c.confdeltype::text as on_delete,
             case when c.confdeltype = 'n' then
               c.confdelsetcols is not null
               and not exists (select 1 from pg_attribute a where a.attrelid = c.conrelid and a.attname = 'organization_id' and a.attnum = any (c.confdelsetcols))
             end as set_null_keeps_org
        from pg_constraint c
       where c.contype = 'f'
         and c.confrelid <> 'organizations'::regclass
         and exists (select 1 from pg_attribute a where a.attrelid = c.conrelid and a.attname = 'organization_id' and not a.attisdropped)
         and exists (select 1 from pg_attribute a where a.attrelid = c.confrelid and a.attname = 'organization_id' and not a.attisdropped)
       order by c.conname`);

    expect(rows.map((r) => r.name)).toEqual([
      'fk_article_files__organization_id_article_id',
      'fk_article_files__organization_id_uploaded_by',
      'fk_catalog_imports__organization_id_created_by',
      'fk_catalog_imports__organization_id_supplier_id',
      'fk_offer_price_history__organization_id_changed_by',
      'fk_offer_price_history__organization_id_import_id',
      'fk_offer_price_history__organization_id_offer_id',
      'fk_operations__organization_id_customer_id',
      'fk_process_files__organization_id_run_id',
      'fk_process_files__organization_id_uploaded_by',
      'fk_product_categories__organization_id_category_id',
      'fk_product_categories__organization_id_product_id',
      'fk_products__organization_id_markup_group_id',
      'fk_products__organization_id_primary_category_id',
      'fk_project_exports__organization_id_created_by',
      'fk_project_exports__organization_id_project_id',
      'fk_project_items__organization_id_category_id',
      'fk_project_items__organization_id_product_id',
      'fk_project_items__organization_id_project_id',
      'fk_project_items__organization_id_supplier_id',
      'fk_project_items__organization_id_supplier_offer_id',
      'fk_project_photos__organization_id_project_id',
      'fk_project_photos__organization_id_uploaded_by',
      'fk_projects__organization_id_created_by',
      'fk_projects__organization_id_customer_id',
      'fk_record_reviews__organization_id_operation_id',
      'fk_record_reviews__organization_id_reviewed_by',
      'fk_report_notes__organization_id_customer_id',
      'fk_supplier_import_aliases__organization_id_supplier_id',
      'fk_supplier_import_mappings__organization_id_supplier_id',
      'fk_supplier_offers__organization_id_product_id',
      'fk_supplier_offers__organization_id_supplier_id',
    ]);
    expect(rows.filter((r) => !r.has_org)).toEqual([]);
    expect(rows.filter((r) => r.on_delete === 'n' && !r.set_null_keeps_org)).toEqual([]);
  });

  it('filho apontando para pai de OUTRA organização é recusado (23503 na FK composta)', async () => {
    const attempts: [string, string, unknown[]][] = [
      [
        'fk_operations__organization_id_customer_id',
        `insert into operations (organization_id, customer_id, kind, source_id, source_period, payload) values ($1, $2, 'task', 'x1', '2026-12', '{}')`,
        [a.org, b.customer],
      ],
      ['fk_record_reviews__organization_id_operation_id', `insert into record_reviews (operation_id, organization_id, payload) values ($1, $2, '{}')`, [b.operation, a.org]],
      [
        'fk_record_reviews__organization_id_reviewed_by',
        `insert into record_reviews (operation_id, organization_id, payload, reviewed_by) values ($1, $2, '{}', $3)`,
        [a.operation, a.org, b.user],
      ],
      [
        'fk_report_notes__organization_id_customer_id',
        `insert into report_notes (organization_id, customer_id, start_date, end_date, payload) values ($1, $2, '2026-12-01', '2026-12-31', '{}')`,
        [a.org, b.customer],
      ],
      [
        'fk_process_files__organization_id_run_id',
        `insert into process_files (organization_id, run_id, step_id, object_key, name, mime, size_bytes) values ($1, $2, 's1', 'k1', 'a.pdf', 'application/pdf', 10)`,
        [a.org, b.run],
      ],
      [
        'fk_process_files__organization_id_uploaded_by',
        `insert into process_files (organization_id, run_id, step_id, object_key, name, mime, size_bytes, uploaded_by) values ($1, $2, 's1', 'k2', 'a.pdf', 'application/pdf', 10, $3)`,
        [a.org, a.run, b.user],
      ],
    ];
    for (const [constraint, query, params] of attempts) {
      expect(await errorOf(db.client.query(query, params)), constraint).toMatchObject({ code: '23503', constraint });
    }
    // UPDATE também passa pela FK: mover a operação para o cliente de outra organização é recusado.
    expect(await errorOf(db.client.query(`update operations set customer_id = $1 where id = $2`, [b.customer, a.operation]))).toMatchObject({
      code: '23503',
      constraint: 'fk_operations__organization_id_customer_id',
    });
  });

  it('com o pai da mesma organização: insere; SET NULL anula só a coluna da FK; CASCADE remove o filho', async () => {
    const c = await seedOrg(db, 'C');
    await db.client.query(`insert into record_reviews (operation_id, organization_id, payload, reviewed_by) values ($1, $2, '{}', $3)`, [c.operation, c.org, c.user]);
    await db.client.query(
      `insert into process_files (organization_id, run_id, step_id, object_key, name, mime, size_bytes, uploaded_by) values ($1, $2, 's1', 'k3', 'a.pdf', 'application/pdf', 10, $3)`,
      [c.org, c.run, c.user],
    );
    await db.client.query(`insert into report_notes (organization_id, customer_id, start_date, end_date, payload) values ($1, $2, '2026-12-01', '2026-12-31', '{}')`, [c.org, c.customer]);

    // SET NULL (coluna): apagar o usuário e o cliente mantém organization_id dos filhos.
    await db.client.query(`delete from users where id = $1`, [c.user]);
    const review = await db.client.query<{ reviewed_by: string | null; organization_id: string }>(`select reviewed_by, organization_id from record_reviews where operation_id = $1`, [c.operation]);
    expect(review.rows).toEqual([{ reviewed_by: null, organization_id: c.org }]);
    const file = await db.client.query<{ uploaded_by: string | null; organization_id: string }>(`select uploaded_by, organization_id from process_files where run_id = $1`, [c.run]);
    expect(file.rows).toEqual([{ uploaded_by: null, organization_id: c.org }]);

    await db.client.query(`delete from customers where id = $1`, [c.customer]);
    const op = await db.client.query<{ customer_id: string | null; organization_id: string }>(`select customer_id, organization_id from operations where id = $1`, [c.operation]);
    expect(op.rows).toEqual([{ customer_id: null, organization_id: c.org }]);
    expect((await db.client.query(`select 1 from report_notes where organization_id = $1`, [c.org])).rows).toHaveLength(0);

    // CASCADE: apagar a operação e o processo remove a revisão e os anexos.
    await db.client.query(`delete from operations where id = $1`, [c.operation]);
    await db.client.query(`delete from process_runs where id = $1`, [c.run]);
    expect((await db.client.query(`select 1 from record_reviews where organization_id = $1`, [c.org])).rows).toHaveLength(0);
    expect((await db.client.query(`select 1 from process_files where organization_id = $1`, [c.org])).rows).toHaveLength(0);
  });
});

describe('violação de FK composta chega ao cliente no envelope de erro', () => {
  let ctx: TestContext;
  let a: OrgSeed;
  let b: OrgSeed;

  beforeAll(async () => {
    ctx = await createTestContext({
      beforeReady: async (app) => {
        await app.register(async (scope) => {
          // Rota só de teste: grava pelo Drizzle (o erro chega embrulhado em `cause`, como nos repositórios reais).
          scope.post('/api/test/cross-tenant-review', { config: { access: { public: true } } }, async (request, reply) => {
            const body = request.body as { organizationId: string; operationId: string };
            await ctx.db.db.insert(recordReviews).values({ organizationId: body.organizationId, operationId: body.operationId, payload: {} });
            return reply.code(201).send({ ok: true });
          });
        });
      },
    });
    a = await seedOrg(ctx.db, 'A');
    b = await seedOrg(ctx.db, 'B');
  });
  afterAll(async () => ctx.close());

  const post = (payload: object) =>
    ctx.app.inject({ method: 'POST', url: '/api/test/cross-tenant-review', headers: { 'content-type': 'application/json', origin: ORIGIN }, payload: JSON.stringify(payload) });

  it('pai de outra organização → 409 CONFLICT com mensagem de negócio, sem detalhe do banco', async () => {
    const res = await post({ organizationId: a.org, operationId: b.operation });
    expect(res.statusCode).toBe(409);
    expect(json(res)).toEqual({
      error: {
        code: 'CONFLICT',
        message: 'Atendimento não encontrado.',
        details: { constraint: 'fk_record_reviews__organization_id_operation_id' },
        requestId: expect.any(String),
      },
    });
    expect(res.body).not.toMatch(/violates|Key \(|operation_id\)=/);
  });

  it('pai da mesma organização → gravado', async () => {
    expect((await post({ organizationId: a.org, operationId: a.operation })).statusCode).toBe(201);
  });
});
