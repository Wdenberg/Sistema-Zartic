import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { errorResponseSchema, stdErrors } from '../../../shared/errors.js';
import { can, requireUser } from '../../access/guard.plugin.js';
import { auvoCredentialsBodySchema, auvoCustomersPreviewSchema, auvoStatusSchema } from './auvo.schemas.js';
import type { AuvoService } from './auvo.service.js';

export interface AuvoRoutesOptions {
  auvo: AuvoService;
}

const tags = ['Integrações'];
/**
 * Cada chamada vai ao Auvo (o teste de credencial faz 2 requisições; a pré-visualização, até 41).
 * Limite por rota abaixo do global, para a API não virar proxy de tentativa de credencial nem esgotar a cota do Auvo.
 */
const auvoRateLimit = { ipRateLimit: { max: 10, timeWindow: '1 minute' } };
const upstreamErrors = { 502: errorResponseSchema.describe('Falha do Auvo: `details.resource` e `details.upstreamStatus`.') };

/** `/api/integrations/auvo` — docs/spec/auvo-atendimentos.md, RF-23 e RF-30. */
export const auvoRoutes: FastifyPluginAsyncZod<AuvoRoutesOptions> = async (app, { auvo }) => {
  app.get(
    '',
    {
      config: { access: can('integrations:view') },
      schema: {
        tags,
        summary: 'Estado da conexão com o Auvo',
        description: 'Diz se há credencial gravada e quando ela passou no teste. Nunca devolve as credenciais.',
        response: { 200: auvoStatusSchema, ...stdErrors },
      },
    },
    async (request) => auvo.status(requireUser(request)),
  );

  app.put(
    '/credentials',
    {
      config: { access: can('integrations:edit'), ...auvoRateLimit },
      schema: {
        tags,
        summary: 'Configurar credenciais do Auvo',
        description:
          'Testa login e uma página de clientes no Auvo **antes** de gravar. Se o teste falhar (502), nada é gravado. ' +
          'As credenciais ficam cifradas (AES-256-GCM) e nunca voltam ao navegador.',
        body: auvoCredentialsBodySchema,
        response: { 200: auvoStatusSchema, ...upstreamErrors, ...stdErrors },
      },
    },
    async (request) => auvo.configureCredentials(requireUser(request), request.body),
  );

  app.post(
    '/customers-preview',
    {
      config: { access: can('integrations:edit', 'customers:edit'), ...auvoRateLimit },
      schema: {
        tags,
        summary: 'Pré-visualizar clientes do Auvo',
        description:
          'Lê todos os clientes do Auvo (somente leitura, até 40 páginas) no formato de `POST /api/customers/import`. Nada é gravado. ' +
          'Sem credencial configurada → 422. Sem corpo: envie sem `Content-Type` ou com `{}`.',
        response: { 200: auvoCustomersPreviewSchema, 422: errorResponseSchema, ...upstreamErrors, 503: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => auvo.previewCustomers(requireUser(request)),
  );
};
