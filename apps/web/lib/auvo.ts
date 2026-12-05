const BASE='https://api.auvo.com.br/v2';
type Fetcher=typeof fetch;
export class AuvoError extends Error {
 status:number;upstreamStatus?:number;resource?:string;page?:number;
 constructor(message:string,status=502,diagnostic?:{upstreamStatus?:number,resource?:string,page?:number}){super(message);this.status=status;Object.assign(this,diagnostic);}
}
export function operationFilter(month:string,resource:'tickets'|'tasks'){
 if(!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month))throw new AuvoError('Selecione uma competência válida.',400);
 const [year,m]=month.split('-').map(Number),lastDay=new Date(Date.UTC(year,m,0)).getUTCDate();
 const start=month+'-01',end=month+'-'+String(lastDay).padStart(2,'0');
 return resource==='tickets'?{startDate:start+'T00:00:00',endDate:end+'T23:59:59',searchTasks:true,searchInteractions:false,searchModifications:false,searchCustomFields:false,searchStatusChanges:false}:{startDate:start,endDate:end,status:4};
}
async function loginSession(key:string,token:string,fetcher:Fetcher=fetch){
 if(!key||!token)throw new AuvoError('A API Auvo ainda não foi configurada no servidor.',503);
 const r=await fetcher(BASE+'/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({apiKey:key,apiToken:token}),signal:AbortSignal.timeout(15000)});
 const diagnostic={upstreamStatus:r.status,resource:'login'};
 if(r.status===404||r.status===400)throw new AuvoError('O Auvo não reconheceu as credenciais. Confira a API Key e o API Token em Menu > Integração.',400,diagnostic);
 if(r.status===403||r.status===429)throw new AuvoError('O Auvo limitou as consultas. Aguarde cerca de 60 segundos antes de tentar novamente.',429,diagnostic);
 if(!r.ok)throw new AuvoError('O Auvo não autorizou a conexão. Verifique a liberação e as credenciais da API.',502,diagnostic);
 const j=await r.json() as any;const access=j?.result?.accessToken;
 if(typeof access!=='string'||!access)throw new AuvoError('Resposta de autenticação Auvo incompatível. Nenhum dado foi importado.');
 const parsed=Date.parse(j?.result?.expiration||'');
 return {access,expiration:Number.isFinite(parsed)?parsed:Date.now()+30*60*1000};
}
export async function auvoLogin(key:string,token:string,fetcher:Fetcher=fetch){return (await loginSession(key,token,fetcher)).access;}
type TokenEntry={access:string,expiration:number,renewing?:Promise<{access:string,expiration:number}>};
const tokens=new Map<string,TokenEntry>();
export async function createAuvoClient(key:string,token:string,owner:string,fetcher:Fetcher=fetch,clock=()=>Date.now()){
 if(!key||!token)throw new AuvoError('Configure a API Key e o API Token para conectar o Auvo.',503);
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key+'\0'+token));
 const cacheId=owner+':'+Array.from(new Uint8Array(digest)).map(x=>x.toString(16).padStart(2,'0')).join('');
 async function authorize(force=false){
  let entry=tokens.get(cacheId);
  if(!force&&entry&&entry.expiration-clock()>120000)return entry.access;
  if(entry?.renewing)return (await entry.renewing).access;
  if(tokens.size>64)for(const [id,t]of tokens)if(t.expiration<clock())tokens.delete(id);
  const renewing=loginSession(key,token,fetcher);entry={access:entry?.access||'',expiration:0,renewing};tokens.set(cacheId,entry);
  try{const next=await renewing;tokens.set(cacheId,next);return next.access;}catch(e){tokens.delete(cacheId);throw e;}
 }
 return async(url:URL)=>{
  if(url.origin!==new URL(BASE).origin||!/^\/v2\/(customers|tickets|tasks|tasks\/\d+)$/.test(url.pathname))throw new AuvoError('Recurso Auvo não permitido.',400);
  const send=(access:string)=>fetcher(url,{method:'GET',headers:{Authorization:'Bearer '+access},signal:AbortSignal.timeout(15000)});
  let response=await send(await authorize());
  if(response.status===401)response=await send(await authorize(true));
  if(response.status===401)throw new AuvoError('O Auvo recusou a consulta mesmo após renovar o token (HTTP 401). Confira as credenciais.',401,{upstreamStatus:401,resource:url.pathname.split('/').at(-1),page:Number(url.searchParams.get('page'))||undefined});
  return response;
 };
}
export async function auvoPages(resource:'customers'|'tickets'|'tasks',access:string|((url:URL)=>Promise<Response>),fetcher:Fetcher=fetch,options:{month?:string,pageSize?:number,maxPages?:number}={}){
 const all:any[]=[];const seen=new Set<string>();
 const pageSize=options.pageSize||(resource==='tickets'?10:100),maxPages=options.maxPages||100;
 for(let page=1;page<=maxPages;page++){
  const url=new URL(BASE+'/'+resource);url.searchParams.set('page',String(page));url.searchParams.set('pageSize',String(pageSize));url.searchParams.set('order','asc');
  if(options.month&&resource!=='customers')url.searchParams.set('paramFilter',JSON.stringify(operationFilter(options.month,resource)));
  else if(resource==='tasks')url.searchParams.set('paramFilter',JSON.stringify({status:4}));
  else if(resource==='tickets')url.searchParams.set('paramFilter','{}');
  const r=typeof access==='function'?await access(url):await fetcher(url,{headers:{Authorization:'Bearer '+access},signal:AbortSignal.timeout(15000)});
  const diagnostic={resource,upstreamStatus:r.status,page};
  if(!r.ok){const label=resource==='tickets'?'chamados':resource==='tasks'?'visitas / tarefas':'clientes';
   throw new AuvoError(r.status===403||r.status===429?`O Auvo limitou ou recusou a consulta de ${label} (HTTP ${r.status}). Aguarde antes de repetir.`:`O Auvo recusou a consulta de ${label} (HTTP ${r.status}).`,502,diagnostic);
  }
  if(r.status===204)return all;
  let j:any;try{j=await r.json();}catch{throw new AuvoError('Resposta de '+resource+' sem JSON válido.',502,diagnostic);}
  const list=j?.result?.entityList;
  if(!Array.isArray(list))throw new AuvoError('Formato de resposta Auvo não reconhecido para '+resource+'.',502,diagnostic);
  const signature=JSON.stringify(list);if(list.length&&seen.has(signature))throw new AuvoError('A paginação Auvo repetiu uma página. Importação interrompida para evitar duplicidades.');seen.add(signature);
  all.push(...list);
  const meta=j.result.pageInformation||j.result.pagedSearchReturnData;
  const totalPages=Number(meta?.totalPages)||((meta?.totalItems!=null&&Number(meta?.pageSize)>0)?Math.ceil(Number(meta.totalItems)/Number(meta.pageSize)):null);
  if(totalPages!==null){if(page>=totalPages)return all;if(!list.length)throw new AuvoError('A consulta terminou antes do total informado pelo Auvo.');}
  else if(list.length<pageSize)return all;
 }
 throw new AuvoError('O volume excede o limite desta primeira carga. É necessário dividir a importação por período.');
}
const clean=(v:any,max=250)=>typeof v==='string'||typeof v==='number'?String(v).trim().slice(0,max):'';
export function normalizeCustomer(raw:any){
 const sourceId=clean(raw?.id,80),name=clean(raw?.name||raw?.description);
 if(!sourceId||!name)throw new AuvoError('Um cadastro retornou sem ID ou nome. O mapeamento precisa ser conferido antes da importação.');
 return {id:'auvo:'+sourceId,sourceId,source:'auvo',name,document:clean(raw.cpfCnpj,30),active:raw.active!==false,address:clean(raw.address),city:clean(raw.city),contact:clean(raw.manager),email:clean(Array.isArray(raw.email)?raw.email.join(', '):raw.email),phone:clean(Array.isArray(raw.phoneNumber)?raw.phoneNumber.join(', '):raw.phoneNumber),externalId:clean(raw.externalId),updatedAt:new Date().toISOString()};
}
export function normalizeOperation(kind:'ticket'|'task',raw:any){
 const id=clean(kind==='task'?raw.taskID:raw.id,80);
 if(!id)throw new AuvoError('Há registros sem identificador reconhecido. Confirme os campos do AuvoDesk antes da sincronização.');
 const customer=clean(raw.customerId,80);
 return {id:'auvo:'+id,sourceId:id,kind,customerId:customer?'auvo:'+customer:null,source:'auvo',
  title:clean(kind==='task'?raw.orientation:raw.title||raw.description,200)||`${kind==='task'?'Tarefa':'Ticket'} Auvo ${id}`,
  openedAt:clean(raw.creationDate,60)||null,scheduledAt:kind==='task'?clean(raw.taskDate,60)||null:null,
  owner:clean(raw.userToName||raw.responsableUserName)||'Não informado',
  finished:kind==='task'&&typeof raw.finished==='boolean'?raw.finished:null,
  sourceStatus:clean(raw.taskStatus??raw.status,100),
  firstAt:null,closedAt:null,slaDue:null,priority:null,system:kind==='task'?clean(raw.taskTypeDescription)||'A classificar':'A classificar',
  ...(kind==='task'&&(raw.report||raw.questionnaires||raw.questionnaireAnswers||raw.checkInDate||raw.checkOutDate)?{auvoDetail:technicalDetail(raw)}:{}),
  linkedTaskIds:kind==='ticket'&&Array.isArray(raw.tasks)?raw.tasks.map((t:any)=>clean(t.taskID??t.id,80)).filter(Boolean):[],
  ticketId:clean(raw.ticketId,80)||null,
  needsMapping:true,updatedAt:new Date().toISOString()};
}

