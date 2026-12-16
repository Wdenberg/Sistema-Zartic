import { z } from 'zod';
import { operationFieldsSchema } from '../operations/operations.schemas.js';
import {
  ACTION_PRIORITIES,
  ACTION_STATUSES,
  checkPeriod,
  EVIDENCE_STAGES,
  notesInputSchema,
  OCCURRENCE_RESULTS,
  reportDateSchema,
  REVIEW_PRIORITIES,
  REVIEW_TYPES,
  reviewInputSchema,
  SYSTEMS,
} from './review.schema.js';

const isoDateTime = z.iso.datetime();
const revisionSchema = z.int().min(1).max(2_147_483_647);

// ---------------------------------------------------------------------------------------------
// Entradas

export const customerIdParamsSchema = z.object({ customerId: z.uuid() });
export const operationIdParamsSchema = z.object({ operationId: z.uuid() });

/** `?from&to`: dias inclusivos (fuso `AUVO_TIMEZONE`), início ≤ fim, no máximo 12 meses. */
export const reportQuerySchema = z
  .object({ from: reportDateSchema, to: reportDateSchema })
  .superRefine((q, ctx) => checkPeriod(q.from, q.to, ctx, 'to'));
export type ReportQuery = z.infer<typeof reportQuerySchema>;

export const reviewBodySchema = z
  .strictObject({
    revision: revisionSchema.optional().describe('Omitir para criar. Para atualizar, a `revision` atual; divergente → 409.'),
    review: reviewInputSchema,
  })
  // Sem `.meta({ id })`: há transformações, e o OpenAPI geraria componentes de entrada e saída com o mesmo nome.
  .describe('Revisão técnica do atendimento');
export type ReviewBody = z.output<typeof reviewBodySchema>;

export const notesBodySchema = z
  .strictObject({
    startDate: reportDateSchema,
    endDate: reportDateSchema,
    revision: revisionSchema.optional().describe('Omitir para criar. Para atualizar, a `revision` atual; divergente → 409.'),
    notes: notesInputSchema,
  })
  .superRefine((b, ctx) => checkPeriod(b.startDate, b.endDate, ctx, 'endDate'))
  .describe('Notas do relatório do período');
export type NotesBody = z.output<typeof notesBodySchema>;

// ---------------------------------------------------------------------------------------------
// Respostas

export const storedReviewSchema = z
  .object({
    reviewedBy: z.string(),
    type: z.enum(REVIEW_TYPES),
    priority: z.enum(REVIEW_PRIORITIES),
    demandAt: isoDateTime.nullable(),
    firstServiceAt: isoDateTime.nullable(),
    startedAt: isoDateTime.nullable(),
    endedAt: isoDateTime.nullable(),
    timingVerified: z.boolean(),
    occurrences: z.array(
      z.object({
        system: z.enum(SYSTEMS),
        location: z.string(),
        equipment: z.string(),
        problem: z.string(),
        diagnosis: z.string(),
        service: z.string(),
        tests: z.string(),
        result: z.enum(OCCURRENCE_RESULTS),
      }),
    ),
    checklist: z.array(z.object({ item: z.string(), condition: z.string(), action: z.string(), result: z.string() })),
    materials: z.array(z.object({ description: z.string(), quantity: z.string(), unit: z.string(), equipment: z.string(), note: z.string() })),
    evidence: z.array(z.object({ label: z.string(), stage: z.enum(EVIDENCE_STAGES), url: z.string() })),
    action: z.object({
      description: z.string(),
      reason: z.string(),
      owner: z.string(),
      dueAt: isoDateTime.nullable(),
      status: z.enum(ACTION_STATUSES),
      priority: z.enum(ACTION_PRIORITIES),
    }),
  })
  .meta({ id: 'ReportReviewContent' });

export const reviewDtoSchema = z
  .object({ operationId: z.uuid(), revision: z.int(), review: storedReviewSchema, updatedAt: isoDateTime })
  .meta({ id: 'ReportReview' });
export type ReviewDto = z.infer<typeof reviewDtoSchema>;

export const notesDtoSchema = z
  .object({
    customerId: z.uuid(),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    revision: z.int(),
    notes: z.object({ responsible: z.string(), scope: z.string(), summary: z.string(), conclusion: z.string(), reviewedBy: z.string() }),
    updatedAt: isoDateTime,
  })
  .meta({ id: 'ReportNotes' });
export type NotesDto = z.infer<typeof notesDtoSchema>;

const resourceCoverageSchema = z.object({
  available: z.boolean(),
  status: z.enum(['succeeded', 'failed', 'not_synced']),
  count: z.int().nullable(),
  error: z.string().nullable(),
  upstreamStatus: z.int().nullable(),
  missingMonths: z.array(z.string()),
  updatedAt: isoDateTime.nullable(),
});

export const coverageSchema = z
  .object({
    tasks: resourceCoverageSchema,
    tickets: resourceCoverageSchema,
    months: z.array(z.object({ period: z.string(), tasks: z.string(), tickets: z.string() })),
  })
  .meta({ id: 'ReportCoverage' });

const ids = z.array(z.string());
const hoursSample = z.array(z.object({ operationId: z.string(), hours: z.number() }));
const reviewType = z.enum(REVIEW_TYPES);

