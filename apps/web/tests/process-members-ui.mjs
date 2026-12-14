import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const events={},elements={},timers=[];
let members=[{id:'owner',name:'Owner'}],calls=[],renders=0;
// A API chega pela ponte do cliente único (window.ZarticApi, F02).
const context={window:{addEventListener(n,f){events[n]=f;},ZarticApi:{request:async(method,url)=>{calls.push(url);return {members:structuredClone(members),directory:structuredClone(members),runs:[],templates:[],indicators:[]};}}},document:{hidden:false,addEventListener(n,f){events[n]=f;},getElementById(id){return elements[id]||null;}},location:{hash:'#/processes'},setInterval(f){timers.push(f);},FormData};
vm.runInNewContext(readFileSync('public/legacy/processes.js','utf8'),context);
const app=context.window.ZarticProcesses.create({esc:s=>s,render:()=>renders++,access:()=>({})});
await app.load();
const select={value:'owner',innerHTML:''};elements['p-owner']=select;elements['p-error']={textContent:''};elements['p-notes']={value:'Unsaved notes'};
members.push({id:'new',name:'New user'});await app.refreshMembers();assert.match(select.innerHTML,/New user/);assert.equal(select.value,'owner');
select.value='new';members=members.filter(m=>m.id!=='new');await app.refreshMembers();assert.equal(select.value,'');assert.match(elements['p-error'].textContent,/removido ou suspenso/);assert.equal(elements['p-notes'].value,'Unsaved notes');assert.equal(renders,1);
let count=calls.length;context.document.hidden=true;timers[0]();await new Promise(r=>setTimeout(r,0));assert.equal(calls.length,count);
context.document.hidden=false;events.focus();await new Promise(r=>setTimeout(r,0));assert.equal(calls.length,count+1);
context.location.hash='#/admin';count=calls.length;timers[0]();await new Promise(r=>setTimeout(r,0));assert.equal(calls.length,count);
console.log('UI sync: live options, removed selection warning, unsaved inputs preserved, focus and visible-only polling verified.');
