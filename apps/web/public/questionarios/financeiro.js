'use strict';
// Banco de questões: o bloco JSON #question-bank do financeiro.html (dado, não script; a CSP não o executa).
const BANK=JSON.parse(document.getElementById('question-bank').textContent);
const KEY='ZARTIC-FIN-2-DRAFT',VERSION='ZARTIC-FIN-2',STEPS=[BANK.slice(0,8),BANK.slice(8,16),BANK.slice(16,20),BANK.slice(20,24)];
let state=null,step=0,storageOK=true;
const $=s=>document.querySelector(s),esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function shuffle(xs){const a=[...xs];for(let i=a.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
function persist(){if(!state)return;try{sessionStorage.setItem(KEY,JSON.stringify(state));$('#saved').textContent='Rascunho salvo nesta aba · '+new Date().toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit'});}catch{storageOK=false;$('#saved').textContent='Salvamento local indisponível. Baixe uma cópia parcial para preservar as respostas.';}}
function validRecord(r){if(r?.version!==VERSION||typeof r.name!=='string'||!r.answers||!Number.isFinite(Date.parse(r.started)))throw Error('Este arquivo não é um rascunho FIN-2 válido.');for(const q of BANK){const v=r.answers[q.id];if(q.options&&v&&!q.options.some(o=>o.id===v))throw Error('Alternativa incompatível em '+q.id);if(!q.options&&v!=null&&typeof v!=='string')throw Error('Resposta incompatível em '+q.id);}return r;}
function answerCount(){return BANK.filter(q=>String(state?.answers?.[q.id]||'').trim()).length;}
function elapsed(){return state?Math.max(0,Math.round((Date.now()-Date.parse(state.started))/60000)):0;}
function update(){const n=answerCount();$('#progress').textContent=n+' de 24 respondidas';$('#progress-bar').value=n;$('#clock').textContent=state?(state.finished?'Avaliação finalizada · '+state.minutes+' min':'Tempo decorrido: '+elapsed()+' min · referência: 75 min'):'Tempo sugerido: 75 minutos';}
function readStep(){if(!state||state.finished)return;for(const q of STEPS[step]){if(q.options){const input=document.querySelector('input[name="'+q.id+'"]:checked');state.answers[q.id]=input?.value||'';}else state.answers[q.id]=$('#answer-'+q.id)?.value||'';}persist();update();}
function render(){
 $('#intro').hidden=!!state;$('#assessment').hidden=!state;$('#complete').hidden=!state?.finished;
 if(!state){update();return;}
 $('#candidate-label').textContent=state.name;
 $('#steps').innerHTML=STEPS.map((_,i)=>`<button type="button" data-step="${i}" ${i===step?'aria-current="step"':''}>${['1 · Situações 1–8','2 · Situações 9–16','3 · Casos P1–P4','4 · Casos P5–P8'][i]}</button>`).join('');
 $('#questions').innerHTML=STEPS[step].map(q=>`<fieldset class="question" id="question-${q.id}"><legend>${q.id} · ${q.options?'Decisão situacional':'Resposta prática'}</legend><h2>${esc(q.title)}</h2>${q.options?(state.order?.[q.id]||q.options.map(o=>o.id)).map(id=>q.options.find(o=>o.id===id)).filter(Boolean).map((o,i)=>`<label class="option"><input type="radio" name="${q.id}" value="${o.id}" ${state.answers[q.id]===o.id?'checked':''} ${state.finished?'disabled':''}><span><strong>${String.fromCharCode(65+i)}.</strong> ${esc(o.text)}</span></label>`).join(''):`<label class="muted" for="answer-${q.id}">Sua resposta</label><textarea id="answer-${q.id}" name="${q.id}" maxlength="12000" ${state.finished?'readonly':''} placeholder="Descreva sua sequência, conferências, decisões e acompanhamento. Se não souber, informe.">${esc(state.answers[q.id]||'')}</textarea>`}</fieldset>`).join('');
 $('#previous').disabled=step===0;$('#next').hidden=step===3;$('#finish').hidden=step!==3||!!state.finished;$('#questions').hidden=!!state.finished;$('#steps').hidden=!!state.finished;$('#nav').hidden=!!state.finished;$('#draft-tools').hidden=!!state.finished;update();
}
function changeStep(next){readStep();step=Math.max(0,Math.min(3,next));render();$('#assessment').scrollIntoView({behavior:'smooth',block:'start'});}
function snapshot(partial){readStep();return {...state,partial:partial===true,finished:partial?null:state.finished||new Date().toISOString(),exportedAt:new Date().toISOString(),minutes:state.finished?state.minutes:elapsed()};}
function download(record){const blob=new Blob([JSON.stringify(record,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='ZARTIC_FIN2_'+(record.partial?'Parcial_':'Respostas_')+record.name.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-zA-Z0-9_-]/g,'_')+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);$('#status').textContent='Arquivo gerado. Confira o download e entregue ao aplicador. Não há envio automático.';}
$('#identity').addEventListener('submit',e=>{e.preventDefault();const fd=new FormData(e.target),name=String(fd.get('name')||'').trim();if(!name)return;state={version:VERSION,attemptId:crypto.randomUUID?.()||Date.now()+'-'+Math.random().toString(16).slice(2),name,email:String(fd.get('email')||'').trim(),unit:String(fd.get('unit')||''),started:new Date().toISOString(),finished:null,minutes:0,partial:true,answers:{},order:Object.fromEntries(BANK.filter(q=>q.options).map(q=>[q.id,shuffle(q.options.map(o=>o.id))]))};persist();render();$('#assessment').scrollIntoView({behavior:'smooth'});});
$('#questions').addEventListener('input',readStep);$('#questions').addEventListener('change',readStep);
$('#steps').addEventListener('click',e=>{const button=e.target.closest('[data-step]');if(button)changeStep(Number(button.dataset.step));});
$('#previous').onclick=()=>changeStep(step-1);$('#next').onclick=()=>changeStep(step+1);
$('#partial').onclick=()=>{if(state)download(snapshot(true));};
$('#finish').onclick=()=>{readStep();const missing=BANK.find(q=>!String(state.answers[q.id]||'').trim());if(missing){step=STEPS.findIndex(xs=>xs.some(q=>q.id===missing.id));render();$('#error').textContent='Responda '+missing.id+' antes de finalizar. Se não souber, declare isso na resposta prática.';$('#question-'+missing.id).scrollIntoView({behavior:'smooth',block:'center'});return;}$('#error').textContent='';state.finished=new Date().toISOString();state.minutes=elapsed();state.partial=false;persist();render();download(state);$('#complete').scrollIntoView({behavior:'smooth'});};
$('#download-final').onclick=()=>{if(state)download(state);};
$('#clear').onclick=()=>{if(!confirm('Apagar o rascunho desta aba? Antes, confira se o arquivo de respostas foi baixado.'))return;try{sessionStorage.removeItem(KEY);}catch{}state=null;step=0;$('#identity').reset();$('#status').textContent='';render();window.scrollTo(0,0);};
$('#resume').addEventListener('change',async e=>{const f=e.target.files?.[0];if(!f)return;try{if(f.size>600000)throw Error('Arquivo acima do limite de 600 KB.');const r=validRecord(JSON.parse(await f.text()));if(state&&!confirm('Substituir o rascunho atual pelo arquivo selecionado?'))return;state=r;step=0;persist();render();$('#error').textContent='';}catch(error){$('#error').textContent=error.message;}e.target.value='';});
// Rascunho só nesta aba (F05): nome e respostas não ficam no navegador para o próximo candidato. O rascunho que a
// versão anterior deixava no localStorage é apagado ao abrir.
try{localStorage.removeItem(KEY);}catch{}
try{const saved=sessionStorage.getItem(KEY);if(saved)state=validRecord(JSON.parse(saved));}catch{storageOK=false;}
render();if(state){$('#saved').textContent=state.finished?'Avaliação finalizada recuperada nesta aba.':'Rascunho recuperado nesta aba.';}setInterval(update,1000);
