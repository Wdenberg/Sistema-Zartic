import { and, desc, eq, inArray, or, sql, type SQL } from 'drizzle-orm';
import { containsFolded } from '../../infra/db/search.js';
import type { Database, DbOrTx } from '../../infra/db/client.js';
import { recruitmentItems } from '../../infra/db/schema/index.js';
import { auditService, type AuditActor, type AuditEntry } from '../audit/audit.service.js';
import { RADIUS_KM, type Base, type CandidateStatus, type DistanceGroup, type RecruitmentKind, type TriageCriterion } from './recruitment.schemas.js';

export interface RecruitmentItemRecord {
  kind: RecruitmentKind;
  id: string;
  /** jsonb cru: o service valida pelo schema do tipo antes de usar. */
  payload: unknown;
  revision: number;
  createdAt: Date;
  updatedAt: Date;
  /** `updated_at` em UTC com microssegundos, para o cursor (o `Date` do JS só tem milissegundos). */
  cursorAt: string;
}

/** Linha inserida (sem o payload, que o service já tem). */
export type InsertedItem = Omit<RecruitmentItemRecord, 'payload'>;

export interface NewRecruitmentItem {
  kind: RecruitmentKind;
  id: string;
  payload: unknown;
}

export interface ListItemsFilter {
  kinds: readonly RecruitmentKind[];
  take: number;
  /** Chave da última linha da página anterior: ordenação por `(updated_at desc, kind desc, id desc)`. */
  before?: { at: string; kind: string; id: string };
}

/** RF-62: filtros da triagem. A base decide o grupo de distância (RN-54). */
export interface TriageFilter {
  /** RF-65: termo cru, procurado em nome, local, resumo e e-mail; o repositório escapa os curingas. */
  q?: string;
  base: Base;
  selection?: string;
  reviewStatus?: CandidateStatus;
  criterion?: TriageCriterion;
  /** Só este candidato (a janela e o "Recarregar" do 409). */
  id?: string;
}

/** Posição na ordem: a página começa em `offset` e traz até `take` linhas. */
export interface PositionPage {
  offset: number;
  take: number;
}

/** Candidato com a pontuação e o grupo de distância calculados no banco (RN-54). */
export interface TriageRecord extends RecruitmentItemRecord {
  score: number;
  distanceGroup: DistanceGroup;
}

export interface TriageCounts {
  total: number;
  stable: number;
  directOperations: number;
  distancePending: number;
}

export interface RecruitmentRepository {
  list(organizationId: string, filter: ListItemsFilter): Promise<RecruitmentItemRecord[]>;
  find(organizationId: string, kind: RecruitmentKind, id: string): Promise<RecruitmentItemRecord | null>;
  /**
   * `INSERT ... ON CONFLICT DO NOTHING` pela PK (organização, tipo, id): o que já existe fica como está (RN-50, RN-53).
   * Devolve só as linhas inseridas.
   */
  insertIfAbsent(organizationId: string, items: readonly NewRecruitmentItem[], at: Date): Promise<InsertedItem[]>;
  /** RF-62: candidatos na ordem da RN-54 (grupo de distância ↑, pontuação ↓, nome ↑, id ↑). */
  triage(organizationId: string, filter: TriageFilter, page: PositionPage): Promise<TriageRecord[]>;
  /** RF-63: contadores dos candidatos da seleção (ou de todas). */
  triageCounts(organizationId: string, filter: { base: Base; selection?: string }): Promise<TriageCounts>;
  /** RF-64: avaliações em ordem vaga ↑, nota ↓, nome ↑, id ↑. */
  assessments(organizationId: string, filter: { role?: string }, page: PositionPage): Promise<RecruitmentItemRecord[]>;
  /** Grava só se a `revision` for a esperada (RN-51). `null` se divergiu ou o item não existe. */
  update(organizationId: string, kind: RecruitmentKind, id: string, revision: number, payload: unknown, at: Date): Promise<RecruitmentItemRecord | null>;
}

export interface RecruitmentTxScope {
  repo: RecruitmentRepository;
  audit(actor: AuditActor, entry: AuditEntry): Promise<void>;
}

export interface RecruitmentUnitOfWork {
  repo: RecruitmentRepository;
  run<T>(fn: (scope: RecruitmentTxScope) => Promise<T>): Promise<T>;
}

/** Linhas por INSERT. Cada candidato pode ter dezenas de KB de texto; o lote inteiro cabe em 4 MiB. */
export const INSERT_CHUNK_SIZE = 100;

