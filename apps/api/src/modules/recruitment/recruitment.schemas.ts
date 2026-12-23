import { z } from 'zod';
import { cursorSchema, limitSchema } from '../../shared/pagination.js';

/**
 * Contratos do recrutamento (docs/spec/recrutamento.md, RF-60/61, RN-50–53). Portados de `lib/recruitment.ts` da versão Sites.
 * Diferença deliberada, como nos outros módulos: texto acima do limite é recusado (400), nunca cortado em silêncio.
 */

// ───────────────────────────── valores de domínio ─────────────────────────────

/** Etapas do candidato (versão Sites). */
export const candidateStatuses = ['A revisar', 'Solicitar informações', 'Entrevistar', 'Em entrevista', 'Banco de talentos', 'Não avançar', 'Contratado'] as const;
export type CandidateStatus = (typeof candidateStatuses)[number];
/** RN-52: estas decisões exigem justificativa. */
export const DECISION_STATUSES: readonly CandidateStatus[] = ['Não avançar', 'Contratado'];

export const assessmentStatuses = ['A revisar', 'Revisado'] as const;
export type AssessmentStatus = (typeof assessmentStatuses)[number];

/** Bases da vaga: a distância do candidato é medida até cada uma (versão Sites). */
export const BASES = ['Olinda', 'Paiva'] as const;
export type Base = (typeof BASES)[number];
/** Raio de triagem em km. Fixo na versão Sites; a tela só exibe. */
export const RADIUS_KM = 10;

/**
 * RN-54: critérios da triagem (versão Sites). `near`, `pending` e `far` são os grupos de distância até a base escolhida;
 * `stable`, ao menos um vínculo de 24 meses.
 */
export const triageCriteria = ['all', 'near', 'pending', 'far', 'stable'] as const;
export type TriageCriterion = (typeof triageCriteria)[number];
/** RN-54: grupo de distância até a base. 0 = confirmada até o raio; 1 = sem medição; 2 = acima do raio. */
export type DistanceGroup = 0 | 1 | 2;
/** RF-63: o CSV sai inteiro, até este número de linhas; acima, a pessoa filtra por seleção. */
export const EXPORT_MAX_ROWS = 2000;

/** Tipos gravados em `recruitment_items.kind`. `settings` não aparece na listagem: tem rota própria. */
export const recruitmentKinds = ['candidate', 'assessment', 'selection', 'run', 'settings'] as const;
export type RecruitmentKind = (typeof recruitmentKinds)[number];
export const listedKinds = ['candidate', 'assessment', 'selection', 'run'] as const;
export type ListedKind = (typeof listedKinds)[number];

export const LIMITS = {
  name: 200,
  email: 254,
  location: 200,
  summary: 10000,
  text: 60000,
  preference: 30,
  notes: 5000,
  evidence: 1000,
  distanceKm: 20000,
  sources: 40,
  sourceUrl: 2000,
  sourceSubject: 300,
  sourceReceived: 60,
  sourceFiles: 20,
  sourceFile: 200,
  candidatesPerImport: 250,
  questionnairesPerImport: 20,
  selectionId: 100,
  selectionTitle: 200,
  selectionPeriodLabel: 120,
  selectionNotes: 2000,
  externalId: 200,
  importSource: 120,
  baseAddress: 500,
  history: 100,
} as const;

/** Mensagens da versão Sites, preservadas onde a regra é a mesma. */
export const RecruitmentMessages = {
  importCount: 'Importe até 250 candidatos por lote.',
  selectionRequired: 'Seleção obrigatória.',
  selectionFields: 'Nome e data inicial obrigatórios.',
  invalidCandidate: 'Candidato inválido.',
  invalidSource: 'Origem de e-mail inválida.',
  invalidCriteria: 'Critérios inválidos.',
  duplicates: 'O lote contém candidatos repetidos. Corrija antes de importar.',
  questionnaireCount: 'Selecione de 1 a 20 arquivos por lote.',
  invalidStatus: 'Situação inválida.',
  invalidReview: 'Revisão inválida.',
  decisionNotes: 'Registre a justificativa da decisão humana.',
  reviewNotes: 'Registre as evidências e a avaliação das respostas abertas.',
  invalidDistance: 'Distância inválida.',
  distanceEvidence: 'Informe a fonte/rota e a data da distância.',
  candidateNotFound: 'Candidato não encontrado.',
  assessmentNotFound: 'Resultado não encontrado.',
  selectionNotFound: 'Seleção não encontrada.',
  emptyUpdate: 'Informe ao menos um campo da revisão.',
  invalidBase: 'Base inválida.',
  invalidCriterion: 'Critério inválido.',
  exportTooLarge: `O CSV passa de ${EXPORT_MAX_ROWS} candidatos. Escolha uma seleção ou filtre por etapa e critério.`,
} as const;

