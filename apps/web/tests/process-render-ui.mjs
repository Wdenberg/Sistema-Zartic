import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const events={};
let members=[{id:'active',name:'Ativo'}],html='';
const run={id:'run',title:'Projeto teste',sector:'Operações',history:[],steps:[
 {id:'s1',title:'Sem responsável',assignee:null,status:'Não iniciada'},
 {id:'s2',title:'Com responsável ativo',assignee:'active',status:'Em andamento',due:'2099-01-01T12:00:00Z'},
 {id:'s3',title:'Com responsável removido',assignee:'removed',status:'Em andamento',due:'2099-01-01T12:00:00Z'}
]};
// A API chega pela ponte do cliente único (window.ZarticApi, F02).
const context={window:{addEventListener(){},ZarticApi:{request:async(method,url)=>url.includes('/run/')?{run,files:[]}:{members:structuredClone(members),directory:[],runs:[run],templates:[],indicators:[]}}},document:{hidden:false,addEventListener(n,f){events[n]=f;},getElementById(){return null;}},location:{hash:'#/processes'},setInterval(){},FormData};
vm.runInNewContext(readFileSync('public/legacy/processes.js','utf8'),context);
const app=context.window.ZarticProcesses.create({esc:s=>s??'',icon:()=>'',head:()=>'',render:()=>{html=app.page();},access:()=>({}),closeModal(){},toast:message=>{throw Error(message);}});
await app.load();
assert.match(html,/<strong>2<\/strong><span>Etapas sem responsável/);
const click=async dataset=>events.click({target:{closest:()=>({dataset})}});
await click({p:'tab',tab:'runs'});assert.match(html,/Projeto teste/);assert.match(html,/Atenção/);
await click({p:'open',id:'run'});assert.match(html,/p-detail-head/);assert.match(html,/Em dia/);assert.match(html,/Sem responsável/);
members=[];await app.refreshMembers();assert.doesNotMatch(html,/class="chip green">Em dia/);
await click({p:'reload'});assert.match(html,/<strong>3<\/strong><span>Etapas sem responsável/);
await click({p:'tab',tab:'metrics'});assert.match(html,/Etapas concluídas/);
console.log('Rendering with existing processes, active/missing/removed owners, detail, reload and metrics verified.');
