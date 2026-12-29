import { z } from 'zod';
import { cursorSchema, limitSchema } from '../../shared/pagination.js';

/** Tamanho máximo da busca de atendimentos (o mesmo da de clientes). */
export const SEARCH_MAX = 120;

export const operationKinds = ['task', 'ticket'] as const;
/** Etapa do chamado: `statusType` do AuvoDesk (RN-27). */
export const ticketStages = ['open', 'closed', 'cancelled'] as const;
/** Filtro de situação, só de chamados. `late` = em aberto, com o prazo vencido e sem primeiro atendimento. */
export const ticketSituations = ['open', 'late', 'closed'] as const;
export const syncResources = ['tasks', 'tickets'] as const;
export type SyncResource = (typeof syncResources)[number];
export const syncStatuses = ['pending', 'running', 'succeeded', 'failed'] as const;

/** Mensagens da versão Sites. */
export const PERIOD_MESSAGE = 'Selecione uma competência válida.';
export const RESOURCE_MESSAGE = 'Atualize a página e escolha a competência para sincronizar os atendimentos.';
export const PERIOD_PATTERN = /^20\d{2}-(0[1-9]|1[0-2])$/;

/** Competência `YYYY-MM` (mesma regra do CHECK `ck_operations__source_period`). */
export const periodSchema = z.string({ error: PERIOD_MESSAGE }).regex(PERIOD_PATTERN, PERIOD_MESSAGE);

export const syncBodySchema = z
  .strictObject({
    resource: z.enum(syncResources, { error: RESOURCE_MESSAGE }),
    period: periodSchema,
  })
  .meta({ id: 'AuvoSyncRequest' });
export type SyncInput = z.infer<typeof syncBodySchema>;

export const syncStateSchema = z
  .object({
    resource: z.enum(['tasks', 'tickets', 'customers']),
    period: z.string(),
    status: z.enum(syncStatuses),
    /** Registros lidos no Auvo na última execução bem-sucedida; `null` em andamento ou com falha (RN-25: não é zero). */
    count: z.number().int().nullable(),
    upstreamStatus: z.number().int().nullable(),
    errorMessage: z.string().nullable(),
    startedAt: z.iso.datetime().nullable(),
    finishedAt: z.iso.datetime().nullable(),
    updatedAt: z.iso.datetime(),
  })
  .meta({ id: 'SyncState' });
export type SyncStateDto = z.infer<typeof syncStateSchema>;

export const syncStateQuerySchema = z.object({
  /** Competência inicial, inclusiva. */
  from: periodSchema.optional(),
  /** Competência final, inclusiva. */
  to: periodSchema.optional(),
});
export type SyncStateQuery = z.infer<typeof syncStateQuerySchema>;

export const syncStateListSchema = z.object({ items: z.array(syncStateSchema) }).meta({ id: 'SyncStateList' });

export const technicalDetailSchema = z
  .object({
    collectedAt: z.iso.datetime(),
    report: z.string(),
    answers: z.array(z.object({ question: z.string(), answer: z.string() })),
    times: z.array(z.object({ label: z.string(), value: z.iso.datetime() })),
  })
  .meta({ id: 'TechnicalDetail' });

/**
 * Campos do atendimento gravado: colunas + campos da versão Sites guardados em `payload`. São os do `ReportOperation`
 * (relatórios), que já traz o cliente no topo do relatório.
 */
export const operationFieldsSchema = z.object({
  id: z.uuid(),
  kind: z.enum(operationKinds),
  source: z.string(),
  sourceId: z.string(),
  sourcePeriod: z.string(),
  customerId: z.uuid().nullable(),
  customerSourceId: z.string().nullable(),
  title: z.string(),
  status: z.string().nullable(),
  stage: z.enum(ticketStages).nullable().describe('Etapa do chamado; `null` em tarefa e em situação não reconhecida.'),
  /** Agendamento da tarefa. Sempre `null` em chamado (use `openedAt`). */
  scheduledAt: z.iso.datetime().nullable(),
  openedAt: z.iso.datetime().nullable(),
  /** RN-27: do chamado. `firstAt` é o check-in mais cedo das OS ligadas; `needsMapping` = algum valor não foi reconhecido. */
  firstAt: z.iso.datetime().nullable(),
  closedAt: z.iso.datetime().nullable(),
  slaDue: z.iso.datetime().nullable(),
  priority: z.string().nullable(),
  owner: z.string(),
  system: z.string(),
  finished: z.boolean().nullable(),
  linkedTaskIds: z.array(z.string()),
  ticketId: z.string().nullable(),
  needsMapping: z.boolean(),
  technicalDetail: technicalDetailSchema.nullable(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
});
export type OperationFieldsDto = z.infer<typeof operationFieldsSchema>;

/** `Operation` de docs/spec/auvo-atendimentos.md: os campos gravados e o nome do cliente vinculado. */
export const operationSchema = operationFieldsSchema
  .extend({
    customerName: z.string().nullable().describe('Nome do cliente vinculado (`customerId`); `null` sem vínculo.'),
  })
  .meta({ id: 'Operation' });
export type OperationDto = z.infer<typeof operationSchema>;

export const listOperationsQuerySchema = z.object({
  customerId: z.uuid().optional(),
  kind: z.enum(operationKinds).optional(),
  /** Dia inicial, inclusivo, no fuso `AUVO_TIMEZONE`. */
  from: z.iso.date().optional(),
  /** Dia final, inclusivo, no fuso `AUVO_TIMEZONE`. */
  to: z.iso.date().optional(),
  /**
   * Busca (D10): o número exato da OS ou do chamado, ou parte do responsável ou do nome do cliente, sem diferenciar
   * maiúsculas nem acentos. O título fica de fora. A query string não vai para o log das requisições.
   */
  q: z.string().trim().max(SEARCH_MAX, `Use no máximo ${SEARCH_MAX} caracteres.`).optional(),
  situation: z.enum(ticketSituations).optional().describe('Só chamados: em aberto, atrasados ou encerrados.'),
  limit: limitSchema,
  cursor: cursorSchema.optional(),
});
export type ListOperationsQuery = z.infer<typeof listOperationsQuerySchema>;

export const operationListSchema = z
  .object({
    items: z.array(operationSchema),
    nextCursor: z.string().nullable(),
    total: z.number().int().nullable().describe('Atendimentos do filtro, em todas as páginas. Só na primeira página; com `cursor`, `null`.'),
  })
 .meta({ id: 'OperationList' });

export const operationIdParamsSchema = z.object({ id: z.uuid() });
