import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';
const source=ts.transpileModule(readFileSync('lib/auvo.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.ES2022,target:ts.ScriptTarget.ES2022}}).outputText;
const {auvoLogin,auvoPages,normalizeCustomer,normalizeOperation,createAuvoClient,operationFilter}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
let calls=[];
const loginFetch=async(url,init)=>{calls.push({url,init});return Response.json({result:{accessToken:'FAKE_TEST_TOKEN'}});};
assert.equal(await auvoLogin('TEST_KEY','TEST_SECRET',loginFetch),'FAKE_TEST_TOKEN');assert.equal(calls[0].init.method,'POST');
await assert.rejects(auvoLogin('','',loginFetch),/configurada/);
const pages=async(url,init)=>{assert.equal(init.headers.Authorization,'Bearer FAKE');const p=Number(url.searchParams.get('page'));return Response.json({result:{entityList:[{id:p,name:'Cliente '+p}],pagedSearchReturnData:{page:p,pageSize:1,totalItems:2}}});};
assert.equal((await auvoPages('customers','FAKE',pages)).length,2);
const repeated=async()=>Response.json({result:{entityList:[{id:1}],pageInformation:{totalPages:2}}});
await assert.rejects(auvoPages('customers','FAKE',repeated),/repetiu/);
await assert.rejects(auvoPages('customers','FAKE',async()=>Response.json({error:'broken'})),/Formato/);
await assert.rejects(auvoPages('tickets','FAKE',async()=>new Response('',{status:403})),/recusou/);
assert.equal(operationFilter('2024-02','tickets').endDate,'2024-02-29T23:59:59');
assert.equal(operationFilter('2026-02','tasks').endDate,'2026-02-28');
assert.throws(()=>operationFilter('2026-13','tickets'),/competência/);
for(const resource of ['tickets','tasks']){
 const monthly=async url=>{const filter=JSON.parse(url.searchParams.get('paramFilter'));assert.ok(filter.startDate.startsWith('2026-10-01'));assert.ok(filter.endDate.startsWith('2026-10-31'));if(resource==='tasks')assert.equal(filter.status,4);else assert.equal(url.searchParams.get('pageSize'),'10');return Response.json({result:{entityList:[],pagedSearchReturnData:{page:1,pageSize:10,totalItems:0}}});};
 assert.equal((await auvoPages(resource,'FAKE',monthly,{month:'2026-10'})).length,0);
}
for(const status of [400,404])await assert.rejects(auvoPages('tickets','FAKE',async()=>new Response('UPSTREAM_PRIVATE_BODY',{status}),{month:'2026-10'}),e=>e.upstreamStatus===status&&e.resource==='tickets'&&e.page===1&&e.message.includes('HTTP '+status)&&!e.message.includes('PRIVATE_BODY'));
const c=normalizeCustomer({id:123,name:'Condomínio Teste',email:['a@exemplo.invalid'],phoneNumber:['000'],active:false});
assert.equal(c.id,'auvo:123');assert.equal(c.email,'a@exemplo.invalid');assert.equal(c.active,false);
assert.throws(()=>normalizeCustomer({name:'Sem ID'}),/sem ID/);
const task=normalizeOperation('task',{taskID:99,customerId:123,finished:true,creationDate:'2026-10-01T10:00:00',taskDate:'2026-10-01T14:00:00'});
assert.equal(task.customerId,'auvo:123');assert.equal(task.closedAt,null);assert.equal(task.firstAt,null);assert.equal(task.slaDue,null);assert.equal(task.needsMapping,true);
let clock=Date.parse('2026-10-26T10:00:00Z'),logins=0,reads=0;
const renewable=async(url,init)=>{
 assert.ok(!String(url).includes('apiKey')&&!String(url).includes('apiToken'));
 if(String(url).endsWith('/login')){logins++;assert.equal(init.method,'POST');return Response.json({result:{accessToken:'FAKE_JWT_'+logins,expiration:new Date(clock+1800000).toISOString()}});}
 reads++;assert.equal(init.method,'GET');if(reads===1)return new Response('',{status:401});return Response.json({result:{entityList:[],pageInformation:{totalPages:0}}});
};
const client=await createAuvoClient('FAKE_KEY_RENEW','FAKE_SECRET_RENEW','renew-test',renewable,()=>clock);
await client(new URL('https://api.auvo.com.br/v2/customers'));assert.equal(logins,2);assert.equal(reads,2);
clock+=29*60000;await client(new URL('https://api.auvo.com.br/v2/customers'));assert.equal(logins,3);
let deniedReads=0,deniedLogins=0;
const deny=async(url)=>String(url).endsWith('/login')?(deniedLogins++,Response.json({result:{accessToken:'FAKE_DENIED',expiration:new Date(Date.now()+1800000).toISOString()}})):(deniedReads++,new Response('',{status:401}));
const denied=await createAuvoClient('FAKE_DENIED_KEY','FAKE_DENIED_SECRET','denied-test',deny);
await assert.rejects(denied(new URL('https://api.auvo.com.br/v2/customers')),/mesmo após renovar/);assert.equal(deniedReads,2);assert.equal(deniedLogins,2);
await assert.rejects(client(new URL('https://untrusted.invalid/customers')),/não permitido/);
console.log('Auvo: POST login, expiração, margem de renovação, retry 401 único, paginação, filtros mensais, diagnóstico HTTP e ausência de SLA inventado aprovados.');
