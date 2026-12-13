const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const ctx={window:{}};vm.createContext(ctx);for(const f of ['core.js','reporting.js','report360.js','report360-ui.js'])vm.runInContext(fs.readFileSync('public/legacy/'+f,'utf8'),ctx);
const A=ctx.window.Zartic360;
for(const name of ['MARIA DO CARMO VILAÇA','Cond. Edf. Maria do Carmo Vilaça'])assert.ok(A.matchesCustomer(name,'cond maria vilaca'));
assert.ok(A.matchesCustomer('Cond. Edf. Maria do Carmo Vilaça','vil car'));
assert.ok(!A.matchesCustomer('Maria do Carmo Vilaça','aurora'));
const task=(id,date,title,report,answers=[])=>({id:'auvo:'+id,sourceId:String(id),kind:'task',customerId:'c1',title,scheduledAt:date+'T10:00:00-03:00',system:'Corretiva',finished:true,auvoDetail:{report,answers,times:[{label:'Check-in da visita',value:date+'T10:00:00-03:00'},{label:'Check-out da visita',value:date+'T11:00:00-03:00'}]}});
const first=task(101,'2026-09-03','Portão sem fechar','Sensor danificado. Precisa trocar o sensor.',[{question:'Diagnóstico',answer:'Sensor danificado'}]);
const second=task(102,'2026-09-08','Substituir sensor','');
const now=Date.parse('2026-10-29T12:00:00-03:00');
let a=A.analyze([first,second],'c1','2026-09',[],true,now);
assert.equal(a.tasks[1].linkSuggested,true);assert.equal(A.classify(a.tasks[1]).systems[0],'Portão');assert.equal(a.cases.length,1);assert.equal(a.cases[0].gaps[0].hours,120);assert.equal(a.cases[0].totalHours,null);assert.equal(a.actions.length,4);assert.equal(a.averageDurationHours,1);assert.equal(a.averageFirstHours,null);
assert.ok(a.occurrences.some(o=>o.diagnosis==='Sensor danificado'));assert.equal(a.tasks[0].review.reviewedBy,undefined);
// Same component but multiple candidate incidents is ambiguous; do not merge.
const other=task(103,'2026-09-04','Portão da garagem','Precisa trocar o sensor.');
a=A.analyze([first,other,second],'c1','2026-09',[],true,now);assert.equal(a.tasks.find(t=>t.id===second.id).parentId,undefined);
// A title is never proof that the work was performed.
assert.equal(a.tasks.find(t=>t.id===second.id).review.occurrences[0].result,'unknown');
// Explicit ticket association supplies demand time; approved final answer permits resolution.
const ticket={id:'ticket:1',sourceId:'1',kind:'ticket',customerId:'c1',openedAt:'2026-09-03T09:00:00-03:00',linkedTaskIds:['101','102']};
second.auvoDetail.answers=[{question:'Resultado final',answer:'Normalizado'},{question:'Serviço executado',answer:'Sensor substituído'}];
a=A.analyze([first,second,ticket],'c1','2026-09',[],true,now);assert.equal(a.averageFirstHours,1);assert.equal(a.cases[0].totalHours,122);assert.equal(a.cases[0].resolved,true);assert.equal(a.actions.length,0);
// Client isolation and period boundary: preserve earlier case context without adding OS to period count.
first.scheduledAt='2026-08-31T10:00:00-03:00';a=A.analyze([first,second,ticket],'c1','2026-09',[],true,now);assert.equal(a.totals.count,1);assert.equal(a.cases[0].visits.length,2);
assert.equal(A.analyze([first,second,ticket],'other','2026-09',[],true,now).cases.length,0);
const html=ctx.window.Zartic360UI.render({analysis:a,customer:{id:'c1',name:'Fictício'}});assert.ok(html.includes('Relato e questionário originais'));assert.ok(html.includes('Casos e retornos vinculados'));
console.log('Busca, evidências, retornos ambíguos, tempos, resolução e isolamento aprovados.');
