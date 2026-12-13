import vm from 'node:vm';import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';
// Ponte ausente (o módulo do app falhou ao carregar): os api() legados dão uma mensagem em PT-BR, nunca o TypeError cru.
const MISSING=/Não foi possível carregar o aplicativo\. Atualize a página\./;
const internal=readFileSync('public/legacy/internal.js','utf8').split(/\r?\n/);
// Uma função de topo do internal.js: a linha que começa com `start` e, se ela não fecha a função, até a linha `}`.
const block=start=>{const i=internal.findIndex(l=>l.startsWith(start));assert.ok(i>=0,start);if(internal[i].endsWith('}'))return internal[i];return internal.slice(i,internal.indexOf('}',i)+1).join('\n');};

const bare=vm.createContext({window:{}});vm.runInContext(block('async function api('),bare);
await assert.rejects(vm.runInContext('api("data")',bare),MISSING);

let processesHtml='';
const processesContext={window:{addEventListener(){}},document:{hidden:false,addEventListener(){},getElementById(){return null;}},location:{hash:'#/processes'},setInterval(){},FormData};
vm.runInNewContext(readFileSync('public/legacy/processes.js','utf8'),processesContext);
const processes=processesContext.window.ZarticProcesses.create({esc:s=>String(s??''),icon:()=>'',head:()=>'',render:()=>{processesHtml=processes.page();},access:()=>({})});
await processes.load();assert.match(processesHtml,MISSING);

let recruitmentHtml='';
const recruitmentContext={window:{ZarticQuestionnaires:{create:()=>({panel:()=>''})}},document:{addEventListener(){},getElementById(){return {};}},FormData};
vm.runInNewContext(readFileSync('public/legacy/recruitment.js','utf8'),recruitmentContext);
const recruitment=recruitmentContext.window.ZarticRecruitment.create({esc:s=>String(s??''),head:(a,b,c,d)=>d,toast(){},openModal(){},closeModal(){},render:()=>{recruitmentHtml=recruitment.page();},can:()=>true});
await recruitment.load();assert.match(recruitmentHtml,MISSING);

// Falha do Auvo na sincronização: o ApiError da ponte traz o status do Auvo em `details.upstreamStatus` (SPEC §8.3).
let modal='';
const sync=vm.createContext({busy:false,mode:'real',reportMonth:'',form:{querySelector:()=>({disabled:false})},
 FormData:class{get(key){return {month:'2026-11',scope:'tickets'}[key];}},document:{getElementById:()=>null},
 api:async()=>{const error=new Error('O Auvo não respondeu.');error.details={resource:'tickets',upstreamStatus:503};throw error;},
 loadReal:async()=>true,shell(){},openModal:(title,subtitle,body)=>{modal=body;},monthLabel:m=>m,esc:s=>String(s??''),icon:()=>'',toast(){}});
vm.runInContext(block('async function runSync('),sync);
await vm.runInContext('runSync(form)',sync);
assert.match(modal,/O Auvo não respondeu\./);assert.match(modal,/HTTP 503/);
console.log('Missing bridge message in internal, processes and recruitment; Auvo upstream status read from ApiError details.');
