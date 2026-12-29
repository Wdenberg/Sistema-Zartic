import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { businessDeadline, firstDeadline, isHoliday } from '../../shared/business-hours.js';
import { analyze, coverage, linkIndex, type ReportRecord, type SyncStateInput } from './report.calculator.js';
import { reviewInputSchema, type Review } from './review.schema.js';

const TZ = 'America/Sao_Paulo';
const fixtureUrl = (name: string) => new URL(`../../../test/fixtures/reports/${name}`, import.meta.url);
const readJson = <T>(name: string): T => JSON.parse(readFileSync(fixtureUrl(name), 'utf8')) as T;

type LegacyRecord = Record<string, unknown> & { id: string; kind: 'task' | 'ticket'; sourceId: string; review?: unknown };
interface Fixture {
  records: LegacyRecord[];
  sync: SyncStateInput[];
}
interface GoldenCase {
  name: string;
  fixture: string;
  injectReview: boolean;
  now: string;
  from: string;
  to: string;
  coverage: unknown;
  analysis: unknown;
}

const parseReview = (raw: unknown): Review => reviewInputSchema.parse(raw);
const str = (v: unknown) => (typeof v === 'string' ? v : null);

/** Registro da versão Sites → entrada do calculador (datas sem fuso ficam como vieram: o calculador as lê no fuso). */
function toRecord(r: LegacyRecord): ReportRecord {
  return {
    id: r.id,
    kind: r.kind,
    sourceId: r.sourceId,
    customerId: str(r.customerId),
    sourcePeriod: str(r.sourcePeriod) ?? '',
    title: str(r.title) ?? '',
    owner: str(r.owner),
    system: str(r.system),
    scheduledAt: str(r.scheduledAt),
    openedAt: str(r.openedAt),
    firstAt: str(r.firstAt),
    closedAt: str(r.closedAt),
    slaDue: str(r.slaDue),
    slaVerified: r.slaVerified === true,
    finished: typeof r.finished === 'boolean' ? r.finished : null,
    needsMapping: r.needsMapping === true,
    linkedTaskIds: Array.isArray(r.linkedTaskIds) ? r.linkedTaskIds.map(String) : [],
    ticketId: r.ticketId == null ? null : String(r.ticketId),
    auvoDetail: (r.auvoDetail as ReportRecord['auvoDetail']) ?? null,
    review: r.review ? parseReview(r.review) : null,
  };
}

/**
 * `golden.json`: saída de `analyze` da versão Sites (`apps/web/public/report360.js`) sobre `report.json` e
 * `report360.json`, convertida para o formato desta API. Para regenerar, na raiz do repositório:
 * `node apps/api/test/fixtures/reports/generate-golden.cjs` (instruções no cabeçalho do script).
 */
describe('report.calculator: golden tests da versão Sites', () => {
  const golden = readJson<{ review: unknown; cases: GoldenCase[] }>('golden.json');

  for (const c of golden.cases) {
    it(`${c.name}: mesma análise e cobertura que report360.js`, () => {
      const fixture = readJson<Fixture>(c.fixture);
      const records = fixture.records.map((r, i) => toRecord(i === 0 && c.injectReview ? { ...r, review: golden.review } : r));
      const analysis = analyze({ customerId: 'auvo:101', from: c.from, to: c.to, records, now: new Date(c.now), timeZone: TZ });
      expect(analysis).toEqual(c.analysis);
      const cov = coverage(fixture.sync, analysis.period.months);
      expect({ tasks: cov.tasks, tickets: cov.tickets }).toEqual(c.coverage);
    });
  }
});

