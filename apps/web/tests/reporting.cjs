const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx={module:{exports:{}}};vm.runInNewContext(fs.readFileSync('public/legacy/reporting.js','utf8'),ctx);const R=ctx.module.exports;
const now=Date.parse('2026-11-01T03:00:00Z'),base={kind:'ticket',customerId:'a',slaVerified:true,needsMapping:false};
const rs=[
 {...base,id:'carry',openedAt:'2026-09-30T10:00:00-03:00',firstAt:'2026-09-30T11:00:00-03:00',slaDue:'2026-09-30T14:00:00-03:00',closedAt:'2026-10-02T15:00:00-03:00'},
 {...base,id:'ok',openedAt:'2026-10-05T10:00:00-03:00',firstAt:'2026-10-05T11:00:00-03:00',slaDue:'2026-10-05T14:00:00-03:00',closedAt:'2026-10-06T15:00:00-03:00'},
 {...base,id:'late',openedAt:'2026-10-10T10:00:00-03:00',firstAt:null,slaDue:'2026-10-12T10:00:00-03:00',closedAt:null},
 {...base,id:'await',openedAt:'2026-10-31T10:00:00-03:00',firstAt:null,slaDue:'2026-11-02T10:00:00-03:00',closedAt:null},
 {...base,id:'missing',openedAt:'2026-10-20T10:00:00-03:00',firstAt:null,slaDue:null,slaVerified:false,closedAt:null},
 {...base,id:'boundary',openedAt:'2026-11-01T00:00:00-03:00',closedAt:null},
 {...base,id:'other',customerId:'b',openedAt:'2026-10-20T10:00:00-03:00'},
 {kind:'task',customerId:'a',scheduledAt:'2026-10-15T14:00:00-03:00',finished:true}
];
const s=R.summary(rs,'a','2026-10',now);
assert.equal(s.opened.length,4);assert.equal(s.closed.length,2);assert.equal(s.carry.length,1);assert.equal(s.pending.length,3);
assert.equal(s.onTime,1);assert.equal(s.late,1);assert.equal(s.awaiting,1);assert.equal(s.missing,1);assert.equal(s.slaPercent,50);assert.equal(s.visits.length,1);
assert.equal(s.partial,false);assert.equal(s.averageFirstHours,1);
assert.equal(R.ms('2026-10-01T00:00:00'),Date.parse('2026-10-01T03:00:00Z'));assert.equal(R.ms('data inválida'),null);
assert.equal(R.parseCsv('\ufeffauvo_id;nome;ativo\r\n123;"Condomínio; Teste";sim\r\n456;Outro;nao')[0].name,'Condomínio; Teste');
assert.equal(R.parseCsv('id,nome,ativo\n123,Teste,false')[0].active,false);
assert.throws(()=>R.parseCsv('id;nome\n1;A\n1;B'),/IDs repetidos/);assert.throws(()=>R.parseCsv('nome\nTeste'),/colunas/);
assert.throws(()=>R.parseCsv('id;nome\n1;"teste'),/aspas/);assert.throws(()=>R.bounds('2026-13'),/mês/);
assert.equal(R.csvCell('=SUM(A1)'),`"'=SUM(A1)"`);assert.equal(R.csvCell(' a "b" '),'" a ""b"" "');
const coverage=R.coverage([{resource:'tickets',period:'2026-10',status:'failed',count:0,upstreamStatus:400},{resource:'tasks',period:'2026-10',status:'succeeded',count:0}],'2026-10');
assert.equal(coverage.tickets.available,false);assert.equal(coverage.tickets.count,null);assert.equal(coverage.tickets.upstreamStatus,400);
assert.equal(coverage.tasks.available,true);assert.equal(coverage.tasks.count,0);
assert.equal(R.coverage([],'2026-10').tickets.count,null);assert.equal(R.coverage([{resource:'tickets',period:'2026-09',status:'succeeded',count:3}],'2026-10').tickets.available,false);
console.log('Relatórios: competência, saldo anterior, SLA com denominador explícito, datas, visitas separadas e CSV aprovados.');