const tooLong = (max: number) => `Use no máximo ${max} caracteres.`;
/** Texto opcional aparado; ausente = vazio. */
const optionalText = (max: number) => z.string().trim().max(max, tooLong(max)).optional();
const emailSchema = z.email();

/** Id da seleção (enviado pelo robô). Sem `@` nem espaços: identificador técnico, nunca dado pessoal. */
export const SELECTION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,100}$/;
/** Id externo do candidato no robô (versão Sites). Fica só no `payload`: na URL vai o UUID derivado (RN-53). */
export const EXTERNAL_ID_PATTERN = /^[-a-zA-Z0-9_:.@]{1,200}$/;
/** Id da avaliação: SHA-256 hex das respostas (RN-50). */
export const ASSESSMENT_ID_PATTERN = /^[0-9a-f]{64}$/;

const selectionIdSchema = z
  .string({ error: RecruitmentMessages.selectionRequired })
  .trim()
  .min(1, RecruitmentMessages.selectionRequired)
  .regex(SELECTION_ID_PATTERN, 'Use até 100 letras sem acento, números, ponto, dois-pontos, hífen ou sublinhado.');

const stabilitySchema = z.literal([0, 1], { error: RecruitmentMessages.invalidCriteria }).nullable();
const operationsSchema = z.literal([0, 1, 2, 3], { error: RecruitmentMessages.invalidCriteria });
const educationSchema = z.literal([0, 1, 2], { error: RecruitmentMessages.invalidCriteria }).nullable();

const distanceValueSchema = z
  .number({ error: RecruitmentMessages.invalidDistance })
  .min(0, RecruitmentMessages.invalidDistance)
  .max(LIMITS.distanceKm, RecruitmentMessages.invalidDistance)
  .nullable();

// ───────────────────────────── payloads gravados (jsonb) ─────────────────────────────

