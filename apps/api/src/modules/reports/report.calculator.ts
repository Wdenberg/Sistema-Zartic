import { parseZonedDateTime, startOfDay, startOfNextDay, wallTimeToUtc, zonedWallTime } from '../../shared/time-zone.js';
import { monthsBetween, OTHER_SYSTEM, SYSTEMS, type OccurrenceResult, type Review, type ReviewType } from './review.schema.js';

/**
 * Agregações do relatório técnico — porte de `public/reporting.js` (`summary`, `coverage`) e
 * `public/report360.js` (`enrich`, `classify`, `caseAnalysis`, `analyze`) da versão Sites.
 * Funções puras: sem I/O, relógio e fuso entram por parâmetro.
 *
 * Diferenças em relação à versão Sites (docs/spec/relatorios.md, regras de negócio):
 * - RN-31: tempos médios e amostra de SLA usam só horários com `timingVerified`. A versão Sites também contava
 *   check-in/check-out da ficha Auvo (`sourceTiming`).
 * - Datas sem fuso são lidas no fuso configurado (era −03:00 fixo); o expediente do prazo emergencial também.
 */

const HOUR = 3_600_000;
const DAY = 86_400_000;

export interface TechnicalDetailInput {
  report?: string;
  answers?: { question: string; answer: string }[];
  times?: { label: string; value: string }[];
}

/** Atendimento como o calculador precisa (campos da `Operation` + revisão gravada). */
export interface ReportRecord {
  id: string;
  kind: 'task' | 'ticket';
  sourceId: string;
  customerId: string | null;
  sourcePeriod: string;
  title: string;
  owner: string | null;
  /** Tipo da tarefa no Auvo (`taskTypeDescription`) ou sistema do chamado. */
  system: string | null;
  scheduledAt: string | null;
  openedAt: string | null;
  firstAt: string | null;
  closedAt: string | null;
  slaDue: string | null;
  /** Prazo de SLA conferido (RN-30). Chamados sincronizados ainda não têm: `needsMapping`. */
  slaVerified?: boolean;
  finished: boolean | null;
  needsMapping: boolean;
  linkedTaskIds: string[];
  ticketId: string | null;
  auvoDetail: TechnicalDetailInput | null;
  review: Review | null;
}

export interface SyncStateInput {
  resource: string;
  period: string;
  status: string;
  count: number | null;
  upstreamStatus: number | null;
  errorMessage: string | null;
  updatedAt: string | null;
}

export type OccurrenceMethod = 'reviewed' | 'extracted' | 'suggested';

export interface AnalysisOccurrence {
  operationId: string;
  system: string;
  location: string;
  equipment: string;
  problem: string;
  diagnosis: string;
  service: string;
  tests: string;
  result: OccurrenceResult;
  method: OccurrenceMethod;
  type: ReviewType;
  future: boolean;
  overdue: boolean;
}

export interface AnalysisAction {
  operationId: string;
  description: string;
  reason: string;
  owner: string;
  dueAt: string | null;
  status: 'open' | 'doing' | 'done';
  priority: 'high' | 'normal';
  overdue: boolean;
  carry: boolean;
  suggested: boolean;
}

export interface AnalysisTask {
  operationId: string;
  type: ReviewType;
  systems: string[];
  classification: 'reviewed' | 'suggested';
  caseKey: string;
  linkMethod: string;
  linkSuggested: boolean;
  parentId: string | null;
  linkedTicketId: string | null;
  analysisOrigin: string;
  pendingEvidence: string;
  pendingSuggested: boolean;
  future: boolean;
  overdue: boolean;
  /** Horários em uso: os da revisão conferida, ou os sugeridos (check-in/out da ficha, abertura do chamado). */
  demandAt: string | null;
  firstServiceAt: string | null;
  startedAt: string | null;
  endedAt: string | null;
  timingVerified: boolean;
}

export interface ResourceCoverage {
  available: boolean;
  status: 'succeeded' | 'failed' | 'not_synced';
  count: number | null;
  error: string | null;
  upstreamStatus: number | null;
  missingMonths: string[];
  updatedAt: string | null;
}

export interface MonthCoverage {
  period: string;
  tasks: string;
  tickets: string;
}

export interface ReportCoverage {
  tasks: ResourceCoverage;
  tickets: ResourceCoverage;
  months: MonthCoverage[];
}

export interface ReportAnalysis {
  period: { from: string; to: string; months: string[]; start: string; end: string };
  cutoff: string;
  future: boolean;
  partial: boolean;
  tickets: {
    opened: string[];
    closed: string[];
    carry: string[];
    pending: string[];
    relevant: string[];
    unknown: string[];
    categories: { system: string; count: number }[];
    onTime: number;
    late: number;
    awaiting: number;
    missing: number;
    slaDenominator: number;
    slaPercent: number | null;
    averageFirstHours: number | null;
  };
  visits: { all: string[]; done: string[]; planned: string[]; undated: string[] };
  tasks: AnalysisTask[];
  totals: {
    count: number;
    finished: number;
    open: number;
    future: number;
    overdue: number;
    reviewed: number;
    normal: number;
    partial: number;
    pendingResult: number;
    unknownResult: number;
    missingOwner: number;
    unclassified: number;
  };
  typeCounts: Record<ReviewType, number>;
  systems: { system: string; count: number; finished: number; open: number; overdue: number; items: number; suggested: number; pending: number }[];
  locations: { label: string; operations: number; count: number; confirmed: boolean }[];
  occurrences: AnalysisOccurrence[];
  actions: AnalysisAction[];
  issues: { operationId: string; severity: 'red' | 'yellow'; title: string; detail: string }[];
  cases: {
    key: string;
    operationIds: string[];
    gaps: { from: string; to: string; hours: number | null }[];
    confirmed: boolean;
    resolved: boolean;
    totalHours: number | null;
    openHours: number | null;
  }[];
  timing: {
    firstResponse: { operationId: string; hours: number }[];
    duration: { operationId: string; hours: number }[];
    averageFirstHours: number | null;
    averageDurationHours: number | null;
    sla: { operationId: string; deadline: string; onTime: boolean }[];
    /** RN-30: `null` = "A conferir" (sem amostra com prioridade confirmada). */
    slaPercent: number | null;
  };
  quality: { missingTiming: number; missingDuration: number; missingResult: number; unreviewed: number; undated: number };
}