describe('report.calculator: regras (tests/report360.cjs)', () => {
  const fixture = readJson<Fixture>('report.json');
  const golden = readJson<{ review: Record<string, unknown> }>('golden.json');
  const now = new Date('2026-10-26T17:00:00Z');
  const run = (review: Record<string, unknown>, from = '2026-10-01', to = '2026-10-31', extra: (r: LegacyRecord[]) => void = () => undefined) => {
    const raw = fixture.records.map((r, i) => (i === 0 ? { ...r, review } : { ...r }));
    extra(raw);
    return analyze({ customerId: 'auvo:101', from, to, records: raw.map(toRecord), now, timeZone: TZ });
  };

  it('OS únicas versus itens, sistemas, SLA com amostra e ação vencida', () => {
    const a = run(golden.review);
    expect(a.totals.count).toBe(4);
    expect(a.occurrences).toHaveLength(5);
    expect(a.systems.find((x) => x.system === 'Cancela')?.count).toBe(1);
    expect(a.systems.find((x) => x.system === 'Facial / controle de acesso')?.count).toBe(2);
    expect(a.timing.averageFirstHours).toBe(1);
    expect(a.timing.averageDurationHours).toBe(1.5);
    expect(a.timing.slaPercent).toBe(100);
    expect(a.timing.firstResponse).toHaveLength(1);
    expect(a.totals.pendingResult).toBe(1);
    expect(a.actions[0]?.overdue).toBe(true);
  });

  it('RN-30/RN-31: sem horários conferidos não há média nem SLA ("A conferir")', () => {
    const a = run({ ...golden.review, timingVerified: false });
    expect(a.timing.averageFirstHours).toBeNull();
    expect(a.timing.averageDurationHours).toBeNull();
    expect(a.timing.slaPercent).toBeNull();
    expect(a.quality.missingTiming).toBe(4);
  });

  it('RN-30: horário conferido sem prioridade contratual entra na média, mas não no SLA', () => {
    const a = run({ ...golden.review, priority: 'unknown' });
    expect(a.timing.averageFirstHours).toBe(1);
    expect(a.timing.sla).toEqual([]);
    expect(a.timing.slaPercent).toBeNull();
  });

  it('prazo emergencial em horas de expediente: atendimento fora dele fica atrasado', () => {
    // Sábado 03/10 (9h–17h), demanda às 16h: 1 h no sábado + 3 h no domingo (10h–16h) → 13h do domingo.
    const a = run({ ...golden.review, demandAt: '2026-10-03T16:00:00-03:00', firstServiceAt: '2026-10-04T14:00:00-03:00', startedAt: '2026-10-04T14:00:00-03:00', endedAt: '2026-10-04T15:00:00-03:00' });
    expect(a.timing.sla).toEqual([{ operationId: 'auvo:9001', deadline: '2026-10-04T16:00:00.000Z', onTime: false }]);
    expect(a.timing.slaPercent).toBe(0);
  });

  it('intervalo de duas competências e ação aberta de OS anterior', () => {
    expect(run(golden.review, '2026-09-01', '2026-10-31').totals.count).toBe(5);
    const a = run(golden.review, '2026-10-01', '2026-10-31', (raw) => {
      raw[5] = { ...raw[5]!, review: { reviewedBy: 'Equipe', action: { description: 'Pendência anterior', owner: 'Equipe', dueAt: '2026-10-10T12:00:00-03:00', status: 'open' } } };
    });
    expect(a.actions.some((x) => x.carry && x.operationId === 'auvo:9006' && x.overdue)).toBe(true);
    expect(a.issues.some((x) => x.title === 'Pendência anterior com ação vencida')).toBe(true);
    expect(a.totals.count).toBe(4);
  });

  it('classificação por texto: portão não é porta; sensor da cancela não é alarme', () => {
    const one = (title: string) =>
      analyze({ customerId: 'c', from: '2026-10-01', to: '2026-10-31', now, timeZone: TZ, records: [toRecord({ id: 'x', kind: 'task', sourceId: '1', customerId: 'c', title, scheduledAt: '2026-10-02T10:00:00', sourcePeriod: '2026-10' })] }).tasks[0]?.systems;
    expect(one('Verificar portão da portaria')).not.toContain('Porta');
    expect(one('Verificar porta da garagem')).toContain('Porta');
    expect(one('Sensor antiesmagamento da cancela')).not.toContain('Alarme');
  });
});