export const candidateSourceSchema = z
  .strictObject({
    url: z
      .string({ error: RecruitmentMessages.invalidSource })
      .max(LIMITS.sourceUrl, RecruitmentMessages.invalidSource)
      .regex(/^https:\/\/mail\.google\.com\//, RecruitmentMessages.invalidSource),
    subject: z.string().trim().max(LIMITS.sourceSubject, tooLong(LIMITS.sourceSubject)).default(''),
    received: z.string().trim().max(LIMITS.sourceReceived, tooLong(LIMITS.sourceReceived)).default(''),
    files: z.array(z.string().trim().max(LIMITS.sourceFile, tooLong(LIMITS.sourceFile))).max(LIMITS.sourceFiles).default([]),
  })
  .meta({ id: 'RecruitmentCandidateSource' });
export type CandidateSource = z.output<typeof candidateSourceSchema>;

const distanceSchema = z.object({ Olinda: z.number().nullable(), Paiva: z.number().nullable() });
const distanceEvidenceSchema = z.object({ Olinda: z.string(), Paiva: z.string() });

const candidateHistorySchema = z.object({
  at: z.string(),
  actor: z.string(),
  action: z.string(),
  status: z.string().optional(),
  notes: z.string().optional(),
  distance: distanceSchema.optional(),
});

export const candidatePayloadSchema = z.object({
  /** `import` (robô, RF-61) ou `manual` (cadastro na tela). */
  origin: z.enum(['import', 'manual']),
  /** Id do candidato no robô; `null` no cadastro manual. */
  externalId: z.string().nullable(),
  /** Id da seleção; `null` quando o cadastro manual não indicou uma. */
  selection: z.string().nullable(),
  name: z.string(),
  email: z.string(),
  location: z.string(),
  summary: z.string(),
  /** 1 = ao menos um vínculo de 24 meses; 0 = nenhum; `null` = a confirmar. */
  stability: z.union([z.literal(0), z.literal(1)]).nullable(),
  /** Experiência operacional, de 0 a 3. */
  operations: z.union([z.literal(0), z.literal(1), z.literal(2), z.literal(3)]),
  /** 2 = superior concluído; 1 = cursando; 0 = sem superior; `null` = a confirmar. */
  education: z.union([z.literal(0), z.literal(1), z.literal(2)]).nullable(),
  sources: z.array(z.object({ url: z.string(), subject: z.string(), received: z.string(), files: z.array(z.string()) })),
  text: z.string(),
  preference: z.string(),
  reviewStatus: z.enum(candidateStatuses),
  notes: z.string(),
  distance: distanceSchema,
  distanceEvidence: distanceEvidenceSchema,
  history: z.array(candidateHistorySchema),
});
export type CandidatePayload = z.infer<typeof candidatePayloadSchema>;

export const assessmentPayloadSchema = z.object({
  response: z.object({ schema: z.string(), role: z.string(), name: z.string(), date: z.string(), answers: z.array(z.string()), open: z.array(z.string()) }),
  name: z.string(),
  role: z.string(),
  title: z.string(),
  schema: z.string(),
  date: z.string(),
  score: z.number(),
  points: z.number(),
  max: z.number(),
  exact: z.int(),
  totalQuestions: z.int(),
  dimensions: z.array(z.object({ name: z.string(), points: z.number(), max: z.number(), count: z.int(), percent: z.number() })),
  details: z.array(
    z.object({
      number: z.union([z.int(), z.string()]),
      question: z.string(),
      competency: z.string(),
      chosen: z.string(),
      expected: z.string(),
      points: z.number(),
      max: z.number(),
      exact: z.boolean(),
      options: z.array(z.string()).optional(),
    }),
  ),
  open: z.array(z.object({ id: z.string(), question: z.string(), answer: z.string(), criteria: z.array(z.string()).optional() })),
  summary: z.string(),
  notes: z.string(),
  reviewStatus: z.enum(assessmentStatuses),
  scope: z.string(),
  importedAt: z.string(),
  /** Nome de quem importou. */
  actor: z.string(),
  reviewedBy: z.string().nullable().default(null),
  reviewedAt: z.string().nullable().default(null),
});
export type AssessmentPayload = z.output<typeof assessmentPayloadSchema>;

export const selectionPayloadSchema = z.object({
  title: z.string(),
  since: z.string(),
  periodLabel: z.string(),
  messageCount: z.int().nullable(),
  notes: z.string(),
});
export type SelectionPayload = z.infer<typeof selectionPayloadSchema>;

export const runPayloadSchema = z.object({
  selection: z.string(),
  added: z.int(),
  existing: z.int(),
  /** Nome da conta de serviço que importou. */
  actor: z.string(),
  at: z.string(),
  source: z.string(),
});
export type RunPayload = z.infer<typeof runPayloadSchema>;

export const settingsPayloadSchema = z.object({ Olinda: z.string(), Paiva: z.string() });
export type SettingsPayload = z.infer<typeof settingsPayloadSchema>;

// ───────────────────────────── respostas ─────────────────────────────

const itemMeta = { revision: z.int(), createdAt: z.iso.datetime(), updatedAt: z.iso.datetime() };

export const candidateSchema = candidatePayloadSchema
  .extend({ kind: z.literal('candidate'), id: z.uuid(), ...itemMeta })
  .meta({ id: 'RecruitmentCandidate' });
export type CandidateDto = z.infer<typeof candidateSchema>;

export const assessmentSchema = assessmentPayloadSchema
  .extend({ kind: z.literal('assessment'), id: z.string().regex(ASSESSMENT_ID_PATTERN), ...itemMeta })
  .meta({ id: 'RecruitmentAssessment' });
export type AssessmentDto = z.output<typeof assessmentSchema>;

export const selectionSchema = selectionPayloadSchema
  .extend({ kind: z.literal('selection'), id: z.string(), ...itemMeta })
  .meta({ id: 'RecruitmentSelection' });
export type SelectionDto = z.infer<typeof selectionSchema>;

export const runSchema = runPayloadSchema.extend({ kind: z.literal('run'), id: z.uuid(), ...itemMeta }).meta({ id: 'RecruitmentImportRun' });
export type RunDto = z.infer<typeof runSchema>;

export const recruitmentItemSchema = z
  .discriminatedUnion('kind', [candidateSchema, assessmentSchema, selectionSchema, runSchema])
  .meta({ id: 'RecruitmentItem' });
export type RecruitmentItemDto = z.output<typeof recruitmentItemSchema>;

export const recruitmentListSchema = z
  .object({ items: z.array(recruitmentItemSchema), nextCursor: z.string().nullable() })
  .meta({ id: 'RecruitmentItemList' });

/** RF-62: candidato na triagem, com a pontuação e o grupo de distância da RN-54 calculados pela API. */
export const triageCandidateSchema = candidateSchema
  .extend({
    /** Pontuação de triagem, de 0 a 100. Regra de triagem, não previsão de desempenho. */
    score: z.int(),
    /** 0 = distância confirmada até o raio; 1 = sem medição; 2 = acima do raio (até a base pedida). */
    distanceGroup: z.union([z.literal(0), z.literal(1), z.literal(2)]),
  })
  .meta({ id: 'RecruitmentTriageCandidate' });
export type TriageCandidateDto = z.infer<typeof triageCandidateSchema>;

export const triageListSchema = z
  .object({ items: z.array(triageCandidateSchema), nextCursor: z.string().nullable() })
  .meta({ id: 'RecruitmentTriageList' });

export const triageSummarySchema = z
  .object({
    /** Candidatos da seleção (ou de todas). */
    total: z.int(),
    /** Com ao menos um vínculo de 24 meses. */
    stable: z.int(),
    /** Com experiência operacional direta (`operations = 3`). */
    directOperations: z.int(),
    /** Sem distância medida até a base pedida. */
    distancePending: z.int(),
  })
  .meta({ id: 'RecruitmentTriageSummary' });
export type TriageSummaryDto = z.infer<typeof triageSummarySchema>;

export const assessmentListSchema = z
  .object({ items: z.array(assessmentSchema), nextCursor: z.string().nullable() })
  .meta({ id: 'RecruitmentAssessmentList' });

export const settingsSchema = z
  .object({
    Olinda: z.string(),
    Paiva: z.string(),
    radiusKm: z.number(),
    /** `null` enquanto as bases não foram salvas (o `PUT` cria sem `revision`). */
    revision: z.int().nullable(),
    updatedAt: z.iso.datetime().nullable(),
  })
  .meta({ id: 'RecruitmentSettings' });
export type SettingsDto = z.infer<typeof settingsSchema>;

// ───────────────────────────── entradas ─────────────────────────────

export const listRecruitmentQuerySchema = z.object({
  kind: z.enum(listedKinds).optional(),
  limit: limitSchema,
  cursor: cursorSchema.optional(),
});
export type ListRecruitmentQuery = z.infer<typeof listRecruitmentQuerySchema>;

const positionCursorHint = 'Cursor opaco: a posição na ordem da triagem, nunca dado do candidato.';

/** RF-62: triagem de candidatos. Os filtros vão à API; a ordem é a da RN-54. A busca livre é outra rota (RF-65). */
export const triageQuerySchema = z.object({
  selection: selectionIdSchema.optional(),
  reviewStatus: z.enum(candidateStatuses, { error: RecruitmentMessages.invalidStatus }).optional(),
  base: z.enum(BASES, { error: RecruitmentMessages.invalidBase }).default('Olinda'),
  criterion: z.enum(triageCriteria, { error: RecruitmentMessages.invalidCriterion }).default('all'),
  limit: limitSchema,
  cursor: cursorSchema.optional().describe(positionCursorHint),
});
export type TriageQuery = z.infer<typeof triageQuerySchema>;

/**
 * RF-65: a triagem com busca livre. Vai no corpo de um `POST` porque o termo costuma ser dado pessoal, que não pode ir
 * para a URL (AGENTS §2.1). Só lê.
 */
export const searchCandidatesBodySchema = z
  .strictObject({
    q: z.string().trim().min(1, 'Informe o texto da busca.').max(120, 'Use no máximo 120 caracteres.'),
    ...triageQuerySchema.shape,
  })
  .meta({ id: 'SearchRecruitmentCandidatesRequest' });

/** RF-63: o CSV usa os mesmos filtros da triagem, sem paginação (até `EXPORT_MAX_ROWS`). */
export const exportQuerySchema = triageQuerySchema.omit({ limit: true, cursor: true });
export type ExportQuery = z.infer<typeof exportQuerySchema>;

/** RF-63: contadores da seleção (ou de todas), como na versão Sites. A base muda só `distancePending`. */
export const triageSummaryQuerySchema = triageQuerySchema.pick({ selection: true, base: true });
export type TriageSummaryQuery = z.infer<typeof triageSummaryQuerySchema>;

/** A base decide o grupo de distância do candidato aberto. */
export const candidateQuerySchema = triageQuerySchema.pick({ base: true });

/** RF-64: avaliações por vaga, em ordem vaga → nota ↓ → nome. */
export const assessmentsQuerySchema = z.object({
  role: z.string().trim().min(1).max(60).regex(/^[A-Za-z0-9_-]+$/, 'Vaga inválida.').optional(),
  limit: limitSchema,
  cursor: cursorSchema.optional().describe(positionCursorHint),
});
export type AssessmentsQuery = z.infer<typeof assessmentsQuerySchema>;

export const candidateIdParamsSchema = z.object({ id: z.uuid() });
export const assessmentIdParamsSchema = z.object({ id: z.string().regex(ASSESSMENT_ID_PATTERN, 'Avaliação inválida.') });

/** RF-60: cadastro manual de um candidato. Critérios ausentes ficam "a confirmar" (operações = 0). */
export const createCandidateBodySchema = z
  .strictObject({
    selection: selectionIdSchema.optional(),
    name: z
      .string({ error: 'Informe o nome do candidato.' })
      .trim()
      .min(1, 'Informe o nome do candidato.')
      .max(LIMITS.name, tooLong(LIMITS.name)),
    email: z
      .string()
      .trim()
      .max(LIMITS.email, tooLong(LIMITS.email))
      .refine((v) => v === '' || emailSchema.safeParse(v).success, 'Informe um e-mail válido.')
      .optional(),
    location: optionalText(LIMITS.location),
    summary: optionalText(LIMITS.summary),
    text: optionalText(LIMITS.text),
    preference: optionalText(LIMITS.preference),
    stability: stabilitySchema.optional(),
    operations: operationsSchema.optional(),
    education: educationSchema.optional(),
  })
  .meta({ id: 'CreateRecruitmentCandidateRequest' });
export type CreateCandidateInput = z.infer<typeof createCandidateBodySchema>;

const revisionSchema = z.int('Revisão obrigatória.').min(1, 'Revisão obrigatória.');

/** RF-60: revisão humana do candidato. Parcial: o campo ausente fica como está. */
export const updateCandidateBodySchema = z
  .strictObject({
    revision: revisionSchema,
    reviewStatus: z.enum(candidateStatuses, { error: RecruitmentMessages.invalidStatus }).optional(),
    notes: optionalText(LIMITS.notes),
    distance: z.strictObject({ Olinda: distanceValueSchema.optional(), Paiva: distanceValueSchema.optional() }).optional(),
    distanceEvidence: z.strictObject({ Olinda: optionalText(LIMITS.evidence), Paiva: optionalText(LIMITS.evidence) }).optional(),
  })
  .refine((b) => b.reviewStatus !== undefined || b.notes !== undefined || b.distance !== undefined || b.distanceEvidence !== undefined, {
    message: RecruitmentMessages.emptyUpdate,
  })
  .meta({ id: 'UpdateRecruitmentCandidateRequest' });
export type UpdateCandidateInput = z.infer<typeof updateCandidateBodySchema>;

/** RN-50: de 1 a 20 arquivos de respostas. O conteúdo de cada um é conferido pela análise (`questionnaires.ts`). */
export const importQuestionnairesBodySchema = z
  .strictObject({
    responses: z
      .array(z.unknown(), { error: RecruitmentMessages.questionnaireCount })
      .min(1, RecruitmentMessages.questionnaireCount)
      .max(LIMITS.questionnairesPerImport, RecruitmentMessages.questionnaireCount),
  })
  .meta({ id: 'ImportQuestionnairesRequest' });
export type ImportQuestionnairesInput = z.infer<typeof importQuestionnairesBodySchema>;

export const importQuestionnairesResultSchema = z
  .object({
    added: z.int(),
    existing: z.int(),
    total: z.int(),
    /** Id da avaliação de cada arquivo, na ordem enviada. */
    ids: z.array(z.string()),
  })
  .meta({ id: 'ImportQuestionnairesResult' });
export type ImportQuestionnairesResult = z.infer<typeof importQuestionnairesResultSchema>;

export const reviewAssessmentBodySchema = z
  .strictObject({
    revision: revisionSchema,
    reviewStatus: z.enum(assessmentStatuses, { error: RecruitmentMessages.invalidReview }),
    notes: z.string().trim().max(LIMITS.notes, tooLong(LIMITS.notes)).default(''),
  })
  .meta({ id: 'ReviewRecruitmentAssessmentRequest' });
export type ReviewAssessmentInput = z.output<typeof reviewAssessmentBodySchema>;

export const saveSettingsBodySchema = z
  .strictObject({
    /** Sem `revision` cria; com ela, atualiza se for a atual (RN-51). */
    revision: revisionSchema.optional(),
    Olinda: z.string().trim().max(LIMITS.baseAddress, tooLong(LIMITS.baseAddress)),
    Paiva: z.string().trim().max(LIMITS.baseAddress, tooLong(LIMITS.baseAddress)),
  })
  .meta({ id: 'SaveRecruitmentSettingsRequest' });
export type SaveSettingsInput = z.infer<typeof saveSettingsBodySchema>;

// ───────────────────────────── importação pelo robô (RF-61) ─────────────────────────────

const importSelectionSchema = z
  .strictObject(
    {
      id: selectionIdSchema,
      title: z
        .string({ error: RecruitmentMessages.selectionFields })
        .trim()
        .min(1, RecruitmentMessages.selectionFields)
        .max(LIMITS.selectionTitle, tooLong(LIMITS.selectionTitle)),
      /** Início do recorte de e-mails: data (`YYYY-MM-DD`) ou data e hora com fuso. */
      since: z.union([z.iso.date(), z.iso.datetime({ offset: true })], { error: RecruitmentMessages.selectionFields }),
      periodLabel: optionalText(LIMITS.selectionPeriodLabel),
      messageCount: z.int().min(0).max(1_000_000).optional(),
      notes: optionalText(LIMITS.selectionNotes),
    },
    { error: RecruitmentMessages.selectionRequired },
  )
  .meta({ id: 'ImportRecruitmentSelection' });

const importCandidateSchema = z
  .strictObject({
    id: z.string({ error: RecruitmentMessages.invalidCandidate }).regex(EXTERNAL_ID_PATTERN, RecruitmentMessages.invalidCandidate),
    name: z
      .string({ error: RecruitmentMessages.invalidCandidate })
      .trim()
      .min(1, RecruitmentMessages.invalidCandidate)
      .max(LIMITS.name, tooLong(LIMITS.name)),
    email: optionalText(LIMITS.email),
    location: optionalText(LIMITS.location),
    summary: z.string({ error: RecruitmentMessages.invalidCandidate }).trim().max(LIMITS.summary, tooLong(LIMITS.summary)),
    stability: stabilitySchema,
    operations: operationsSchema,
    education: educationSchema,
    sources: z
      .array(candidateSourceSchema, { error: RecruitmentMessages.invalidCandidate })
      .min(1, RecruitmentMessages.invalidCandidate)
      .max(LIMITS.sources, `Informe no máximo ${LIMITS.sources} origens por candidato.`),
    text: optionalText(LIMITS.text),
    preference: optionalText(LIMITS.preference),
  })
  .meta({ id: 'ImportRecruitmentCandidate' });
export type ImportCandidateItem = z.output<typeof importCandidateSchema>;

export const importCandidatesBodySchema = z
  .strictObject({
    selection: importSelectionSchema,
    candidates: z
      .array(importCandidateSchema, { error: RecruitmentMessages.importCount })
      .max(LIMITS.candidatesPerImport, RecruitmentMessages.importCount),
    /** Rótulo da origem no histórico de importações. Padrão: "Importação assistida". */
    source: optionalText(LIMITS.importSource),
  })
  .meta({ id: 'ImportRecruitmentCandidatesRequest' });
export type ImportCandidatesInput = z.output<typeof importCandidatesBodySchema>;

export const importCandidatesResultSchema = z
  .object({
    selection: z.string(),
    /** `true` se a seleção foi criada agora. Seleção existente mantém os dados da primeira importação (RN-53). */
    selectionCreated: z.boolean(),
    added: z.int(),
    existing: z.int(),
    total: z.int(),
    runId: z.uuid(),
  })
  .meta({ id: 'ImportRecruitmentCandidatesResult' });
export type ImportCandidatesResult = z.infer<typeof importCandidatesResultSchema>;
