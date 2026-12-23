import { Readable } from 'node:stream';
import { z } from 'zod';
import { cursorSchema, limitSchema } from '../../shared/pagination.js';
import { processIndicatorSchema, processTemplateSchema, STEP_ID_PATTERN } from './process-catalog.js';

/** RN-40, na ordem em que aparecem na tela. */
export const STEP_STATUSES = ['Não iniciada', 'Em andamento', 'Bloqueada', 'Em validação', 'Concluída'] as const;
export type StepStatus = (typeof STEP_STATUSES)[number];

/** RN-46: tipos aceitos, detectados por magic bytes. Os mesmos do `ck_process_files__mime`. */
export const PROCESS_FILE_MIMES = ['application/pdf', 'image/png', 'image/jpeg', 'image/webp'] as const;
export type ProcessFileMime = (typeof PROCESS_FILE_MIMES)[number];

/** Limites da versão Sites. Texto acima do limite é recusado (400), nunca cortado em silêncio. */
export const PROCESS_LIMITS = { title: 180, reference: 200, notes: 3000, reason: 1000, maxHours: 100_000 } as const;

export const StepMessages = {
  status: 'Status inválido.',
  due: 'Prazo inválido.',
  hours: 'Horas realizadas inválidas.',
  assignee: 'Responsável inválido.',
  emptyPatch: 'Informe ao menos um campo da etapa para alterar.',
} as const;

const tooLong = (max: number) => `Use no máximo ${max} caracteres.`;
const text = (max: number) => z.string().trim().max(max, tooLong(max));
/** Data e hora em UTC, como a API grava e responde. */
const utcDateTime = z.iso.datetime();

// ───────────────────────────── conteúdo gravado (process_runs.payload) ─────────────────────────────

/**
 * Etapa como gravada no `payload` do processo. Os campos do modelo são copiados na criação: mudar o catálogo
 * não altera processos já iniciados. Os padrões aceitam payloads gravados sem algum campo opcional (migração D1, B10).
 */
export const storedStepSchema = z.object({
  id: z.string().regex(STEP_ID_PATTERN),
  title: z.string(),
  suggestedRole: z.string().default(''),
  guidance: z.string().default(''),
  dependency: z.string().default(''),
  evidence: z.string().default(''),
  status: z.enum(STEP_STATUSES),
  /** RN-48: usuário `active` ou o proprietário, no momento da atribuição. */
  assignee: z.uuid().nullable().default(null),
  /** Nome do responsável na atribuição: continua legível se o usuário for suspenso. */
  assigneeName: z.string().nullable().default(null),
  due: utcDateTime.nullable().default(null),
  /** RN-43: o primeiro prazo definido, preservado nas alterações. */
  originalDue: utcDateTime.nullable().default(null),
  notes: z.string().default(''),
  /** Última justificativa informada (bloqueio, alteração de prazo, reabertura). */
  reason: z.string().default(''),
  hours: z.number().min(0).default(0),
  startedAt: utcDateTime.nullable().default(null),
  completedAt: utcDateTime.nullable().default(null),
  blockedAt: utcDateTime.nullable().default(null),
  /** RN-42: tempo bloqueado acumulado, em milissegundos. */
  blockedMs: z.number().min(0).default(0),
});
export type ProcessStep = z.output<typeof storedStepSchema>;

const stepSnapshotFields = {
  status: z.enum(STEP_STATUSES),
  due: utcDateTime.nullable(),
  assignee: z.uuid().nullable(),
  assigneeName: z.string().nullable(),
  hours: z.number(),
};
export type StepSnapshot = Pick<ProcessStep, 'status' | 'due' | 'assignee' | 'assigneeName' | 'hours'>;

export const storedHistoryEntrySchema = z.object({
  at: utcDateTime,
  actorId: z.uuid().nullable().default(null),
  actorName: z.string(),
  /** Texto exibido: "Processo criado…" ou o título da etapa alterada. */
  action: z.string(),
  stepId: z.string().nullable().default(null),
  before: z.object(stepSnapshotFields).nullable().default(null),
  after: z.object(stepSnapshotFields).nullable().default(null),
  reason: z.string().nullable().default(null),
});
export type HistoryEntry = z.output<typeof storedHistoryEntrySchema>;

export const storedRunPayloadSchema = z.object({
  templateName: z.string(),
  reference: z.string().nullable().default(null),
  steps: z.array(storedStepSchema).min(1),
  history: z.array(storedHistoryEntrySchema).default([]),
});
export type RunPayload = z.output<typeof storedRunPayloadSchema>;

