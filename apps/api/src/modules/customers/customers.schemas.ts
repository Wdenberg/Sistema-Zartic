import { z } from 'zod';
import { cursorSchema, limitSchema } from '../../shared/pagination.js';

/** Limites da versão Sites (RF-22). Texto acima do limite é recusado (400), nunca cortado em silêncio. */
export const CUSTOMER_LIMITS = { name: 250, document: 30, sourceId: 80, text: 250, attributes: 20, attributeKey: 60, attributeValue: 250 } as const;
export const IMPORT_MAX_CUSTOMERS = 1000;

/** Mensagens da versão Sites (RN-20), preservadas. */
export const IMPORT_COUNT_MESSAGE = 'Informe de 1 a 1000 clientes por importação.';
export const NAME_REQUIRED_MESSAGE = 'Todo cliente precisa ter nome.';
export const SOURCE_ID_REQUIRED_MESSAGE = 'A importação exige um ID por cliente.';
export const DUPLICATES_MESSAGE = 'A importação contém IDs repetidos. Corrija antes de salvar.';

export const customerSources = ['manual', 'csv', 'auvo'] as const;
export type CustomerSource = (typeof customerSources)[number];
export const importSources = ['csv', 'auvo'] as const;
export type ImportSource = (typeof importSources)[number];

const tooLong = (max: number) => `Use no máximo ${max} caracteres.`;
const text = (max: number) => z.string().trim().max(max, tooLong(max));

const nameSchema = z
  .string({ error: (issue) => (issue.input === undefined ? NAME_REQUIRED_MESSAGE : 'Informe o nome como texto.') })
  .trim()
  .min(1, NAME_REQUIRED_MESSAGE)
  .max(CUSTOMER_LIMITS.name, tooLong(CUSTOMER_LIMITS.name));

const sourceIdSchema = z
  .string({ error: (issue) => (issue.input === undefined ? SOURCE_ID_REQUIRED_MESSAGE : 'Informe o ID como texto.') })
  .trim()
  .min(1, SOURCE_ID_REQUIRED_MESSAGE)
  .max(CUSTOMER_LIMITS.sourceId, tooLong(CUSTOMER_LIMITS.sourceId));

/** Campos sem coluna própria (ex.: colunas extras do CSV, `externalId` do Auvo). Texto simples, com limites. */
const attributesSchema = z
  .record(z.string().min(1).max(CUSTOMER_LIMITS.attributeKey), text(CUSTOMER_LIMITS.attributeValue))
  .refine((o) => Object.keys(o).length <= CUSTOMER_LIMITS.attributes, `Use no máximo ${CUSTOMER_LIMITS.attributes} atributos extras.`);

/** Campos do cadastro (manual e importação). Ausente ou vazio = sem valor. */
const customerFields = {
  name: nameSchema,
  document: text(CUSTOMER_LIMITS.document).optional(),
  active: z.boolean().optional(),
  address: text(CUSTOMER_LIMITS.text).optional(),
  city: text(CUSTOMER_LIMITS.text).optional(),
  contact: text(CUSTOMER_LIMITS.text).optional(),
  email: text(CUSTOMER_LIMITS.text).optional(),
  phone: text(CUSTOMER_LIMITS.text).optional(),
  attributes: attributesSchema.optional(),
};

export const createCustomerBodySchema = z.strictObject(customerFields).meta({ id: 'CreateCustomerRequest' });
export type CreateCustomerInput = z.infer<typeof createCustomerBodySchema>;

export const importCustomerItemSchema = z.strictObject({ sourceId: sourceIdSchema, ...customerFields }).meta({ id: 'ImportCustomerItem' });
export type ImportCustomerItem = z.infer<typeof importCustomerItemSchema>;

export const importCustomersBodySchema = z
  .strictObject({
    source: z.enum(importSources),
    customers: z
      .array(importCustomerItemSchema, { error: (issue) => (issue.input === undefined ? IMPORT_COUNT_MESSAGE : 'Envie a lista de clientes.') })
      .min(1, IMPORT_COUNT_MESSAGE)
      .max(IMPORT_MAX_CUSTOMERS, IMPORT_COUNT_MESSAGE),
  })
  .meta({ id: 'ImportCustomersRequest' });
export type ImportCustomersInput = z.infer<typeof importCustomersBodySchema>;

export const importCustomersResponseSchema = z
  .object({
    /** Clientes novos. */
    created: z.number().int(),
    /** Clientes existentes que mudaram. Os iguais ao que já estava gravado não contam nem mudam a `revision`. */
    updated: z.number().int(),
    /** Clientes no lote. */
    total: z.number().int(),
  })
  .meta({ id: 'ImportCustomersResult' });
export type ImportCustomersResult = z.infer<typeof importCustomersResponseSchema>;

/** `Customer` de docs/spec/clientes.md. */
export const customerSchema = z
  .object({
    id: z.uuid(),
    source: z.enum(customerSources),
    sourceId: z.string().nullable(),
    name: z.string(),
    document: z.string(),
    active: z.boolean(),
    address: z.string().nullable(),
    city: z.string().nullable(),
    contact: z.string().nullable(),
    email: z.string().nullable(),
    phone: z.string().nullable(),
    attributes: z.record(z.string(), z.unknown()),
    revision: z.number().int(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'Customer' });
export type CustomerDto = z.infer<typeof customerSchema>;

export const listCustomersQuerySchema = z.object({
  /** Parte do nome, da cidade (sem diferenciar maiúsculas nem acentos) ou do documento, ou o ID de origem exato. Só dígitos também acha CNPJ/CPF formatado. */
  q: z.string().trim().max(120, tooLong(120)).optional(),
  active: z.enum(['true', 'false']).transform((v) => v === 'true').optional(),
  limit: limitSchema,
  cursor: cursorSchema.optional(),
});
export type ListCustomersQuery = z.infer<typeof listCustomersQuerySchema>;

export const customerListSchema = z.object({ items: z.array(customerSchema), nextCursor: z.string().nullable() }).meta({ id: 'CustomerList' });
