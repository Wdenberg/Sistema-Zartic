import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { CacheKeys, CacheTtl, type Cache } from '../../infra/cache/cache.js';
import { Errors } from '../../shared/errors.js';
import { decodeCursor, toPage, type Page } from '../../shared/pagination.js';
import { startOfDay, startOfNextDay } from '../../shared/time-zone.js';
import type { Principal } from '../access/principal.js';
import type { OperationRecord, OperationsFilter, OperationsUnitOfWork, StoredOperation } from './operations.repository.js';
import { technicalDetailSchema, type ListOperationsQuery, type OperationDto, type OperationFieldsDto } from './operations.schemas.js';
import type { OperationsSource } from './sync.service.js';

export const OPERATION_NOT_FOUND_MESSAGE = 'Atendimento não encontrado.';
export const DETAIL_ONLY_FOR_TASKS_MESSAGE = 'A ficha técnica só existe para OS (tarefas) do Auvo.';
export const INVALID_AUVO_ID_MESSAGE = 'Identificador Auvo inválido.';
export const DETAIL_MISMATCH_MESSAGE = 'A ficha retornada não corresponde à OS / cliente solicitado.';

const isoDateTime = z.iso.datetime();
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const text = (v: unknown) => (typeof v === 'string' ? v : null);
const iso = (v: unknown) => (typeof v === 'string' && isoDateTime.safeParse(v).success ? v : null);

