import { createHash } from 'node:crypto';
import { z } from 'zod';
import { Errors } from '../../shared/errors.js';
import financeJson from './finance-questionnaire-banks.json' with { type: 'json' };
import catalogJson from './questionnaire-catalog.json' with { type: 'json' };

/**
 * Questionários de recrutamento (RF-60), portados de `lib/questionnaires.ts` da versão Sites com a mesma análise.
 * Os dois JSON são cópias sem mudanças de `lib/questionnaire-catalog.json` e `lib/finance-questionnaire-banks.json`.
 * Ficam na memória do processo e mudam só com deploy (SPEC §9). São validados no boot: catálogo inválido derruba a API.
 */

const text = (max: number) => z.string().trim().min(1).max(max);

/** Questionário situacional por vaga: para cada questão, a melhor e a pior entre 4 alternativas. */
const roleQuestionSchema = z.strictObject({ q: text(1000), options: z.array(text(500)).length(4), competency: text(120) });
const roleKeySchema = z.strictObject({
  // Pontuação de cada alternativa (A–D): uma permutação de 1, 2, 3 e 4.
  scores: z
    .array(z.int().min(1).max(4))
    .length(4)
    .refine((s) => new Set(s).size === 4, 'As pontuações devem ser 1, 2, 3 e 4, sem repetição.'),
  competency: text(120),
});
const roleQuestionnaireSchema = z
  .strictObject({
    title: text(200),
    schema: text(60),
    version: text(120),
    questions: z.array(roleQuestionSchema).min(1).max(200),
    key: z.array(roleKeySchema),
  })
  .refine((r) => r.key.length === r.questions.length, 'O gabarito precisa ter uma entrada por questão.');

const financeOptionQuestionSchema = z.strictObject({
  id: text(20),
  axis: text(120),
  title: text(2000),
  options: z.union([z.array(text(500)).min(2).max(10), z.array(z.strictObject({ id: text(40), text: text(500) })).min(2).max(10)]),
  correct: z.union([z.int().min(0), text(40)]),
  why: text(1000),
});
const financeOpenQuestionSchema = z.strictObject({ id: text(20), axis: text(120), title: text(2000), criteria: z.array(text(500)).min(1).max(20) });
const financeQuestionSchema = z.union([financeOptionQuestionSchema, financeOpenQuestionSchema]);

/** Versões do questionário financeiro reconhecidas pelo campo `version` do arquivo de respostas. */
export const FINANCE_VERSIONS = ['ZARTIC-FIN-1', 'ZARTIC-FIN-2'] as const;
type FinanceVersion = (typeof FINANCE_VERSIONS)[number];

/** Ordem da lista da versão Sites: as vagas técnicas e administrativas e, por último, o financeiro. */
const ROLE_ORDER = ['manutencao', 'instalacao', 'aux_instalacao', 'adm_olinda', 'adm_paiva', 'supervisor'] as const;
const FINANCE_ROLE = 'financeiro';
const FINANCE_SUMMARY = { id: FINANCE_ROLE, title: 'Analista Administrativo/Financeiro', version: 'FIN-2 existente', count: 24, url: '/questionarios/financeiro.html' };

const rolesSchema = z.record(z.string().regex(/^[a-z_]{1,40}$/), roleQuestionnaireSchema).superRefine((roles, ctx) => {
  for (const id of ROLE_ORDER) if (!Object.hasOwn(roles, id)) ctx.addIssue({ code: 'custom', path: [id], message: `Vaga ausente no catálogo: ${id}` });
});

const financeBanksSchema = z
  .strictObject({ 'ZARTIC-FIN-1': z.array(financeQuestionSchema).min(1), 'ZARTIC-FIN-2': z.array(financeQuestionSchema).min(1) })
  .superRefine((banks, ctx) => {
    for (const version of FINANCE_VERSIONS) {
      const ids = new Set<string>();
      banks[version].forEach((q, i) => {
        if (ids.has(q.id)) ctx.addIssue({ code: 'custom', path: [version, i, 'id'], message: `Questão repetida: ${q.id}` });
        ids.add(q.id);
        if (!('options' in q)) return;
        const valid = isStringOptions(q.options)
          ? typeof q.correct === 'number' && q.correct < q.options.length
          : q.options.some((o) => o.id === q.correct);
        if (!valid) ctx.addIssue({ code: 'custom', path: [version, i, 'correct'], message: `Gabarito inválido na questão ${q.id}` });
      });
    }
  });

type RoleQuestionnaire = z.infer<typeof roleQuestionnaireSchema>;
type FinanceQuestion = z.infer<typeof financeQuestionSchema>;
type FinanceOptions = z.infer<typeof financeOptionQuestionSchema>['options'];

function isStringOptions(options: FinanceOptions): options is string[] {
  return typeof options[0] === 'string';
}

/** Item de `GET /api/recruitment/questionnaires`: os links abrem as provas estáticas do front. */
export const questionnaireSummarySchema = z
  .object({ id: z.string(), title: z.string(), version: z.string(), count: z.int(), url: z.string() })
  .meta({ id: 'QuestionnaireSummary' });
