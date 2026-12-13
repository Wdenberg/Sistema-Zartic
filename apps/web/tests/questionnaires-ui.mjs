import vm from 'node:vm';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
const listeners={},errors=[];let html='',modal='';const catalog=JSON.parse(readFileSync('public/questionarios/catalog.json'));const data={items:[],questionnaires:Object.entries(catalog).map(([id,c])=>({id,title:c.title,count:c.questions.length,version:c.version,url:'/questionarios/index.html?vaga='+id})),integration:{message:'Teste'}};
// A API chega pela ponte do cliente único (window.ZarticApi, F02).
const context={window:{ZarticApi:{request:async()=>data}},document:{addEventListener(n,f){(listeners[n]??=[]).push(f)},getElementById(){return {}}},FormData,console};
for(const file of ['public/legacy/recruitment-questionnaires.js','public/legacy/recruitment.js'])vm.runInNewContext(readFileSync(file,'utf8'),context);
const app=context.window.ZarticRecruitment.create({esc:s=>String(s??''),head:(a,b,c,d)=>d,toast:m=>errors.push(m),openModal:(a,b,c)=>modal=c,closeModal(){},render:()=>html=app.page(),can:()=>true});await app.load();
assert.equal((html.match(/data-rc="import"/g)||[]).length,1);for(const role of ['manutencao','instalacao','aux_instalacao'])assert.ok(html.includes('vaga='+role));
for(const f of listeners.click)f({target:{closest:selector=>selector==='[data-rc]'?{dataset:{rc:'import'}}:null}});
assert.match(modal,/multiple required/);assert.match(modal,/FIN-1\/FIN-2/);assert.doesNotMatch(modal,/rc-import/);console.log('Recruitment renders role links and exactly one import entry with multi-file support.');
