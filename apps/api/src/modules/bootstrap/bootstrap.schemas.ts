import { z } from 'zod';
import { emailSchema } from '../auth/auth.schemas.js';

export const createOwnerInputSchema = z.object({
  organizationName: z.string().trim().min(1, 'Informe o nome da organização.').max(160),
  name: z.string().trim().min(1, 'Informe o nome do proprietário.').max(120),
  email: emailSchema,
});
export type CreateOwnerInput = z.input<typeof createOwnerInputSchema>;