export type QuestionnaireSummary = z.infer<typeof questionnaireSummarySchema>;

export interface QuestionnaireCatalog {
  readonly roles: Readonly<Record<string, RoleQuestionnaire>>;
  readonly finance: Readonly<Record<FinanceVersion, readonly FinanceQuestion[]>>;
  readonly summaries: readonly QuestionnaireSummary[];
}

/** Lê e valida os dois catálogos. Chamado no `createApp`: JSON inválido impede a API de subir. */
export function loadQuestionnaireCatalog(rawRoles: unknown = catalogJson, rawFinance: unknown = financeJson): QuestionnaireCatalog {
  const roles = rolesSchema.parse(rawRoles);
  const finance = financeBanksSchema.parse(rawFinance);
  const summaries: QuestionnaireSummary[] = [
    ...ROLE_ORDER.map((id) => {
      const role = roles[id] as RoleQuestionnaire;
      return { id, title: role.title, version: role.version, count: role.questions.length, url: `/questionarios/index.html?vaga=${id}` };
    }),
    FINANCE_SUMMARY,
  ];
  return { roles, finance, summaries };
}

// ───────────────────────────── análise ─────────────────────────────

export interface AnalysisDetail {
  /** Número da questão (vagas) ou id da questão (financeiro, ex.: "Q3"). */
  number: number | string;
  question: string;
  competency: string;
  chosen: string;
  expected: string;
  points: number;
  max: number;
  exact: boolean;
  /** Alternativas A–D (só nas vagas). */
  options?: string[];
}

export interface AnalysisOpenAnswer {
  id: string;
  question: string;
  answer: string;
  /** Critérios de conferência (só no financeiro). */
  criteria?: string[];
}

export interface AnalysisDimension {
  name: string;
  points: number;
  max: number;
  count: number;
  percent: number;
}

/** Resultado da análise de um arquivo de respostas: o `payload` da avaliação, sem os campos da importação. */
export interface QuestionnaireAnalysis {
  /** Respostas normalizadas: o SHA-256 delas é o id da avaliação (reimportação idêntica não duplica). */
  response: { schema: string; role: string; name: string; date: string; answers: string[]; open: string[] };
  name: string;
  role: string;
  title: string;
  schema: string;
  date: string;
  score: number;
  points: number;
  max: number;
  exact: number;
  totalQuestions: number;
  dimensions: AnalysisDimension[];
  details: AnalysisDetail[];
  open: AnalysisOpenAnswer[];
  summary: string;
  notes: string;
  reviewStatus: 'A revisar';
  scope: string;
}

/** Mensagens da versão Sites, preservadas. Viram 400 com o número do arquivo (ver o service). */
export const QuestionnaireMessages = {
  invalidFile: 'Arquivo de respostas inválido.',
  invalidText: 'Texto inválido ou acima do limite.',
  financeAnswersMissing: 'Respostas financeiras ausentes.',
  incompatible: 'Vaga ou versão incompatível. Use o JSON gerado pelo questionário correspondente.',
  answerCount: 'Quantidade de respostas incompatível com a vaga.',
  nameOrDate: 'Nome ou data inválidos.',
  openIncomplete: 'Respostas abertas incompletas. Exporte o questionário finalizado.',
  partial: 'Arquivo parcial: finalize o questionário antes de importar.',
} as const;

const fail = (message: string): never => {
  throw Errors.validation(message);
};

const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Igual à versão Sites: o limite vale antes de aparar. */
function answerText(value: unknown, max = 12000): string {
  if (typeof value !== 'string' || value.length > max) fail(QuestionnaireMessages.invalidText);
  return (value as string).trim();
}

const LETTERS = 'ABCD';
const letterIndex = (v: unknown) => (typeof v === 'string' && v.length === 1 ? LETTERS.indexOf(v) : -1);

/**
 * Analisa um arquivo de respostas (JSON exportado pelo questionário). Lança 400 com a mensagem da versão Sites
 * quando o arquivo não serve. Função pura: não grava nada.
 */
