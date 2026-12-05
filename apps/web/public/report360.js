(function(root){
'use strict';
const R=root.ZarticReporting,C=root.ZarticCore;
const systems=['Câmeras / CFTV','Alarme','Portão','Porta','Cancela','Facial / controle de acesso','LPR','Interfonia','Cerca elétrica','Rede / infraestrutura','Energia','Outros / a classificar'];
const norm=v=>String(v||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const rules=[[/\b(camera|cameras|cftv|dvr|nvr|gravacao|imagens)\b/,0],[/\b(alarme|alarmes|ira[- ]?260|infravermelho)\b/,1],[/\b(portao|portoes)\b/,2],[/\b(porta|portas)\b/,3],[/\b(cancela|cancelas)\b/,4],[/\b(facial|faciais|biometria|biometrico|tag|rfid|controle de acesso|leitor de acesso|botoeira)\b/,5],[/\b(lpr|leitura de placas|reconhecimento de placas)\b/,6],[/\b(interfone|interfonia|interfonico)\b/,7],[/\bcerca eletrica\b/,8],[/\b(rede|switch|fibra|olt|gpon|roteador|cabeamento|rack)\b/,9],[/\b(nobreak|no-break|alimentacao eletrica|energia|fonte)\b/,10]];
function classify(t){const verified=(t.review?.occurrences||[]).filter(o=>systems.includes(o.system));if(verified.length)return {systems:[...new Set(verified.map(o=>o.system))],method:t.review?.automatic?'suggested':'reviewed'};if(t.inheritedSystems)return {systems:t.inheritedSystems,method:'suggested'};const text=norm(sourceText(t)),found=rules.filter(([r])=>r.test(text)).map(([,i])=>systems[i]);return {systems:found.length?found:[systems.at(-1)],method:'suggested'};}
function taskType(t){if(t.review?.type&&t.review.type!=='unknown')return t.review.type;const name=norm(t.taskType||t.system);return /preventiv/.test(name)?'preventive':/corretiv/.test(name)?'corrective':name&&name!=='a classificar'?'other':'unknown';}
function suggestedLocation(t){const text=norm(t.title);const places=[['entrada de visitantes','Entrada de visitantes'],['saida de visitantes','Saída de visitantes'],['entrada de veiculos','Entrada de veículos'],['saida de pedestres','Saída de pedestres'],['academia','Academia'],['garagem','Garagem'],['portaria','Portaria']].filter(([key])=>text.includes(key));return places.length===1?places[0][1]:'Local a confirmar';}
function matchesCustomer(name,query){const tokens=v=>norm(v).replace(/[^a-z0-9 ]/g,' ').split(/\s+/).filter(Boolean).map(x=>/^(cond|condominio|condominios)$/.test(x)?'condominio':/^(edf|ed|edificio)$/.test(x)?'edificio':x);const hay=tokens(name);return tokens(query).filter(x=>!['condominio','edificio'].includes(x)).every(q=>hay.some(w=>w.includes(q)));}
function sourceText(t){return [t.title,t.auvoDetail?.report,...(t.auvoDetail?.answers||[]).filter(x=>! /^(nao|nenhum|nenhuma|n\/a|nao se aplica)$/i.test(norm(x.answer).trim())).map(x=>x.answer)].filter(Boolean).join('\n');}
function enrich(records,customerId){
 const all=records.map(x=>({...x,review:x.review?JSON.parse(JSON.stringify(x.review)):null}));
 const tasks=all.filter(x=>x.kind==='task'&&x.customerId===customerId).sort((a,b)=>(R.ms(a.scheduledAt)??Infinity)-(R.ms(b.scheduledAt)??Infinity));
 for(const t of tasks){
  const d=t.auvoDetail,manual=t.review?.reviewedBy;
  t.sourceText=sourceText(t);t.analysisOrigin=manual?'Ficha conferida':d?'Extração automática da ficha Auvo':'Ficha completa ainda não consultada';
  if(!manual&&d){
   const answers=d.answers||[],pick=re=>answers.filter(x=>re.test(norm(x.question))).map(x=>x.answer).join('\n');
   const diagnosis=pick(/diagnostico|causa|problema encontrado|defeito encontrado/),service=pick(/servico (executado|realizado)|o que foi (feito|realizado)|intervencao|solucao aplicada/),tests=pick(/testes? (realizado|efetuado|funcional)/),outcome=norm(pick(/^(resultado|resultado final|condicao final|resultado do atendimento)$/)).trim();
   const pending=pick(/pendencia|providencia|necessidade|proximo passo/);
   const usablePending=pending&&!/^(nao|nenhum|nenhuma|sem pendencias|nao ha pendencias)[.!\s]*$/.test(norm(pending));
   const mapped={'normalizado':'normalized','parcialmente normalizado':'partial','pendente':'pending'};
   const result=usablePending?'pending':mapped[outcome]||'unknown';
   const cls=classify({...t,review:null});
   t.review={...(t.review||{}),automatic:true,occurrences:cls.systems.map(system=>({system,problem:t.title,diagnosis,service,tests,result,location:pick(/local especifico|local da ocorrencia/),equipment:pick(/equipamento atendido|equipamento afetado/)}))};
   t.pendingEvidence=usablePending?pending:'';
   // Free text flags a possible dependency, never proves completion or its absence.
   const sentences=(d.report||'').split(/[\n.!?]+/).filter(x=>/\b(precisa|necessario|necessita|aguardando|pendente|devera)\b/.test(norm(x))&&!/\b(nao precisa|nao necessita|nao e necessario|sem pendencia)\b/.test(norm(x)));
   if(!t.pendingEvidence&&sentences.length){t.pendingEvidence=sentences.join('. ');t.pendingSuggested=true;}
   const start=d.times?.find(x=>x.label==='Check-in da visita')?.value,end=d.times?.find(x=>x.label==='Check-out da visita')?.value;
   t.review.startedAt=start||'';t.review.endedAt=end||'';t.review.firstServiceAt=start||'';t.review.sourceTiming=true;
  }
  const tickets=all.filter(x=>x.kind==='ticket'&&x.customerId===customerId&&(String(x.sourceId)===String(t.ticketId)||(x.linkedTaskIds||[]).map(String).includes(String(t.sourceId))));
  if(tickets.length===1){t.linkedTicket=tickets[0];t.review=t.review||{};if(!manual)t.review.demandAt=tickets[0].openedAt||'';}
  t.caseKey=t.linkedTicket?'ticket:'+t.linkedTicket.id:t.id;t.linkMethod=t.linkedTicket?'Vínculo AuvoDesk':'OS independente';
  const previous=tasks.filter(x=>x!==t&&R.ms(x.scheduledAt)!==null&&R.ms(t.scheduledAt)!==null&&R.ms(x.scheduledAt)<R.ms(t.scheduledAt)&&R.ms(t.scheduledAt)-R.ms(x.scheduledAt)<=30*86400000);
  const explicit=previous.filter(x=>new RegExp('\\b'+String(x.sourceId).replace(/[^0-9]/g,'')+'\\b').test(sourceText(t))&&x.sourceId);
  const components=norm(sourceText(t)).match(/\b(sensor|fotocelula|motor|placa|central)\b/g)||[];
  const probable=previous.filter(x=>x.pendingEvidence&&components.some(c=>norm(x.pendingEvidence).includes(c))&&/substituir|substituicao|trocar|troca|retorno|continuidade/.test(norm(sourceText(t))));
  const parent=explicit.length===1?explicit[0]:probable.length===1?probable[0]:null;
  if(parent&&!t.linkedTicket){t.caseKey=parent.caseKey;t.parentId=parent.id;t.linkMethod=explicit.length===1?'Referência explícita na OS':'Retorno provável — confirmar vínculo';t.linkSuggested=explicit.length!==1;
   if(!manual&&classify(t).systems.every(s=>s===systems.at(-1))){const inherited=classify(parent).systems;if(t.review?.occurrences)t.review.occurrences.forEach(o=>o.system=inherited[0]);else t.inheritedSystems=inherited;}
  }
 }
 return all;
}
function caseAnalysis(tasks,cutoff){
 const groups=new Map();for(const t of tasks){if(!groups.has(t.caseKey))groups.set(t.caseKey,[]);groups.get(t.caseKey).push(t);}
 return [...groups].map(([id,visits])=>{
  visits.sort((a,b)=>(R.ms(a.review?.firstServiceAt)||R.ms(a.scheduledAt)||Infinity)-(R.ms(b.review?.firstServiceAt)||R.ms(b.scheduledAt)||Infinity));
  const first=visits[0],last=visits.at(-1),start=R.ms(first.review?.demandAt),end=R.ms(last.review?.endedAt),confirmed=visits.every(t=>!t.linkSuggested),resolved=confirmed&&last.review?.occurrences?.length&&last.review.occurrences.every(o=>o.result==='normalized')&&!last.pendingEvidence;
  const gaps=visits.slice(1).map((t,i)=>{const a=R.ms(visits[i].review?.firstServiceAt),b=R.ms(t.review?.firstServiceAt);return {from:visits[i],to:t,hours:a!==null&&b!==null&&b>=a?(b-a)/3600000:null};});
  return {id,visits,gaps,confirmed,resolved:!!resolved,totalHours:resolved&&start!==null&&end!==null&&end>=start&&end<=cutoff?(end-start)/3600000:null,openHours:!resolved&&start!==null&&cutoff>=start?(cutoff-start)/3600000:null};
 });
}

function analyze(records,customerId,period,sync,isDemo=false,now=Date.now()){
 records=enrich(records,customerId);
 const p=R.periodBounds(period),s=R.summary(records,customerId,period,now),tasks=s.monthlyVisits;
 const coverage=isDemo?{tickets:{available:true,missingMonths:[]},tasks:{available:true,missingMonths:[]}}:R.coverage(sync,period);
 const typeCounts={preventive:0,corrective:0,other:0,unknown:0},groups=new Map(),locations=new Map(),occurrences=[],actions=[],timings=[],durations=[],sla=[],issues=[],timedCases=new Set();
 let reviewed=0,normal=0,partial=0,pendingResult=0,unknownResult=0,missingOwner=0;
 for(const t of tasks){
  const review=t.review||{},classification=classify(t),kind=taskType(t),scheduled=R.ms(t.scheduledAt);typeCounts[kind]++;
  const future=scheduled!==null&&scheduled>s.cutoff,overdue=t.finished===false&&scheduled!==null&&scheduled<s.cutoff;
  if(review.reviewedBy)reviewed++;if(!t.owner||/n[aã]o informado/i.test(t.owner))missingOwner++;
  const osOccurrences=review.occurrences?.length?review.occurrences.map(o=>({...o,method:review.automatic?'extracted':'reviewed'})):classification.systems.map(system=>({system,location:suggestedLocation(t),equipment:'Equipamento não individualizado',problem:t.title,diagnosis:'',service:'',tests:'',result:'unknown',method:'suggested'}));
  const results=osOccurrences.map(o=>o.result);if(results.every(x=>x==='normalized'))normal++;else if(results.includes('pending'))pendingResult++;else if(results.includes('partial'))partial++;else unknownResult++;
  const action=review.action;if(action?.description){const due=R.ms(action.dueAt);actions.push({...action,record:t,overdue:action.status!=='done'&&due!==null&&due<now});}
  const start=R.ms(review.demandAt),first=R.ms(review.firstServiceAt),begin=R.ms(review.startedAt),end=R.ms(review.endedAt);
  if(!timedCases.has(t.caseKey)&&(review.timingVerified||review.sourceTiming)&&start!==null&&first!==null&&first>=start&&first<=s.cutoff){timedCases.add(t.caseKey);timings.push({record:t,hours:(first-start)/3600000});if(['normal','emergency'].includes(review.priority)){const deadline=R.ms(C.firstDeadline(review.demandAt,review.priority==='emergency'));sla.push({record:t,deadline,onTime:first<=deadline});}}
  if((review.timingVerified||review.sourceTiming)&&begin!==null&&end!==null&&end>=begin&&end<=s.cutoff)durations.push({record:t,hours:(end-begin)/3600000});
  for(const o of osOccurrences){const row={...o,record:t,type:kind,future,overdue};occurrences.push(row);const place=o.location||'Local a confirmar',equipment=o.equipment||'Equipamento não individualizado',key=place+' · '+equipment;
   if(!locations.has(key))locations.set(key,{label:key,ids:new Set(),count:0,confirmed:true});const l=locations.get(key);l.ids.add(t.id);l.count++;l.confirmed=l.confirmed&&o.method==='reviewed';
  }
  for(const system of classification.systems){if(!groups.has(system))groups.set(system,{system,ids:new Set(),count:0,finished:0,open:0,overdue:0,items:0,suggested:0,pending:0});const g=groups.get(system);g.ids.add(t.id);g.count++;if(t.finished===true)g.finished++;if(t.finished===false)g.open++;if(overdue)g.overdue++;g.items+=osOccurrences.filter(o=>o.system===system).length;if(classification.method==='suggested')g.suggested++;g.pending+=osOccurrences.filter(o=>o.system===system&&['pending','partial'].includes(o.result)).length;}
  if(overdue)issues.push({severity:'red',title:'OS aberta com programação passada',detail:'Confirmar a execução, registrar impedimento e definir retorno. Não é uma medição de SLA contratual.',record:t});
  if(review.action?.description&&review.action.status!=='done'&&R.ms(review.action.dueAt)!==null&&R.ms(review.action.dueAt)<now)issues.push({severity:'red',title:'Ação de continuidade vencida',detail:review.action.description,record:t});
  if(results.some(r=>['pending','partial'].includes(r)))issues.push({severity:'yellow',title:'Resultado técnico exige continuidade',detail:'Há item pendente ou parcialmente normalizado na ficha.',record:t});
 }
 for(const t of tasks){
  if(t.pendingEvidence&&!t.review?.action?.description){
   const terminal=tasks.filter(x=>x.caseKey===t.caseKey).at(-1),resolved=terminal&&!terminal.linkSuggested&&terminal.review?.occurrences?.length&&terminal.review.occurrences.every(o=>o.result==='normalized')&&!terminal.pendingEvidence;
   if(!resolved){
    const replacement=/troca|trocar|substitui|orcamento|aprovacao/.test(norm(t.pendingEvidence));
    const steps=replacement?[['Orçamento e aprovação do cliente','Comercial · responsável a definir','Muito urgente; confirmar aprovação antes de avançar'],['Envio para faturamento','Financeiro · responsável a definir','Somente após aprovação registrada do cliente'],['Agendamento do retorno para substituição / correção','Operacional · responsável a definir','Após aprovação e disponibilidade de material; vincular à OS de origem'],['Validação final do funcionamento','Supervisão · responsável a definir','Após execução e testes documentados']]:[['Resolver impedimento para continuidade','Operacional · responsável a definir','Confirmar material, ferramenta, equipe ou liberação necessária'],['Agendar retorno vinculado','Operacional · responsável a definir','Após resolver o impedimento'],['Validar funcionamento final','Supervisão · responsável a definir','Após execução e testes documentados']];
    for(const [description,owner,dependency]of steps)actions.push({record:t,description,owner,reason:'Plano sugerido. Evidência: '+t.pendingEvidence+' · '+dependency,status:'open',dueAt:'',priority:'high',suggested:true});
    issues.push({record:t,severity:'yellow',title:t.pendingSuggested?'Possível pendência no relato técnico':'Pendência no questionário técnico',detail:t.pendingEvidence});
   }
  }
 }
 const taskIds=new Set(tasks.map(t=>t.id));
 for(const t of records.filter(t=>t.customerId===customerId&&t.kind==='task'&&!taskIds.has(t.id)&&R.ms(t.scheduledAt)!==null&&R.ms(t.scheduledAt)<p.start)){
  const action=t.review?.action,due=R.ms(action?.dueAt);if(action?.description&&action.status!=='done'&&due!==null&&due<p.end){const item={...action,record:t,overdue:due<now,carry:true};actions.push(item);if(item.overdue)issues.push({severity:'red',title:'Pendência anterior com ação vencida',detail:action.description,record:t});}
 }
 const mean=xs=>xs.length?xs.reduce((a,x)=>a+x.hours,0)/xs.length:null;
 const systemRows=[...groups.values()].sort((a,b)=>b.count-a.count||a.system.localeCompare(b.system));
 const totals={count:tasks.length,finished:tasks.filter(t=>t.finished===true).length,open:tasks.filter(t=>t.finished===false).length,future:s.plannedVisits.length,overdue:tasks.filter(t=>t.finished===false&&R.ms(t.scheduledAt)!==null&&R.ms(t.scheduledAt)<s.cutoff).length,reviewed,normal,partial,pendingResult,unknownResult,missingOwner,unclassified:tasks.filter(t=>classify(t).systems.includes(systems.at(-1))).length};
 return {cases:caseAnalysis(records.filter(x=>x.kind==='task'&&x.customerId===customerId&&tasks.some(t=>t.caseKey===x.caseKey)&&R.ms(x.scheduledAt)<p.end),s.cutoff),p,s,tasks,coverage,typeCounts,systemRows,locations:[...locations.values()].sort((a,b)=>b.ids.size-a.ids.size),occurrences,actions,issues,totals,timings,durations,averageFirstHours:mean(timings),averageDurationHours:mean(durations),sla,slaPercent:sla.length?Math.round(100*sla.filter(x=>x.onTime).length/sla.length):null,quality:{missingTiming:tasks.length-timings.length,missingDuration:tasks.length-durations.length,missingResult:unknownResult,unreviewed:tasks.length-reviewed,undated:s.undatedVisits.length},now};
}
root.Zartic360={systems,norm,matchesCustomer,sourceText,enrich,caseAnalysis,classify,taskType,suggestedLocation,analyze};if(typeof module!=='undefined'&&module.exports)module.exports=root.Zartic360;
})(typeof window!=='undefined'?window:globalThis);