export interface AnalyzeInput {
  customerId: string;
  from: string;
  to: string;
  records: ReportRecord[];
  now: Date;
  timeZone: string;
}

// ---------------------------------------------------------------------------------------------
// Datas e prazos

const toMs = (value: string | null | undefined, timeZone: string): number | null =>
  value ? (parseZonedDateTime(value, timeZone)?.getTime() ?? null) : null;

type ToMs = (value: string | null | undefined) => number | null;

/** `toMs` com memória, para um cálculo: a mesma data é lida em várias passagens, e a conversão no fuso é cara. */
function memoToMs(timeZone: string): ToMs {
  const seen = new Map<string, number | null>();
  return (value) => {
    if (!value) return null;
    let at = seen.get(value);
    if (at === undefined) {
      at = toMs(value, timeZone);
      seen.set(value, at);
    }
    return at;
  };
}

export interface PeriodBounds {
  start: number;
  end: number;
  startDate: string;
  endDate: string;
  months: string[];
}

/** Limites do período: dias inclusivos no fuso; `end` exclusivo. As datas devem ter sido validadas. */
export function periodBounds(from: string, to: string, timeZone: string): PeriodBounds {
  return { start: startOfDay(from, timeZone).getTime(), end: startOfNextDay(to, timeZone).getTime(), startDate: from, endDate: to, months: monthsBetween(from, to) };
}

const FIXED_HOLIDAYS = new Set(['01-01', '04-21', '05-01', '09-07', '10-12', '11-02', '11-15', '11-20', '12-25']);
const pad = (n: number) => String(n).padStart(2, '0');

/** Domingo de Páscoa (algoritmo de Meeus/Jones/Butcher), como na versão Sites. */
function easter(year: number): { month: number; day: number } {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  return { month: Math.floor((h + l - 7 * m + 114) / 31), day: ((h + l - 7 * m + 114) % 31) + 1 };
}

/** Feriado nacional fixo ou Sexta-feira Santa, no dia local. */
export function isHoliday(year: number, month: number, day: number): boolean {
  if (FIXED_HOLIDAYS.has(`${pad(month)}-${pad(day)}`)) return true;
  const e = easter(year);
  const goodFriday = new Date(Date.UTC(year, e.month - 1, e.day - 2));
  return goodFriday.getUTCMonth() + 1 === month && goodFriday.getUTCDate() === day;
}

/** Hora local `hour` do dia (com transbordo de dia/mês) no fuso. */
function localDate(year: number, month: number, day: number, hour: number, timeZone: string): number {
  const d = new Date(Date.UTC(year, month - 1, day));
  return wallTimeToUtc({ year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate(), hour }, timeZone).getTime();
}

/**
 * Prazo em horas de expediente: seg–sex 8h–18h, sábado 9h–17h, domingo e feriado 10h–16h (versão Sites).
 */
export function businessDeadline(startMs: number, hours: number, timeZone: string): number {
  let cursor = startMs;
  let remaining = hours * HOUR;
  for (let n = 0; n < 400 && remaining > 0; n++) {
    const p = zonedWallTime(cursor, timeZone);
    const special = isHoliday(p.year, p.month, p.day) || p.weekday === 0;
    const open = special ? 10 : p.weekday === 6 ? 9 : 8;
    const close = special ? 16 : p.weekday === 6 ? 17 : 18;
    const start = localDate(p.year, p.month, p.day, open, timeZone);
    const end = localDate(p.year, p.month, p.day, close, timeZone);
    if (cursor < start) cursor = start;
    if (cursor >= end) {
      cursor = localDate(p.year, p.month, p.day + 1, 0, timeZone);
      continue;
    }
    const available = end - cursor;
    if (remaining <= available) return cursor + remaining;
    remaining -= available;
    cursor = localDate(p.year, p.month, p.day + 1, 0, timeZone);
  }
  throw new Error('business_deadline_not_found');
}

/** Prazo do primeiro atendimento: emergencial = 4 horas de expediente; normal = 48 horas corridas. */
export function firstDeadline(demandMs: number, emergency: boolean, timeZone: string): number {
  return emergency ? businessDeadline(demandMs, 4, timeZone) : demandMs + 48 * HOUR;
}

// ---------------------------------------------------------------------------------------------
// Cobertura (RN-25)

