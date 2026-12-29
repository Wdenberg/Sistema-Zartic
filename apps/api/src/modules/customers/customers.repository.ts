import { and, asc, eq, ilike, or, sql, type SQL } from 'drizzle-orm';
import { containsFolded, escapeLike } from '../../infra/db/search.js';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { customers } from '../../infra/db/schema/index.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';
import type { CustomerSource, ImportSource } from './customers.schemas.js';

export interface CustomerRecord {
  id: string;
  organizationId: string;
  source: CustomerSource;
  sourceId: string | null;
  name: string;
  document: string;
  active: boolean;
  address: string | null;
  city: string | null;
  contact: string | null;
  email: string | null;
  phone: string | null;
  attributes: Record<string, unknown>;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Campos gravados, já normalizados pelo service (texto vazio → `null`; `document` vazio → `''`). */
export interface CustomerValues {
  name: string;
  document: string;
  active: boolean;
  address: string | null;
  city: string | null;
  contact: string | null;
  email: string | null;
  phone: string | null;
  attributes: Record<string, string>;
}

/** Linha da importação. `keepAttributes`: o item veio sem `attributes`, e a atualização preserva os já gravados (D9). */
export type ImportedCustomerRow = CustomerValues & { sourceId: string; keepAttributes: boolean };

export interface ListCustomersFilter {
  /** Texto já escapado para LIKE é responsabilidade do repositório; aqui vem o termo cru. */
  q?: string;
  active?: boolean;
  take: number;
  /** Chave da última linha da página anterior: ordenação por `(name, id)`. */
  after?: { name: string; id: string };
}

export interface CustomersRepository {
  list(organizationId: string, filter: ListCustomersFilter): Promise<CustomerRecord[]>;
  insertManual(organizationId: string, values: CustomerValues, at: Date): Promise<CustomerRecord>;
  /**
   * RN-21: upsert por (organization_id, source, source_id), em blocos de até 500 linhas.
   * Linhas iguais ao que já está gravado não são atualizadas (não contam e não mudam a `revision`).
   */
  upsertImported(organizationId: string, source: ImportSource, rows: ImportedCustomerRow[], at: Date): Promise<{ created: number; updated: number }>;
}

export interface CustomersTxScope {
  repo: CustomersRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

export interface CustomersUnitOfWork {
  repo: CustomersRepository;
  run<T>(fn: (scope: CustomersTxScope) => Promise<T>): Promise<T>;
}

/** Linhas por INSERT ... ON CONFLICT (13 parâmetros por linha, bem abaixo do limite de 65.535). */
export const UPSERT_CHUNK_SIZE = 500;

const columns = {
  id: customers.id,
  organizationId: customers.organizationId,
  source: customers.source,
  sourceId: customers.sourceId,
  name: customers.name,
  document: customers.document,
  active: customers.active,
  address: customers.address,
  city: customers.city,
  contact: customers.contact,
  email: customers.email,
  phone: customers.phone,
  attributes: customers.attributes,
  revision: customers.revision,
  createdAt: customers.createdAt,
  updatedAt: customers.updatedAt,
};

/** Colunas (SQL) que o import substitui; a comparação evita atualizar (e versionar) linhas idênticas. */
const IMPORTED_COLUMNS = ['name', 'document', 'active', 'address', 'city', 'contact', 'email', 'phone', 'attributes'] as const;
const IMPORTED_COLUMNS_KEEPING_ATTRIBUTES = IMPORTED_COLUMNS.filter((c) => c !== 'attributes');

export class DrizzleCustomersRepository implements CustomersRepository {
  constructor(private readonly db: DbOrTx) {}