/** Colunas + `payload` (campos da versão Sites). Leitura defensiva: o `payload` é jsonb. Também usada pelos relatórios. */
// O responsável da resposta vem do `payload` (com "Não informado"); a coluna `owner` existe só para a busca. Por isso o
// relatório, que não lê a coluna, também monta os campos.
// `firstAt` e `slaDue` daqui são os da versão Sites: os automáticos (colunas) ficam fora do relatório (RN-31).
export function toOperationFields(r: Omit<StoredOperation, 'owner' | 'firstAt' | 'slaDue'>): OperationFieldsDto {
  const p = isRecord(r.payload) ? r.payload : {};
  const detail = technicalDetailSchema.safeParse(r.technicalDetail);
  return {
    id: r.id,
    kind: r.kind,
    source: r.source,
    sourceId: r.sourceId,
    sourcePeriod: r.sourcePeriod,
    customerId: r.customerId,
    customerSourceId: text(p.customerSourceId),
    title: text(p.title) ?? `${r.kind === 'task' ? 'Tarefa' : 'Ticket'} ${r.sourceId}`,
    status: r.status,
    stage: r.stage,
    // Em chamado, `scheduled_at` guarda a abertura só para filtrar e ordenar.
    scheduledAt: r.kind === 'task' ? (r.scheduledAt?.toISOString() ?? null) : null,
    openedAt: iso(p.openedAt),
    firstAt: iso(p.firstAt),
    closedAt: r.closedAt?.toISOString() ?? null,
    slaDue: iso(p.slaDue),
    priority: text(p.priority),
    owner: text(p.owner) ?? 'Não informado',
    system: text(p.system) ?? 'A classificar',
    finished: typeof p.finished === 'boolean' ? p.finished : null,
    linkedTaskIds: Array.isArray(p.linkedTaskIds) ? p.linkedTaskIds.filter((v): v is string => typeof v === 'string') : [],
    // Atendimentos gravados antes guardam o "0" que o Auvo manda na OS sem chamado.
    ticketId: p.ticketId === '0' ? null : text(p.ticketId),
    needsMapping: p.needsMapping !== false,
    technicalDetail: detail.success ? detail.data : null,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** `Operation` da API: os campos gravados, o primeiro atendimento e o prazo do chamado, e o nome do cliente vinculado. */
export function toOperationDto(r: OperationRecord): OperationDto {
  const fields = toOperationFields(r);
  return {
    ...fields,
    firstAt: r.firstAt?.toISOString() ?? fields.firstAt,
    slaDue: r.slaDue?.toISOString() ?? fields.slaDue,
    customerName: r.customerName,
  };
}

const cursorError = () =>
  Errors.validation('Cursor de paginação inválido. Recomece a listagem.', { fields: [{ field: 'querystring.cursor', message: 'Cursor inválido.' }] });

/** RF-33 e RF-35: atendimentos por cliente/período e ficha técnica da OS. */
export class OperationsService {
  constructor(
    private readonly uow: OperationsUnitOfWork,
    private readonly source: Pick<OperationsSource, 'fetchTaskDetail'>,
    private readonly cache: Cache,
    private readonly clock: () => Date,
    /** Fuso dos filtros por dia (`AUVO_TIMEZONE`). */
    private readonly timeZone: string,
  ) {}

  /** Ordem `(scheduledAt desc, id desc)`, sem data por último. `from`/`to` são dias inclusivos no fuso configurado. */
  async list(principal: Principal, query: ListOperationsQuery): Promise<Page<OperationDto> & { total: number | null }> {
    if (query.from && query.to && query.from > query.to) {
      throw Errors.validation('A data inicial precisa ser anterior ou igual à final.', {
        fields: [{ field: 'querystring.from', message: 'Use uma data anterior ou igual a `to`.' }],
      });
    }
    let after: { scheduledAt: Date | null; id: string } | undefined;
    if (query.cursor) {
      const [scheduledAt, id] = decodeCursor(query.cursor, 2) as [string, string];
      if (!z.uuid().safeParse(id).success || (scheduledAt !== '' && !isoDateTime.safeParse(scheduledAt).success)) throw cursorError();
      after = { scheduledAt: scheduledAt ? new Date(scheduledAt) : null, id };
    }
    const filter: OperationsFilter = {
      customerId: query.customerId,
      kind: query.kind,
      from: query.from ? startOfDay(query.from, this.timeZone) : undefined,
      to: query.to ? startOfNextDay(query.to, this.timeZone) : undefined,
      q: query.q || undefined,
      situation: query.situation ? { value: query.situation, now: this.clock() } : undefined,
    };
    const rows = await this.uow.operations.list(principal.organizationId, { ...filter, take: query.limit + 1, after });
    // Só a primeira página conta: as seguintes têm o mesmo filtro.
    const total = after ? null : await this.uow.operations.count(principal.organizationId, filter);
    const page = toPage(rows, query.limit, (r) => [r.scheduledAt?.toISOString() ?? '', r.id]);
    return { items: page.items.map(toOperationDto), nextCursor: page.nextCursor, total };
  }

  /**
   * RF-33: busca `GET /v2/tasks/{id}` e grava em `technical_detail`, substituindo a ficha anterior
   * (pedido explícito; a sincronização é que nunca sobrescreve — RN-26).
   */
  async fetchTechnicalDetail(principal: Principal, id: string): Promise<OperationDto> {
    const organizationId = principal.organizationId;
    const operation = await this.uow.operations.findById(organizationId, id);
    if (!operation) throw Errors.notFound(OPERATION_NOT_FOUND_MESSAGE);
    if (operation.kind !== 'task') throw Errors.unprocessable(DETAIL_ONLY_FOR_TASKS_MESSAGE);
    if (operation.source !== 'auvo' || !/^\d+$/.test(operation.sourceId)) throw Errors.unprocessable(INVALID_AUVO_ID_MESSAGE);

    const fetched = await this.source.fetchTaskDetail(organizationId, operation.sourceId);
    const storedCustomer = isRecord(operation.payload) ? text(operation.payload.customerSourceId) : null;
    if ((fetched.taskId !== null && fetched.taskId !== operation.sourceId) || (fetched.customerSourceId !== null && fetched.customerSourceId !== storedCustomer)) {
      throw Errors.upstream(DETAIL_MISMATCH_MESSAGE, { resource: 'task', upstreamStatus: null });
    }

    const saved = await this.uow.run(async ({ operations }) => {
      const at = this.clock();
      await operations.lockWrites(organizationId);
      const row = await operations.saveTechnicalDetail(organizationId, id, fetched.detail, fetched.ticketId, at);
      // A ficha pode trazer o check-in ou o vínculo que faltava ao chamado.
      if (row) await operations.refreshFirstAttendance(organizationId, operation.source, at);
      return row;
    });
    if (!saved) throw Errors.notFound(OPERATION_NOT_FOUND_MESSAGE);
    // A ficha alimenta os relatórios do cliente: o do período dela e os seguintes, que a leem como histórico.
    await this.cache.set(CacheKeys.reportDataVersion(organizationId), randomUUID(), CacheTtl.reportDataVersion, { retry: true });
    return toOperationDto(saved);
  }
}
