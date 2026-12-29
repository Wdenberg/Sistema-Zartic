import type { FastifyReply } from 'fastify';
import { z } from 'zod';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { clearSessionCookies, type CookieNames, setSessionCookies } from '../../infra/http/cookies.js';
import type { CsrfService } from '../../infra/http/csrf.js';
import { errorResponseSchema, stdErrors } from '../../shared/errors.js';
import { authenticated, publicRoute, requireUser } from '../access/guard.plugin.js';
import { acceptInvitationBodySchema, changePasswordBodySchema, loginBodySchema, meResponseSchema, sessionResponseSchema } from './auth.schemas.js';
import type { AuthService, IssuedSession } from './auth.service.js';

export interface AuthRoutesOptions {
  auth: AuthService;
  csrf: CsrfService;
  cookies: CookieNames;
  secureCookies: boolean;
  clock: () => Date;
}

/** Limite específico para endpoints de credencial (além do limite global). */
const credentialRateLimit = { ipRateLimit: { max: 10, timeWindow: '1 minute' } };

export const authRoutes: FastifyPluginAsyncZod<AuthRoutesOptions> = async (app, opts) => {
  const respondWithSession = (reply: FastifyReply, session: IssuedSession) => {
    const csrfToken = opts.csrf.issue(session.sessionId);
    setSessionCookies(reply, opts.cookies, opts.secureCookies, { ...session, csrfToken }, opts.clock());
    return { user: session.user, csrfToken, accessExpiresAt: session.accessExpiresAt.toISOString() };
  };
  const client = (req: { ip: string; headers: Record<string, unknown> }) => ({
    ip: req.ip,
    userAgent: typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null,
  });

  app.post(
    '/login',
    {
      config: { access: publicRoute(), ...credentialRateLimit },
      schema: {
        tags: ['Autenticação'],
        summary: 'Entrar com e-mail e senha',
        description: 'Define os cookies de sessão (access HttpOnly de curta duração, refresh HttpOnly restrito a /api/auth e o cookie CSRF legível).',
        body: loginBodySchema,
        response: { 200: sessionResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => {
      const session = await opts.auth.login(request.body.email, request.body.password, client(request));
      return respondWithSession(reply, session);
    },
  );

  app.post(
    '/refresh',
    {
      config: { access: publicRoute({ csrf: true }), ...credentialRateLimit },
      schema: {
        tags: ['Autenticação'],
        summary: 'Renovar a sessão (rotação do refresh token)',
        description:
          'Usa o cookie de refresh, emite novo access token e um NOVO refresh token (o anterior é invalidado). ' +
          'Reapresentar um refresh já usado revoga a sessão inteira. Exige header X-CSRF-Token. ' +
          '409 `CONFLICT` com `details.reason = refresh_race` indica que outra aba já renovou: espere o cookie CSRF mudar e repita a chamada original uma vez.',
        security: [{ refreshCookie: [], csrfToken: [] }],
        response: { 200: sessionResponseSchema, 409: errorResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => {
      try {
        const session = await opts.auth.refresh(request.cookies[opts.cookies.refresh], client(request));
        return respondWithSession(reply, session);
      } catch (error) {
        const code = (error as { code?: string }).code;
        if (code === 'SESSION_REVOKED' || code === 'UNAUTHENTICATED') clearSessionCookies(reply, opts.cookies, opts.secureCookies);
        throw error;
      }
    },
  );

  app.post(
    '/logout',
    {
      config: { access: publicRoute({ csrf: true }) },
      schema: {
        tags: ['Autenticação'],
        summary: 'Encerrar a sessão',
        description: 'Revoga a família de refresh tokens da sessão e limpa os cookies.',
        security: [{ refreshCookie: [], csrfToken: [] }],
        response: { 204: z.null().describe('Sessão encerrada'), ...stdErrors },
      },
    },
    async (request, reply) => {
      await opts.auth.logout(request.cookies[opts.cookies.refresh]);
      clearSessionCookies(reply, opts.cookies, opts.secureCookies);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/invitations/accept',
    {
      config: { access: publicRoute(), ...credentialRateLimit },
      schema: {
        tags: ['Autenticação'],
        summary: 'Aceitar convite e definir a senha',
        description: 'Consome o token do link de convite, define a senha (argon2id), ativa o usuário e já inicia a sessão.',
        body: acceptInvitationBodySchema,
        response: { 200: sessionResponseSchema, ...stdErrors },
      },
    },
    async (request, reply) => {
      const session = await opts.auth.acceptInvitation(request.body.token, request.body.password, client(request));
      return respondWithSession(reply, session);
    },
  );

  app.post(
    '/password',
    {
      config: { access: authenticated(), ...credentialRateLimit },
      schema: {
        tags: ['Autenticação'],
        summary: 'Trocar a própria senha',
        description:
          'Confere a senha atual e grava a nova (RNF-02). A sessão atual continua; as outras sessões do usuário são encerradas. ' +
          'Senha atual errada → 400 com `details.fields` em `body.currentPassword` e conta para o bloqueio da conta (5 falhas → 429 por 15 min).',
        body: changePasswordBodySchema,
        response: { 204: z.null().describe('Senha alterada'), ...stdErrors },
      },
    },
    async (request, reply) => {
      await opts.auth.changePassword(requireUser(request), request.body);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/me',
    {
      config: { access: authenticated() },
      schema: {
        tags: ['Autenticação'],
        summary: 'Usuário autenticado e escopos efetivos',
        response: { 200: meResponseSchema, ...stdErrors },
      },
    },
    async (request) => {
      const p = requireUser(request);
      return {
        user: { id: p.userId, organizationId: p.organizationId, name: p.name, email: p.email, role: p.role },
        scopes: [...p.scopes].sort(),
      };
    },
  );
};