/** Cobertura por recurso: disponível só se todas as competências do período foram sincronizadas com sucesso. */
export function coverage(states: SyncStateInput[], months: string[]): ReportCoverage {
  const find = (resource: string, period: string) => states.find((r) => r.resource === resource && r.period === period);
  const byResource = (resource: 'tasks' | 'tickets'): ResourceCoverage => {
    const rows = months.map((m) => find(resource, m));
    const available = rows.every((r) => r?.status === 'succeeded');
    const failed = rows.find((r) => r?.status === 'failed');
    const updated = rows
      .map((r) => r?.updatedAt)
      .filter((v): v is string => !!v)
      .sort();
    return {
      available,
      status: available ? 'succeeded' : failed ? 'failed' : 'not_synced',
      count: available ? rows.reduce((n, r) => n + (r?.count || 0), 0) : null,
      error: failed?.errorMessage || null,
      upstreamStatus: failed?.upstreamStatus || null,
      missingMonths: months.filter((_, i) => rows[i]?.status !== 'succeeded'),
      updatedAt: updated.at(-1) ?? null,
    };
  };
  return {
    tasks: byResource('tasks'),
    tickets: byResource('tickets'),
    months: months.map((period) => ({ period, tasks: find('tasks', period)?.status ?? 'not_synced', tickets: find('tickets', period)?.status ?? 'not_synced' })),
  };
}

// ---------------------------------------------------------------------------------------------
// Classificação e enriquecimento (sugestões; nada disso é gravado)

