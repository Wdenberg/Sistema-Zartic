(function(root){
 'use strict';
 const ms=v=>{if(!v)return null;const s=String(v);const normalized=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/.test(s)?s+'-03:00':s;const n=new Date(normalized).getTime();return Number.isFinite(n)?n:null;};
 function bounds(month){if(!/^\d{4}-(0[1-9]|1[0-2])$/.test(month))throw new Error('Selecione um mês válido.');const [y,m]=month.split('-').map(Number);return {start:Date.UTC(y,m-1,1,3),end:Date.UTC(y,m,1,3)};}
 function periodBounds(value){
  const valid=s=>/^20\d{2}-(0[1-9]|1[0-2])-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T03:00:00Z'))&&new Date(s+'T03:00:00Z').toISOString().slice(0,10)===s;
  let startDate,endDate;if(typeof value==='string'){const b=bounds(value);startDate=new Date(b.start).toISOString().slice(0,10);endDate=new Date(b.end-86400000).toISOString().slice(0,10);}else{startDate=value?.startDate;endDate=value?.endDate;}
  if(!valid(startDate)||!valid(endDate)||startDate>endDate)throw new Error('Selecione um período válido.');
  const start=Date.parse(startDate+'T03:00:00Z'),end=Date.parse(endDate+'T03:00:00Z')+86400000,months=[];
  let d=new Date(start);d.setUTCDate(1);while(d.getTime()<end){months.push(d.toISOString().slice(0,7));d.setUTCMonth(d.getUTCMonth()+1);}
  return {start,end,startDate,endDate,months};
 }
 function summary(records,customerId,month,now=Date.now()){
  const {start,end,months}=periodBounds(month),cutoff=Math.min(end,now),all=records.filter(r=>r.customerId===customerId&&r.kind==='ticket');
  const inRange=t=>t!==null&&t>=start&&t<end&&t<=now;
  const opened=all.filter(t=>inRange(ms(t.openedAt))),closed=all.filter(t=>inRange(ms(t.closedAt)));
  const active=t=>ms(t.openedAt)!==null&&ms(t.openedAt)<cutoff&&(ms(t.closedAt)===null||ms(t.closedAt)>=cutoff);
  const carry=all.filter(t=>ms(t.openedAt)!==null&&ms(t.openedAt)<start&&(ms(t.closedAt)===null||ms(t.closedAt)>=start));
  const pending=all.filter(t=>active(t)&&!t.needsMapping),unknown=all.filter(t=>ms(t.openedAt)===null||t.needsMapping);
  const relevant=all.filter(t=>ms(t.openedAt)!==null&&ms(t.openedAt)<cutoff&&(ms(t.openedAt)>=start||ms(t.closedAt)===null||ms(t.closedAt)>=start));
  let onTime=0,late=0,awaiting=0,missing=0;const times=[];
  for(const t of opened){const first=ms(t.firstAt),due=ms(t.slaDue),created=ms(t.openedAt);if(!t.slaVerified||due===null||first!==null&&first<created){missing++;continue;}if(first!==null&&first<=cutoff){first<=due?onTime++:late++;times.push((first-created)/3600000);}else if(due<cutoff)late++;else awaiting++;}
  const visits=records.filter(t=>t.kind==='task'&&t.customerId===customerId&&inRange(ms(t.scheduledAt)));
  const plannedVisits=records.filter(t=>t.kind==='task'&&t.customerId===customerId&&ms(t.scheduledAt)!==null&&ms(t.scheduledAt)>now&&ms(t.scheduledAt)>=start&&ms(t.scheduledAt)<end);
  const undatedVisits=records.filter(t=>t.kind==='task'&&t.customerId===customerId&&ms(t.scheduledAt)===null&&months.includes(t.sourcePeriod));
  const monthlyVisits=[...visits,...plannedVisits,...undatedVisits].sort((a,b)=>(ms(a.scheduledAt)??Infinity)-(ms(b.scheduledAt)??Infinity)||String(a.id).localeCompare(String(b.id)));
  const categories={};for(const t of opened){const key=t.system||'A classificar';categories[key]=(categories[key]||0)+1;}
  return {month,start,end,cutoff,future:start>now,partial:now<end,opened,closed,carry,pending,relevant,unknown,visits,plannedVisits,undatedVisits,monthlyVisits,categories,onTime,late,awaiting,missing,slaDenominator:onTime+late,slaPercent:onTime+late?Math.round(100*onTime/(onTime+late)):null,averageFirstHours:times.length?times.reduce((a,b)=>a+b,0)/times.length:null};
 }
 function parseCsv(input){
  const text=String(input).replace(/^\uFEFF/,''),first=text.split(/\r?\n/)[0],delimiter=first.includes(';')?';':',';
  const rows=[];let row=[],cell='',quoted=false;
  for(let i=0;i<text.length;i++){const c=text[i];if(c==='"'){if(quoted&&text[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(c===delimiter&&!quoted){row.push(cell);cell='';}else if((c==='\n'||c==='\r')&&!quoted){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);if(row.some(v=>v.trim()))rows.push(row);row=[];cell='';}else cell+=c;}
  if(quoted)throw new Error('Há aspas sem fechamento no CSV.');row.push(cell);if(row.some(v=>v.trim()))rows.push(row);
  if(rows.length<2)throw new Error('O CSV precisa de cabeçalho e pelo menos um cliente.');
  const normalize=s=>s.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]/g,'');
  const headers=rows.shift().map(normalize),aliases={sourceId:['auvoid','idauvo','id','codigo'],name:['nome','cliente','razaosocial','name'],document:['cnpj','cpfcnpj','documento'],address:['endereco','address'],city:['cidade','city'],contact:['contato','responsavel','contact'],email:['email'],phone:['telefone','phone'],active:['ativo','active']};
  const indexes=Object.fromEntries(Object.entries(aliases).map(([key,values])=>[key,headers.findIndex(h=>values.includes(h))]));
  if(indexes.sourceId<0||indexes.name<0)throw new Error('Inclua as colunas id (ou auvo_id) e nome.');
  const source=headers.includes('auvoid')||headers.includes('idauvo')?'auvo':'csv';
  const customers=rows.map((r,i)=>{const c={source};for(const [k,idx]of Object.entries(indexes))c[k]=idx<0?'':(r[idx]||'').trim();if(!c.sourceId||!c.name)throw new Error(`Linha ${i+2}: ID e nome são obrigatórios.`);c.active=!['nao','false','0','inativo'].includes(normalize(c.active));return c;});
  if(customers.length>1000)throw new Error('Importe até 1000 clientes por arquivo.');
  if(new Set(customers.map(c=>c.sourceId)).size!==customers.length)throw new Error('O arquivo contém IDs repetidos. Corrija antes de importar.');
  return customers;
 }
 function csvCell(v){let s=String(v??'');if(/^[\s]*[=+@\-]/.test(s)||/^[\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
 const csv=rows=>'\uFEFF'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n');
 function coverage(sync,month){
  const months=periodBounds(month).months;
  const result={};for(const resource of ['tickets','tasks']){
   const rows=months.map(m=>(sync||[]).find(r=>r.resource===resource&&r.period===m)),available=rows.every(r=>r?.status==='succeeded'),failed=rows.find(r=>r?.status==='failed');
   result[resource]={available,status:available?'succeeded':failed?'failed':'not_synced',count:available?rows.reduce((n,r)=>n+(r.count||0),0):null,error:failed?.errorMessage||null,upstreamStatus:failed?.upstreamStatus||null,missingMonths:months.filter((m,i)=>rows[i]?.status!=='succeeded'),updatedAt:rows.map(r=>r?.updatedAt).filter(Boolean).sort().at(-1)||null};
  }return result;
 }
 const api={ms,bounds,periodBounds,summary,parseCsv,csv,csvCell,coverage};root.ZarticReporting=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