describe('report.calculator: retornos e ficha Auvo (tests/report-cases.cjs)', () => {
  const now = new Date('2026-10-29T15:00:00Z');
  const task = (id: number, date: string, title: string, report: string, answers: { question: string; answer: string }[] = []): LegacyRecord => ({
    id: `auvo:${id}`,
    sourceId: String(id),
    kind: 'task',
    customerId: 'c1',
    title,
    scheduledAt: `${date}T10:00:00-03:00`,
    system: 'Corretiva',
    finished: true,
    sourcePeriod: date.slice(0, 7),
    auvoDetail: {
      report,
      answers,
      times: [
        { label: 'Check-in da visita', value: `${date}T10:00:00-03:00` },
        { label: 'Check-out da visita', value: `${date}T11:00:00-03:00` },
      ],
    },
  });
  const run = (records: LegacyRecord[], customerId = 'c1') => analyze({ customerId, from: '2026-09-01', to: '2026-09-30', records: records.map(toRecord), now, timeZone: TZ });
  const first = () => task(101, '2026-09-03', 'Portão sem fechar', 'Sensor danificado. Precisa trocar o sensor.', [{ question: 'Diagnóstico', answer: 'Sensor danificado' }]);
  const second = () => task(102, '2026-09-08', 'Substituir sensor', '');

  it('retorno provável herda o sistema, gera plano sugerido e não conta check-in/out como horário conferido (RN-31)', () => {
    const a = run([first(), second()]);
    const t2 = a.tasks.find((t) => t.operationId === 'auvo:102');
    expect(t2).toMatchObject({ linkSuggested: true, parentId: 'auvo:101', systems: ['Portão'], linkMethod: 'Retorno provável — confirmar vínculo' });
    expect(a.cases).toHaveLength(1);
    expect(a.cases[0]?.gaps[0]?.hours).toBe(120);
    expect(a.cases[0]?.totalHours).toBeNull();
    expect(a.actions.filter((x) => x.suggested)).toHaveLength(4);
    // Versão Sites: 1 (check-in/out da ficha). RN-31: só horários conferidos.
    expect(a.timing.averageDurationHours).toBeNull();
    expect(a.timing.averageFirstHours).toBeNull();
    expect(a.occurrences.some((o) => o.diagnosis === 'Sensor danificado' && o.method === 'extracted')).toBe(true);
  });

  it('mesmo componente com dois candidatos é ambíguo; título nunca prova execução', () => {
    const other = task(103, '2026-09-04', 'Portão da garagem', 'Precisa trocar o sensor.');
    const a = run([first(), other, second()]);
    expect(a.tasks.find((t) => t.operationId === 'auvo:102')?.parentId).toBeNull();
    expect(a.occurrences.find((o) => o.operationId === 'auvo:102')?.result).toBe('unknown');
  });

  it('chamado vinculado dá a hora da demanda; resultado final normalizado resolve o caso sem plano sugerido', () => {
    const ticket: LegacyRecord = { id: 'ticket:1', sourceId: '1', kind: 'ticket', customerId: 'c1', openedAt: '2026-09-03T09:00:00-03:00', linkedTaskIds: ['101', '102'] };
    const s = second();
    (s.auvoDetail as { answers: unknown[] }).answers = [
      { question: 'Resultado final', answer: 'Normalizado' },
      { question: 'Serviço executado', answer: 'Sensor substituído' },
    ];
    const a = run([first(), s, ticket]);
    expect(a.cases[0]).toMatchObject({ key: 'ticket:ticket:1', resolved: true, totalHours: 122 });
    expect(a.actions).toHaveLength(0);
    // Versão Sites: média 1 h pelo check-in. RN-31: sem horário conferido, sem média.
    expect(a.timing.averageFirstHours).toBeNull();
  });

  it('isolamento por cliente e OS anterior ao período só como contexto do caso', () => {
    const ticket: LegacyRecord = { id: 'ticket:1', sourceId: '1', kind: 'ticket', customerId: 'c1', openedAt: '2026-09-03T09:00:00-03:00', linkedTaskIds: ['101', '102'] };
    const f = { ...first(), scheduledAt: '2026-08-31T10:00:00-03:00' };
    const a = run([f, second(), ticket]);
    expect(a.totals.count).toBe(1);
    expect(a.cases[0]?.operationIds).toHaveLength(2);
    expect(run([f, second(), ticket], 'other').cases).toHaveLength(0);
  });

  it('revisão conferida não é sobrescrita pela extração da ficha (RN-34)', () => {
    const f = first();
    f.review = { reviewedBy: 'Analista', occurrences: [{ system: 'Alarme', problem: 'Conferido', result: 'normalized' }] };
    const a = run([f]);
    expect(a.tasks[0]).toMatchObject({ analysisOrigin: 'Ficha conferida', classification: 'reviewed', systems: ['Alarme'], pendingEvidence: '' });
    expect(a.occurrences).toEqual([expect.objectContaining({ problem: 'Conferido', method: 'reviewed' })]);
  });
});

