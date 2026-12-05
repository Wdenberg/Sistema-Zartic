import { z } from 'zod';
import { scopeSchema } from '../access/permissions.js';
import { emailSchema } from '../auth/auth.schemas.js';

export const createOwnerInputSchema = z.object({
  organizationName: z.string().trim().min(1, 'Informe o nome da organização.').max(160),
  name: z.string().trim().min(1, 'Informe o nome do proprietário.').max(120),
  email: emailSchema,
});
export type CreateOwnerInput = z.input<typeof createOwnerInputSchema>;

export const createServiceAccountInputSchema = z.object({
  organizationId: z.uuid('Informe o id (UUID) da organização.'),
  name: z.string().trim().min(1, 'Informe o nome da conta de serviço.').max(120),
  scopes: z
    .array(scopeSchema)
    .min(1, 'Informe ao menos um escopo.')
    .max(32)
    .refine((s) => new Set(s).size === s.length, 'Escopos repetidos.'),
  expiresInDays: z.number().int().min(1).max(3650).optional(),
});
/** Entrada ainda não validada (vem da linha de comando): o service valida com o schema acima. */
export interface CreateServiceAccountInput {
  organizationId: string;
  name: string;
  scopes: string[];
  expiresInDays?: number;
}
