import { z } from 'zod';
import { userRoles } from '../../infra/db/schema/identity.js';
import { permissionLevelsSchema } from '../access/permissions.js';

export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .pipe(z.email('Informe um e-mail válido.'));

export const loginBodySchema = z
  .object({
    email: emailSchema,
    // Sem regra de composição no login: só limita o tamanho para não gastar CPU com argon2 à toa.
    password: z.string().min(1, 'Informe a senha.').max(128),
  })
  .meta({ id: 'LoginRequest' });

export const acceptInvitationBodySchema = z
  .object({
    token: z.string().min(20).max(200),
    password: z.string().min(1).max(128),
  })
  .meta({ id: 'AcceptInvitationRequest' });

export const changePasswordBodySchema = z
  .strictObject({
    // Só o tamanho: a política (RNF-02) é conferida no caso de uso, que conhece o e-mail e a senha atual.
    currentPassword: z.string().min(1, 'Informe a senha atual.').max(128),
    newPassword: z.string().min(1, 'Informe a senha nova.').max(128),
  })
  .meta({ id: 'ChangePasswordRequest' });

export const publicUserSchema = z
  .object({
    id: z.uuid(),
    organizationId: z.uuid(),
    name: z.string(),
    email: z.string(),
    role: z.enum(userRoles),
    permissions: permissionLevelsSchema,
  })
  .meta({ id: 'PublicUser' });

export const sessionResponseSchema = z
  .object({
    user: publicUserSchema,
    /** Também está no cookie; devolvido para o front não precisar ler cookie logo após o login. */
    csrfToken: z.string(),
    accessExpiresAt: z.iso.datetime(),
  })
  .meta({ id: 'SessionResponse' });

export const meResponseSchema = z
  .object({
    user: z.object({
      id: z.uuid(),
      organizationId: z.uuid(),
      name: z.string(),
      email: z.string(),
      role: z.enum(userRoles),
    }),
    scopes: z.array(z.string()),
  })
  .meta({ id: 'MeResponse' });
