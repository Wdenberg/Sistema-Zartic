// Gera golden.json: as saídas esperadas do relatório (B06), produzidas pelo código da versão Sites.
//
// O código da versão Sites saiu do repositório com a F04 de Relatórios (o último commit com ele é o dac471a). Para
// regenerar, extraia-o do histórico numa pasta temporária e passe a pasta do front. Na raiz do repositório:
//   git archive dac471a apps/web/public/legacy apps/web/tests/fixtures | tar -x -C <pasta-temporária>
//   node apps/api/test/fixtures/reports/generate-golden.cjs <pasta-temporária>/apps/web [arquivo-de-saída]
// Saída padrão: apps/api/test/fixtures/reports/golden.json. Depois, rode os testes do relatório:
//   pnpm --filter @zartic360/api exec vitest run src/modules/reports/report.calculator.test.ts
//
// Como funciona: carrega public/legacy/core.js, reporting.js e report360.js da pasta do front num `vm`, roda
// `analyze` sobre tests/fixtures/report.json e report360.json com um `now` fixo e converte o resultado para o formato
// da API (ids, datas ISO UTC). report.calculator.test.ts compara report.calculator.ts com esse resultado.
// As cópias report.json e report360.json desta pasta são as do front naquele commit.
// Só regenere quando a referência mudar de propósito; diferenças de cálculo aceitas (ex.: RN-31) ficam nos
// testes, não aqui.
/* global __dirname, process, console -- script CommonJS do Node, fora do TypeScript */
const fs = require('node:fs'), path = require('node:path'), vm = require('node:vm');
const [web, out = path.join(__dirname, 'golden.json')] = process.argv.slice(2);
if (!web) throw new Error('Informe a pasta do front extraída do histórico (instruções no início deste arquivo).');
const ctx = { window: {} }; vm.createContext(ctx);
for (const f of ['core.js', 'reporting.js', 'report360.js']) vm.runInContext(fs.readFileSync(path.join(web, 'public', 'legacy', f), 'utf8'), ctx);
const A = ctx.window.Zartic360, R = ctx.window.ZarticReporting;
const iso = (ms) => new Date(ms).toISOString();
const id = (r) => r.id;
const at = (v) => { const m = R.ms(v); return m === null ? null : iso(m); };
function dto(a) {
  return {
    period: { from: a.p.startDate, to: a.p.endDate, months: a.p.months, start: iso(a.p.start), end: iso(a.p.end) },
    cutoff: iso(a.s.cutoff), future: a.s.future, partial: a.s.partial,
    tickets: { opened: a.s.opened.map(id), closed: a.s.closed.map(id), carry: a.s.carry.map(id), pending: a.s.pending.map(id), relevant: a.s.relevant.map(id), unknown: a.s.unknown.map(id),
      categories: Object.entries(a.s.categories).map(([system, count]) => ({ system, count })), onTime: a.s.onTime, late: a.s.late, awaiting: a.s.awaiting, missing: a.s.missing,
      slaDenominator: a.s.slaDenominator, slaPercent: a.s.slaPercent, averageFirstHours: a.s.averageFirstHours },
    visits: { all: a.s.monthlyVisits.map(id), done: a.s.visits.map(id), planned: a.s.plannedVisits.map(id), undated: a.s.undatedVisits.map(id) },
    tasks: a.tasks.map((t) => { const c = A.classify(t), s = R.ms(t.scheduledAt); return { operationId: t.id, type: A.taskType(t), systems: c.systems, classification: c.method, caseKey: t.caseKey, linkMethod: t.linkMethod,
      linkSuggested: !!t.linkSuggested, parentId: t.parentId ?? null, linkedTicketId: t.linkedTicket?.id ?? null, analysisOrigin: t.analysisOrigin, pendingEvidence: t.pendingEvidence || '', pendingSuggested: !!t.pendingSuggested,
      future: s !== null && s > a.s.cutoff, overdue: t.finished === false && s !== null && s < a.s.cutoff,
      demandAt: at(t.review?.demandAt), firstServiceAt: at(t.review?.firstServiceAt), startedAt: at(t.review?.startedAt), endedAt: at(t.review?.endedAt), timingVerified: t.review?.timingVerified === true }; }),
    totals: a.totals, typeCounts: a.typeCounts,
    systems: a.systemRows.map((r) => Object.fromEntries(Object.entries(r).filter(([key]) => key !== 'ids'))),
    locations: a.locations.map((l) => ({ label: l.label, operations: l.ids.size, count: l.count, confirmed: l.confirmed })),
    occurrences: a.occurrences.map((o) => ({ operationId: o.record.id, system: o.system, location: o.location ?? '', equipment: o.equipment ?? '', problem: o.problem ?? '', diagnosis: o.diagnosis ?? '', service: o.service ?? '',
      tests: o.tests ?? '', result: o.result ?? 'unknown', method: o.method, type: o.type, future: o.future, overdue: o.overdue })),
    actions: a.actions.map((x) => ({ operationId: x.record.id, description: x.description, reason: x.reason ?? '', owner: x.owner ?? '', dueAt: x.dueAt ? iso(Date.parse(x.dueAt)) : null, status: x.status ?? 'open',
      priority: x.priority ?? 'normal', overdue: !!x.overdue, carry: !!x.carry, suggested: !!x.suggested })),
    issues: a.issues.map((i) => ({ operationId: i.record.id, severity: i.severity, title: i.title, detail: i.detail })),
    cases: a.cases.map((c) => ({ key: c.id, operationIds: c.visits.map(id), gaps: c.gaps.map((g) => ({ from: g.from.id, to: g.to.id, hours: g.hours })), confirmed: c.confirmed, resolved: c.resolved, totalHours: c.totalHours, openHours: c.openHours })),
    timing: { firstResponse: a.timings.map((x) => ({ operationId: x.record.id, hours: x.hours })), duration: a.durations.map((x) => ({ operationId: x.record.id, hours: x.hours })),
      averageFirstHours: a.averageFirstHours, averageDurationHours: a.averageDurationHours, sla: a.sla.map((x) => ({ operationId: x.record.id, deadline: iso(x.deadline), onTime: x.onTime })), slaPercent: a.slaPercent },
    quality: a.quality,
  };
}
const load = (f) => JSON.parse(fs.readFileSync(path.join(web, 'tests', 'fixtures', f), 'utf8'));
// Mesma revisão que tests/report360.cjs injeta na primeira OS de report.json.
const review = { reviewedBy: 'Analista fictício', type: 'corrective', priority: 'emergency', demandAt: '2026-10-03T09:00:00-03:00', firstServiceAt: '2026-10-03T10:00:00-03:00', startedAt: '2026-10-03T10:00:00-03:00', endedAt: '2026-10-03T11:30:00-03:00', timingVerified: true, occurrences: [{ system: 'Cancela', location: 'Entrada', equipment: 'Cancela 01', problem: 'Falha de acionamento', diagnosis: 'Conector avariado', service: 'Substituição', tests: 'Ciclos de abertura', result: 'normalized' }, { system: 'Facial / controle de acesso', location: 'Entrada', equipment: 'Facial 01', problem: 'Áudio intermitente', service: 'Teste', result: 'pending' }], action: { description: 'Substituir componente', owner: 'Coordenação fictícia', dueAt: '2026-10-25T12:00:00-03:00', status: 'open' } };
const report = load('report.json'); report.records[0].review = review;
const r360 = load('report360.json');
const cases = [
  { name: 'report-2026-10', fixture: 'report.json', review: true, now: '2026-10-26T17:00:00Z', from: '2026-10-01', to: '2026-10-31', records: report.records, sync: report.sync },
  { name: 'report-2026-09-10', fixture: 'report.json', review: true, now: '2026-10-26T17:00:00Z', from: '2026-09-01', to: '2026-10-31', records: report.records, sync: report.sync },
  { name: 'report360-2026-10', fixture: 'report360.json', review: false, now: '2026-10-26T17:00:00Z', from: '2026-10-01', to: '2026-10-31', records: r360.records, sync: r360.sync },
  { name: 'report360-2026-10-closed', fixture: 'report360.json', review: false, now: '2026-11-05T15:00:00Z', from: '2026-10-01', to: '2026-10-31', records: r360.records, sync: r360.sync },
];
const golden = cases.map((c) => {
  const a = A.analyze(c.records, 'auvo:101', { startDate: c.from, endDate: c.to }, c.sync, false, Date.parse(c.now));
  return { name: c.name, fixture: c.fixture, injectReview: c.review, now: c.now, from: c.from, to: c.to, coverage: { tasks: a.coverage.tasks, tickets: a.coverage.tickets }, analysis: dto(a) };
});
fs.writeFileSync(out, JSON.stringify({ generatedBy: 'apps/web/public/report360.js (versão Sites)', review, cases: golden }, null, 2) + '\n');
console.log('ok', golden.map((g) => g.name).join(', '));
