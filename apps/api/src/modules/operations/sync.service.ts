import { randomUUID } from 'node:crypto';
import { CacheKeys, CacheTtl, type Cache } from '../../infra/cache/cache.js';
import { AppError, Errors } from '../../shared/errors.js';
import type { AuditActor } from '../audit/audit.service.js';
import type { AuvoTaskDetail } from '../integrations/auvo/auvo.service.js';
import type { NormalizedOperation } from '../integrations/auvo/auvo.operations.js';
import type { OperationsUnitOfWork, SyncStateRecord } from './operations.repository.js';
import { PERIOD_MESSAGE, PERIOD_PATTERN, type SyncInput, type SyncResource, type SyncStateDto, type SyncStateQuery } from './operations.schemas.js';

/** Origem dos atendimentos (hoje o Auvo, via `AuvoService`): entra por porta, os testes usam um fake. */
export interface OperationsSource {
  fetchOperations(organizationId: string, resource: SyncResource, period: string): Promise<NormalizedOperation[]>;
  fetchTaskDetail(organizationId: string, taskId: string): Promise<AuvoTaskDetail>;
}

/** Quem pede a sincronização: o usuário da rota hoje, um job de fila no futuro (RF-34). */
export interface SyncContext {
  organizationId: string;
  actor: AuditActor;
}

/** Uma execução `running` mais antiga que isso é considerada abandonada (processo reiniciado no meio). */
export const SYNC_STALE_AFTER_MS = 15 * 60_000;
export const SYNC_FAILED_MESSAGE = 'Falha ao consultar ou salvar esta etapa. A sincronização precisa ser repetida.';
const LABELS: Record<SyncResource, string> = { tasks: 'visitas / tarefas', tickets: 'chamados' };

type Logger = { warn: (obj: object, msg: string) => void; error: (obj: object, msg: string) => void };

export function toSyncStateDto(r: SyncStateRecord): SyncStateDto {
  return {
    resource: r.resource,
    period: r.period,
    status: r.status,
    count: r.count,
    upstreamStatus: r.upstreamStatus,
    errorMessage: r.errorMessage,
    startedAt: r.startedAt?.toISOString() ?? null,
    finishedAt: r.finishedAt?.toISOString() ?? null,
    updatedAt: r.updatedAt.toISOString(),
  };
}

/** Mensagem gravada no estado: a do erro quando ela é para o usuário; senão, a genérica da versão Sites. */
function describeFailure(err: unknown): { message: string; upstreamStatus: number | null; code: string } {
  if (err instanceof AppError) {
    const details = err.details as { upstreamStatus?: unknown } | undefined;
    const upstreamStatus = typeof details?.upstreamStatus === 'number' ? details.upstreamStatus : null;
    const userFacing = err.statusCode < 500 || err.code === 'UPSTREAM_ERROR' || err.code === 'SERVICE_UNAVAILABLE';
    return { message: userFacing ? err.message : SYNC_FAILED_MESSAGE, upstreamStatus, code: err.code };
  }
  return { message: SYNC_FAILED_MESSAGE, upstreamStatus: null, code: 'INTERNAL_ERROR' };
}

/**
 * RF-31/32: sincronização por recurso e competência. Síncrona na v1; isolada aqui para uma fila chamar
 * `sync` com o mesmo contexto (RF-34). RN-24: cada recurso tem seu próprio estado, e a falha de um não toca o outro.
 */
export class SyncService {
  constructor(
    private readonly uow: OperationsUnitOfWork,
    private readonly source: OperationsSource,
    private readonly cache: Cache,
    private readonly log: Logger,
    private readonly clock: () => Date,
  ) {}

