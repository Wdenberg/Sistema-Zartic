import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { can, requireUser } from '../access/guard.plugin.js';
import {
  inviteUserBodySchema,
  inviteUserResponseSchema,
  listUsersQuerySchema,
  resendInvitationResponseSchema,
  updateUserBodySchema,
  userIdParamsSchema,
  userListSchema,
  userSchema,
} from './users.schemas.js';
import type { UsersService } from './users.service.js';

export interface UsersRoutesOptions {
  users: UsersService;
}

const tags = ['Administração'];

/** `/api/admin/users` — SPEC §8.5. */
export const usersRoutes: FastifyPluginAsyncZod<UsersRoutesOptions> = async (app, { users }) => {
  app.get(
    '',
    {
      config: { access: can('admin:view') },
      schema: {
        tags,
        summary: 'Listar usuários da organização',
        description: 'Ordenado por nome. Paginação por cursor opaco: repita a chamada com `cursor = nextCursor` até ele vir `null`.',
        querystring: listUsersQuerySchema,
        response: { 200: userListSchema, ...stdErrors },
      },
    },
    async (request) => users.list(requireUser(request), request.query),
  );

  app.post(
    '/invitations',
    {
      config: { access: can('admin:edit') },
      schema: {
        tags,
        summary: 'Convidar usuário',
        description:
          'Cria o usuário com status `invited` e um convite de uso único válido por `INVITE_TTL_SECONDS`. ' +
          'Na v1 não há envio de e-mail: entregue o link `invitation.url` ao convidado por um canal seguro.',
        body: inviteUserBodySchema,
        response: { 201: inviteUserResponseSchema, 409: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => reply.code(201).send(await users.invite(requireUser(request), request.body)),
  );

  app.post(
    '/:id/invitations',
    {
      config: { access: can('admin:edit') },
      schema: {
        tags,
        summary: 'Reenviar convite',
        description: 'Só para usuários `invited`. Revoga os convites pendentes e emite um novo link. Sem corpo: envie sem `Content-Type` ou com `{}`.',
        params: userIdParamsSchema,
        response: { 201: resendInvitationResponseSchema, 404: errorResponseSchema, 422: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => reply.code(201).send(await users.resendInvitation(requireUser(request), request.params.id)),
  );

  app.patch(
    '/:id',
    {
      config: { access: can('admin:edit') },
      schema: {
        tags,
        summary: 'Alterar nome, permissões ou status',
        description:
          'Exige a `revision` atual (409 `REVISION_CONFLICT` se divergir). O e-mail é imutável. ' +
          'O proprietário e o próprio usuário não podem ser alterados (403). Suspender encerra todas as sessões do usuário.',
        params: userIdParamsSchema,
        body: updateUserBodySchema,
        response: { 200: userSchema, 404: errorResponseSchema, 409: errorResponseSchema, 422: errorResponseSchema, ...stdErrors },
      },
    },
    async (request) => users.update(requireUser(request), request.params.id, request.body),
  );
};