export const analysisSchema = z
  .object({
    period: z.object({ from: z.iso.date(), to: z.iso.date(), months: z.array(z.string()), start: isoDateTime, end: isoDateTime }),
    cutoff: isoDateTime,
    future: z.boolean(),
    partial: z.boolean(),
    tickets: z.object({
      opened: ids,
      closed: ids,
      carry: ids,
      pending: ids,
      relevant: ids,
      unknown: ids,
      categories: z.array(z.object({ system: z.string(), count: z.int() })),
      onTime: z.int(),
      late: z.int(),
      awaiting: z.int(),
      missing: z.int(),
      slaDenominator: z.int(),
      slaPercent: z.int().nullable(),
      averageFirstHours: z.number().nullable(),
    }),
    visits: z.object({ all: ids, done: ids, planned: ids, undated: ids }),
    tasks: z.array(
      z.object({
        operationId: z.string(),
        type: reviewType,
        systems: z.array(z.string()),
        classification: z.enum(['reviewed', 'suggested']),
        caseKey: z.string(),
        linkMethod: z.string(),
        linkSuggested: z.boolean(),
        parentId: z.string().nullable(),
        linkedTicketId: z.string().nullable(),
        analysisOrigin: z.string(),
        pendingEvidence: z.string(),
        pendingSuggested: z.boolean(),
        future: z.boolean(),
        overdue: z.boolean(),
        demandAt: isoDateTime.nullable(),
        firstServiceAt: isoDateTime.nullable(),
        startedAt: isoDateTime.nullable(),
        endedAt: isoDateTime.nullable(),
        timingVerified: z.boolean(),
      }),
    ),
    totals: z.object({
      count: z.int(),
      finished: z.int(),
      open: z.int(),
      future: z.int(),
      overdue: z.int(),
      reviewed: z.int(),
      normal: z.int(),
      partial: z.int(),
      pendingResult: z.int(),
      unknownResult: z.int(),
      missingOwner: z.int(),
      unclassified: z.int(),
    }),
    typeCounts: z.object({ preventive: z.int(), corrective: z.int(), other: z.int(), unknown: z.int() }),
    systems: z.array(
      z.object({ system: z.string(), count: z.int(), finished: z.int(), open: z.int(), overdue: z.int(), items: z.int(), suggested: z.int(), pending: z.int() }),
    ),
    locations: z.array(z.object({ label: z.string(), operations: z.int(), count: z.int(), confirmed: z.boolean() })),
    occurrences: z.array(
      z.object({
        operationId: z.string(),
        system: z.string(),
        location: z.string(),
        equipment: z.string(),
        problem: z.string(),
        diagnosis: z.string(),
        service: z.string(),
        tests: z.string(),
        result: z.enum(OCCURRENCE_RESULTS),
        method: z.enum(['reviewed', 'extracted', 'suggested']),
        type: reviewType,
        future: z.boolean(),
        overdue: z.boolean(),
      }),
    ),
    actions: z.array(
      z.object({
        operationId: z.string(),
        description: z.string(),
        reason: z.string(),
        owner: z.string(),
        dueAt: isoDateTime.nullable(),
        status: z.enum(ACTION_STATUSES),
        priority: z.enum(ACTION_PRIORITIES),
        overdue: z.boolean(),
        carry: z.boolean(),
        suggested: z.boolean(),
      }),
    ),
    issues: z.array(z.object({ operationId: z.string(), severity: z.enum(['red', 'yellow']), title: z.string(), detail: z.string() })),
    cases: z.array(
      z.object({
        key: z.string(),
        operationIds: ids,
        gaps: z.array(z.object({ from: z.string(), to: z.string(), hours: z.number().nullable() })),
        confirmed: z.boolean(),
        resolved: z.boolean(),
        totalHours: z.number().nullable(),
        openHours: z.number().nullable(),
      }),
    ),
    timing: z.object({
      firstResponse: hoursSample,
      duration: hoursSample,
      averageFirstHours: z.number().nullable(),
      averageDurationHours: z.number().nullable(),
      sla: z.array(z.object({ operationId: z.string(), deadline: isoDateTime, onTime: z.boolean() })),
      slaPercent: z.int().nullable().describe('RN-30: `null` = "A conferir".'),
    }),
    quality: z.object({ missingTiming: z.int(), missingDuration: z.int(), missingResult: z.int(), unreviewed: z.int(), undated: z.int() }),
  })
  .meta({ id: 'ReportAnalysis' });

export const reportOperationSchema = z.object({ ...operationFieldsSchema.shape, review: reviewDtoSchema.nullable() }).meta({ id: 'ReportOperation' });

export const reportSchema = z
  .object({
    customer: z.object({
      id: z.uuid(),
      name: z.string(),
      source: z.string(),
      sourceId: z.string().nullable(),
      address: z.string().nullable().describe('Endereço do cadastro, para a identificação do relatório impresso.'),
      city: z.string().nullable(),
    }),
    from: z.iso.date(),
    to: z.iso.date(),
    months: z.array(z.string()),
    generatedAt: isoDateTime,
    coverage: coverageSchema,
    notes: notesDtoSchema.nullable(),
    operations: z.array(reportOperationSchema).describe('Atendimentos citados na análise (do período e anteriores ligados a ele), com a revisão gravada.'),
    analysis: analysisSchema,
  })
  .meta({ id: 'Report' });
export type ReportDto = z.infer<typeof reportSchema>;