  async sync(ctx: SyncContext, input: SyncInput): Promise<SyncStateDto> {
    const { organizationId, actor } = ctx;
    const { resource, period } = input;
    // A rota já valida; a fila não passa por ela.
    if (!PERIOD_PATTERN.test(period)) throw Errors.validation(PERIOD_MESSAGE, { fields: [{ field: 'body.period', message: PERIOD_MESSAGE }] });
    const entity = { entityType: 'sync_state' as const, entityId: `${resource}:${period}`, organizationId };

    const startedAt = this.clock();
    await this.uow.run(async ({ syncState, audit }) => {
      const claimed = await syncState.claim(organizationId, resource, period, startedAt, new Date(startedAt.getTime() - SYNC_STALE_AFTER_MS));
      if (!claimed) throw Errors.conflict(`Já há uma sincronização de ${LABELS[resource]} de ${period} em andamento. Aguarde ela terminar.`);
      await audit(actor, { action: 'auvo.sync_started', ...entity, after: { resource, period } });
    });
    // A cobertura do relatório mostra a competência em andamento (RN-25).
    await this.bumpReportData(organizationId);

    try {
      const rows = await this.source.fetchOperations(organizationId, resource, period);
      const state = await this.uow.run(async ({ operations, syncState, audit }) => {
        const at = this.clock();
        await operations.lockWrites(organizationId);
        const { created, updated } = await operations.upsertMany(organizationId, 'auvo', period, rows, at);
        await operations.refreshFirstAttendance(organizationId, 'auvo', at);
        const done = await syncState.finish(organizationId, resource, period, { status: 'succeeded', count: rows.length, upstreamStatus: 200, errorMessage: null }, at);
        await audit(actor, { action: 'auvo.sync_finished', ...entity, after: { resource, period, count: rows.length, created, updated } });
        return done;
      });
      await this.invalidate(organizationId);
      return toSyncStateDto(state);
    } catch (err) {
      await this.recordFailure(ctx, input, err);
      throw err;
    }
  }

  async listState(organizationId: string, query: SyncStateQuery): Promise<{ items: SyncStateDto[] }> {
    if (query.from && query.to && query.from > query.to) {
      throw Errors.validation('A competência inicial precisa ser anterior ou igual à final.', {
        fields: [{ field: 'querystring.from', message: 'Use uma competência anterior ou igual a `to`.' }],
      });
    }
    return { items: (await this.uow.syncState.list(organizationId, query)).map(toSyncStateDto) };
  }

  private async recordFailure(ctx: SyncContext, input: SyncInput, err: unknown) {
    const { message, upstreamStatus, code } = describeFailure(err);
    const page = err instanceof AppError ? (err as AppError & { diagnostic?: { page?: number } }).diagnostic?.page : undefined;
    this.log.warn({ resource: input.resource, period: input.period, upstreamStatus, code, page }, 'auvo_sync_failed');
    try {
      await this.uow.run(async ({ syncState, audit }) => {
        const at = this.clock();
        await syncState.finish(ctx.organizationId, input.resource, input.period, { status: 'failed', count: null, upstreamStatus, errorMessage: message }, at);
        await audit(ctx.actor, {
          action: 'auvo.sync_failed',
          entityType: 'sync_state',
          entityId: `${input.resource}:${input.period}`,
          organizationId: ctx.organizationId,
          after: { resource: input.resource, period: input.period, upstreamStatus, code },
        });
      });
      // Depois do commit: a visão geral conta as sincronizações com falha, e a cobertura do relatório as mostra.
      await this.invalidate(ctx.organizationId);
    } catch (recordErr) {
      // O erro original continua sendo o que volta ao cliente; o estado fica `running` até ficar velho.
      this.log.error({ err: recordErr, resource: input.resource, period: input.period }, 'auvo_sync_state_save_failed');
    }
  }

  /** Depois do commit: visão geral e versão dos dados dos relatórios (os relatórios prontos deixam de ser lidos). */
  private async invalidate(organizationId: string) {
    await this.cache.del(CacheKeys.overview(organizationId));
    await this.bumpReportData(organizationId);
  }

  /**
   * Troca a versão dos dados dos relatórios da organização (`report-data:v1`). Vale para todos os períodos: o relatório
   * lê o histórico do cliente antes do período, então uma competência antiga também muda os relatórios seguintes.
   */
  private async bumpReportData(organizationId: string) {
    await this.cache.set(CacheKeys.reportDataVersion(organizationId), randomUUID(), CacheTtl.reportDataVersion, { retry: true });
  }
}
