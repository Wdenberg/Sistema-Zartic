import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BODY_LIMIT_BYTES } from '../../src/app.js';
import type { AccessDescription } from '../../src/modules/access/guard.plugin.js';
import { createTestContext, json, type TestContext } from './helpers.js';

/**
 * Revisão de segurança (B11): a tabela rota × escopo sai do OpenAPI (`x-access`, escrito pelo guard) e fica versionada
 * em `docs/security/rotas-escopos.md`. Rota nova ou acesso alterado muda a tabela, e o teste falha até ela ser
 * regenerada (`pnpm --filter @zartic360/api test route-access -u`) e revisada no PR.
 */
const TABLE_FILE = '../../../../docs/security/rotas-escopos.md';

type Operation = { 'x-access'?: AccessDescription; summary?: string };
type OpenApi = { paths: Record<string, Record<string, Operation>> };
type Row = { method: string; path: string; access: AccessDescription; summary: string };

const METHODS = ['get', 'post', 'put', 'patch', 'delete'] as const;
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Escritas que não exigem escopo de edição, e por quê. Toda outra escrita autenticada exige `<módulo>:edit` ou
 * `recruitment:import`: ler um módulo nunca basta para mudar dado de negócio.
 */
const WRITES_WITHOUT_EDIT_SCOPE: Record<string, string> = {
  'POST /api/auth/password': 'Troca da própria senha (RF-08): qualquer usuário autenticado, exige a senha atual.',
  'POST /api/recruitment/candidates/search': 'Só lê (RF-65): é POST para o texto da busca, dado pessoal, ir no corpo e não na URL (AGENTS §2.1).',
};

/**
 * Leituras que exigem mais que `:view`, e por quê. Hoje nenhuma: leitura com escopo de edição seria privilégio a mais.
 */
const READS_WITH_EDIT_SCOPE: Record<string, string> = {
  'GET /api/catalog/suppliers/{id}/import-mapping': 'catalogo-projetos.md §6.1: só serve para importar.',
  'GET /api/projects/product-search': 'catalogo-projetos.md §2: escolha de itens ao montar o projeto; mostra preços do catálogo a quem não tem acesso a ele.',
};

/** Escopos de outro módulo aceitos numa rota, como a especificação define (`∨` = qualquer um, `∧` = todos). */
const CROSS_MODULE_GRANTS: Record<string, string> = {
  'GET /api/customers → reports:view': 'clientes.md: `customers:view` ∨ `reports:view` (o relatório escolhe o cliente).',
  'POST /api/integrations/auvo/customers-preview → customers:edit': 'auvo-atendimentos.md: `integrations:edit` ∧ `customers:edit` (mais restrito).',
  'GET /api/integrations/auvo/sync-state → records:view': 'auvo-atendimentos.md: `integrations:view` ∨ `records:view`.',
  'GET /api/operations → reports:view': 'auvo-atendimentos.md: `records:view` ∨ `reports:view`.',
  'POST /api/operations/{id}/technical-detail → reports:edit': 'auvo-atendimentos.md: `records:edit` ∨ `reports:edit` (revisão do relatório).',
};

function collect(doc: OpenApi): Row[] {
  const rows: Row[] = [];
  for (const [path, item] of Object.entries(doc.paths)) {
    for (const method of METHODS) {
      const op = item[method];
      if (!op) continue;
      const access = op['x-access'];
      if (!access) throw new Error(`${method.toUpperCase()} ${path} sem x-access no OpenAPI`);
      rows.push({ method: method.toUpperCase(), path, access, summary: op.summary ?? '' });
    }
  }
  return rows.sort((a, b) => a.path.localeCompare(b.path) || METHODS.indexOf(a.method.toLowerCase() as never) - METHODS.indexOf(b.method.toLowerCase() as never));
}

const mib = (bytes: number) => (bytes % (1024 * 1024) === 0 ? `${bytes / (1024 * 1024)} MiB` : `${Math.round(bytes / 1024)} KiB`);
const window = (w: { max: number; timeWindow: string }) => `${w.max}/${w.timeWindow.replace('1 minute', 'min')}`;

function describeRow({ method, path, access, summary }: Row): string {
  const who = access.public
    ? 'público'
    : access.principals.map((p) => (p === 'user' ? 'usuário' : 'conta de serviço')).join(' ou ');
  const scopes = access.public
    ? '—'
    : access.scopes.length === 0
      ? 'qualquer usuário autenticado'
      : `${access.mode === 'anyOf' && access.scopes.length > 1 ? 'qualquer um: ' : ''}${access.scopes.map((s) => `\`${s}\``).join(', ')}`;
  const body = WRITE_METHODS.has(method) ? (access.bodyLimit === null ? `${mib(BODY_LIMIT_BYTES)} (padrão)` : mib(access.bodyLimit)) : '—';
  const limits = [
    access.rateLimit === false ? 'fora do rate limit' : access.rateLimit ? `${window(access.rateLimit)} por IP` : 'global por IP',
    ...(access.principalRateLimit ? [`${window(access.principalRateLimit)} por principal`] : []),
  ].join('; ');
  return `| ${method} | \`${path}\` | ${summary} | ${who} | ${scopes} | ${access.csrf ? 'sim' : 'não'} | ${body} | ${limits} |`;
}

