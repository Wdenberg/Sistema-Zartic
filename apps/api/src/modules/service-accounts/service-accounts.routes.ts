import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { can, requireUser } from '../access/guard.plugin.js';
import {
  createServiceAccountBodySchema,
  createServiceAccountResponseSchema,
  serviceAccountIdParamsSchema,
  serviceAccountListSchema,
} from './service-accounts.schemas.js';
import type { ServiceAccountsService } from './service-accounts.service.js';

export interface ServiceAccountsRoutesOptions {
  serviceAccounts: ServiceAccountsService;
}

const tags = ['Administração'];

/** `/api/admin/service-accounts` — docs/spec/identidade.md, RF-14, RN-10. */
export const serviceAccountsRoutes: FastifyPluginAsyncZod<ServiceAccountsRoutesOptions> = async (app, { serviceAccounts }) => {
  app.get(
    '',
    {
      config: { access: can('admin:view') },
      schema: {
        tags,
        summary: 'Listar contas de serviço',
        description: 'Ativas e revogadas, das mais novas para as mais antigas. Nunca devolve a chave nem o hash dela.',
        response: { 200: serviceAccountListSchema, ...stdErrors },
      },
    },
    async (request) => serviceAccounts.list(requireUser(request)),
  );

  app.post(
    '',
    {
      config: { access: can('admin:edit') },
      schema: {
        tags,
        summary: 'Criar conta de serviço',
        description:
          'Gera a chave `zsk_<prefixo>_<segredo>` e a devolve **uma única vez** em `key`. Só o SHA-256 do segredo é guardado: ' +
          'se a chave se perder, revogue a conta e crie outra. A conta só acessa rotas que aceitam contas de serviço, e só com os escopos concedidos (RN-10). ' +
          '`expiresAt` (opcional) precisa estar no futuro e em até 10 anos.',
        body: createServiceAccountBodySchema,
        response: { 201: createServiceAccountResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => reply.code(201).send(await serviceAccounts.create(requireUser(request), request.body)),
  );

  app.delete(
    '/:id',
    {
      config: { access: can('admin:edit') },
      schema: {
        tags,
        summary: 'Revogar conta de serviço',
        description:
          'A chave deixa de funcionar na requisição seguinte (401). Revogar uma conta já revogada também responde 204. ' +
          'Sem corpo: envie sem `Content-Type`.',
        params: serviceAccountIdParamsSchema,
        response: { 204: z.null().describe('Conta revogada.'), 404: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => {
      await serviceAccounts.revoke(requireUser(request), request.params.id);
      return reply.code(204).send(null);
    },
  );
};