  async list(organizationId: string, filter: ListCustomersFilter) {
    const conditions: SQL[] = [eq(customers.organizationId, organizationId)];
    if (filter.active !== undefined) conditions.push(eq(customers.active, filter.active));
    if (filter.q) {
      const pattern = `%${escapeLike(filter.q)}%`;
      const matches: SQL[] = [
        containsFolded(customers.name, filter.q),
        containsFolded(customers.city, filter.q),
        ilike(customers.document, pattern),
        // D8: o ID de origem (o do Auvo ou o do CSV) só casa inteiro, como o número da OS em Atendimentos.
        eq(customers.sourceId, filter.q),
      ];
      // "12345678" acha "12.345.678/0001-90": compara só os dígitos do documento.
      const digits = filter.q.replace(/\D/g, '');
      if (digits.length >= 3) matches.push(sql`regexp_replace(${customers.document}, '[^0-9]', '', 'g') like ${`%${digits}%`}`);
      const any = or(...matches);
      if (any) conditions.push(any);
    }
    // Comparação de tupla: usa ix_customers__organization_id_name e é estável com nomes repetidos.
    if (filter.after) conditions.push(sql`(${customers.name}, ${customers.id}) > (${filter.after.name}, ${filter.after.id}::uuid)`);
    const rows = await this.db
      .select(columns)
      .from(customers)
      .where(and(...conditions))
      .orderBy(asc(customers.name), asc(customers.id))
      .limit(filter.take);
    return rows as CustomerRecord[];
  }

  async insertManual(organizationId: string, values: CustomerValues, at: Date) {
    const [created] = await this.db
      .insert(customers)
      .values({ organizationId, source: 'manual', sourceId: null, ...values, createdAt: at, updatedAt: at })
      .returning(columns);
    if (!created) throw new Error('insert_returned_no_rows');
    return created as CustomerRecord;
  }

  async upsertImported(organizationId: string, source: ImportSource, rows: ImportedCustomerRow[], at: Date) {
    // O SET vale para o INSERT inteiro: quem preserva `attributes` vai num comando separado de quem substitui.
    const replaced = await this.upsertRows(organizationId, source, rows.filter((r) => !r.keepAttributes), at, IMPORTED_COLUMNS);
    const kept = await this.upsertRows(organizationId, source, rows.filter((r) => r.keepAttributes), at, IMPORTED_COLUMNS_KEEPING_ATTRIBUTES);
    return { created: replaced.created + kept.created, updated: replaced.updated + kept.updated };
  }

  private async upsertRows(organizationId: string, source: ImportSource, rows: ImportedCustomerRow[], at: Date, compared: readonly string[]) {
    let created = 0;
    let updated = 0;
    for (let i = 0; i < rows.length; i += UPSERT_CHUNK_SIZE) {
      const chunk = rows.slice(i, i + UPSERT_CHUNK_SIZE);
      const result = await this.db
        .insert(customers)
        .values(chunk.map(({ keepAttributes: _, ...r }) => ({ organizationId, source, ...r, createdAt: at, updatedAt: at })))
        .onConflictDoUpdate({
          // Alvo = índice parcial uq_customers__organization_id_source_source_id (CNPJ igual não mescla: RN-21).
          target: [customers.organizationId, customers.source, customers.sourceId],
          targetWhere: sql`${customers.sourceId} is not null`,
          set: {
            name: sql`excluded.name`,
            document: sql`excluded.document`,
            active: sql`excluded.active`,
            address: sql`excluded.address`,
            city: sql`excluded.city`,
            contact: sql`excluded.contact`,
            email: sql`excluded.email`,
            phone: sql`excluded.phone`,
            ...(compared.includes('attributes') ? { attributes: sql`excluded.attributes` } : {}),
            revision: sql.raw(`"customers"."revision" + 1`),
            updatedAt: sql`excluded.updated_at`,
          },
          setWhere: sql.raw(`(${compared.map((c) => `"customers"."${c}"`).join(', ')}) is distinct from (${compared.map((c) => `excluded.${c}`).join(', ')})`),
        })
        // xmax = 0 → linha inserida; senão, atualizada. Linhas iguais (setWhere falso) não voltam.
        .returning({ inserted: sql<boolean>`(xmax = 0)` });
      for (const r of result) {
        if (r.inserted) created++;
        else updated++;
      }
    }
    return { created, updated };
  }
}

export function createCustomersUnitOfWork(db: Database): CustomersUnitOfWork {
  return {
    repo: new DrizzleCustomersRepository(db),
    run: (fn) =>
      db.transaction((tx) => fn({ repo: new DrizzleCustomersRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
