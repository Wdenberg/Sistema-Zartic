import { createHash, randomUUID } from 'node:crypto';
import { CacheKeys, CacheTtl, type Cache } from '../../infra/cache/cache.js';
import { Errors } from '../../shared/errors.js';
import { startOfNextDay } from '../../shared/time-zone.js';
import type { UserPrincipal } from '../access/principal.js';
import { toOperationFields } from '../operations/operations.service.js';
import { analyze, coverage, unchangedUntil, type ReportAnalysis, type ReportRecord } from './report.calculator.js';
import { reportCsv } from './report.csv.js';
import type { NotesRecord, ReportsUnitOfWork, ReviewRecord } from './reports.repository.js';
import {
  notesDtoSchema,
  storedReviewSchema,
  type NotesBody,
  type NotesDto,
  type ReportDto,
  type ReportQuery,
  type ReviewBody,
  type ReviewDto,
} from './reports.schemas.js';
import { futureTimingField, monthsBetween, notesInputSchema, reviewInputSchema, ReviewMessages, type Review } from './review.schema.js';

export const CUSTOMER_NOT_FOUND_MESSAGE = 'Cliente não encontrado.';
export const OPERATION_NOT_FOUND_MESSAGE = 'Atendimento não encontrado.';

type LoggerLike = { warn: (obj: object, msg: string) => void };

/** Resumo curto das versões que compõem a chave do relatório (cliente + dados da organização). */
const versionsDigest = (versions: (string | undefined)[]) =>
  createHash('sha256')
    .update(versions.map((v) => v ?? '-').join('|'))
    .digest('base64url')
    .slice(0, 22);

const EMPTY_NOTES = { responsible: '', scope: '', summary: '', conclusion: '', reviewedBy: '' };

/** RF-40 a RF-43: relatório por cliente/período, revisões técnicas, notas e CSV de conferência. */
export class ReportsService {
  constructor(
    private readonly uow: ReportsUnitOfWork,
    private readonly cache: Cache,
    private readonly log: LoggerLike,
    private readonly clock: () => Date,
    private readonly timeZone: string,
  ) {}

  /**
   * Relatório com cache (`report:v3`, D2). As versões do cliente e dos dados da organização são lidas antes dos dados:
   * uma revisão, nota, sync, ficha ou importação gravada no meio do cálculo muda a chave, e o resultado antigo não é lido.
   * Período em curso: 10 min, porque "agora" entra no cálculo. Período encerrado: 24 h, ou até o próximo prazo de ação
   * aberta, quando ela passa a vencida (`unchangedUntil`).
   */
  async get(principal: UserPrincipal, customerId: string, query: ReportQuery): Promise<ReportDto> {
    const org = principal.organizationId;
    const months = monthsBetween(query.from, query.to);
    const versions = await Promise.all([
      this.cache.get<string>(CacheKeys.reportCustomerVersion(org, customerId)),
      this.cache.get<string>(CacheKeys.reportDataVersion(org)),
    ]);
    const key = CacheKeys.reportSummary(org, customerId, query.from, query.to, versionsDigest(versions));
    const hit = await this.cache.get<ReportDto>(key);
    if (hit) return hit;
    const report = await this.build(org, customerId, query, months);
    await this.cache.set(key, report, this.cacheTtl(report));
    return report;
  }

  /** TTL do relatório pronto, em segundos (`get`). */
  private cacheTtl(report: ReportDto): number {
    const until = unchangedUntil(report.analysis, this.timeZone);
    if (until === null) return CacheTtl.reportSummary;
    // Para baixo: o relatório pronto nunca passa do prazo. No pior caso, é calculado de novo um segundo antes.
    const seconds = Math.floor((until - Date.parse(report.generatedAt)) / 1000);
    return Math.max(1, Math.min(CacheTtl.reportSummaryClosed, seconds));
  }

  async exportCsv(principal: UserPrincipal, customerId: string, query: ReportQuery): Promise<{ filename: string; content: string }> {
    const report = await this.get(principal, customerId, query);
    return { filename: `relatorio-${query.from}-${query.to}.csv`, content: reportCsv(report, this.timeZone) };
  }

  /** RF-41: cria (sem `revision`) ou atualiza (com a `revision` atual) a revisão técnica de um atendimento. */
  async saveReview(principal: UserPrincipal, operationId: string, body: ReviewBody): Promise<ReviewDto> {
    const org = principal.organizationId;
    const now = this.clock();
    const field = futureTimingField(body.review, now);
    if (field) throw Errors.validation(ReviewMessages.future, { fields: [{ field: `body.review.${field}`, message: ReviewMessages.future }] });

    const { saved, customerId } = await this.uow.run(async ({ reports, audit }) => {
      const operation = await reports.findOperation(org, operationId);
      if (!operation) throw Errors.notFound(OPERATION_NOT_FOUND_MESSAGE);
      const saved =
        body.revision === undefined
          ? await reports.insertReview(org, operationId, body.review, principal.userId, now)
          : await reports.updateReview(org, operationId, body.revision, body.review, principal.userId, now);
      if (!saved) throw Errors.revision();
      // RNF-11: o conteúdo da revisão não vai para a auditoria.
      await audit(principal, {
        action: 'report.review_saved',
        entityType: 'operation',
        entityId: operationId,
        before: body.revision === undefined ? null : { revision: body.revision },
        after: { revision: saved.revision },
      });
      return { saved, customerId: operation.customerId };
    });
    if (customerId) await this.bumpCustomerVersion(org, customerId);
    return this.toReviewDto(saved, body.review);
  }

