import { and, eq, ne, sql } from 'drizzle-orm';
import type { Database } from '../../infra/db/client.js';
import { customers, operations, organizations, processRuns, syncState } from '../../infra/db/schema/index.js';

/** Setor dos processos de DP (RN-47), o mesmo do catálogo de processos. */
export const PEOPLE_SECTOR = 'DP e RH';
/** Status de etapa concluída (RN-40). */
const DONE_STATUS = 'Concluída';
/**
 * Prazo como a API grava (`toISOString()`, UTC). Comparado como texto em `COLLATE "C"`, que segue a ordem
 * cronológica nesse formato. Prazo em outro formato não conta como atrasado e nunca derruba a consulta (sem cast).
 */
const UTC_ISO_PATTERN = '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{1,6})?Z$';

export interface OverviewCounts {
  activeCustomers: number;
  tasks: number;
  tickets: number;
  failedSyncs: number;
  /** Processos atrasados fora do setor de DP. */
  lateProcesses: number;
  /** Processos atrasados do setor de DP (só para quem tem `peopleProcesses:view`). */
  latePeopleProcesses: number;
}

export interface OverviewRepository {
  counts(organizationId: string, period: string, now: Date): Promise<OverviewCounts>;
}

/** Algum passo não concluído com prazo anterior a `now` (regra "Atrasado" da versão Sites). */
function hasLateStep(now: Date) {
  const steps = sql`case when jsonb_typeof(${processRuns.payload} -> 'steps') = 'array' then ${processRuns.payload} -> 'steps' else '[]'::jsonb end`;
  return sql`exists (
    select 1 from jsonb_array_elements(${steps}) as step
    where (step ->> 'status') is distinct from ${DONE_STATUS}
      and (step ->> 'due') ~ ${UTC_ISO_PATTERN}
      and (step ->> 'due') collate "C" < ${now.toISOString()}
  )`;
}

/**
 * Uma consulta só, com uma contagem por indicador, todas filtradas pela organização e servidas por índices
 * que começam por `organization_id` (planos conferidos com EXPLAIN em `test/integration/overview.test.ts`).
 * Exportada para o teste rodar o EXPLAIN sobre o mesmo SQL que a API executa.
 */
export function overviewCountsQuery(db: Database, organizationId: string, period: string, now: Date) {
  const late = hasLateStep(now);
  const ofPeriod = (kind: 'task' | 'ticket') =>
    db.$count(operations, and(eq(operations.organizationId, organizationId), eq(operations.sourcePeriod, period), eq(operations.kind, kind)));
  return db
    .select({
      activeCustomers: db.$count(customers, and(eq(customers.organizationId, organizationId), eq(customers.active, true))),
      tasks: ofPeriod('task'),
      tickets: ofPeriod('ticket'),
      failedSyncs: db.$count(syncState, and(eq(syncState.organizationId, organizationId), eq(syncState.status, 'failed'))),
      lateProcesses: db.$count(processRuns, and(eq(processRuns.organizationId, organizationId), ne(processRuns.sector, PEOPLE_SECTOR), late)),
      latePeopleProcesses: db.$count(processRuns, and(eq(processRuns.organizationId, organizationId), eq(processRuns.sector, PEOPLE_SECTOR), late)),
    })
    .from(organizations)
    .where(eq(organizations.id, organizationId));
}

const NONE: OverviewCounts = { activeCustomers: 0, tasks: 0, tickets: 0, failedSyncs: 0, lateProcesses: 0, latePeopleProcesses: 0 };

export function createOverviewRepository(db: Database): OverviewRepository {
  return {
    async counts(organizationId, period, now) {
      const [row] = await overviewCountsQuery(db, organizationId, period, now);
      return row ?? NONE;
    },
  };
}
