import { z } from 'zod';
import { importCustomerItemSchema } from '../../customers/customers.schemas.js';

/** Mensagem da versão Sites para credencial ausente. */
export const CREDENTIALS_REQUIRED_MESSAGE = 'Preencha a API Key e o API Token.';
/** Folga sobre o tamanho real das chaves do Auvo; acima disso é recusado (400), nunca cortado. */
export const CREDENTIAL_MAX_LENGTH = 2000;

const credential = z
  .string({ error: (issue) => (issue.input === undefined ? CREDENTIALS_REQUIRED_MESSAGE : 'Informe a credencial como texto.') })
  .trim()
  .min(1, CREDENTIALS_REQUIRED_MESSAGE)
  .max(CREDENTIAL_MAX_LENGTH, `Use no máximo ${CREDENTIAL_MAX_LENGTH} caracteres.`);

export const auvoCredentialsBodySchema = z.strictObject({ apiKey: credential, apiToken: credential }).meta({ id: 'AuvoCredentialsRequest' });
export type AuvoCredentialsInput = z.infer<typeof auvoCredentialsBodySchema>;

/** RN-28: nunca contém as credenciais. */
export const auvoStatusSchema = z
  .object({
    configured: z.boolean(),
    /** Quando a credencial gravada passou no teste de login + consulta de clientes. */
    testedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'AuvoIntegrationStatus' });
export type AuvoStatusDto = z.infer<typeof auvoStatusSchema>;

/** Itens no formato de `POST /api/customers/import` (`source: "auvo"`). Nada é gravado. */
export const auvoCustomersPreviewSchema = z
  .object({
    customers: z.array(importCustomerItemSchema),
    count: z.number().int(),
  })
  .meta({ id: 'AuvoCustomersPreview' });
export type AuvoCustomersPreviewDto = z.infer<typeof auvoCustomersPreviewSchema>;
