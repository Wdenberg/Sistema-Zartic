import vm from 'node:vm';import {readFileSync} from 'node:fs';import assert from 'node:assert/strict';
const source=readFileSync('public/legacy/internal.js','utf8');
const names=['loadAccess','loadReal','setMode','switches','can'];
const functions=source.split('\n').filter(line=>names.some(name=>line.startsWith('function '+name+'(')||line.startsWith('async function '+name+'('))).join('\n');
async function scenario(stored,isOwner=false,failData=false){
 const calls=[];let persisted=stored;
 const access={isOwner,permissions:{home:'view',customers:'edit',records:'edit',reports:'edit'}};
 const context={monthKey:"2026-11",localStorage:{getItem:()=>stored},api:async path=>{calls.push(path);if(path==='access')return {access};if(failData)throw Error('Falha de conexão');return {access,customers:[{id:'real-client'}],records:[{id:'real-os'}]};}};
 vm.createContext(context);vm.runInContext(source.split('\n').find(l=>l.startsWith('let mode='))+'\nlet currentAccess=null,accessResolved=false,accessError="";\n'+source.split('\n').find(l=>l.startsWith("try{mode=localStorage"))+'\nconst demoData={customers:[{id:"demo"}],records:[]};const data=()=>mode==="demo"?demoData:real,customers=()=>data().customers;function shell(){}\n'+functions,context);
 await vm.runInContext('loadAccess().then(()=>loadReal())',context);
 return {context,calls,mode:()=>vm.runInContext('mode',context),ids:()=>Array.from(vm.runInContext('customers().map(c=>c.id)',context))};
}
for(const stored of [null,'demo','real']){const s=await scenario(stored);assert.equal(s.mode(),'real');assert.deepEqual(s.ids(),['real-client']);assert.equal(vm.runInContext('switches()',s.context),'');await vm.runInContext('setMode("demo")',s.context);assert.equal(s.mode(),'real');assert.ok(s.calls.includes('data'));}
assert.equal((await scenario(null,true)).mode(),'real');assert.equal((await scenario('demo',true)).mode(),'demo');
const failed=await scenario('demo',false,true);assert.equal(failed.mode(),'real');assert.deepEqual(failed.ids(),[]);assert.equal(vm.runInContext('apiError',failed.context),'Falha de conexão');
console.log('First access, legacy demo preference, collaborator switching, owner preference and no demo fallback on error verified.');
