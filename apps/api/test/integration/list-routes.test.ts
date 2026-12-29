import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTestContext, json, type TestContext } from './helpers.js';

/**
 * Nenhuma rota devolve a base inteira (o antigo `GET /api/internal/data` acabou; SPEC §8).
 * Toda leitura (`GET`) em `/api` precisa estar classificada aqui: paginada por cursor ou limitada por natureza.
 * Rota nova sem classificação faz este teste falhar, de propósito.
 */
const PAGINATED = ['/api/admin/users', '/api/admin/audit', '/api/customers', '/api/operations', '/api/processes/', '/api/recruitment', '/api/recruitment/candidates', '/api/recruitment/assessments', '/api/catalog/suppliers', '/api/catalog/products', '/api/catalog/offers/{id}/price-history', '/api/projects/', '/api/projects/product-search', '/api/projects/{id}/exports'];

/** Rotas sem paginação, e por que não podem crescer com a base. */
const BOUNDED: Record<string, string> = {
  '/api/auth/me': 'Sessão de quem pede.',
  '/api/admin/service-accounts': 'Cadastro administrativo das contas de serviço da organização, sem dados de negócio.',
  '/api/integrations/auvo': 'Só o estado da conexão: { configured, testedAt }.',
  '/api/integrations/auvo/sync-state': 'Tabela de controle: uma linha por recurso e competência, filtrável por from/to.',
  '/api/reports/{customerId}': 'Um cliente, no máximo 12 meses.',
  '/api/reports/{customerId}/export.csv': 'O mesmo recorte do relatório.',
  '/api/overview': 'Só agregados.',
  '/api/articles': 'Artigos da organização, com teto de 200 no cadastro e na leitura.',
  '/api/articles/{id}': 'Um artigo, com até 10 arquivos.',
  '/api/articles/{id}/files/{fileId}': 'Um arquivo, até 10 MB.',
  '/api/catalog/categories': 'Categorias da organização, com teto de 100 no cadastro (RN-108).',
  '/api/catalog/markup-groups': 'Grupos de markup da organização, com teto de 100 no cadastro (RN-137).',
  '/api/catalog/products/{id}': 'Um produto, com uma oferta por fornecedor.',
  '/api/projects/{id}': 'Um projeto, com até 500 itens (RN-133) e os dados de até 200 fotos (RN-140) e as 20 últimas exportações.',
  '/api/projects/{id}/photos/{photoId}': 'Uma foto, até 10 MB.',
  '/api/projects/{id}/photos/{photoId}/thumb': 'Uma miniatura, até 400 px.',
  '/api/catalog/imports/template': 'Um arquivo fixo, gerado pela API.',
  '/api/catalog/suppliers/{id}/import-mapping': 'Um registro: a associação de colunas do fornecedor.',
  '/api/processes/summary': 'Só agregados.',
  '/api/processes/catalog': 'Catálogo de processos versionado com a API.',
  '/api/processes/assignees': 'Responsáveis elegíveis (usuários ativos e o proprietário), com teto de 500 no código.',
  '/api/processes/{id}': 'Um processo: histórico com as últimas 500 alterações e até 30 anexos por etapa.',
  '/api/processes/files/{fileId}': 'Um anexo, até 10 MB.',
  '/api/recruitment/questionnaires': 'Catálogo de questionários versionado com a API.',
  '/api/recruitment/settings': 'Um registro: as bases da vaga da organização.',
  '/api/recruitment/candidates/summary': 'Só agregados.',
  '/api/recruitment/candidates/{id}': 'Um candidato: histórico com as últimas 100 revisões.',
  '/api/recruitment/candidates/export.csv': 'Teto de 2000 linhas no código (acima, 422).',
  '/api/recruitment/assessments/{id}': 'Uma avaliação: as questões de um questionário.',
};

type Param = { in: string; name: string; schema?: { maximum?: number } };
type OpenApi = { paths: Record<string, { get?: { parameters?: Param[] } }> };

describe('nenhuma rota devolve a base inteira', () => {
  let ctx: TestContext;
  let doc: OpenApi;

  beforeAll(async () => {
    ctx = await createTestContext();
    doc = json<OpenApi>(await ctx.app.inject({ method: 'GET', url: '/docs/json' }));
  });
  afterAll(async () => ctx.close());

  const reads = () => Object.keys(doc.paths).filter((path) => path.startsWith('/api/') && doc.paths[path]?.get);

  it('toda leitura em /api está classificada como paginada ou limitada', () => {
    const classified = new Set([...PAGINATED, ...Object.keys(BOUNDED)]);
    expect(reads().filter((path) => !classified.has(path))).toEqual([]);
    // A lista não guarda rota que já não existe.
    expect([...classified].filter((path) => !reads().includes(path))).toEqual([]);
  });

  it('as paginadas exigem cursor e limitam a página a 100 itens', () => {
    for (const path of PAGINATED) {
      const query = (doc.paths[path]?.get?.parameters ?? []).filter((p) => p.in === 'query');
      expect(query.map((p) => p.name), path).toEqual(expect.arrayContaining(['limit', 'cursor']));
      expect(query.find((p) => p.name === 'limit')?.schema?.maximum, path).toBeLessThanOrEqual(100);
    }
  });

  it('não existe mais o equivalente a /api/internal/data', async () => {
    expect(Object.keys(doc.paths).filter((path) => path.startsWith('/api/internal'))).toEqual([]);
    const res = await ctx.app.inject({ method: 'GET', url: '/api/internal/data' });
    expect(res.statusCode).toBe(404);
  });
});
