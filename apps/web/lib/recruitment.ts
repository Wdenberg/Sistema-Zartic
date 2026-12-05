import {questionnaires,analyzeQuestionnaire,questionnaireId} from './questionnaires';
import {AccessError} from './access';
const fail=(s:string,n=400):never=>{throw new AccessError(s,n)};
const clean=(v:any,n=2000)=>typeof v==='string'?v.trim().slice(0,n):'';
const safe=(v:any)=>JSON.parse(JSON.stringify(v));
export async function recruitmentRequest(req:Request,DB:D1Database,owner:string,actor:string,path:string){
 const read=async(kind:string,id:string)=>DB.prepare('SELECT * FROM recruitment_items WHERE owner_id=? AND kind=? AND id=?').bind(owner,kind,id).first<any>();
 const put=async(kind:string,id:string,value:any,revision?:number)=>{
  const now=new Date().toISOString();
  if(revision!==undefined){if(!Number.isInteger(revision)||revision<1)fail('Revisão inválida.');const r=await DB.prepare('UPDATE recruitment_items SET payload=?,revision=revision+1,updated_at=? WHERE owner_id=? AND kind=? AND id=? AND revision=?').bind(JSON.stringify(value),now,owner,kind,id,revision).run();if(!r.meta.changes)fail('O registro mudou em outra sessão. Atualize antes de salvar.',409);}
  else await DB.prepare('INSERT INTO recruitment_items(owner_id,kind,id,payload,revision,updated_at) VALUES(?,?,?,?,1,?) ON CONFLICT(owner_id,kind,id) DO NOTHING').bind(owner,kind,id,JSON.stringify(value),now).run();
 };
 if(req.method==='GET'&&path===''){
  const rows=await DB.prepare('SELECT * FROM recruitment_items WHERE owner_id=? ORDER BY updated_at DESC').bind(owner).all<any>();
  return {questionnaires,items:rows.results.map(r=>({kind:r.kind,id:r.id,...JSON.parse(r.payload),revision:r.revision})),integration:{status:'assisted',message:'Importação assistida pelo ChatGPT. Sincronização direta do Gmail ainda não ativada.'}};
 }
 if(req.method!=='POST')fail('Rota inexistente.',404);
 const raw=await req.text();if(raw.length>4_000_000)fail('Lote acima do limite de 4 MB.',413);
 let b:any;try{b=JSON.parse(raw)}catch{fail('JSON inválido.')}
 if(path==='questionnaire-import'){
  if(!Array.isArray(b.responses)||!b.responses.length||b.responses.length>20)fail('Selecione de 1 a 20 arquivos por lote.');
  const analyses=b.responses.map(analyzeQuestionnaire); // Validate every file before any write.
  const ids=await Promise.all(analyses.map(questionnaireId));
  const statements=analyses.map((a:any,i:number)=>DB.prepare('INSERT INTO recruitment_items(owner_id,kind,id,payload,revision,updated_at) VALUES(?,?,?,?,1,?) ON CONFLICT(owner_id,kind,id) DO NOTHING').bind(owner,'assessment',ids[i],JSON.stringify({...a,importedAt:new Date().toISOString(),actor}),new Date().toISOString()));
  const results=await DB.batch(statements);const added=results.filter(r=>r.meta.changes).length;
  return {added,existing:results.length-added,ids};
 }
 if(path==='assessment-review'){
  if(!Number.isInteger(b.revision)||b.revision<1)fail('Revisão obrigatória.');
  const row=await read('assessment',clean(b.id,100));if(!row)fail('Resultado não encontrado.',404);
  const reviewStatus=clean(b.reviewStatus,40);if(!['A revisar','Revisado'].includes(reviewStatus))fail('Revisão inválida.');
  const notes=clean(b.notes,5000);if(reviewStatus==='Revisado'&&!notes)fail('Registre as evidências e a avaliação das respostas abertas.');
  await put('assessment',row.id,{...JSON.parse(row.payload),notes,reviewStatus,reviewedBy:actor,reviewedAt:new Date().toISOString()},b.revision);return {saved:true};
 }
 if(path==='import'){
  if(!Array.isArray(b.candidates)||b.candidates.length>250)fail('Importe até 250 candidatos por lote.');
  const selection=clean(b.selection?.id,100);if(!selection)fail('Seleção obrigatória.');
  if(!clean(b.selection.title)||!Number.isFinite(Date.parse(b.selection.since)))fail('Nome e data inicial obrigatórios.');
  // Validate the complete batch before writes; candidates are immutable on reimport.
  for(const c of b.candidates){if(!c||!/^[-a-zA-Z0-9_:.@]+$/.test(c.id)||!clean(c.name)||!Array.isArray(c.sources)||!c.sources.length||typeof c.summary!=='string'||c.summary.length>10000)fail('Candidato inválido.');if(c.sources.some((x:any)=>!/^https:\/\/mail\.google\.com\//.test(x.url)))fail('Origem de e-mail inválida.');if(![null,0,1].includes(c.stability)||![0,1,2,3].includes(c.operations)||![null,0,1,2].includes(c.education))fail('Critérios inválidos.');}
  await put('selection',selection,{...safe(b.selection),id:selection,createdAt:new Date().toISOString()});
  let added=0,existing=0;const pending:D1PreparedStatement[]=[];
  for(const c of b.candidates){const id=selection+':'+c.id;const v={name:clean(c.name),email:clean(c.email,254),location:clean(c.location),selection,summary:clean(c.summary,10000),stability:c.stability,operations:c.operations,education:c.education,sources:c.sources.slice(0,40),text:clean(c.text,60000),preference:clean(c.preference,30),reviewStatus:'A revisar',notes:'',distance:{Olinda:null,Paiva:null},distanceEvidence:{Olinda:'',Paiva:''},history:[{at:new Date().toISOString(),actor,action:'Análise importada'}]};pending.push(DB.prepare('INSERT INTO recruitment_items(owner_id,kind,id,payload,revision,updated_at) VALUES(?,?,?,?,1,?) ON CONFLICT(owner_id,kind,id) DO NOTHING').bind(owner,'candidate',id,JSON.stringify(v),new Date().toISOString()));}
  for(let i=0;i<pending.length;i+=40){const results=await DB.batch(pending.slice(i,i+40));for(const r of results){if(r.meta.changes)added++;else existing++;}}
  await put('run',crypto.randomUUID(),{selection,added,existing,actor,at:new Date().toISOString(),source:b.source||'Importação assistida'});
  return {saved:true,added,existing};
 }
 if(path==='candidate'){
  if(!Number.isInteger(b.revision)||b.revision<1)fail('Revisão obrigatória.');const row=await read('candidate',clean(b.id,200));if(!row)fail('Candidato não encontrado.',404);const old=JSON.parse(row.payload);
  const status=clean(b.reviewStatus,40);if(!['A revisar','Solicitar informações','Entrevistar','Em entrevista','Banco de talentos','Não avançar','Contratado'].includes(status))fail('Situação inválida.');
  const notes=clean(b.notes,5000);if(['Não avançar','Contratado'].includes(status)&&!notes)fail('Registre a justificativa da decisão humana.');
  const distance:any={},evidence:any={};for(const base of ['Olinda','Paiva']){const value=b.distance?.[base];distance[base]=value===null||value===''||value===undefined?null:Number(value);if(distance[base]!==null&&(!Number.isFinite(distance[base])||distance[base]<0||distance[base]>20000))fail('Distância inválida.');evidence[base]=clean(b.distanceEvidence?.[base],1000);if(distance[base]!==null&&!evidence[base])fail('Informe a fonte/rota e a data da distância.');}
  await put('candidate',b.id,{...old,reviewStatus:status,notes,distance,distanceEvidence:evidence,history:[...(old.history||[]),{at:new Date().toISOString(),actor,action:'Revisão humana',status,notes,distance}].slice(-100)},b.revision);return {saved:true};
 }
 if(path==='settings'){
  const old=await read('settings','bases');await put('settings','bases',{Olinda:clean(b.Olinda,500),Paiva:clean(b.Paiva,500),radius:10},old?b.revision:undefined);return {saved:true};
 }
 fail('Rota inexistente.',404);
}
