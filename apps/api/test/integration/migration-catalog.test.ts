import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { migrationsFolder } from '../../src/infra/db/migrate.js';
import { fullPermissions, scopesFromMatrix, type PermissionMatrix } from '../../src/modules/access/permissions.js';
import { initialCategories } from '../../src/modules/catalog/catalog.content.js';
import { createTestContext, json, ORIGIN, seedOwner, storeCookies, type TestContext } from './helpers.js';

/**
 * Migrations 0011 (categorias iniciais nas organizações existentes) e 0012 (`catalog` e `projects` = `none`). O banco de
 * teste já vem migrado: o teste o devolve ao estado anterior, com usuários sem as chaves novas, e roda os arquivos.
 * As seguintes entram junto porque as tabelas delas dependem das do catálogo.
 */
const OLD_MATRIX = { home: 'view', admin: 'edit', articles: 'edit', customers: 'edit', integrations: 'edit', peopleProcesses: 'edit', processes: 'edit', recruitment: 'edit', records: 'edit', reports: 'edit' };

describe('migrations do catálogo', () => {
  let ctx: TestContext;
  let ownerToken: string;
  let organizationId: string;

  beforeAll(async () => {
    ctx = await createTestContext();
    const owner = await seedOwner(ctx);
    ownerToken = owner.token;
    organizationId = owner.organizationId;
    const { client } = ctx.db;
    await client.query(`update users set permissions = $1`, [JSON.stringify(OLD_MATRIX)]);
    await client.query(`insert into users (organization_id, name, email, permissions) values ($1, 'Membro', 'membro@empresa.invalid', $2)`, [organizationId, JSON.stringify(OLD_MATRIX)]);
    await client.exec('DROP TABLE project_exports, project_photos, project_items, projects, project_number_counters, supplier_import_aliases, supplier_import_mappings, offer_price_history, catalog_imports, supplier_offers, product_categories, products, markup_groups, categories, suppliers, supplier_code_counters');
    for (const name of ['0011_catalog.sql', '0012_catalog_projects_permissions.sql', '0013_projects.sql', '0014_catalog_imports.sql', '0015_project_photos.sql', '0016_project_exports.sql', '0017_markup_groups.sql', '0018_price_table_import.sql', '0019_supplier_codes.sql']) {
      for (const statement of readFileSync(path.join(migrationsFolder, name), 'utf8').split('--> statement-breakpoint')) await client.exec(statement);
    }
  });
  afterAll(async () => ctx.close());

  it('cada organização existente recebe as mesmas categorias de uma nova', async () => {
    const { rows } = await ctx.db.client.query(`select name, slug, sort_order as "sortOrder" from categories where organization_id = $1 and active order by sort_order`, [organizationId]);
    expect(rows).toEqual(initialCategories(organizationId, new Date(0)).map(({ name, slug, sortOrder }) => ({ name, slug, sortOrder })));
  });

  it('nenhum usuário existente ganha acesso: os módulos novos ficam none, e o resto não muda', async () => {
    const { rows } = await ctx.db.client.query<{ permissions: PermissionMatrix; permission_version: number; revision: number }>(`select permissions, permission_version, revision from users`);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row).toEqual({ permissions: { ...OLD_MATRIX, catalog: 'none', projects: 'none' }, permission_version: 1, revision: 1 });
      expect([...scopesFromMatrix(row.permissions)].filter((s) => /^(catalog|projects):/.test(s))).toEqual([]);
    }
  });

  it('o proprietário tem todos os escopos pelo papel, inclusive os novos', async () => {
    const res = await ctx.app.inject({ method: 'POST', url: '/api/auth/invitations/accept', headers: { origin: ORIGIN }, payload: { token: ownerToken, password: 'frase longa e memorável' } });
    expect(res.statusCode, res.body).toBe(200);
    const me = await ctx.app.inject({ method: 'GET', url: '/api/auth/me', cookies: storeCookies({}, res) });
    expect(json<{ scopes: string[] }>(me).scopes.sort()).toEqual([...scopesFromMatrix(fullPermissions)].sort());
  });

  it('matriz gravada pela versão anterior, ou por uma futura, não derruba login, renovação, lista nem edição de usuários', async () => {
    const email = 'membro@empresa.invalid';
    const password = 'frase longa e memorável';
    await ctx.db.client.query(`update users set status = 'active', permissions = $1, password_hash = (select password_hash from users where role = 'owner' limit 1) where email = $2`, [
      JSON.stringify({ ...OLD_MATRIX, futuro: 'edit' }),
      email,
    ]);
    const login = (who: string) => ctx.app.inject({ method: 'POST', url: '/api/auth/login', headers: { origin: ORIGIN }, payload: { email: who, password } });
    const member = await login(email);
    expect(member.statusCode, member.body).toBe(200);
    const jar = storeCookies({}, member);
    const refresh = await ctx.app.inject({ method: 'POST', url: '/api/auth/refresh', cookies: jar, headers: { origin: ORIGIN, 'x-csrf-token': json<{ csrfToken: string }>(member).csrfToken } });
    expect(refresh.statusCode, refresh.body).toBe(200);

    const owner = await login('dona@empresa.invalid');
    const cookies = storeCookies({}, owner);
    const list = await ctx.app.inject({ method: 'GET', url: '/api/admin/users', cookies });
    expect(list.statusCode, list.body).toBe(200);
    const listed = json<{ items: { id: string; revision: number; email: string; permissions: PermissionMatrix }[] }>(list).items.find((u) => u.email === email);
    expect(listed?.permissions).toEqual({ ...OLD_MATRIX, catalog: 'none', projects: 'none' });

    const patched = await ctx.app.inject({
      method: 'PATCH',
      url: `/api/admin/users/${listed?.id}`,
      cookies,
      headers: { origin: ORIGIN, 'x-csrf-token': json<{ csrfToken: string }>(owner).csrfToken },
      payload: { name: 'Membro Renomeado', revision: listed?.revision },
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(patched.body).toContain('Membro Renomeado');
  });
});
