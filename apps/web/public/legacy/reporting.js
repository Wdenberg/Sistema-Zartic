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
 function csvCell(v){let s=String(v??'');if(/^[\s]*[=+@\-]/.test(s)||/^[\t\r]/.test(s))s="'"+s;return '"'+s.replace(/"/g,'""')+'"';}
 const csv=rows=>'\uFEFF'+rows.map(row=>row.map(csvCell).join(';')).join('\r\n');
 function coverage(sync,month){
  const months=periodBounds(month).months;
  const result={};for(const resource of ['tickets','tasks']){
   const rows=months.map(m=>(sync||[]).find(r=>r.resource===resource&&r.period===m)),available=rows.every(r=>r?.status==='succeeded'),failed=rows.find(r=>r?.status==='failed');
   result[resource]={available,status:available?'succeeded':failed?'failed':'not_synced',count:available?rows.reduce((n,r)=>n+(r.count||0),0):null,error:failed?.errorMessage||null,upstreamStatus:failed?.upstreamStatus||null,missingMonths:months.filter((m,i)=>rows[i]?.status!=='succeeded'),updatedAt:rows.map(r=>r?.updatedAt).filter(Boolean).sort().at(-1)||null};
  }return result;
 }
 const api={ms,bounds,periodBounds,summary,csv,csvCell,coverage};root.ZarticReporting=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