export const norm = (v: unknown) =>
  String(v || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();

const RULES: [RegExp, number][] = [
  [/\b(camera|cameras|cftv|dvr|nvr|gravacao|imagens)\b/, 0],
  [/\b(alarme|alarmes|ira[- ]?260|infravermelho)\b/, 1],
  [/\b(portao|portoes)\b/, 2],
  [/\b(porta|portas)\b/, 3],
  [/\b(cancela|cancelas)\b/, 4],
  [/\b(facial|faciais|biometria|biometrico|tag|rfid|controle de acesso|leitor de acesso|botoeira)\b/, 5],
  [/\b(lpr|leitura de placas|reconhecimento de placas)\b/, 6],
  [/\b(interfone|interfonia|interfonico)\b/, 7],
  [/\bcerca eletrica\b/, 8],
  [/\b(rede|switch|fibra|olt|gpon|roteador|cabeamento|rack)\b/, 9],
  [/\b(nobreak|no-break|alimentacao eletrica|energia|fonte)\b/, 10],
];

const PLACES: [string, string][] = [
  ['entrada de visitantes', 'Entrada de visitantes'],
  ['saida de visitantes', 'Saída de visitantes'],
  ['entrada de veiculos', 'Entrada de veículos'],
  ['saida de pedestres', 'Saída de pedestres'],
  ['academia', 'Academia'],
  ['garagem', 'Garagem'],
  ['portaria', 'Portaria'],
];

interface WorkOccurrence {
  system: string;
  location?: string;
  equipment?: string;
  problem?: string;
  diagnosis?: string;
  service?: string;
  tests?: string;
  result?: OccurrenceResult;
}

/** Revisão em trabalho: a gravada (cópia) ou a extraída da ficha Auvo. */
interface WorkReview {
  reviewedBy?: string;
  automatic?: boolean;
  type?: ReviewType;
  priority?: string;
  demandAt?: string | null;
  firstServiceAt?: string | null;
  startedAt?: string | null;
  endedAt?: string | null;
  timingVerified?: boolean;
  sourceTiming?: boolean;
  occurrences?: WorkOccurrence[];
  checklist?: unknown[];
  materials?: unknown[];
  evidence?: unknown[];
  action?: Review['action'];
}

interface Work {
  rec: ReportRecord;
  review: WorkReview | null;
  analysisOrigin: string;
  pendingEvidence: string;
  pendingSuggested: boolean;
  linkedTicket: Work | null;
  caseKey: string;
  linkMethod: string;
  parentId: string | null;
  linkSuggested: boolean;
  inheritedSystems: string[] | null;
}

const NEGATIVE_ANSWER = /^(nao|nenhum|nenhuma|n\/a|nao se aplica)$/i;

function sourceText(w: Pick<Work, 'rec'>): string {
  const d = w.rec.auvoDetail;
  return [w.rec.title, d?.report, ...(d?.answers ?? []).filter((x) => !NEGATIVE_ANSWER.test(norm(x.answer).trim())).map((x) => x.answer)].filter(Boolean).join('\n');
}

function classify(w: Pick<Work, 'rec' | 'review' | 'inheritedSystems'>): { systems: string[]; method: 'reviewed' | 'suggested' } {
  const verified = (w.review?.occurrences ?? []).filter((o) => (SYSTEMS as readonly string[]).includes(o.system));
  if (verified.length) return { systems: [...new Set(verified.map((o) => o.system))], method: w.review?.automatic ? 'suggested' : 'reviewed' };
  if (w.inheritedSystems) return { systems: w.inheritedSystems, method: 'suggested' };
  const text = norm(sourceText(w));
  const found = RULES.filter(([re]) => re.test(text)).map(([, i]) => SYSTEMS[i] as string);
  return { systems: found.length ? found : [OTHER_SYSTEM], method: 'suggested' };
}

function taskType(w: Work): ReviewType {
  if (w.review?.type && w.review.type !== 'unknown') return w.review.type;
  const name = norm(w.rec.system);
  return /preventiv/.test(name) ? 'preventive' : /corretiv/.test(name) ? 'corrective' : name && name !== 'a classificar' ? 'other' : 'unknown';
}

function suggestedLocation(w: Work): string {
  const text = norm(w.rec.title);
  const places = PLACES.filter(([key]) => text.includes(key));
  return places.length === 1 ? (places[0]?.[1] ?? 'Local a confirmar') : 'Local a confirmar';
}

const clone = <T>(value: T): T => structuredClone(value);

type LinkFields = Pick<ReportRecord, 'kind' | 'customerId' | 'sourceId' | 'linkedTaskIds' | 'ticketId'>;

/**
 * Índices do vínculo das OS (RN-38), montados uma vez por relatório. Antes, cada tarefa percorria todos os chamados
 * e todas as tarefas do histórico, e o tempo crescia com o quadrado do histórico (`docs/perf/2026-12-11-ensaio-local.md`).
 * Os dois devolvem o mesmo que os filtros que substituem, na mesma ordem:
 * - `ticketsFor`: chamados do cliente com o número do `ticketId` da tarefa ou que a listam em `linkedTaskIds`, na ordem
 *   de `all`;
 * - `previousOf`: tarefas com data até 30 dias antes da tarefa `index` (inclusive) e antes dela. `tasks` precisa vir em
 *   ordem de data, sem data por último, e `times[i]` é a data de `tasks[i]`: as anteriores são uma faixa contígua.
 */
export function linkIndex<T extends { rec: LinkFields }>(all: readonly T[], tasks: readonly T[], times: readonly (number | null)[], customerId: string) {
  const position = new Map<T, number>(all.map((item, i) => [item, i]));
  const bySourceId = new Map<string, T[]>();
  const byTaskId = new Map<string, T[]>();
  const add = (map: Map<string, T[]>, key: string, item: T) => map.set(key, [...(map.get(key) ?? []), item]);
  for (const item of all) {
    if (item.rec.kind !== 'ticket' || item.rec.customerId !== customerId) continue;
    add(bySourceId, item.rec.sourceId, item);
    for (const taskId of new Set(item.rec.linkedTaskIds)) add(byTaskId, taskId, item);
  }
  /** Primeiro índice com data ≥ `limit` (as sem data, no fim, contam como infinitas). */
  const firstAtOrAfter = (limit: number) => {
    let low = 0;
    let high = tasks.length;
    while (low < high) {
      const mid = (low + high) >>> 1;
      const at = times[mid];
      if (at !== null && at !== undefined && at < limit) low = mid + 1;
      else high = mid;
    }
    return low;
  };
  return {
    ticketsFor(task: T): T[] {
      const found = new Set<T>(task.rec.ticketId !== null ? (bySourceId.get(task.rec.ticketId) ?? []) : []);
      for (const item of byTaskId.get(task.rec.sourceId) ?? []) found.add(item);
      return [...found].sort((a, b) => (position.get(a) ?? 0) - (position.get(b) ?? 0));
    },
    previousOf(index: number): T[] {
      const at = times[index];
      if (at === null || at === undefined) return [];
      return tasks.slice(firstAtOrAfter(at - 30 * DAY), firstAtOrAfter(at));
    },
  };
}

/** Retornos e vínculos: tarefas do cliente em ordem de data, com revisão extraída da ficha quando não há conferida. */
function enrich(records: ReportRecord[], customerId: string, ms: ToMs): Work[] {
  const all: Work[] = records.map((rec) => ({
    rec,
    review: rec.review ? (clone(rec.review) as WorkReview) : null,
    analysisOrigin: '',
    pendingEvidence: '',
    pendingSuggested: false,
    linkedTicket: null,
    caseKey: rec.id,
    linkMethod: 'OS independente',
    parentId: null,
    linkSuggested: false,
    inheritedSystems: null,
  }));
  // A data de cada tarefa é lida uma vez: a conversão no fuso é cara, e a ordenação e o vínculo a usam muitas vezes.
  const scheduled = new Map<Work, number | null>();
  for (const x of all) if (x.rec.kind === 'task' && x.rec.customerId === customerId) scheduled.set(x, ms(x.rec.scheduledAt));
  const tasks = [...scheduled.keys()].sort((a, b) => {
    const sa = scheduled.get(a) ?? Infinity;
    const sb = scheduled.get(b) ?? Infinity;
    return sa === sb ? 0 : sa - sb;
  });
  const index = linkIndex(
    all,
    tasks,
    tasks.map((t) => scheduled.get(t) ?? null),
    customerId,
  );

  for (const [i, t] of tasks.entries()) {
    const d = t.rec.auvoDetail;
    const manual = !!t.review?.reviewedBy;
    t.analysisOrigin = manual ? 'Ficha conferida' : d ? 'Extração automática da ficha Auvo' : 'Ficha completa ainda não consultada';
    if (!manual && d) {
      const answers = d.answers ?? [];
      const pick = (re: RegExp) =>
        answers
          .filter((x) => re.test(norm(x.question)))
          .map((x) => x.answer)
          .join('\n');
      const diagnosis = pick(/diagnostico|causa|problema encontrado|defeito encontrado/);
      const service = pick(/servico (executado|realizado)|o que foi (feito|realizado)|intervencao|solucao aplicada/);
      const tests = pick(/testes? (realizado|efetuado|funcional)/);
      const outcome = norm(pick(/^(resultado|resultado final|condicao final|resultado do atendimento)$/)).trim();
      const pending = pick(/pendencia|providencia|necessidade|proximo passo/);
      const usablePending = !!pending && !/^(nao|nenhum|nenhuma|sem pendencias|nao ha pendencias)[.!\s]*$/.test(norm(pending));
      const mapped: Record<string, OccurrenceResult> = { normalizado: 'normalized', 'parcialmente normalizado': 'partial', pendente: 'pending' };
      const result: OccurrenceResult = usablePending ? 'pending' : (mapped[outcome] ?? 'unknown');
      const cls = classify({ ...t, review: null });
      t.review = {
        ...(t.review ?? {}),
        automatic: true,
        occurrences: cls.systems.map((system) => ({
          system,
          problem: t.rec.title,
          diagnosis,
          service,
          tests,
          result,
          location: pick(/local especifico|local da ocorrencia/),
          equipment: pick(/equipamento atendido|equipamento afetado/),
        })),
      };
      t.pendingEvidence = usablePending ? pending : '';
      // Texto livre indica possível dependência; nunca prova conclusão nem ausência dela.
      const sentences = (d.report ?? '')
        .split(/[\n.!?]+/)
        .filter((x) => /\b(precisa|necessario|necessita|aguardando|pendente|devera)\b/.test(norm(x)) && !/\b(nao precisa|nao necessita|nao e necessario|sem pendencia)\b/.test(norm(x)));
      if (!t.pendingEvidence && sentences.length) {
        t.pendingEvidence = sentences.join('. ');
        t.pendingSuggested = true;
      }
      const start = d.times?.find((x) => x.label === 'Check-in da visita')?.value;
      const end = d.times?.find((x) => x.label === 'Check-out da visita')?.value;
      t.review.startedAt = start || '';
      t.review.endedAt = end || '';
      t.review.firstServiceAt = start || '';
      t.review.sourceTiming = true;
    }
    const tickets = index.ticketsFor(t);
    const linked = tickets.length === 1 ? (tickets[0] ?? null) : null;
    if (linked) {
      t.linkedTicket = linked;
      t.review = t.review ?? {};
      if (!manual) t.review.demandAt = linked.rec.openedAt || '';
    }
    t.caseKey = linked ? `ticket:${linked.rec.id}` : t.rec.id;
    t.linkMethod = linked ? 'Vínculo AuvoDesk' : 'OS independente';

    const previous = index.previousOf(i);
    const text = sourceText(t);
    const explicit = previous.filter((x) => x.rec.sourceId && new RegExp(`\\b${x.rec.sourceId.replace(/[^0-9]/g, '')}\\b`).test(text));
    const components = norm(text).match(/\b(sensor|fotocelula|motor|placa|central)\b/g) ?? [];
    const probable = previous.filter(
      (x) => x.pendingEvidence && components.some((c) => norm(x.pendingEvidence).includes(c)) && /substituir|substituicao|trocar|troca|retorno|continuidade/.test(norm(text)),
    );
    const parent = explicit.length === 1 ? explicit[0] : probable.length === 1 ? probable[0] : undefined;
    if (parent && !t.linkedTicket) {
      t.caseKey = parent.caseKey;
      t.parentId = parent.rec.id;
      t.linkMethod = explicit.length === 1 ? 'Referência explícita na OS' : 'Retorno provável — confirmar vínculo';
      t.linkSuggested = explicit.length !== 1;
      if (!manual && classify(t).systems.every((s) => s === OTHER_SYSTEM)) {
        const inherited = classify(parent).systems;
        if (t.review?.occurrences) for (const o of t.review.occurrences) o.system = inherited[0] ?? OTHER_SYSTEM;
        else t.inheritedSystems = inherited;
      }
    }
  }
  return all;
}

const isResolved = (w: Work | undefined) =>
  !!w && !w.linkSuggested && !!w.review?.occurrences?.length && w.review.occurrences.every((o) => o.result === 'normalized') && !w.pendingEvidence;

function caseAnalysis(tasks: Work[], cutoff: number, ms: ToMs): ReportAnalysis['cases'] {
  const groups = new Map<string, Work[]>();
  for (const t of tasks) groups.set(t.caseKey, [...(groups.get(t.caseKey) ?? []), t]);
  return [...groups].map(([key, visits]) => {
    const order = (w: Work) => ms(w.review?.firstServiceAt) || ms(w.rec.scheduledAt) || Infinity;
    visits.sort((a, b) => {
      const oa = order(a);
      const ob = order(b);
      return oa === ob ? 0 : oa - ob;
    });
    const first = visits[0];
    const last = visits.at(-1);
    const start = ms(first?.review?.demandAt);
    const end = ms(last?.review?.endedAt);
    const confirmed = visits.every((t) => !t.linkSuggested);
    const resolved = confirmed && isResolved(last);
    const gaps = visits.slice(1).map((t, i) => {
      const prev = visits[i] as Work;
      const a = ms(prev.review?.firstServiceAt);
      const b = ms(t.review?.firstServiceAt);
      return { from: prev.rec.id, to: t.rec.id, hours: a !== null && b !== null && b >= a ? (b - a) / HOUR : null };
    });
    return {
      key,
      operationIds: visits.map((v) => v.rec.id),
      gaps,
      confirmed,
      resolved,
      totalHours: resolved && start !== null && end !== null && end >= start && end <= cutoff ? (end - start) / HOUR : null,
      openHours: !resolved && start !== null && cutoff >= start ? (cutoff - start) / HOUR : null,
    };
  });
}

// ---------------------------------------------------------------------------------------------
// Resumo do período (chamados e visitas) e análise técnica

const REPLACEMENT_STEPS: [string, string, string][] = [
  ['Orçamento e aprovação do cliente', 'Comercial · responsável a definir', 'Muito urgente; confirmar aprovação antes de avançar'],
  ['Envio para faturamento', 'Financeiro · responsável a definir', 'Somente após aprovação registrada do cliente'],
  ['Agendamento do retorno para substituição / correção', 'Operacional · responsável a definir', 'Após aprovação e disponibilidade de material; vincular à OS de origem'],
  ['Validação final do funcionamento', 'Supervisão · responsável a definir', 'Após execução e testes documentados'],
];
const CONTINUITY_STEPS: [string, string, string][] = [
  ['Resolver impedimento para continuidade', 'Operacional · responsável a definir', 'Confirmar material, ferramenta, equipe ou liberação necessária'],
  ['Agendar retorno vinculado', 'Operacional · responsável a definir', 'Após resolver o impedimento'],
  ['Validar funcionamento final', 'Supervisão · responsável a definir', 'Após execução e testes documentados'],
];

const ids = (list: Work[]) => list.map((w) => w.rec.id);
const isoOf = (ms: number | null) => (ms === null ? null : new Date(ms).toISOString());
const mean = (xs: { hours: number }[]) => (xs.length ? xs.reduce((a, x) => a + x.hours, 0) / xs.length : null);

export function analyze(input: AnalyzeInput): ReportAnalysis {
  const { customerId, timeZone } = input;
  const now = input.now.getTime();
  const ms = memoToMs(timeZone);
  const records = enrich(input.records, customerId, ms);
  const p = periodBounds(input.from, input.to, timeZone);
  const { start, end, months } = p;
  const cutoff = Math.min(end, now);

  // --- Resumo (reporting.js#summary)
  const inRange = (t: number | null) => t !== null && t >= start && t < end && t <= now;
  const tickets = records.filter((r) => r.rec.customerId === customerId && r.rec.kind === 'ticket');
  const opened = tickets.filter((t) => inRange(ms(t.rec.openedAt)));
  const closed = tickets.filter((t) => inRange(ms(t.rec.closedAt)));
  const active = (t: Work) => {
    const o = ms(t.rec.openedAt);
    const c = ms(t.rec.closedAt);
    return o !== null && o < cutoff && (c === null || c >= cutoff);
  };
  const carry = tickets.filter((t) => {
    const o = ms(t.rec.openedAt);
    const c = ms(t.rec.closedAt);
    return o !== null && o < start && (c === null || c >= start);
  });
  const pending = tickets.filter((t) => active(t) && !t.rec.needsMapping);
  const unknown = tickets.filter((t) => ms(t.rec.openedAt) === null || t.rec.needsMapping);
  const relevant = tickets.filter((t) => {
    const o = ms(t.rec.openedAt);
    const c = ms(t.rec.closedAt);
    return o !== null && o < cutoff && (o >= start || c === null || c >= start);
  });
  let onTime = 0;
  let late = 0;
  let awaiting = 0;
  let missing = 0;
  const ticketTimes: number[] = [];
  for (const t of opened) {
    const first = ms(t.rec.firstAt);
    const due = ms(t.rec.slaDue);
    const created = ms(t.rec.openedAt) as number;
    // RN-30: sem prazo conferido não há amostra.
    if (!t.rec.slaVerified || due === null || (first !== null && first < created)) {
      missing++;
      continue;
    }
    if (first !== null && first <= cutoff) {
      if (first <= due) onTime++;
      else late++;
      ticketTimes.push((first - created) / HOUR);
    } else if (due < cutoff) late++;
    else awaiting++;
  }
  const ownTasks = records.filter((t) => t.rec.kind === 'task' && t.rec.customerId === customerId);
  const visits = ownTasks.filter((t) => inRange(ms(t.rec.scheduledAt)));
  const plannedVisits = ownTasks.filter((t) => {
    const s = ms(t.rec.scheduledAt);
    return s !== null && s > now && s >= start && s < end;
  });
  const undatedVisits = ownTasks.filter((t) => ms(t.rec.scheduledAt) === null && months.includes(t.rec.sourcePeriod));
  const tasks = [...visits, ...plannedVisits, ...undatedVisits].sort((a, b) => {
    const sa = ms(a.rec.scheduledAt) ?? Infinity;
    const sb = ms(b.rec.scheduledAt) ?? Infinity;
    // Desempate pelo número da OS (a versão Sites usava o id `auvo:<número>`).
    return sa !== sb ? sa - sb : a.rec.sourceId.localeCompare(b.rec.sourceId, 'pt-BR');
  });
  const categories = new Map<string, number>();
  for (const t of opened) {
    const key = t.rec.system || 'A classificar';
    categories.set(key, (categories.get(key) ?? 0) + 1);
  }

  // --- Análise (report360.js#analyze)
  const typeCounts: Record<ReviewType, number> = { preventive: 0, corrective: 0, other: 0, unknown: 0 };
  const groups = new Map<string, ReportAnalysis['systems'][number] & { ids: Set<string> }>();
  const locations = new Map<string, { label: string; ids: Set<string>; count: number; confirmed: boolean }>();
  const occurrences: AnalysisOccurrence[] = [];
  const actions: AnalysisAction[] = [];
  const firstResponse: { operationId: string; hours: number }[] = [];
  const duration: { operationId: string; hours: number }[] = [];
  const sla: { operationId: string; deadline: string; onTime: boolean }[] = [];
  const issues: ReportAnalysis['issues'] = [];
  const taskRows: AnalysisTask[] = [];
  const timedCases = new Set<string>();
  let reviewed = 0;
  let normal = 0;
  let partial = 0;
  let pendingResult = 0;
  let unknownResult = 0;
  let missingOwner = 0;

  for (const t of tasks) {
    const review: WorkReview = t.review ?? {};
    const classification = classify(t);
    const kind = taskType(t);
    const scheduled = ms(t.rec.scheduledAt);
    typeCounts[kind]++;
    const future = scheduled !== null && scheduled > cutoff;
    const overdue = t.rec.finished === false && scheduled !== null && scheduled < cutoff;
    if (review.reviewedBy) reviewed++;
    if (!t.rec.owner || /n[aã]o informado/i.test(t.rec.owner)) missingOwner++;
    const osOccurrences: (WorkOccurrence & { method: OccurrenceMethod })[] = review.occurrences?.length
      ? review.occurrences.map((o) => ({ ...o, method: review.automatic ? 'extracted' : 'reviewed' }))
      : classification.systems.map((system) => ({
          system,
          location: suggestedLocation(t),
          equipment: 'Equipamento não individualizado',
          problem: t.rec.title,
          diagnosis: '',
          service: '',
          tests: '',
          result: 'unknown',
          method: 'suggested',
        }));
    const results = osOccurrences.map((o) => o.result ?? 'unknown');
    if (results.every((x) => x === 'normalized')) normal++;
    else if (results.includes('pending')) pendingResult++;
    else if (results.includes('partial')) partial++;
    else unknownResult++;

    const action = review.action;
    if (action?.description) {
      const due = ms(action.dueAt);
      actions.push({ operationId: t.rec.id, ...actionFields(action), overdue: action.status !== 'done' && due !== null && due < now, carry: false, suggested: false });
    }

    const demand = ms(review.demandAt);
    const first = ms(review.firstServiceAt);
    const begin = ms(review.startedAt);
    const finish = ms(review.endedAt);
    // RN-31: só horários conferidos entram em médias e na amostra de SLA.
    if (!timedCases.has(t.caseKey) && review.timingVerified && demand !== null && first !== null && first >= demand && first <= cutoff) {
      timedCases.add(t.caseKey);
      firstResponse.push({ operationId: t.rec.id, hours: (first - demand) / HOUR });
      // RN-30: SLA só com prioridade contratual confirmada.
      if (review.priority === 'normal' || review.priority === 'emergency') {
        const deadline = firstDeadline(demand, review.priority === 'emergency', timeZone);
        sla.push({ operationId: t.rec.id, deadline: new Date(deadline).toISOString(), onTime: first <= deadline });
      }
    }
    if (review.timingVerified && begin !== null && finish !== null && finish >= begin && finish <= cutoff) {
      duration.push({ operationId: t.rec.id, hours: (finish - begin) / HOUR });
    }

    for (const o of osOccurrences) {
      occurrences.push({
        operationId: t.rec.id,
        system: o.system,
        location: o.location ?? '',
        equipment: o.equipment ?? '',
        problem: o.problem ?? '',
        diagnosis: o.diagnosis ?? '',
        service: o.service ?? '',
        tests: o.tests ?? '',
        result: o.result ?? 'unknown',
        method: o.method,
        type: kind,
        future,
        overdue,
      });
      const label = `${o.location || 'Local a confirmar'} · ${o.equipment || 'Equipamento não individualizado'}`;
      const l = locations.get(label) ?? { label, ids: new Set<string>(), count: 0, confirmed: true };
      l.ids.add(t.rec.id);
      l.count++;
      l.confirmed = l.confirmed && o.method === 'reviewed';
      locations.set(label, l);
    }
    for (const system of classification.systems) {
      const g = groups.get(system) ?? { system, ids: new Set<string>(), count: 0, finished: 0, open: 0, overdue: 0, items: 0, suggested: 0, pending: 0 };
      g.ids.add(t.rec.id);
      g.count++;
      if (t.rec.finished === true) g.finished++;
      if (t.rec.finished === false) g.open++;
      if (overdue) g.overdue++;
      g.items += osOccurrences.filter((o) => o.system === system).length;
      if (classification.method === 'suggested') g.suggested++;
      g.pending += osOccurrences.filter((o) => o.system === system && (o.result === 'pending' || o.result === 'partial')).length;
      groups.set(system, g);
    }
    if (overdue) {
      issues.push({
        operationId: t.rec.id,
        severity: 'red',
        title: 'OS aberta com programação passada',
        detail: 'Confirmar a execução, registrar impedimento e definir retorno. Não é uma medição de SLA contratual.',
      });
    }
    if (action?.description && action.status !== 'done') {
      const due = ms(action.dueAt);
      if (due !== null && due < now) issues.push({ operationId: t.rec.id, severity: 'red', title: 'Ação de continuidade vencida', detail: action.description });
    }
    if (results.some((r) => r === 'pending' || r === 'partial')) {
      issues.push({ operationId: t.rec.id, severity: 'yellow', title: 'Resultado técnico exige continuidade', detail: 'Há item pendente ou parcialmente normalizado na ficha.' });
    }
    taskRows.push({
      operationId: t.rec.id,
      type: kind,
      systems: classification.systems,
      classification: classification.method,
      caseKey: t.caseKey,
      linkMethod: t.linkMethod,
      linkSuggested: t.linkSuggested,
      parentId: t.parentId,
      linkedTicketId: t.linkedTicket?.rec.id ?? null,
      analysisOrigin: t.analysisOrigin,
      pendingEvidence: t.pendingEvidence,
      pendingSuggested: t.pendingSuggested,
      future,
      overdue,
      demandAt: isoOf(demand),
      firstServiceAt: isoOf(first),
      startedAt: isoOf(begin),
      endedAt: isoOf(finish),
      timingVerified: review.timingVerified === true,
    });
  }

  // Pendência na ficha sem ação registrada: plano sugerido, se o caso não estiver resolvido.
  for (const t of tasks) {
    if (!t.pendingEvidence || t.review?.action?.description) continue;
    const terminal = tasks.filter((x) => x.caseKey === t.caseKey).at(-1);
    if (isResolved(terminal)) continue;
    const steps = /troca|trocar|substitui|orcamento|aprovacao/.test(norm(t.pendingEvidence)) ? REPLACEMENT_STEPS : CONTINUITY_STEPS;
    for (const [description, owner, dependency] of steps) {
      actions.push({
        operationId: t.rec.id,
        description,
        owner,
        reason: `Plano sugerido. Evidência: ${t.pendingEvidence} · ${dependency}`,
        status: 'open',
        dueAt: null,
        priority: 'high',
        overdue: false,
        carry: false,
        suggested: true,
      });
    }
    issues.push({
      operationId: t.rec.id,
      severity: 'yellow',
      title: t.pendingSuggested ? 'Possível pendência no relato técnico' : 'Pendência no questionário técnico',
      detail: t.pendingEvidence,
    });
  }

  // Ações abertas de OS anteriores ao período que vencem até o fim dele.
  const taskIds = new Set(ids(tasks));
  for (const t of ownTasks) {
    const scheduled = ms(t.rec.scheduledAt);
    if (taskIds.has(t.rec.id) || scheduled === null || scheduled >= start) continue;
    const action = t.review?.action;
    const due = ms(action?.dueAt);
    if (action?.description && action.status !== 'done' && due !== null && due < end) {
      const overdue = due < now;
      actions.push({ operationId: t.rec.id, ...actionFields(action), overdue, carry: true, suggested: false });
      if (overdue) issues.push({ operationId: t.rec.id, severity: 'red', title: 'Pendência anterior com ação vencida', detail: action.description });
    }
  }

  // Casos: OS do cliente ligadas às do período, inclusive anteriores. A ordem segue a de entrada, como na versão Sites.
  const caseKeys = new Set(tasks.map((t) => t.caseKey));
  const caseTasks = ownTasks.filter((x) => {
    const s = ms(x.rec.scheduledAt);
    return caseKeys.has(x.caseKey) && (s === null || s < end);
  });

  const averageFirstHours = mean(firstResponse);
  const averageDurationHours = mean(duration);
  return {
    period: { from: p.startDate, to: p.endDate, months, start: new Date(start).toISOString(), end: new Date(end).toISOString() },
    cutoff: new Date(cutoff).toISOString(),
    future: start > now,
    partial: now < end,
    tickets: {
      opened: ids(opened),
      closed: ids(closed),
      carry: ids(carry),
      pending: ids(pending),
      relevant: ids(relevant),
      unknown: ids(unknown),
      categories: [...categories].map(([system, count]) => ({ system, count })),
      onTime,
      late,
      awaiting,
      missing,
      slaDenominator: onTime + late,
      slaPercent: onTime + late ? Math.round((100 * onTime) / (onTime + late)) : null,
      averageFirstHours: ticketTimes.length ? ticketTimes.reduce((a, b) => a + b, 0) / ticketTimes.length : null,
    },
    visits: { all: ids(tasks), done: ids(visits), planned: ids(plannedVisits), undated: ids(undatedVisits) },
    tasks: taskRows,
    totals: {
      count: tasks.length,
      finished: tasks.filter((t) => t.rec.finished === true).length,
      open: tasks.filter((t) => t.rec.finished === false).length,
      future: plannedVisits.length,
      overdue: tasks.filter((t) => {
        const s = ms(t.rec.scheduledAt);
        return t.rec.finished === false && s !== null && s < cutoff;
      }).length,
      reviewed,
      normal,
      partial,
      pendingResult,
      unknownResult,
      missingOwner,
      unclassified: tasks.filter((t) => classify(t).systems.includes(OTHER_SYSTEM)).length,
    },
    typeCounts,
    systems: [...groups.values()].sort((a, b) => b.count - a.count || a.system.localeCompare(b.system, 'pt-BR')).map(({ ids: _ids, ...row }) => row),
    locations: [...locations.values()].sort((a, b) => b.ids.size - a.ids.size).map((l) => ({ label: l.label, operations: l.ids.size, count: l.count, confirmed: l.confirmed })),
    occurrences,
    actions,
    issues,
    cases: caseAnalysis(caseTasks, cutoff, ms),
    timing: {
      firstResponse,
      duration,
      averageFirstHours,
      averageDurationHours,
      sla,
      slaPercent: sla.length ? Math.round((100 * sla.filter((x) => x.onTime).length) / sla.length) : null,
    },
    quality: {
      missingTiming: tasks.length - firstResponse.length,
      missingDuration: tasks.length - duration.length,
      missingResult: unknownResult,
      unreviewed: tasks.length - reviewed,
      undated: undatedVisits.length,
    },
  };
}

/**
 * Até quando uma análise pronta continua igual só com a passagem do tempo, sem mudança nos dados (cache do relatório):
 * - período em curso ou futuro: `null`. "Agora" entra em vários pontos (visitas realizadas e programadas, chamados em
 *   aberto, prazo dos chamados);
 * - período encerrado: o corte é o fim do período, e só os prazos das ações abertas ainda comparam com "agora". Vale até
 *   o primeiro prazo ainda não vencido, quando a ação passa a vencida; sem nenhum, `Infinity`.
 */
export function unchangedUntil(analysis: Pick<ReportAnalysis, 'partial' | 'actions'>, timeZone: string): number | null {
  if (analysis.partial) return null;
  let until = Number.POSITIVE_INFINITY;
  for (const action of analysis.actions) {
    if (action.overdue || action.status === 'done') continue;
    const due = toMs(action.dueAt, timeZone);
    if (due !== null && due < until) until = due;
  }
  return until;
}

function actionFields(a: Review['action']): Pick<AnalysisAction, 'description' | 'reason' | 'owner' | 'dueAt' | 'status' | 'priority'> {
  return { description: a.description, reason: a.reason ?? '', owner: a.owner ?? '', dueAt: a.dueAt || null, status: a.status ?? 'open', priority: a.priority ?? 'normal' };
}
