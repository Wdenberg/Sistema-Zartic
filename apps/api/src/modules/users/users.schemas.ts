import { z } from 'zod';
import { userRoles, userStatuses } from '../../infra/db/schema/identity.js';
import { cursorSchema, limitSchema } from '../../shared/pagination.js';
import { permissionLevelsSchema, permissionMatrixSchema } from '../access/permissions.js';
import { emailSchema } from '../auth/auth.schemas.js';

const nameSchema = z.string().trim().min(1, 'Informe o nome.').max(120, 'O nome pode ter no máximo 120 caracteres.');

/** `User` de docs/spec/identidade.md. Nunca inclui hash de senha, contadores de falha ou tokens. */
export const userSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    email: z.string(),
    role: z.enum(userRoles),
    status: z.enum(userStatuses),
    permissions: permissionLevelsSchema,
    revision: z.number().int(),
    lastLoginAt: z.iso.datetime().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'User' });
export type UserDto = z.infer<typeof userSchema>;

export const userIdParamsSchema = z.object({ id: z.uuid() });

export const listUsersQuerySchema = z.object({
  status: z.enum(userStatuses).optional(),
  limit: limitSchema,
  cursor: cursorSchema.optional(),
});
export type ListUsersQuery = z.infer<typeof listUsersQuerySchema>;

export const userListSchema = z.object({ items: z.array(userSchema), nextCursor: z.string().nullable() }).meta({ id: 'UserList' });

export const invitationSchema = z
  .object({
    /** `${PUBLIC_APP_URL}/convite#token=...`: o administrador envia ao convidado (v1 sem SMTP). */
    url: z.url(),
    expiresAt: z.iso.datetime(),
  })
  .meta({ id: 'Invitation' });

export const inviteUserBodySchema = z
  .strictObject({
    name: nameSchema,
    email: emailSchema,
    permissions: permissionMatrixSchema,
  })
  .meta({ id: 'InviteUserRequest' });
export type InviteUserInput = z.infer<typeof inviteUserBodySchema>;

export const inviteUserResponseSchema = z.object({ user: userSchema, invitation: invitationSchema }).meta({ id: 'InviteUserResponse' });
export const resendInvitationResponseSchema = z.object({ invitation: invitationSchema }).meta({ id: 'ResendInvitationResponse' });

const EMAIL_IMMUTABLE = 'O e-mail não pode ser alterado. Para trocar, suspenda o usuário e convide outro com o e-mail novo.';

export const updateUserBodySchema = z
  .strictObject({
    revision: z.number().int().min(1),
    name: nameSchema.optional(),
    permissions: permissionMatrixSchema.optional(),
    status: z.enum(['active', 'suspended']).optional(),
    /** RN-01: e-mail imutável. Declarado só para recusar com mensagem clara. */
    email: z.never({ error: EMAIL_IMMUTABLE }).optional(),
  })
  .refine((b) => b.name !== undefined || b.permissions !== undefined || b.status !== undefined, {
    message: 'Informe ao menos um campo para alterar: name, permissions ou status.',
  })
  .meta({ id: 'UpdateUserRequest' });
export type UpdateUserInput = z.infer<typeof updateUserBodySchema>;