const meta = {
  kind: recruitmentItems.kind,
  id: recruitmentItems.id,
  revision: recruitmentItems.revision,
  createdAt: recruitmentItems.createdAt,
  updatedAt: recruitmentItems.updatedAt,
  cursorAt: sql<string>`to_char(${recruitmentItems.updatedAt} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
};
const columns = { ...meta, payload: recruitmentItems.payload };

/*
 * RN-54, a única implementação da regra de triagem (a tela e o CSV leem o resultado). O payload foi validado na
 * gravação; o `jsonb_typeof` só impede que um valor fora do formato (migração, edição manual) quebre a consulta:
 * ele conta como "a confirmar", e o service ainda recusa o payload ilegível ao montar a resposta (500 com log).
 */
const itemPayload = recruitmentItems.payload;
const jsonNumber = (path: SQL) => sql`(case when jsonb_typeof(${path}) = 'number' then (${path} #>> '{}')::numeric end)`;
/** Pontuação: vínculo de 24 meses 40, experiência operacional 15 por nível (até 45), superior concluído 15 ou cursando 10. */
const scoreSql = sql<number>`(
  (case when ${jsonNumber(sql`${itemPayload} -> 'stability'`)} = 1 then 40 else 0 end)
  + coalesce(${jsonNumber(sql`${itemPayload} -> 'operations'`)}, 0) * 15
  + (case ${jsonNumber(sql`${itemPayload} -> 'education'`)} when 2 then 15 when 1 then 10 else 0 end)
)::int`;
/** Grupo de distância até a base: 0 até o raio, 1 sem medição, 2 acima. */
const groupSql = (base: Base) => {
  const distance = jsonNumber(sql`${itemPayload} -> 'distance' -> ${base}`);
  return sql<DistanceGroup>`(case when ${distance} is null then 1 when ${distance} <= ${RADIUS_KM} then 0 else 2 end)`;
};
/** RF-65: onde a busca procura. O texto do currículo e as observações ficam de fora. */
const SEARCHED_FIELDS = ['name', 'location', 'summary', 'email'] as const;
const nameSql = sql`(${itemPayload} ->> 'name')`;

export class DrizzleRecruitmentRepository implements RecruitmentRepository {
  constructor(private readonly db: DbOrTx) {}

  async list(organizationId: string, filter: ListItemsFilter) {
    const conditions: SQL[] = [eq(recruitmentItems.organizationId, organizationId), inArray(recruitmentItems.kind, [...filter.kinds])];
    if (filter.before) {
      const at = sql`${filter.before.at}::timestamptz`;
      // O `<=` deixa o planejador usar ix_recruitment_items__organization_id_updated_at; a tupla desempata.
      conditions.push(sql`${recruitmentItems.updatedAt} <= ${at}`);
      conditions.push(sql`(${recruitmentItems.updatedAt}, ${recruitmentItems.kind}, ${recruitmentItems.id}) < (${at}, ${filter.before.kind}, ${filter.before.id})`);
    }
    const rows = await this.db
      .select(columns)
      .from(recruitmentItems)
      .where(and(...conditions))
      .orderBy(desc(recruitmentItems.updatedAt), desc(recruitmentItems.kind), desc(recruitmentItems.id))
      .limit(filter.take);
    return rows as RecruitmentItemRecord[];
  }

  async find(organizationId: string, kind: RecruitmentKind, id: string) {
    const [row] = await this.db
      .select(columns)
      .from(recruitmentItems)
      .where(and(eq(recruitmentItems.organizationId, organizationId), eq(recruitmentItems.kind, kind), eq(recruitmentItems.id, id)));
    return (row as RecruitmentItemRecord | undefined) ?? null;
  }

  async insertIfAbsent(organizationId: string, items: readonly NewRecruitmentItem[], at: Date) {
    const inserted: InsertedItem[] = [];
    for (let i = 0; i < items.length; i += INSERT_CHUNK_SIZE) {
      const chunk = items.slice(i, i + INSERT_CHUNK_SIZE);
      const rows = await this.db
        .insert(recruitmentItems)
        .values(chunk.map((item) => ({ organizationId, kind: item.kind, id: item.id, payload: item.payload, revision: 1, createdAt: at, updatedAt: at })))
        .onConflictDoNothing()
        .returning(meta);
      inserted.push(...(rows as InsertedItem[]));
    }
    return inserted;
  }

  async triage(organizationId: string, filter: TriageFilter, page: PositionPage) {
    const group = groupSql(filter.base);
    const conditions: SQL[] = [eq(recruitmentItems.organizationId, organizationId), eq(recruitmentItems.kind, 'candidate')];
    if (filter.id) conditions.push(eq(recruitmentItems.id, filter.id));
    if (filter.selection) conditions.push(sql`${itemPayload} ->> 'selection' = ${filter.selection}`);
    if (filter.reviewStatus) conditions.push(sql`${itemPayload} ->> 'reviewStatus' = ${filter.reviewStatus}`);
    if (filter.q) {
      const { q } = filter;
      const any = or(...SEARCHED_FIELDS.map((field) => containsFolded(sql`(${itemPayload} ->> ${field}::text)`, q)));
      if (any) conditions.push(any);
    }
    switch (filter.criterion) {
      case 'near':
        conditions.push(sql`${group} = 0`);
        break;
      case 'pending':
        conditions.push(sql`${group} = 1`);
        break;
      case 'far':
        conditions.push(sql`${group} = 2`);
        break;
      case 'stable':
        conditions.push(sql`${jsonNumber(sql`${itemPayload} -> 'stability'`)} = 1`);
        break;
      default:
        break;
    }
    const rows = await this.db
      .select({ ...columns, score: scoreSql, distanceGroup: group })
      .from(recruitmentItems)
      .where(and(...conditions))
      .orderBy(sql`${group} asc`, sql`${scoreSql} desc`, sql`${nameSql} asc`, sql`${recruitmentItems.id} asc`)
      .offset(page.offset)
      .limit(page.take);
    return rows as TriageRecord[];
  }

  async triageCounts(organizationId: string, filter: { base: Base; selection?: string }) {
    const conditions: SQL[] = [eq(recruitmentItems.organizationId, organizationId), eq(recruitmentItems.kind, 'candidate')];
    if (filter.selection) conditions.push(sql`${itemPayload} ->> 'selection' = ${filter.selection}`);
    const [row] = await this.db
      .select({
        total: sql<number>`count(*)::int`,
        stable: sql<number>`(count(*) filter (where ${jsonNumber(sql`${itemPayload} -> 'stability'`)} = 1))::int`,
        directOperations: sql<number>`(count(*) filter (where ${jsonNumber(sql`${itemPayload} -> 'operations'`)} = 3))::int`,
        distancePending: sql<number>`(count(*) filter (where ${groupSql(filter.base)} = 1))::int`,
      })
      .from(recruitmentItems)
      .where(and(...conditions));
    return row ?? { total: 0, stable: 0, directOperations: 0, distancePending: 0 };
  }

  async assessments(organizationId: string, filter: { role?: string }, page: PositionPage) {
    const conditions: SQL[] = [eq(recruitmentItems.organizationId, organizationId), eq(recruitmentItems.kind, 'assessment')];
    if (filter.role) conditions.push(sql`${itemPayload} ->> 'role' = ${filter.role}`);
    const rows = await this.db
      .select(columns)
      .from(recruitmentItems)
      .where(and(...conditions))
      .orderBy(
        sql`(${itemPayload} ->> 'role') asc`,
        sql`${jsonNumber(sql`${itemPayload} -> 'score'`)} desc nulls last`,
        sql`${nameSql} asc`,
        sql`${recruitmentItems.id} asc`,
      )
      .offset(page.offset)
      .limit(page.take);
    return rows as RecruitmentItemRecord[];
  }

  async update(organizationId: string, kind: RecruitmentKind, id: string, revision: number, payload: unknown, at: Date) {
    const [row] = await this.db
      .update(recruitmentItems)
      .set({ payload, revision: sql`${recruitmentItems.revision} + 1`, updatedAt: at })
      .where(
        and(
          eq(recruitmentItems.organizationId, organizationId),
          eq(recruitmentItems.kind, kind),
          eq(recruitmentItems.id, id),
          eq(recruitmentItems.revision, revision),
        ),
      )
      .returning(columns);
    return (row as RecruitmentItemRecord | undefined) ?? null;
  }
}

export function createRecruitmentUnitOfWork(db: Database): RecruitmentUnitOfWork {
  return {
    repo: new DrizzleRecruitmentRepository(db),
    run: (fn) =>
      db.transaction((tx) => fn({ repo: new DrizzleRecruitmentRepository(tx), audit: (actor, entry) => auditService.record(tx, actor, entry) })),
  };
}
