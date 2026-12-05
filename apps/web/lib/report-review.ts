export class ReportValidationError extends Error {}
export const SYSTEMS=['Câmeras / CFTV','Alarme','Portão','Porta','Cancela','Facial / controle de acesso','LPR','Interfonia','Cerca elétrica','Rede / infraestrutura','Energia','Outros / a classificar'];
const text=(v:any,max=1000)=>typeof v==='string'?v.trim().slice(0,max):'';
const choice=(v:any,options:string[],fallback:string)=>options.includes(v)?v:fallback;
const date=(v:any)=>{const s=text(v,50);if(!s)return '';if(!Number.isFinite(Date.parse(s.slice(0,10)+'T12:00:00Z'))||new Date(s.slice(0,10)+'T12:00:00Z').toISOString().slice(0,10)!==s.slice(0,10)||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(s)||!Number.isFinite(Date.parse(s)))throw new ReportValidationError('Informe uma data e horário válidos.');return new Date(s).toISOString();};
const items=(v:any,max=20)=>{if(v==null)return [];if(!Array.isArray(v)||v.length>max)throw new ReportValidationError('Quantidade de itens acima do limite de '+max+'.');return v;};
export function reviewPayload(body:any){
 const r=body||{};
 const review={reviewedBy:text(r.reviewedBy,150),type:choice(r.type,['preventive','corrective','other','unknown'],'unknown'),priority:choice(r.priority,['normal','emergency','unknown'],'unknown'),
 demandAt:date(r.demandAt),firstServiceAt:date(r.firstServiceAt),startedAt:date(r.startedAt),endedAt:date(r.endedAt),timingVerified:r.timingVerified===true,
 occurrences:items(r.occurrences).map((o:any)=>({system:choice(o.system,SYSTEMS,'Outros / a classificar'),location:text(o.location,180),equipment:text(o.equipment,180),problem:text(o.problem,1500),diagnosis:text(o.diagnosis,1500),service:text(o.service,1500),tests:text(o.tests,1000),result:choice(o.result,['normalized','partial','pending','unknown'],'unknown')})),
 checklist:items(r.checklist).map((x:any)=>({item:text(x.item,150),condition:text(x.condition,300),action:text(x.action,600),result:text(x.result,300)})).filter((x:any)=>x.item&&(x.condition||x.action||x.result)),
 materials:items(r.materials).map((x:any)=>({description:text(x.description,250),quantity:text(x.quantity,30),unit:text(x.unit,30),equipment:text(x.equipment,180),note:text(x.note,300)})).filter((x:any)=>x.description),
 evidence:items(r.evidence).map((x:any)=>{const url=text(x.url,2000);if(url&&!/^https:\/\//i.test(url))throw new ReportValidationError('A referência fotográfica deve usar um link HTTPS.');return {label:text(x.label,180),stage:choice(x.stage,['before','after','other'],'other'),url};}).filter((x:any)=>x.url),
 action:{description:text(r.action?.description,1200),reason:text(r.action?.reason,700),owner:text(r.action?.owner,180),dueAt:date(r.action?.dueAt),status:choice(r.action?.status,['open','doing','done'],'open'),priority:choice(r.action?.priority,['high','normal'],'normal')}
 };
 if(!review.reviewedBy)throw new ReportValidationError('Informe quem conferiu a ficha.');
 for(const [start,end]of [[review.demandAt,review.firstServiceAt],[review.startedAt,review.endedAt]])if(start&&end&&Date.parse(end)<Date.parse(start))throw new ReportValidationError('O horário final não pode anteceder o inicial.');
 if(review.timingVerified)for(const d of [review.demandAt,review.firstServiceAt,review.startedAt,review.endedAt])if(d&&Date.parse(d)>Date.now())throw new ReportValidationError('Horários confirmados de atendimento não podem estar no futuro.');
 if(review.action.description&&(!review.action.owner||!review.action.dueAt))throw new ReportValidationError('Toda ação precisa de responsável e prazo.');
 return review;
}
export function periodPayload(body:any){
 const r=body||{};for(const k of ['startDate','endDate']){const s=text(r[k],10);if(s!==r[k]||!/^20\d{2}-\d{2}-\d{2}$/.test(s)||!Number.isFinite(Date.parse(s+'T12:00:00Z'))||new Date(s+'T12:00:00Z').toISOString().slice(0,10)!==s)throw new ReportValidationError('Período inválido.');}
 if(r.endDate<r.startDate)throw new ReportValidationError('O fim do período deve ser posterior ao início.');
 return {startDate:r.startDate,endDate:r.endDate,responsible:text(r.responsible,150),scope:text(r.scope,2000),summary:text(r.summary,3000),conclusion:text(r.conclusion,4000),reviewedBy:text(r.reviewedBy,150)};
}
