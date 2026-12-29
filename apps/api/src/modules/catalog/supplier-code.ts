import { sql } from 'drizzle-orm';
import type { DbOrTx } from '../../infra/db/client.js';
import { supplierCodeCounters } from '../../infra/db/schema/index.js';

/** `001/26`; acima de 999, `1000/26` (RN-139). */
export const formatSupplierCode = (year: number, seq: number) => `${String(seq).padStart(3, '0')}/${String(year % 100).padStart(2, '0')}`;

/** Reserva `count` números seguidos do ano e devolve o primeiro. O contador fica travado até o fim da transação. */
export async function reserveSupplierCodes(db: DbOrTx, organizationId: string, year: number, count: number): Promise<number> {
  const [row] = await db
    .insert(supplierCodeCounters)
    .values({ organizationId, year, lastSeq: count })
    .onConflictDoUpdate({ target: [supplierCodeCounters.organizationId, supplierCodeCounters.year], set: { lastSeq: sql`${supplierCodeCounters.lastSeq} + ${count}` } })
    .returning({ last: supplierCodeCounters.lastSeq });
  if (!row) throw new Error('insert_returned_no_rows');
  return row.last - count + 1;
}