function renderTable(rows: Row[]): string {
  return [
    '# Rotas × escopos',
    '',
    '> Gerado por `apps/api/test/integration/route-access.test.ts` a partir do OpenAPI (`x-access`, escrito pelo guard). Não edite à mão.',
    '> Rota nova ou acesso alterado: rode `pnpm --filter @zartic360/api test route-access -u` e revise a diferença no PR.',
    '',
    '- **Quem:** tipo de principal aceito. Conta de serviço só entra onde a rota declara (`principals: [\'service\']`).',
    '- **Escopos:** todos os listados, salvo "qualquer um". Proprietário tem todos os escopos.',
    '- **CSRF:** exige `X-CSRF-Token` (usuário com cookie em método não seguro).',
    '- **Corpo:** limite do corpo da requisição. Leituras não têm corpo.',
    '- **Limite de taxa:** "global por IP" = `RATE_LIMIT_MAX_PER_MINUTE` (padrão 300/min). O limite por principal soma-se ao limite por IP.',
    '',
    '| Método | Caminho | Resumo | Quem | Escopos | CSRF | Corpo | Limite de taxa |',
    '|---|---|---|---|---|---|---|---|',
    ...rows.map(describeRow),
    '',
  ].join('\n');
}

describe('rotas × escopos (revisão de segurança)', () => {
  let ctx: TestContext;
  let rows: Row[];

  beforeAll(async () => {
    ctx = await createTestContext();
    rows = collect(json<OpenApi>(await ctx.app.inject({ method: 'GET', url: '/docs/json' })));
  });
  afterAll(async () => ctx.close());

  it('a tabela versionada em docs/security/rotas-escopos.md está atualizada', async () => {
    await expect(renderTable(rows)).toMatchFileSnapshot(TABLE_FILE);
  });

  it('toda rota de /api, fora autenticação, exige sessão ou chave', () => {
    const publicApi = rows.filter((r) => r.path.startsWith('/api/') && r.access.public).map((r) => `${r.method} ${r.path}`);
    expect(publicApi.every((r) => r.includes(' /api/auth/'))).toBe(true);
  });

  it('escrita de negócio exige escopo de edição (ou de importação)', () => {
    const writes = rows.filter((r) => WRITE_METHODS.has(r.method) && !r.access.public);
    const offenders = writes
      .filter((r) => !r.access.scopes.some((s) => s.endsWith(':edit') || s === 'recruitment:import'))
      .map((r) => `${r.method} ${r.path}`)
      .filter((key) => !(key in WRITES_WITHOUT_EDIT_SCOPE));
    expect(offenders).toEqual([]);
    expect(Object.keys(WRITES_WITHOUT_EDIT_SCOPE).filter((key) => !writes.some((r) => `${r.method} ${r.path}` === key))).toEqual([]);
  });

  it('leitura exige só escopo de visualização', () => {
    const offenders = rows
      .filter((r) => r.method === 'GET' && r.access.scopes.some((s) => s.endsWith(':edit')))
      .map((r) => `${r.method} ${r.path}`)
      .filter((key) => !(key in READS_WITH_EDIT_SCOPE));
    expect(offenders).toEqual([]);
  });

  it('cada rota exige escopos do próprio módulo', () => {
    // Prefixo do caminho → módulos de escopo aceitos. Escopo de outro módulo numa rota é privilégio emprestado.
    const modules: [string, string[]][] = [
      ['/api/admin/', ['admin']],
      ['/api/customers', ['customers']],
      ['/api/integrations/', ['integrations']],
      ['/api/operations', ['records']],
      ['/api/reports', ['reports']],
      ['/api/processes', ['processes', 'peopleProcesses']],
      ['/api/recruitment', ['recruitment']],
      ['/api/articles', ['articles']],
      ['/api/overview', ['home']],
      ['/api/catalog', ['catalog']],
      ['/api/projects', ['projects']],
    ];
    const offenders: string[] = [];
    for (const r of rows) {
      const allowed = modules.find(([prefix]) => r.path.startsWith(prefix))?.[1];
      if (!allowed) continue;
      for (const s of r.access.scopes) if (!allowed.includes(s.split(':')[0] ?? '')) offenders.push(`${r.method} ${r.path} → ${s}`);
    }
    expect(offenders.filter((o) => !(o in CROSS_MODULE_GRANTS))).toEqual([]);
    // A lista não guarda exceção que já não existe.
    expect(Object.keys(CROSS_MODULE_GRANTS).filter((o) => !offenders.includes(o))).toEqual([]);
  });

  it('conta de serviço só entra onde a rota declara, e só com escopo de serviço', () => {
    const service = rows.filter((r) => r.access.principals.includes('service')).map((r) => `${r.method} ${r.path} ${r.access.scopes.join(',')}`);
    expect(service).toEqual(['POST /api/recruitment/import recruitment:import']);
  });

  it('as rotas de lote têm limite por principal, e health/metrics ficam fora do rate limit', () => {
    const byPrincipal = rows.filter((r) => r.access.principalRateLimit).map((r) => `${r.method} ${r.path} ${window(r.access.principalRateLimit!)}`);
    expect(byPrincipal).toEqual([
      'POST /api/catalog/imports/{importId}/apply 10/min',
      'POST /api/catalog/price-table-imports 10/min',
      'POST /api/catalog/price-table-imports/{importId}/apply 10/min',
      'POST /api/catalog/suppliers/{id}/imports 10/min',
      'POST /api/projects/{id}/exports 10/min',
      'POST /api/projects/{id}/photos 60/min',
      'POST /api/recruitment/import 60/min',
      'POST /api/recruitment/questionnaires/import 10/min',
    ]);
    const exempt = rows.filter((r) => r.access.rateLimit === false).map((r) => r.path);
    expect(exempt.sort()).toEqual(['/health/live', '/health/ready', '/metrics']);
  });
});
