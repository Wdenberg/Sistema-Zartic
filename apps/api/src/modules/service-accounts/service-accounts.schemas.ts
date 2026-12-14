import { z } from 'zod';
import { scopeSchema } from '../access/permissions.js';

export const serviceAccountStatuses = ['active', 'revoked'] as const;

/** Validade máxima de uma chave: 10 anos (o mesmo teto do CLI). */
export const SERVICE_ACCOUNT_MAX_DAYS = 3650;

const nameSchema = z.string().trim().min(1, 'Informe o nome da conta de serviço.').max(120, 'O nome pode ter no máximo 120 caracteres.');

const scopesSchema = z
  .array(scopeSchema)
  .min(1, 'Informe ao menos um escopo.')
  .max(32, 'Informe no máximo 32 escopos.')
  .refine((s) => new Set(s).size === s.length, 'Escopos repetidos.');

/** `ServiceAccount` de docs/spec/identidade.md. Nunca inclui a chave nem o hash dela. */
export const serviceAccountSchema = z
  .object({
    id: z.uuid(),
    name: z.string(),
    /** Parte pública da chave (`zsk_<keyPrefix>_…`): só identifica qual chave está em uso; não autentica. */
    keyPrefix: z.string(),
    scopes: z.array(z.string()),
    status: z.enum(serviceAccountStatuses),
    expiresAt: z.iso.datetime().nullable(),
    lastUsedAt: z.iso.datetime().nullable(),
    revokedAt: z.iso.datetime().nullable(),
    createdBy: z.uuid().nullable(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'ServiceAccount' });
export type ServiceAccountDto = z.infer<typeof serviceAccountSchema>;

export const serviceAccountListSchema = z.object({ items: z.array(serviceAccountSchema) }).meta({ id: 'ServiceAccountList' });

export const serviceAccountIdParamsSchema = z.object({ id: z.uuid() });

export const createServiceAccountBodySchema = z
  .strictObject({
    name: nameSchema,
    scopes: scopesSchema,
    /** ISO-8601. Precisa estar no futuro e em até 10 anos (checado no service, que conhece o relógio). */
    expiresAt: z.iso.datetime({ offset: true }).optional(),
  })
  .meta({ id: 'CreateServiceAccountRequest' });
export type CreateServiceAccountInput = z.infer<typeof createServiceAccountBodySchema>;

export const createServiceAccountResponseSchema = z
  .object({
    serviceAccount: serviceAccountSchema,
    /** `zsk_<prefixo>_<segredo>`. Exibida UMA ÚNICA VEZ: guarde num cofre de segredos. */
    key: z.string(),
  })
  .meta({ id: 'CreateServiceAccountResponse' });

/** Entrada do CLI `service-account:create` (vem da linha de comando, ainda não validada). */
export const createServiceAccountCliSchema = z.object({
  organizationId: z.uuid('Informe o id (UUID) da organização.'),
  name: nameSchema,
  scopes: scopesSchema,
  expiresInDays: z.number().int().min(1).max(SERVICE_ACCOUNT_MAX_DAYS).optional(),
});
export interface CreateServiceAccountCliInput {
  organizationId: string;
  name: string;
  scopes: string[];
  expiresInDays?: number;
}