export function analyzeQuestionnaire(catalog: QuestionnaireCatalog, input: unknown): QuestionnaireAnalysis {
  if (!isRecord(input)) return fail(QuestionnaireMessages.invalidFile);
  const x = input;
  let name: string;
  let role: string;
  let schema: string;
  let date: string;
  let details: AnalysisDetail[] = [];
  let open: AnalysisOpenAnswer[] = [];
  let total = 0;
  let max = 0;
  let exact = 0;

  if (x.version === 'ZARTIC-FIN-1' || x.version === 'ZARTIC-FIN-2') {
    schema = x.version;
    role = FINANCE_ROLE;
    name = answerText(x.name, 200);
    date = answerText(x.finished || x.started, 50);
    const answers = x.answers;
    if (!isRecord(answers)) return fail(QuestionnaireMessages.financeAnswersMissing);
    for (const q of catalog.finance[x.version]) {
      const answer = answers[q.id];
      if ('options' in q) {
        const chosenIndex = isStringOptions(q.options) ? (Number.isInteger(answer) && (answer as number) >= 0 && (answer as number) < q.options.length ? (answer as number) : -1) : q.options.findIndex((o) => o.id === answer);
        if (chosenIndex < 0) fail(`Resposta ausente ou inválida: ${q.id}`);
        const correctIndex = isStringOptions(q.options) ? (q.correct as number) : q.options.findIndex((o) => o.id === q.correct);
        const label = (i: number) => (isStringOptions(q.options) ? (q.options[i] as string) : (q.options[i] as { text: string }).text);
        const correct = chosenIndex === correctIndex;
        const points = correct ? 2.5 : 0;
        total += points;
        max += 2.5;
        exact += Number(correct);
        details.push({ number: q.id, question: q.title, competency: q.axis, chosen: label(chosenIndex), expected: label(correctIndex), points, max: 2.5, exact: correct });
      } else {
        open.push({ id: q.id, question: q.title, answer: answerText(answer), criteria: [...q.criteria] });
      }
    }
  } else {
    role = typeof x.vaga === 'string' ? x.vaga : '';
    const c = Object.hasOwn(catalog.roles, role) ? catalog.roles[role] : undefined;
    if (!c || x.schema !== c.schema) return fail(QuestionnaireMessages.incompatible);
    schema = c.schema;
    name = answerText(x.nome, 200);
    date = answerText(x.data, 50);
    const respostas = x.respostas;
    if (!Array.isArray(respostas) || respostas.length !== c.questions.length) return fail(QuestionnaireMessages.answerCount);
    details = c.questions.map((q, i) => {
      const a: unknown = respostas[i];
      const k = c.key[i] as RoleQuestionnaire['key'][number];
      const bestLetter = isRecord(a) ? a.best : undefined;
      const worstLetter = isRecord(a) ? a.worst : undefined;
      const b = letterIndex(bestLetter);
      const w = letterIndex(worstLetter);
      if (b < 0 || w < 0 || b === w) fail(`Escolhas inválidas na questão ${i + 1}`);
      const scores = k.scores;
      const points = (scores[b] as number) - 1 + (4 - (scores[w] as number));
      const best = scores.indexOf(4);
      const worst = scores.indexOf(1);
      const match = b === best && w === worst;
      total += points;
      max += 6;
      exact += Number(match);
      return {
        number: i + 1,
        question: q.q,
        competency: k.competency,
        chosen: `${bestLetter as string}/${worstLetter as string}`,
        expected: `${LETTERS[best]}/${LETTERS[worst]}`,
        points,
        max: 6,
        exact: match,
        options: [...q.options],
      };
    });
    open = [
      { id: 'caso', question: 'Problema profissional e revisão da decisão', answer: answerText(x.caso) },
      { id: 'relato', question: 'Relacionamento e negociação', answer: answerText(x.relato) },
    ];
  }

  if (!name || !Number.isFinite(Date.parse(date))) fail(QuestionnaireMessages.nameOrDate);
  if (open.some((q) => !q.answer)) fail(QuestionnaireMessages.openIncomplete);
  if (x.partial === true) fail(QuestionnaireMessages.partial);

  // Map preserva a ordem de inserção (o `sort` estável desempata como a versão Sites).
  const competencies = new Map<string, { points: number; max: number; count: number }>();
  for (const d of details) {
    const c = competencies.get(d.competency) ?? { points: 0, max: 0, count: 0 };
    c.points += d.points;
    c.max += d.max;
    c.count++;
    competencies.set(d.competency, c);
  }
  const dimensions = [...competencies.entries()]
    .map(([dimension, v]) => ({ name: dimension, ...v, percent: Math.round((v.points / v.max) * 100) }))
    .sort((a, b) => a.percent - b.percent);
  const title = catalog.summaries.find((q) => q.id === role)?.title ?? role;
  // Mesma ordem de chaves da versão Sites: o SHA-256 deste JSON é o id da avaliação.
  const response = { schema, role, name, date, answers: details.map((d) => d.chosen), open: open.map((q) => q.answer) };
  return {
    response,
    name,
    role,
    title,
    schema,
    date,
    score: Math.round((total / max) * 100),
    points: total,
    max,
    exact,
    totalQuestions: details.length,
    dimensions,
    details,
    open,
    summary: `${exact}/${details.length} correspondências exatas. Explorar em entrevista: ${dimensions
      .slice(0, 3)
      .map((d) => `${d.name} (${d.percent}%)`)
      .join(', ')}.`,
    notes: '',
    reviewStatus: 'A revisar',
    scope:
      role === FINANCE_ROLE
        ? 'Pontuação objetiva sobre 40 pontos; práticas pendentes de avaliação humana.'
        : 'Pontuação situacional; respostas abertas pendentes de avaliação humana.',
  };
}

/** Id da avaliação: SHA-256 (hex) das respostas normalizadas, como na versão Sites. */
export function questionnaireId(analysis: Pick<QuestionnaireAnalysis, 'response'>): string {
  return createHash('sha256').update(JSON.stringify(analysis.response), 'utf8').digest('hex');
}
