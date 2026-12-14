(function(root){
  'use strict';
  const offset=-3*60*60*1000;
  const pad=n=>String(n).padStart(2,'0');
  const localParts=value=>{const d=new Date(new Date(value).getTime()+offset);return {year:d.getUTCFullYear(),month:d.getUTCMonth()+1,day:d.getUTCDate(),weekday:d.getUTCDay(),hour:d.getUTCHours(),minute:d.getUTCMinutes()};};
  const localDate=(year,month,day,hour=0,minute=0)=>new Date(Date.UTC(year,month-1,day,hour,minute)-offset);
  function easter(year){const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31),day=(h+l-7*m+114)%31+1;return localDate(year,month,day);}
  function isHoliday(value){const p=localParts(value),key=pad(p.month)+'-'+pad(p.day);if(['01-01','04-21','05-01','09-07','10-12','11-02','11-15','11-20','12-25'].includes(key))return true;const goodFriday=new Date(easter(p.year).getTime()-2*86400000),g=localParts(goodFriday);return p.month===g.month&&p.day===g.day;}
  function businessDeadline(value,hours=4){let cursor=new Date(value),remaining=hours*60*60*1000;for(let n=0;n<400&&remaining>0;n++){const p=localParts(cursor),holiday=isHoliday(cursor),open=holiday||p.weekday===0?10:p.weekday===6?9:8,close=holiday||p.weekday===0?16:p.weekday===6?17:18;const start=localDate(p.year,p.month,p.day,open),end=localDate(p.year,p.month,p.day,close);if(cursor<start)cursor=start;if(cursor>=end){cursor=localDate(p.year,p.month,p.day+1);continue;}const available=end-cursor;if(remaining<=available)return new Date(cursor.getTime()+remaining).toISOString();remaining-=available;cursor=localDate(p.year,p.month,p.day+1);}throw new Error('Não foi possível calcular o prazo');}
  const emergency=(system,impact)=>system==='Controle de acesso'||impact==='all';
  const firstDeadline=(opened,urgent)=>urgent?businessDeadline(opened,4):new Date(new Date(opened).getTime()+48*60*60*1000).toISOString();
  function status(ticket,now=Date.now()){if(ticket.stage==='Concluído')return {color:'green',label:'Concluído'};if(!ticket.firstAt&&new Date(ticket.slaDue).getTime()<now)return {color:'red',label:'Atendimento atrasado'};if(ticket.firstAt&&ticket.nextDue&&new Date(ticket.nextDue).getTime()<now)return {color:'red',label:'Etapa atrasada'};if(ticket.pending&&!ticket.pending.resolved)return {color:'yellow',label:'Com pendência'};return {color:'yellow',label:ticket.stage==='Aguardando validação'?'Em validação':ticket.firstAt?'Em andamento':'Aguardando atendimento'};}
  const canClose=ticket=>!!ticket.firstAt&&ticket.stage!=='Concluído'&&!(ticket.pending&&!ticket.pending.resolved);
  const visibleTickets=(tickets,clientId,team=false)=>tickets.filter(t=>team||t.clientId===clientId);
  const normalize=value=>String(value??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const api={localParts,localDate,isHoliday,businessDeadline,emergency,firstDeadline,status,canClose,visibleTickets,normalize};
  root.ZarticCore=api;if(typeof module!=='undefined'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
