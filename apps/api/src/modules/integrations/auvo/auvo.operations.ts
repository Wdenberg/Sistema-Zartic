/**
 * Normalização de tarefas e chamados do Auvo, portada de `lib/auvo.ts` (`normalizeOperation`, `technicalDetail`)
 * sem mudar a semântica. Mudanças: datas convertidas para ISO-8601 UTC pelo fuso `AUVO_TIMEZONE`, relógio
 * injetado, e os campos filtráveis (`status`, `scheduledAt`, `closedAt`, cliente) saem do `payload` para colunas.
 *
 * RN-27: uma tarefa não é um chamado. Primeiro atendimento e encerramento (`firstAt`, `closedAt`) nunca são
 * inferidos de check-out ou `finished` da tarefa: ficam nulos até o mapeamento do chamado ser conferido (`needsMapping`).
 */
import { parseZonedDateTime } from '../../../shared/time-zone.js';
import { AuvoError } from './auvo.client.js';

export type OperationKind = 'task' | 'ticket';
export type OperationResource = 'tasks' | 'tickets';
export const kindOf = (resource: OperationResource): OperationKind => (resource === 'tasks' ? 'task' : 'ticket');

export interface TechnicalDetail {
  collectedAt: string;
  report: string;
  answers: { question: string; answer: string }[];
  /** Check-in e check-out da visita, em ISO-8601 UTC. */
  times: { label: string; value: string }[];
}

/** O que não vira coluna. Mesmos campos da versão Sites, menos `id`/`kind`/`source`/`sourceId`/`customerId`/`scheduledAt`. */
// `type` (e não `interface`) para ser aceito como `Record<string, unknown>` pelo repositório.
export type OperationPayload = {
  title: string;
  openedAt: string | null;
  owner: string;
  finished: boolean | null;
  firstAt: null;
  slaDue: null;
  priority: null;
  system: string;
  linkedTaskIds: string[];
  ticketId: string | null;
  /** ID do cliente no Auvo, guardado mesmo quando o cliente ainda não foi importado. */
  customerSourceId: string | null;
  needsMapping: true;
};

export interface NormalizedOperation {
  kind: OperationKind;
  sourceId: string;
  customerSourceId: string | null;
  /** `taskStatus` da tarefa ou `statusDescription` do chamado (`status` na versão Sites), até 60 caracteres (coluna). */
  status: string | null;
  /** Responsável (coluna da busca, D10): `null` quando o Auvo não informa. No `payload`, vira "Não informado". */
  owner: string | null;
  /** Tarefa: `taskDate`. Chamado: abertura (`creationDate`), como data de referência para filtrar e ordenar. */
  scheduledAt: Date | null;
  /** RN-27: nulo até o mapeamento do chamado ser conferido. */
  closedAt: null;
  payload: OperationPayload;
  /** Tarefa que já traz relatório, questionário ou check-in na listagem. */
  technicalDetail: TechnicalDetail | null;
}

