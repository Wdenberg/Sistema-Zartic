import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, json, type TestContext } from './helpers.js';

/**
 * Contrato versionado (ADR-013 §2.4): o OpenAPI de `GET /docs/json` fica em `apps/api/openapi.json`, e o front gera os
 * tipos dele (`pnpm --filter web gen:api` → `apps/web/src/api/schema.d.ts`). Rota ou schema alterado muda o arquivo, e
 * este teste falha até ele ser regenerado (`pnpm --filter @zartic360/api test openapi-file -u`). Depois, rode o
 * `gen:api` do front e revise as duas diferenças no mesmo PR. A CI confere os dois arquivos.
 */
const OPENAPI_FILE = '../../openapi.json';

describe('OpenAPI versionado', () => {
  let ctx: TestContext;

  beforeAll(async () => {
    ctx = await createTestContext();
  });
  afterAll(async () => ctx.close());

  it('apps/api/openapi.json é o OpenAPI servido em /docs/json', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/docs/json' });
    expect(res.statusCode).toBe(200);
    await expect(`${JSON.stringify(json(res), null, 2)}\n`).toMatchFileSnapshot(OPENAPI_FILE);
  });
});
