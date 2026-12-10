import { z } from 'zod';

/**
 * Revisão técnica e notas do relatório — porte de `lib/report-review.ts` (versão Sites) como schemas Zod.
 * Mesmos limites (RN-33) e mensagens. Diferença: texto acima do limite, opção fora da lista e tipo errado
 * agora dão 400 em vez de serem cortados ou trocados em silêncio; data vazia vira `null` (era `''`).
 */

export const SYSTEMS = [
  'Câmeras / CFTV',
  'Alarme',
  'Portão',
  'Porta',
  'Cancela',
  'Facial / controle de acesso',
  'LPR',
  'Interfonia',
  'Cerca elétrica',
  'Rede / infraestrutura',
  'Energia',
  'Outros / a classificar',
] as const;
export type SystemName = (typeof SYSTEMS)[number];
export const OTHER_SYSTEM: SystemName = 'Outros / a classificar';

export const REVIEW_TYPES = ['preventive', 'corrective', 'other', 'unknown'] as const;
export const REVIEW_PRIORITIES = ['normal', 'emergency', 'unknown'] as const;
export const OCCURRENCE_RESULTS = ['normalized', 'partial', 'pending', 'unknown'] as const;
export const EVIDENCE_STAGES = ['before', 'after', 'other'] as const;
export const ACTION_STATUSES = ['open', 'doing', 'done'] as const;
export const ACTION_PRIORITIES = ['high', 'normal'] as const;
export type OccurrenceResult = (typeof OCCURRENCE_RESULTS)[number];
export type ReviewType = (typeof REVIEW_TYPES)[number];

export const MAX_REVIEW_ITEMS = 20;
export const ReviewMessages = {
  date: 'Informe uma data e horário válidos.',
  items: `Quantidade de itens acima do limite de ${MAX_REVIEW_ITEMS}.`,
  https: 'A referência fotográfica deve usar um link HTTPS.',
  reviewedBy: 'Informe quem conferiu a ficha.',
  order: 'O horário final não pode anteceder o inicial.',
  future: 'Horários confirmados de atendimento não podem estar no futuro.',
  action: 'Toda ação precisa de responsável e prazo.',
  period: 'Período inválido.',
  periodOrder: 'O fim do período deve ser posterior ao início.',
  periodLength: 'O período pode ter no máximo 12 meses.',
} as const;

/** Texto aparado, opcional (`null`/ausente → `''`), com limite. */
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `Use no máximo ${max} caracteres.`)
    .nullish()
    .transform((v) => v ?? '');

/** Opção de uma lista; ausente → padrão. */
const choice = <const T extends readonly [string, ...string[]]>(options: T, fallback: T[number]) =>
  z
    .enum(options)
    .nullish()
    .transform((v): T[number] => v ?? fallback);

const ZONED_DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

function isRealDate(ymd: string): boolean {
  const d = new Date(`${ymd}T12:00:00Z`);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === ymd;
}

/** Data e hora com fuso explícito → ISO UTC. Vazio/ausente → `null`. */
const dateTime = z
  .string()
  .trim()
  .max(50, ReviewMessages.date)
  .nullish()
  .transform((value, ctx) => {
    if (!value) return null;
    if (!ZONED_DATE_TIME.test(value) || !isRealDate(value.slice(0, 10)) || !Number.isFinite(Date.parse(value))) {
      ctx.addIssue({ code: 'custom', message: ReviewMessages.date });
      return z.NEVER;
    }
    return new Date(value).toISOString();
  });

const items = <T extends z.ZodType>(item: T) =>
  z
    .array(item)
    .max(MAX_REVIEW_ITEMS, ReviewMessages.items)
    .nullish()
    .transform((v): z.output<T>[] => v ?? []);

const occurrenceSchema = z.object({
  system: choice(SYSTEMS, OTHER_SYSTEM),
  location: text(180),
  equipment: text(180),
  problem: text(1500),
  diagnosis: text(1500),
  service: text(1500),
  tests: text(1000),
  result: choice(OCCURRENCE_RESULTS, 'unknown'),
});