// ───────────────────────────── respostas ─────────────────────────────

export const processStepSchema = z
  .object({
    id: z.string(),
    title: z.string(),
    suggestedRole: z.string(),
    guidance: z.string(),
    dependency: z.string(),
    evidence: z.string(),
    status: z.enum(STEP_STATUSES),
    assignee: z.uuid().nullable(),
    assigneeName: z.string().nullable(),
    due: utcDateTime.nullable(),
    originalDue: utcDateTime.nullable(),
    notes: z.string(),
    reason: z.string(),
    hours: z.number(),
    startedAt: utcDateTime.nullable(),
    completedAt: utcDateTime.nullable(),
    blockedAt: utcDateTime.nullable(),
    blockedMs: z.number(),
  })
  .meta({ id: 'ProcessStep' });

export const historyEntrySchema = z
  .object({
    at: utcDateTime,
    actorId: z.uuid().nullable(),
    actorName: z.string(),
    action: z.string(),
    stepId: z.string().nullable(),
    before: z.object(stepSnapshotFields).nullable(),
    after: z.object(stepSnapshotFields).nullable(),
    reason: z.string().nullable(),
  })
  .meta({ id: 'ProcessHistoryEntry' });

export const processSummarySchema = z
  .object({
    id: z.uuid(),
    templateId: z.string().nullable(),
    templateName: z.string(),
    sector: z.string(),
    title: z.string(),
    reference: z.string().nullable(),
    revision: z.int(),
    steps: z.array(processStepSchema),
    createdAt: utcDateTime,
    updatedAt: utcDateTime,
  })
  .meta({ id: 'ProcessSummary' });
export type ProcessSummaryDto = z.infer<typeof processSummarySchema>;

export const processFileSchema = z
  .object({
    id: z.uuid(),
    stepId: z.string(),
    name: z.string(),
    mime: z.enum(PROCESS_FILE_MIMES),
    sizeBytes: z.int(),
    uploadedBy: z.uuid().nullable(),
    uploadedByName: z.string().nullable(),
    createdAt: utcDateTime,
  })
  .meta({ id: 'ProcessFile' });
export type ProcessFileDto = z.infer<typeof processFileSchema>;

export const processDetailSchema = processSummarySchema
  .extend({ history: z.array(historyEntrySchema), files: z.array(processFileSchema) })
  .meta({ id: 'Process' });
export type ProcessDetailDto = z.infer<typeof processDetailSchema>;

export const processListSchema = z
  .object({ items: z.array(processSummarySchema), nextCursor: z.string().nullable() })
  .meta({ id: 'ProcessList' });

export const processCatalogResponseSchema = z
  .object({ templates: z.array(processTemplateSchema), indicators: z.array(processIndicatorSchema) })
  .meta({ id: 'ProcessCatalogResponse' });
export type ProcessCatalogDto = z.infer<typeof processCatalogResponseSchema>;

const count = (description: string) => z.int().min(0).describe(description);
export const processesSummarySchema = z
  .object({
    runs: count('Processos iniciados.'),
    steps: z.object({
      open: count('Etapas não concluídas.'),
      unassigned: count('Etapas não concluídas sem responsável elegível (RN-48: usuário ativo ou o proprietário).'),
      late: count('Etapas não concluídas com o prazo vencido.'),
      completed: count('Etapas concluídas.'),
      completedWithOriginalDue: count('Etapas concluídas que tinham prazo original (RN-43): a base da pontualidade.'),
      completedOnTime: count('Etapas concluídas até o prazo original.'),
    }),
    hours: z.number().min(0).describe('Horas realizadas, somadas em todas as etapas (RN-45).'),
  })
  .meta({ id: 'ProcessesSummary' });
export type ProcessesSummaryDto = z.infer<typeof processesSummarySchema>;

export const assigneeSchema = z
  .object({ id: z.uuid(), name: z.string(), role: z.enum(['owner', 'member']) })
  .meta({ id: 'ProcessAssignee' });
export type AssigneeDto = z.infer<typeof assigneeSchema>;
/** Teto da lista de responsáveis (§8.1): a rota não é paginada, então o limite é real e não cresce com a base. */
export const ASSIGNEES_LIMIT = 500;
export const assigneesResponseSchema = z.object({ items: z.array(assigneeSchema).max(ASSIGNEES_LIMIT) }).meta({ id: 'ProcessAssignees' });