export interface NormalizeOptions {
  timeZone: string;
  now: Date;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** `clean` da versão Sites: texto ou número, aparado e cortado. */
const clean = (v: unknown, max = 250) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');

const isoOrNull = (v: unknown, timeZone: string) => {
  const text = clean(v, 60);
  return text ? (parseZonedDateTime(text, timeZone)?.toISOString() ?? null) : null;
};

/** OS ligadas ao chamado: `taskIds` do AuvoDesk (lista de números) ou, sem ele, `tasks[].taskID` da versão Sites. */
function ticketTaskIds(raw: Record<string, unknown>): string[] {
  const ids = Array.isArray(raw.taskIds)
    ? raw.taskIds.map((id: unknown) => clean(id, 80))
    : Array.isArray(raw.tasks)
      ? raw.tasks.map((t: unknown) => (isRecord(t) ? clean(t.taskID ?? t.id, 80) : ''))
      : [];
  return [...new Set(ids.filter(Boolean))];
}

export function normalizeOperation(kind: OperationKind, input: unknown, opts: NormalizeOptions): NormalizedOperation {
  const raw = isRecord(input) ? input : {};
  const sourceId = clean(kind === 'task' ? raw.taskID : raw.id, 80);
  if (!sourceId) {
    throw new AuvoError('Há registros sem identificador reconhecido. Confirme os campos do AuvoDesk antes da sincronização.', {
      resource: kind === 'task' ? 'tasks' : 'tickets',
      upstreamStatus: null,
    });
  }
  const customerSourceId = clean(raw.customerId, 80) || null;
  const openedAt = isoOrNull(raw.creationDate, opts.timeZone);
  const taskDate = kind === 'task' ? isoOrNull(raw.taskDate, opts.timeZone) : null;
  const reference = kind === 'task' ? taskDate : openedAt;
  // Tarefa: `userToName`. Chamado do AuvoDesk: `userResponsableName`; `responsableUserName` era o nome da versão Sites.
  const owner = clean(raw.userToName || raw.userResponsableName || raw.responsableUserName) || null;
  const hasDetail = kind === 'task' && Boolean(raw.report || raw.questionnaires || raw.questionnaireAnswers || raw.checkInDate || raw.checkOutDate);

  return {
    kind,
    sourceId,
    customerSourceId,
    // Chamado do AuvoDesk: `statusDescription`; `status` era o nome da versão Sites.
    status: clean((kind === 'ticket' && raw.statusDescription) || (raw.taskStatus ?? raw.status), 100).slice(0, 60) || null,
    owner,
    scheduledAt: reference ? new Date(reference) : null,
    closedAt: null,
    payload: {
      title: clean(kind === 'task' ? raw.orientation : raw.title || raw.description, 200) || `${kind === 'task' ? 'Tarefa' : 'Ticket'} Auvo ${sourceId}`,
      openedAt,
      owner: owner ?? 'Não informado',
      finished: kind === 'task' && typeof raw.finished === 'boolean' ? raw.finished : null,
      firstAt: null,
      slaDue: null,
      priority: null,
      system: kind === 'task' ? clean(raw.taskTypeDescription) || 'A classificar' : 'A classificar',
      linkedTaskIds: kind === 'ticket' ? ticketTaskIds(raw) : [],
      ticketId: clean(raw.ticketId, 80) || null,
      customerSourceId,
      needsMapping: true,
    },
    technicalDetail: hasDetail ? technicalDetail(raw, opts) : null,
  };
}

/** Respostas de questionário, relatório e horários da OS (`GET /v2/tasks/{id}` ou listagem). Mesmos limites da versão Sites. */
export function technicalDetail(input: unknown, opts: NormalizeOptions): TechnicalDetail {
  const raw = isRecord(input) ? input : {};
  const answers: { question: string; answer: string }[] = [];
  let visits = 0;

  const value = (v: unknown): string => {
    if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') return String(v).slice(0, 4000);
    if (Array.isArray(v)) return v.slice(0, 20).map(value).filter(Boolean).join('; ');
    if (isRecord(v)) return value(v.text ?? v.description ?? v.value ?? v.answer ?? v.name);
    return '';
  };

  const walk = (node: unknown, depth = 0): void => {
    if (depth > 8 || ++visits > 1500 || answers.length >= 100) return;
    if (Array.isArray(node)) {
      for (const x of node.slice(0, 200)) walk(x, depth + 1);
      return;
    }
    if (!isRecord(node)) return;
    const answer = node.answer ?? node.response ?? node.reply;
    const q = isRecord(node.question) ? node.question : null;
    const question = value(q?.description ?? q?.name ?? node.question ?? node.questionDescription ?? node.questionName ?? node.description ?? node.title);
    if (question && answer != null) {
      const text = value(answer);
      if (text && !answers.some((x) => x.question === question && x.answer === text)) answers.push({ question: question.slice(0, 500), answer: text });
    }
    for (const [key, v] of Object.entries(node)) if (!['answer', 'response', 'reply'].includes(key)) walk(v, depth + 1);
  };

  for (const key of ['questionnaires', 'questionnaire', 'questionnaireAnswers', 'answers', 'questionnaireResponses']) if (raw[key]) walk(raw[key]);

  const times = (
    [
      ['Check-in da visita', raw.checkInDate],
      ['Check-out da visita', raw.checkOutDate],
    ] as const
  ).flatMap(([label, v]) => {
    const at = typeof v === 'string' ? parseZonedDateTime(v, opts.timeZone) : null;
    return at ? [{ label, value: at.toISOString() }] : [];
  });

  return { collectedAt: opts.now.toISOString(), report: typeof raw.report === 'string' ? raw.report.slice(0, 6000) : '', answers, times };
}