export function technicalDetail(raw:any){
 const answers:{question:string,answer:string}[]=[];let visits=0;
 const value=(v:any):string=>typeof v==='string'||typeof v==='number'||typeof v==='boolean'?String(v).slice(0,4000):Array.isArray(v)?v.slice(0,20).map(value).filter(Boolean).join('; '):v&&typeof v==='object'?value(v.text??v.description??v.value??v.answer??v.name):'';
 const walk=(node:any,depth=0)=>{if(depth>8||++visits>1500||answers.length>=100)return;if(Array.isArray(node)){for(const x of node.slice(0,200))walk(x,depth+1);return;}if(!node||typeof node!=='object')return;
 const answer=node.answer??node.response??node.reply,question=value(node.question?.description??node.question?.name??node.question??node.questionDescription??node.questionName??node.description??node.title);
 if(question&&answer!=null){const text=value(answer);if(text&&!answers.some(x=>x.question===question&&x.answer===text))answers.push({question:question.slice(0,500),answer:text});}
 for(const [key,v]of Object.entries(node))if(!['answer','response','reply'].includes(key))walk(v,depth+1);
 };
 for(const key of ['questionnaires','questionnaire','questionnaireAnswers','answers','questionnaireResponses'])if(raw?.[key])walk(raw[key]);
 const times=[['Check-in da visita',raw?.checkInDate],['Check-out da visita',raw?.checkOutDate]].filter(([,v])=>typeof v==='string'&&Number.isFinite(Date.parse(String(v)))).map(([label,v])=>({label,value:String(v)}));
 return {collectedAt:new Date().toISOString(),report:typeof raw?.report==='string'?raw.report.slice(0,6000):'',answers,times};
}
