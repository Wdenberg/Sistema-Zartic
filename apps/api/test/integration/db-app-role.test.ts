import { readFile } from 'node:fs/promises';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestDatabase } from './helpers.js';

/**
 * B11 item 3: o papel de aplicação (`deploy/db/app-role.sql`) lê e grava os dados de negócio, mas não altera nem apaga
 * a auditoria (SPEC §6, append-only), não mexe no histórico de migrations e não cria tabelas. Roda sobre as migrations
 * reais, como o dono das tabelas, igual ao `deploy/db/provision-app-role.sh`.
 */
const APP_ROLE_SQL = new URL('../../../../deploy/db/app-role.sql', import.meta.url);
const ORG = '00000000-0000-4000-8000-0000000000a1';

describe('papel de aplicação no PostgreSQL (zartic_app)', () => {
  let db: Awaited<ReturnType<typeof createTestDatabase>>;
  let sql: string;

  /** Roda `statement` como `zartic_app` e devolve o SQLSTATE do erro (ou `null` se deu certo). */
  async function asApp(statement: string): Promise<string | null> {
    await db.client.exec('SET ROLE zartic_app');
    try {
      await db.client.exec(statement);
      return null;
    } catch (error) {
      return (error as { code?: string }).code ?? 'unknown';
    } finally {
      await db.client.exec('RESET ROLE');
    }
  }

  beforeAll(async () => {
    db = await createTestDatabase();
    sql = await readFile(APP_ROLE_SQL, 'utf8');
    await db.client.exec(sql);
    await db.client.exec(`INSERT INTO organizations (id, name) VALUES ('${ORG}', 'Organização fictícia')`);
  });
  afterAll(async () => db.close());

  it('o script é idempotente (rodar de novo não falha)', async () => {
    await expect(db.client.exec(sql)).resolves.toBeDefined();
  });

  it('o papel não tem superusuário, nem cria banco ou papel', async () => {
    const { rows } = await db.client.query<{ rolsuper: boolean; rolcreatedb: boolean; rolcreaterole: boolean; rolbypassrls: boolean }>(
      "SELECT rolsuper, rolcreatedb, rolcreaterole, rolbypassrls FROM pg_roles WHERE rolname = 'zartic_app'",
    );
    expect(rows).toEqual([{ rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolbypassrls: false }]);
  });

  it('auditoria: insere e lê; UPDATE, DELETE e TRUNCATE → permissão negada (42501)', async () => {
    const insert = `INSERT INTO audit_log (organization_id, actor_type, actor_name, action, entity_type) VALUES ('${ORG}', 'system', 'teste', 'test.recorded', 'test')`;
    expect(await asApp(insert)).toBeNull();
    expect(await asApp('SELECT count(*) FROM audit_log')).toBeNull();
    expect(await asApp("UPDATE audit_log SET action = 'test.tampered'")).toBe('42501');
    expect(await asApp('DELETE FROM audit_log')).toBe('42501');
    expect(await asApp('TRUNCATE audit_log')).toBe('42501');
    const { rows } = await db.client.query<{ action: string }>('SELECT action FROM audit_log');
    expect(rows.map((r) => r.action)).toEqual(['test.recorded']);
  });

  it('dados de negócio: lê, insere, altera e apaga', async () => {
    expect(await asApp("UPDATE organizations SET name = 'Organização renomeada'")).toBeNull();
    expect(await asApp(`INSERT INTO customers (organization_id, name, source) VALUES ('${ORG}', 'Cliente fictício', 'manual')`)).toBeNull();
    expect(await asApp("DELETE FROM customers WHERE name = 'Cliente fictício'")).toBeNull();
  });

  it('não cria tabela nem mexe no histórico de migrations', async () => {
    expect(await asApp('CREATE TABLE public.tabela_do_app (id int)')).toBe('42501');
    expect(await asApp('SELECT count(*) FROM __drizzle_migrations')).toBe('42501');
    expect(await asApp('DELETE FROM __drizzle_migrations')).toBe('42501');
  });

  it('tabela criada por migration futura (pelo dono) já nasce com leitura e escrita para o app', async () => {
    await db.client.exec('CREATE TABLE public.tabela_futura (id int)');
    expect(await asApp('INSERT INTO tabela_futura VALUES (1)')).toBeNull();
    expect(await asApp('UPDATE tabela_futura SET id = 2')).toBeNull();
    await db.client.exec('DROP TABLE public.tabela_futura');
  });
});