describe('report.calculator: chamados (tests/reporting.cjs)', () => {
  it('competência, saldo anterior, SLA só com prazo conferido e visitas separadas', () => {
    const base = { kind: 'ticket' as const, customerId: 'a', slaVerified: true, needsMapping: false, sourcePeriod: '2026-10' };
    const raw: LegacyRecord[] = [
      { ...base, id: 'carry', sourceId: '1', openedAt: '2026-09-30T10:00:00-03:00', firstAt: '2026-09-30T11:00:00-03:00', slaDue: '2026-09-30T14:00:00-03:00', closedAt: '2026-10-02T15:00:00-03:00' },
      { ...base, id: 'ok', sourceId: '2', openedAt: '2026-10-05T10:00:00-03:00', firstAt: '2026-10-05T11:00:00-03:00', slaDue: '2026-10-05T14:00:00-03:00', closedAt: '2026-10-06T15:00:00-03:00' },
      { ...base, id: 'late', sourceId: '3', openedAt: '2026-10-10T10:00:00-03:00', firstAt: null, slaDue: '2026-10-12T10:00:00-03:00', closedAt: null },
      { ...base, id: 'await', sourceId: '4', openedAt: '2026-10-31T10:00:00-03:00', firstAt: null, slaDue: '2026-11-02T10:00:00-03:00', closedAt: null },
      { ...base, id: 'missing', sourceId: '5', openedAt: '2026-10-20T10:00:00-03:00', firstAt: null, slaDue: null, slaVerified: false, closedAt: null },
      { ...base, id: 'boundary', sourceId: '6', openedAt: '2026-11-01T00:00:00-03:00', closedAt: null },
      { ...base, id: 'other', sourceId: '7', customerId: 'b', openedAt: '2026-10-20T10:00:00-03:00' },
      { id: 'visit', sourceId: '8', kind: 'task', customerId: 'a', scheduledAt: '2026-10-15T14:00:00-03:00', finished: true, sourcePeriod: '2026-10' },
    ];
    const a = analyze({ customerId: 'a', from: '2026-10-01', to: '2026-10-31', records: raw.map(toRecord), now: new Date('2026-11-01T03:00:00Z'), timeZone: TZ });
    const t = a.tickets;
    expect([t.opened.length, t.closed.length, t.carry.length, t.pending.length]).toEqual([4, 2, 1, 3]);
    expect([t.onTime, t.late, t.awaiting, t.missing, t.slaPercent]).toEqual([1, 1, 1, 1, 50]);
    expect(a.visits.done).toEqual(['visit']);
    expect(a.partial).toBe(false);
    expect(t.averageFirstHours).toBe(1);
  });

  it('encerrado ou cancelado não segue em aberto nos períodos seguintes; o prazo automático não conta (D3)', () => {
    const ticket = { kind: 'ticket' as const, customerId: 'a', sourcePeriod: '2026-10', openedAt: '2026-10-05T10:00:00-03:00', needsMapping: false };
    const records = [
      { ...toRecord({ ...ticket, id: 'open', sourceId: '1' }) },
      { ...toRecord({ ...ticket, id: 'closed', sourceId: '2', closedAt: '2026-10-06T10:00:00-03:00' }) },
      { ...toRecord({ ...ticket, id: 'cancelled', sourceId: '3' }), cancelled: true },
    ];
    const month = (from: string, to: string) =>
      analyze({ customerId: 'a', from, to, records, now: new Date('2026-12-05T00:00:00Z'), timeZone: TZ }).tickets;
    expect(month('2026-10-01', '2026-10-31')).toMatchObject({ relevant: ['open', 'closed', 'cancelled'], pending: ['open'], closed: ['closed'], slaPercent: null, missing: 3 });
    expect(month('2026-11-01', '2026-11-30')).toMatchObject({ relevant: ['open'], carry: ['open'], pending: ['open'] });
  });

  it('chamados sincronizados (sem mapeamento) ficam "A conferir"', () => {
    const raw: LegacyRecord[] = [{ id: 't', sourceId: '1', kind: 'ticket', customerId: 'a', openedAt: '2026-10-05T10:00:00-03:00', needsMapping: true, sourcePeriod: '2026-10' }];
    const a = analyze({ customerId: 'a', from: '2026-10-01', to: '2026-10-31', records: raw.map(toRecord), now: new Date('2026-11-05T00:00:00Z'), timeZone: TZ });
    expect(a.tickets).toMatchObject({ missing: 1, slaPercent: null, unknown: ['t'], pending: [] });
  });
});