  /** RF-42: notas (resumo, conclusão, escopo...) por cliente e período exato. */
  async saveNotes(principal: UserPrincipal, customerId: string, body: NotesBody): Promise<NotesDto> {
    const org = principal.organizationId;
    const now = this.clock();
    const saved = await this.uow.run(async ({ reports, audit }) => {
      if (!(await reports.findCustomer(org, customerId))) throw Errors.notFound(CUSTOMER_NOT_FOUND_MESSAGE);
      const saved =
        body.revision === undefined
          ? await reports.insertNotes(org, customerId, body.startDate, body.endDate, body.notes, now)
          : await reports.updateNotes(org, customerId, body.startDate, body.endDate, body.revision, body.notes, now);
      if (!saved) throw Errors.revision();
      await audit(principal, {
        action: 'report.notes_saved',
        entityType: 'report_notes',
        entityId: `${customerId}:${body.startDate}:${body.endDate}`,
        before: body.revision === undefined ? null : { revision: body.revision },
        after: { customerId, startDate: body.startDate, endDate: body.endDate, revision: saved.revision },
      });
      return saved;
    });
    await this.bumpCustomerVersion(org, customerId);
    return this.toNotesDto(saved);
  }

  private async bumpCustomerVersion(org: string, customerId: string) {
    await this.cache.set(CacheKeys.reportCustomerVersion(org, customerId), randomUUID(), CacheTtl.reportCustomerVersion, { retry: true });
  }

  private async build(org: string, customerId: string, query: ReportQuery, months: string[]): Promise<ReportDto> {
    const repo = this.uow.reports;
    const customer = await repo.findCustomer(org, customerId);
    if (!customer) throw Errors.notFound(CUSTOMER_NOT_FOUND_MESSAGE);
    const now = this.clock();
    const end = startOfNextDay(query.to, this.timeZone);
    const rows = await repo.listOperations(org, customerId, end, months);
    const states = await repo.listSyncStates(org, months);
    const notes = await repo.findNotes(org, customerId, query.from, query.to);

    const items = rows.map(({ operation, review }) => {
      const dto = toOperationFields(operation);
      const content = review ? this.readReview(review) : null;
      return { dto, review: review && content ? this.toReviewDto(review, content) : null, content };
    });
    const records: ReportRecord[] = items.map(({ dto, content }) => ({
      id: dto.id,
      kind: dto.kind,
      sourceId: dto.sourceId,
      customerId: dto.customerId,
      sourcePeriod: dto.sourcePeriod,
      title: dto.title,
      owner: dto.owner,
      system: dto.system,
      scheduledAt: dto.scheduledAt,
      openedAt: dto.openedAt,
      firstAt: dto.firstAt,
      closedAt: dto.closedAt,
      slaDue: dto.slaDue,
      // RN-30/31: o primeiro atendimento e o prazo automáticos do chamado valem só em Atendimentos, não no relatório.
      slaVerified: false,
      finished: dto.finished,
      needsMapping: dto.needsMapping,
      cancelled: dto.stage === 'cancelled',
      linkedTaskIds: dto.linkedTaskIds,
      ticketId: dto.ticketId,
      auvoDetail: dto.technicalDetail,
      review: content,
    }));
    const analysis = analyze({ customerId, from: query.from, to: query.to, records, now, timeZone: this.timeZone });
    const cited = citedOperationIds(analysis);
    return {
      customer: {
        id: customer.id,
        name: customer.name,
        source: customer.source,
        sourceId: customer.sourceId,
        address: customer.address,
        city: customer.city,
      },
      from: query.from,
      to: query.to,
      months,
      generatedAt: now.toISOString(),
      coverage: coverage(
        states.map((s) => ({ ...s, updatedAt: s.updatedAt.toISOString() })),
        months,
      ),
      notes: notes ? this.toNotesDto(notes) : null,
      operations: items.filter(({ dto }) => cited.has(dto.id)).map(({ dto, review }) => ({ ...dto, review })),
      analysis,
    };
  }

  /** Revisão gravada pela API, ou no formato da versão Sites (migração D1). Ilegível → ignorada, com log. */
  private readReview(record: ReviewRecord): Review | null {
    const own = storedReviewSchema.safeParse(record.payload);
    if (own.success) return own.data;
    const legacy = reviewInputSchema.safeParse(record.payload);
    if (legacy.success) return legacy.data;
    this.log.warn({ operationId: record.operationId }, 'report_review_unreadable');
    return null;
  }

  private toReviewDto(record: ReviewRecord, review: Review): ReviewDto {
    return { operationId: record.operationId, revision: record.revision, review, updatedAt: record.updatedAt.toISOString() };
  }

  private toNotesDto(record: NotesRecord): NotesDto {
    const notes = notesInputSchema.safeParse(record.payload);
    return notesDtoSchema.parse({
      customerId: record.customerId,
      startDate: record.startDate,
      endDate: record.endDate,
      revision: record.revision,
      notes: notes.success ? notes.data : EMPTY_NOTES,
      updatedAt: record.updatedAt.toISOString(),
    });
  }
}

/** Atendimentos que a análise cita (período, casos, ações anteriores e chamados). */
function citedOperationIds(a: ReportAnalysis): Set<string> {
  const ids = new Set<string>([
    ...a.visits.all,
    ...a.tickets.relevant,
    ...a.tickets.opened,
    ...a.tickets.closed,
    ...a.tickets.carry,
    ...a.tickets.unknown,
    ...a.actions.map((x) => x.operationId),
    ...a.cases.flatMap((c) => c.operationIds),
  ]);
  for (const t of a.tasks) {
    if (t.linkedTicketId) ids.add(t.linkedTicketId);
    if (t.parentId) ids.add(t.parentId);
  }
  return ids;
}
