import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import ts from 'typescript';
function load(path,imports={}){const js=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;const m={exports:{}};new Function('require','module','exports',js)(n=>{if(n in imports)return imports[n];throw Error(n)},m,m.exports);return m.exports;}
const catalog=JSON.parse(readFileSync('lib/questionnaire-catalog.json')),finance=JSON.parse(readFileSync('lib/finance-questionnaire-banks.json')),access=load('lib/access.ts');
const q=load('lib/questionnaires.ts',{'./access':access,'./questionnaire-catalog.json':catalog,'./finance-questionnaire-banks.json':finance});
const response=role=>({schema:catalog[role].schema,vaga:role,nome:'Pessoa de teste',data:'2026-11-17',respostas:catalog[role].key.map(k=>({best:'ABCD'[k.scores.indexOf(4)],worst:'ABCD'[k.scores.indexOf(1)]})),caso:'Exemplo fictício de revisão da decisão.',relato:'Exemplo fictício de comunicação.'});
for(const role of Object.keys(catalog)){
 const x=response(role),a=q.analyzeQuestionnaire(x);assert.equal(a.score,100);assert.equal(a.exact,catalog[role].questions.length);
 const bad=structuredClone(x);bad.respostas[0].worst=bad.respostas[0].best;assert.throws(()=>q.analyzeQuestionnaire(bad),/Escolhas inválidas/);
 const low=structuredClone(x);low.respostas=low.respostas.map(a=>({best:a.worst,worst:a.best}));assert.equal(q.analyzeQuestionnaire(low).score,0);
 assert.ok(!JSON.parse(readFileSync('public/questionarios/catalog.json'))[role].key);
}
for(const version of Object.keys(finance)){const x={version,name:'Teste financeiro',started:'2026-11-17T12:00:00Z',answers:Object.fromEntries(finance[version].map(x=>[x.id,x.options?x.correct:'Resposta aberta de teste']))};const a=q.analyzeQuestionnaire(x);assert.equal(a.points,40);assert.equal(a.open.length,8);assert.equal(a.score,100);assert.throws(()=>q.analyzeQuestionnaire({...x,partial:true}),/parcial/);}
assert.throws(()=>q.analyzeQuestionnaire({...response('manutencao'),schema:'unknown'}),/versão/);assert.throws(()=>q.analyzeQuestionnaire({...response('manutencao'),respostas:[]}),/Quantidade/);assert.throws(()=>q.analyzeQuestionnaire({...response('manutencao'),nome:' '}),/Nome/);
const db=new DatabaseSync(':memory:');for(const f of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+f,'utf8').replaceAll('--> statement-breakpoint',''));
const DB={prepare(sql){return {bind(...v){return {async all(){return {results:db.prepare(sql).all(...v)}},async first(){return db.prepare(sql).get(...v)||null},async run(){return {meta:db.prepare(sql).run(...v)}}}}}},async batch(xs){db.exec('BEGIN');try{const result=[];for(const x of xs)result.push(await x.run());db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}};
const r=load('lib/recruitment.ts',{'./access':access,'./questionnaires':q});
const call=(path,body,owner='owner')=>r.recruitmentRequest(new Request('https://example.test/api/recruitment/'+path,{method:body?'POST':'GET',body:body?JSON.stringify(body):undefined}),DB,owner,'Tester',path);
const payload={responses:['manutencao','instalacao','aux_instalacao'].map(response)};
assert.equal((await call('questionnaire-import',payload)).added,3);let data=await call('');assert.equal(data.questionnaires.length,7);assert.equal(data.items.length,3);
const a=data.items[0];await call('assessment-review',{id:a.id,revision:a.revision,notes:'Conferido com evidências.',reviewStatus:'Revisado'});
assert.equal((await call('questionnaire-import',payload)).existing,3);data=await call('');assert.equal(data.items.find(x=>x.id===a.id).notes,'Conferido com evidências.');assert.equal((await call('',null,'other')).items.length,0);
await assert.rejects(call('assessment-review',{id:a.id,revision:1,notes:'Outra revisão',reviewStatus:'Revisado'}),/outra sessão/);
await assert.rejects(call('questionnaire-import',{responses:[{...response('supervisor'),nome:'Novo'},{}]}));assert.equal((await call('')).items.length,3);
console.log('7 role links; scoring, FIN1/2, invalid/partial files, atomic batch, deduplication, review preservation, revisions and tenant isolation verified.');