/**
 * Download: o corpo é o próprio arquivo (stream), com o `Content-Type` gravado em `process_files.mime`.
 * O Fastify não serializa streams; o schema serve à tipagem da rota e ao OpenAPI. O `content` documenta os tipos
 * só nesta resposta (o `produces` da rota valeria também para os erros, que são JSON).
 */
const binary = { schema: { type: 'string', format: 'binary' } };
export const fileContentSchema = z.custom<Readable>((value) => value instanceof Readable).meta({
  description: 'Conteúdo do arquivo (PDF, PNG, JPEG ou WebP).',
  content: Object.fromEntries(PROCESS_FILE_MIMES.map((mime) => [mime, binary])),
});

// ───────────────────────────── entradas ─────────────────────────────

export const processIdParamsSchema = z.object({ id: z.uuid() });
export const stepParamsSchema = z.object({ id: z.uuid(), stepId: z.string().regex(STEP_ID_PATTERN, 'Etapa inválida.') });
export const fileIdParamsSchema = z.object({ fileId: z.uuid() });

/** RF-54: situação do processo, com as regras da tela (`status.ts` do front). `unassigned` cruza com as outras. */
export const PROCESS_SITUATIONS = ['late', 'attention', 'on_track', 'completed', 'unassigned'] as const;
export type ProcessSituation = (typeof PROCESS_SITUATIONS)[number];

export const listProcessesQuerySchema = z.object({
  /** Parte do título, da referência ou do nome do modelo, sem diferenciar maiúsculas nem acentos. */
  q: text(120).optional(),
  situation: z.enum(PROCESS_SITUATIONS).optional(),
  sector: z.string().trim().min(1).max(60).optional(),
  limit: limitSchema,
  cursor: cursorSchema.optional(),
});
export type ListProcessesQuery = z.infer<typeof listProcessesQuerySchema>;

export const TITLE_REQUIRED_MESSAGE = 'Dê um nome ao processo.';
export const TEMPLATE_REQUIRED_MESSAGE = 'Selecione um modelo de processo.';

export const createProcessBodySchema = z
  .strictObject({
    templateId: z
      .string({ error: TEMPLATE_REQUIRED_MESSAGE })
      .trim()
      .min(1, TEMPLATE_REQUIRED_MESSAGE)
      .max(80, TEMPLATE_REQUIRED_MESSAGE),
    title: z
      .string({ error: TITLE_REQUIRED_MESSAGE })
      .trim()
      .min(1, TITLE_REQUIRED_MESSAGE)
      .max(PROCESS_LIMITS.title, tooLong(PROCESS_LIMITS.title)),
    /** Cliente, colaborador ou outra referência. Vazio = sem referência. */
    reference: text(PROCESS_LIMITS.reference).optional(),
  })
  .meta({ id: 'CreateProcessRequest' });
export type CreateProcessInput = z.infer<typeof createProcessBodySchema>;

const STEP_FIELDS = ['status', 'assignee', 'due', 'hours', 'notes', 'reason'] as const;

/**
 * Alteração parcial da etapa: campo ausente fica como está. `reason` é a justificativa desta alteração, exigida ao
 * bloquear (RN-42), mudar um prazo existente (RN-43) e reabrir (RN-44).
 */
export const updateStepBodySchema = z
  .strictObject({
    revision: z.int().min(1),
    status: z.enum(STEP_STATUSES, { error: StepMessages.status }).optional(),
    /** RN-48: usuário `active` da organização, o proprietário ou `null` (ninguém). */
    assignee: z.uuid({ error: StepMessages.assignee }).nullable().optional(),
    /** Data e hora com fuso; gravada em UTC. `null` remove o prazo. */
    due: z.iso.datetime({ offset: true, error: StepMessages.due }).nullable().optional(),
    /** RN-45 */
    hours: z
      .number({ error: StepMessages.hours })
      .min(0, StepMessages.hours)
      .max(PROCESS_LIMITS.maxHours, StepMessages.hours)
      .optional(),
    notes: text(PROCESS_LIMITS.notes).optional(),
    reason: text(PROCESS_LIMITS.reason).optional(),
  })
  .refine((body) => STEP_FIELDS.some((k) => body[k] !== undefined), { message: StepMessages.emptyPatch })
  .meta({ id: 'UpdateProcessStepRequest' });
export type UpdateStepInput = z.infer<typeof updateStepBodySchema>;