describe('report.calculator: cobertura (RN-25)', () => {
  it('falha e ausência não viram zero; cobertura por competência', () => {
    const states: SyncStateInput[] = [
      { resource: 'tickets', period: '2026-10', status: 'failed', count: 0, upstreamStatus: 400, errorMessage: 'Falha fictícia', updatedAt: '2026-10-26T14:00:00.000Z' },
      { resource: 'tasks', period: '2026-10', status: 'succeeded', count: 0, upstreamStatus: 200, errorMessage: null, updatedAt: '2026-10-26T14:00:00.000Z' },
      { resource: 'tasks', period: '2026-09', status: 'running', count: null, upstreamStatus: null, errorMessage: null, updatedAt: '2026-10-27T14:00:00.000Z' },
    ];
    const c = coverage(states, ['2026-09', '2026-10']);
    expect(c.tickets).toMatchObject({ available: false, status: 'failed', count: null, upstreamStatus: 400, error: 'Falha fictícia', missingMonths: ['2026-09', '2026-10'] });
    expect(c.tasks).toMatchObject({ available: false, status: 'not_synced', count: null, missingMonths: ['2026-09'], updatedAt: '2026-10-27T14:00:00.000Z' });
    expect(c.months).toEqual([
      { period: '2026-09', tasks: 'running', tickets: 'not_synced' },
      { period: '2026-10', tasks: 'succeeded', tickets: 'failed' },
    ]);
    expect(coverage(states, ['2026-10']).tasks).toMatchObject({ available: true, count: 0 });
  });
});

describe('report.calculator: prazos', () => {
  const at = (s: string) => Date.parse(s);
  it('feriados fixos e Sexta-feira Santa', () => {
    expect(isHoliday(2026, 11, 20)).toBe(true);
    expect(isHoliday(2026, 4, 3)).toBe(true);
    expect(isHoliday(2026, 4, 2)).toBe(false);
  });

  it('4 horas de expediente: dia útil, virada de dia, feriado e fuso', () => {
    const iso = (ms: number) => new Date(ms).toISOString();
    // Quinta 22/10, 8h → 12h.
    expect(iso(businessDeadline(at('2026-10-22T08:00:00-03:00'), 4, TZ))).toBe('2026-10-22T15:00:00.000Z');
    // Quinta 22/10, 16h → 2 h até 18h + 2 h na sexta a partir das 8h → 10h.
    expect(iso(businessDeadline(at('2026-10-22T16:00:00-03:00'), 4, TZ))).toBe('2026-10-23T13:00:00.000Z');
    // Sexta 20/11 (feriado): 10h–16h. Demanda às 6h → 14h.
    expect(iso(businessDeadline(at('2026-11-20T06:00:00-03:00'), 4, TZ))).toBe('2026-11-20T17:00:00.000Z');
    // Mesmo instante em Manaus (−04:00): expediente local.
    expect(iso(businessDeadline(at('2026-10-22T08:00:00-04:00'), 4, 'America/Manaus'))).toBe('2026-10-22T16:00:00.000Z');
    expect(firstDeadline(at('2026-10-22T08:00:00Z'), false, TZ)).toBe(at('2026-10-24T08:00:00Z'));
  });
});

