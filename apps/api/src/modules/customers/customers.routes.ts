import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { stdErrors } from '../../shared/errors.js';
import { can, canAny, requireUser } from '../access/guard.plugin.js';
import {
  createCustomerBodySchema,
  customerListSchema,
  customerSchema,
  importCustomersBodySchema,
  importCustomersResponseSchema,
  listCustomersQuerySchema,
} from './customers.schemas.js';
import type { CustomersService } from './customers.service.js';

export interface CustomersRoutesOptions {
  customers: CustomersService;
}

/** Até 1000 clientes com todos os campos no limite cabem com folga; o padrão da API é 2 MiB (SPEC §8.1). */
export const IMPORT_BODY_LIMIT_BYTES = 4 * 1024 * 1024;

const tags = ['Clientes'];

/** `/api/customers` — docs/spec/clientes.md, RF-20–22. */
export const customersRoutes: FastifyPluginAsyncZod<CustomersRoutesOptions> = async (app, { customers }) => {
  app.get(
    '',
    {
      config: { access: canAny('customers:view', 'reports:view') },
      schema: {
        tags,
        summary: 'Listar clientes',
        description:
          'Ordenado por nome. `q` busca parte do nome ou da cidade, sem diferenciar maiúsculas nem acentos, parte do documento (só dígitos também acham o formatado) ou o `sourceId` exato. ' +
          'Paginação por cursor opaco: repita a chamada com `cursor = nextCursor` até ele vir `null`.',
        querystring: listCustomersQuerySchema,
        response: { 200: customerListSchema, ...stdErrors },
      },
    },
    async (request) => customers.list(requireUser(request), request.query),
  );

  app.post(
    '',
    {
      config: { access: can('customers:edit') },
      schema: {
        tags,
        summary: 'Cadastrar cliente manual',
        description: 'Cria um cliente com `source = manual`. `active` ausente = ativo. Textos vazios ficam sem valor.',
        body: createCustomerBodySchema,
        response: { 201: customerSchema, ...stdErrors },
      },
    },
    async (request, reply) => reply.code(201).send(await customers.create(requireUser(request), request.body)),
  );

  app.post(
    '/import',
    {
      config: { access: can('customers:edit') },
      bodyLimit: IMPORT_BODY_LIMIT_BYTES,
      schema: {
        tags,
        summary: 'Importar clientes (CSV ou Auvo)',
        description:
          'De 1 a 1000 clientes, todos com `name` e `sourceId`. Atualiza (upsert) por `source` + `sourceId` dentro da organização; ' +
          'documento igual não mescla clientes (RN-21). IDs repetidos no lote recusam o lote inteiro (400 com `details.duplicates`). ' +
          'Tudo ou nada: o lote é gravado numa única transação. `updated` conta só os clientes que mudaram. ' +
          'Item sem `attributes` preserva os já gravados; com `attributes`, mesmo vazio, substitui.',
        body: importCustomersBodySchema,
        response: { 200: importCustomersResponseSchema, ...stdErrors },
      },
    },
    async (request) => customers.import(requireUser(request), request.body),
  );
};