const checklistSchema = z.object({ item: text(150), condition: text(300), action: text(600), result: text(300) });
const materialSchema = z.object({ description: text(250), quantity: text(30), unit: text(30), equipment: text(180), note: text(300) });
const evidenceSchema = z
  .object({ label: text(180), stage: choice(EVIDENCE_STAGES, 'other'), url: text(2000) })
  .superRefine((e, ctx) => {
    // RN-32: só link HTTPS informado pelo analista (sem upload ou cópia).
    if (e.url && !/^https:\/\//i.test(e.url)) ctx.addIssue({ code: 'custom', path: ['url'], message: ReviewMessages.https });
  });

const actionSchema = z
  .object({
    description: text(1200),
    reason: text(700),
    owner: text(180),
    dueAt: dateTime,
    status: choice(ACTION_STATUSES, 'open'),
    priority: choice(ACTION_PRIORITIES, 'normal'),
  })
  .nullish()
  .transform((a) => a ?? { description: '', reason: '', owner: '', dueAt: null, status: 'open' as const, priority: 'normal' as const });

/** Corpo da revisão técnica de um atendimento (RF-41). */
export const reviewInputSchema = z
  .object({
    reviewedBy: text(150),
    type: choice(REVIEW_TYPES, 'unknown'),
    priority: choice(REVIEW_PRIORITIES, 'unknown'),
    demandAt: dateTime,
    firstServiceAt: dateTime,
    startedAt: dateTime,
    endedAt: dateTime,
    timingVerified: z
      .boolean()
      .nullish()
      .transform((v) => v === true),
    occurrences: items(occurrenceSchema),
    // Linhas vazias são descartadas, como na versão Sites.
    checklist: items(checklistSchema).transform((rows) => rows.filter((x) => x.item && (x.condition || x.action || x.result))),
    materials: items(materialSchema).transform((rows) => rows.filter((x) => x.description)),
    evidence: items(evidenceSchema).transform((rows) => rows.filter((x) => x.url)),
    action: actionSchema,
  })
  .superRefine((r, ctx) => {
    if (!r.reviewedBy) ctx.addIssue({ code: 'custom', path: ['reviewedBy'], message: ReviewMessages.reviewedBy });
    for (const [start, end, field] of [
      [r.demandAt, r.firstServiceAt, 'firstServiceAt'],
      [r.startedAt, r.endedAt, 'endedAt'],
    ] as const) {
      if (start && end && Date.parse(end) < Date.parse(start)) ctx.addIssue({ code: 'custom', path: [field], message: ReviewMessages.order });
    }
    if (r.action.description && (!r.action.owner || !r.action.dueAt)) ctx.addIssue({ code: 'custom', path: ['action'], message: ReviewMessages.action });
  });

export type Review = z.output<typeof reviewInputSchema>;
export type ReviewOccurrence = Review['occurrences'][number];
export type ReviewAction = Review['action'];

/**
 * Horários conferidos não podem estar no futuro. Fica fora do schema porque depende do relógio.
 * Devolve o campo com problema, ou `null`.
 */
export function futureTimingField(review: Review, now: Date): string | null {
  if (!review.timingVerified) return null;
  for (const field of ['demandAt', 'firstServiceAt', 'startedAt', 'endedAt'] as const) {
    const value = review[field];
    if (value && Date.parse(value) > now.getTime()) return field;
  }
  return null;
}

/** Notas do relatório por cliente/período (RF-42). */
export const notesInputSchema = z
  .object({
    responsible: text(150),
    scope: text(2000),
    summary: text(3000),
    conclusion: text(4000),
    reviewedBy: text(150),
  });
export type ReportNotes = z.output<typeof notesInputSchema>;

/** Dia do período (`YYYY-MM-DD`, ano 20xx, data existente). */
export const reportDateSchema = z
  .string()
  .regex(/^20\d{2}-\d{2}-\d{2}$/, ReviewMessages.period)
  .refine(isRealDate, ReviewMessages.period);

/** Último dia permitido para um período que começa em `start`: 12 meses menos um dia. */
export function lastAllowedDay(start: string): string {
  const [y, m, d] = start.split('-').map(Number) as [number, number, number];
  return new Date(Date.UTC(y, m - 1 + 12, d) - 86_400_000).toISOString().slice(0, 10);
}

/** Regras do intervalo: início ≤ fim e no máximo 12 meses. */
export function checkPeriod(start: string, end: string, ctx: z.RefinementCtx, endField: string) {
  // Data inválida já tem a própria mensagem.
  if (!reportDateSchema.safeParse(start).success || !reportDateSchema.safeParse(end).success) return;
  if (end < start) ctx.addIssue({ code: 'custom', path: [endField], message: ReviewMessages.periodOrder });
  else if (end > lastAllowedDay(start)) ctx.addIssue({ code: 'custom', path: [endField], message: ReviewMessages.periodLength });
}

/** Competências (`YYYY-MM`) cobertas pelo intervalo de dias, em ordem. */
export function monthsBetween(start: string, end: string): string[] {
  const months: string[] = [];
  let [y, m] = start.split('-').map(Number) as [number, number];
  const last = end.slice(0, 7);
  for (;;) {
    const period = `${y}-${String(m).padStart(2, '0')}`;
    months.push(period);
    if (period >= last) return months;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
}
