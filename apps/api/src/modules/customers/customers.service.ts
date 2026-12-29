import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { CacheKeys, CacheTtl, type Cache } from '../../infra/cache/cache.js';
import { Errors } from '../../shared/errors.js';
import { decodeCursor, toPage, type Page } from '../../shared/pagination.js';
import type { UserPrincipal } from '../access/principal.js';
import type { CustomerRecord, CustomerValues, CustomersUnitOfWork } from './customers.repository.js';
import {
  DUPLICATES_MESSAGE,
  type CreateCustomerInput,
  type CustomerDto,
  type ImportCustomerItem,
  type ImportCustomersInput,
  type ImportCustomersResult,
  type ListCustomersQuery,
} from './customers.schemas.js';

export function toCustomerDto(c: CustomerRecord): CustomerDto {
  return {
    id: c.id,
    source: c.source,
    sourceId: c.sourceId,
    name: c.name,
    document: c.document,
    active: c.active,
    address: c.address,
    city: c.city,
    contact: c.contact,
    email: c.email,
    phone: c.phone,
    attributes: c.attributes,
    revision: c.revision,
    createdAt: c.createdAt.toISOString(),
    updatedAt: c.updatedAt.toISOString(),
  };
}

const orNull = (v: string | undefined) => (v ? v : null);

/** Entrada validada (Zod já aparou os textos) → valores das colunas. Vazio vira `null`; `active` ausente = ativo (Sites). */
export function toCustomerValues(input: CreateCustomerInput | ImportCustomerItem): CustomerValues {
  return {
    name: input.name,
    document: input.document ?? '',
    active: input.active !== false,
    address: orNull(input.address),
    city: orNull(input.city),
    contact: orNull(input.contact),
    email: orNull(input.email),
    phone: orNull(input.phone),
    attributes: input.attributes ?? {},
  };
}

/** RN-20: IDs de origem repetidos no lote (cada um uma vez, na ordem em que aparecem). */
export function findDuplicateSourceIds(items: readonly { sourceId: string }[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const { sourceId } of items) {
    if (seen.has(sourceId)) duplicates.add(sourceId);
    seen.add(sourceId);
  }
  return [...duplicates];
}

/** Lista devolvida em `details.duplicates` (o lote inteiro é recusado de qualquer forma). */
const MAX_REPORTED_DUPLICATES = 50;

const uuidSchema = z.uuid();

/** Casos de uso de clientes (docs/spec/clientes.md, RF-20–22, RN-20–21). */
export class CustomersService {
  constructor(
    private readonly uow: CustomersUnitOfWork,
    private readonly cache: Cache,
    private readonly clock: () => Date = () => new Date(),
  ) {}

  async list(actor: UserPrincipal, query: ListCustomersQuery): Promise<Page<CustomerDto>> {
    let after: { name: string; id: string } | undefined;
    if (query.cursor) {
      const [name, id] = decodeCursor(query.cursor, 2) as [string, string];
      if (!uuidSchema.safeParse(id).success) throw Errors.validation('Cursor de paginação inválido. Recomece a listagem.');
      after = { name, id };
    }
    const rows = await this.uow.repo.list(actor.organizationId, { q: query.q || undefined, active: query.active, take: query.limit + 1, after });
    const page = toPage(rows, query.limit, (c) => [c.name, c.id]);
    return { items: page.items.map(toCustomerDto), nextCursor: page.nextCursor };
  }

  /** RF-21: cadastro manual. Não há unicidade: dois cadastros manuais com o mesmo nome são clientes distintos. */
  async create(actor: UserPrincipal, input: CreateCustomerInput): Promise<CustomerDto> {
    const now = this.clock();
    const created = await this.uow.run(async ({ repo, audit }) => {
      const row = await repo.insertManual(actor.organizationId, toCustomerValues(input), now);
      await audit(actor, {
        action: 'customer.created',
        entityType: 'customer',
        entityId: row.id,
        after: { name: row.name, document: row.document, active: row.active, source: 'manual' },
      });
      return row;
    });
    // Depois do commit (AGENTS §4.6): a visão geral conta clientes.
    await this.cache.del(CacheKeys.overview(actor.organizationId));
    return toCustomerDto(created);
  }

  /** RF-22: importação em lote com upsert (RN-20/21). Tudo ou nada: uma transação para o lote inteiro. */
  async import(actor: UserPrincipal, input: ImportCustomersInput): Promise<ImportCustomersResult> {
    // Quantidade, nome e sourceId já foram validados pelo schema (RN-20). Falta a regra que depende do lote.
    const duplicates = findDuplicateSourceIds(input.customers);
    if (duplicates.length) {
      throw Errors.validation(DUPLICATES_MESSAGE, { duplicates: duplicates.slice(0, MAX_REPORTED_DUPLICATES), duplicateCount: duplicates.length });
    }

    const now = this.clock();
    const rows = input.customers.map((c) => ({ ...toCustomerValues(c), sourceId: c.sourceId, keepAttributes: c.attributes === undefined }));
    const result = await this.uow.run(async ({ repo, audit }) => {
      const counts = await repo.upsertImported(actor.organizationId, input.source, rows, now);
      const summary = { ...counts, total: rows.length };
      // Só contagens e origem: a lista de clientes não vai para a auditoria (ADR-007).
      await audit(actor, { action: 'customer.imported', entityType: 'customer', after: { source: input.source, ...summary } });
      return summary;
    });
    await this.cache.del(CacheKeys.overview(actor.organizationId));
    // A importação pode trocar o nome de um cliente, e o relatório pronto mostra o nome.
    await this.cache.set(CacheKeys.reportDataVersion(actor.organizationId), randomUUID(), CacheTtl.reportDataVersion, { retry: true });
    return result;
  }
}