describe('report.calculator: índice do vínculo das OS (RN-38)', () => {
  const DAY = 86_400_000;
  type Item = { rec: Pick<ReportRecord, 'kind' | 'customerId' | 'sourceId' | 'linkedTaskIds' | 'ticketId'> };

  // Os filtros como eram antes do índice: cada tarefa percorria todos os chamados e todas as tarefas do histórico.
  const oldTickets = (all: Item[], task: Item, customerId: string) =>
    all.filter(
      (x) =>
        x.rec.kind === 'ticket' &&
        x.rec.customerId === customerId &&
        ((task.rec.ticketId !== null && x.rec.sourceId === task.rec.ticketId) || x.rec.linkedTaskIds.includes(task.rec.sourceId)),
    );
  const oldPrevious = (tasks: Item[], times: (number | null)[], i: number) =>
    tasks.filter((x, j) => {
      const xa = times[j] ?? null;
      const at = times[i] ?? null;
      return x !== tasks[i] && xa !== null && at !== null && xa < at && at - xa <= 30 * DAY;
    });

  /** Gerador determinístico (mulberry32): o teste não depende de sorteio real. */
  const random = (seed: number) => {
    let a = seed >>> 0;
    return () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };

  it('devolve o mesmo que os filtros antigos, na mesma ordem, em 300 históricos gerados', () => {
    let linked = 0;
    let withPrevious = 0;
    for (let seed = 1; seed <= 300; seed++) {
      const rnd = random(seed);
      const pick = <T>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
      const origin = Date.UTC(2026, 0, 1, 12);
      // Empates, sem data e pontos exatamente a 30 dias (e 1 ms a mais ou a menos) de outro.
      const instants: (number | null)[] = [null];
      for (let k = 0; k < 12; k++) {
        const t = origin + Math.floor(rnd() * 120) * DAY;
        instants.push(t, t - 30 * DAY, t - 30 * DAY - 1, t - 30 * DAY + 1, t - 1);
      }
      const taskIds = ['101', '102', '103', '104', '105'];
      const ticketIds = ['7001', '7002', '7003'];
      const all: Item[] = [];
      const timeOf = new Map<Item, number | null>();
      for (let n = 0; n < 10 + Math.floor(rnd() * 70); n++) {
        const kind = rnd() < 0.65 ? 'task' : 'ticket';
        const item: Item = {
          rec: {
            kind,
            customerId: pick(['c-1', 'c-1', 'c-1', 'c-2', null]),
            sourceId: kind === 'task' ? pick(taskIds) : pick(ticketIds),
            // Chamado que lista a mesma tarefa duas vezes conta uma vez.
            linkedTaskIds: kind === 'ticket' ? Array.from({ length: Math.floor(rnd() * 4) }, () => pick(taskIds)) : [],
            ticketId: kind === 'task' && rnd() < 0.5 ? pick(ticketIds) : null,
          },
        };
        all.push(item);
        timeOf.set(item, pick(instants));
      }
      const tasks = all
        .filter((x) => x.rec.kind === 'task' && x.rec.customerId === 'c-1')
        .sort((a, b) => {
          const sa = timeOf.get(a) ?? Infinity;
          const sb = timeOf.get(b) ?? Infinity;
          return sa === sb ? 0 : sa - sb;
        });
      const times = tasks.map((t) => timeOf.get(t) ?? null);
      const index = linkIndex(all, tasks, times, 'c-1');
      const positions = (list: Item[]) => list.map((x) => all.indexOf(x));
      for (const [i, task] of tasks.entries()) {
        const tickets = oldTickets(all, task, 'c-1');
        const previous = oldPrevious(tasks, times, i);
        if (tickets.length) linked++;
        if (previous.length) withPrevious++;
        expect(positions(index.ticketsFor(task)), `seed ${seed}, tarefa ${i}: chamados`).toEqual(positions(tickets));
        expect(positions(index.previousOf(i)), `seed ${seed}, tarefa ${i}: anteriores`).toEqual(positions(previous));
      }
    }
    // O gerador exercita as duas buscas.
    expect(linked).toBeGreaterThan(1000);
    expect(withPrevious).toBeGreaterThan(1000);
  });

  it('anteriores: exatamente 30 dias antes entra; 1 ms a mais, não; mesmo instante e sem data, não', () => {
    const at = Date.UTC(2026, 4, 1);
    const task = (sourceId: string): Item => ({ rec: { kind: 'task', customerId: 'c-1', sourceId, linkedTaskIds: [], ticketId: null } });
    const [old, edge, tie, self, undated] = [task('1'), task('2'), task('3'), task('4'), task('5')];
    const tasks = [old, edge, tie, self, undated] as Item[];
    const times = [at - 30 * DAY - 1, at - 30 * DAY, at, at, null];
    const index = linkIndex(tasks, tasks, times, 'c-1');
    expect(index.previousOf(3)).toEqual([edge]);
    expect(index.previousOf(4)).toEqual([]);
  });
});
