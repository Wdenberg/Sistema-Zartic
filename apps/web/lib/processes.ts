import catalog from './process-catalog.json';
import {allowed,requirePermission,AccessError,type Access} from './access';
export {catalog};
export const STATES=['Não iniciada','Em andamento','Bloqueada','Em validação','Concluída'];
const clean=(v:unknown,max=500)=>typeof v==='string'?v.trim().slice(0,max):'';
function fail(message:string,status=400):never{throw new AccessError(message,status);}
const people=(sector:string)=>sector==='DP e RH';
function check(a:Access,sector:string,edit=false){requirePermission(a,'processes',edit);if(people(sector))requirePermission(a,'peopleProcesses',edit);}
const decode=(row:any)=>({...JSON.parse(row.payload),revision:row.revision});
async function readRun(DB:D1Database,a:Access,id:string,edit=false){
 const row=await DB.prepare('SELECT * FROM process_runs WHERE owner_id=? AND id=?').bind(a.ownerId,id).first();
 if(!row)fail('Processo não encontrado.',404);check(a,String(row.sector),edit);return decode(row);
}
async function assignee(DB:D1Database,a:Access,id:unknown){
 if(!id)return null;if(id==='owner')return 'owner';
 if(typeof id!=='string')fail('Responsável inválido.');
 const found=await DB.prepare('SELECT id FROM system_members WHERE owner_id=? AND id=? AND status=?').bind(a.ownerId,id,'active').first();
 if(!found)fail('Selecione um usuário ativo ou deixe em aberto.');return id;
}
async function processMembers(DB:D1Database,a:Access){
 const rows=await DB.prepare('SELECT id,name,status FROM system_members WHERE owner_id=? ORDER BY name').bind(a.ownerId).all();
 const directory=[{id:'owner',name:'Bruno · Proprietário',status:'active'},...rows.results];
 return {members:directory.filter(m=>m.status==='active'),directory};
}
export function validateStep(step:any,body:any,files:number,now:string){
 const status=clean(body.status,40);if(!STATES.includes(status))fail('Status inválido.');
 const notes=clean(body.notes,3000),reason=clean(body.reason,1000),due=clean(body.due,40)||null;
 if(due&&!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(due))fail('Prazo inválido.');
 if(due&&!Number.isFinite(Date.parse(due)))fail('Prazo inválido.');
 if(status==='Concluída'&&!files)fail('Anexe ao menos um PDF ou imagem antes de concluir esta etapa.');
 if(status==='Bloqueada'&&!reason)fail('Informe o motivo do bloqueio.');
 if(step.due&&step.due!==due&&!reason)fail('Justifique a alteração do prazo.');
 if(step.status==='Concluída'&&status!=='Concluída'&&!reason)fail('Justifique a reabertura.');
 const hours=Number(body.hours??0);if(!Number.isFinite(hours)||hours<0||hours>100000)fail('Horas realizadas inválidas.');
 const next={...step,status,notes,due,originalDue:step.originalDue||due,reason,hours};
 if(!step.startedAt&&status!=='Não iniciada')next.startedAt=now;
 if(step.status==='Bloqueada'&&status!=='Bloqueada'){next.blockedMs=(step.blockedMs||0)+Math.max(0,Date.parse(now)-Date.parse(step.blockedAt));next.blockedAt=null;}
 if(step.status!=='Bloqueada'&&status==='Bloqueada')next.blockedAt=now;
 if(status==='Concluída'){next.completedAt=step.completedAt||now;}else next.completedAt=null;
 return next;
}
export async function processRequest(request:Request,DB:D1Database,bucket:R2Bucket|undefined,a:Access,segments:string[]){
 requirePermission(a,'processes');const path=segments.join('/'),now=new Date().toISOString();
 if(request.method==='GET'&&path==='members')return processMembers(DB,a);
 if(request.method==='GET'&&path===''){
  const canDP=allowed(a,'peopleProcesses');
  const [records,members]=await Promise.all([
   DB.prepare(canDP?'SELECT * FROM process_runs WHERE owner_id=? ORDER BY updated_at DESC':'SELECT * FROM process_runs WHERE owner_id=? AND sector<>\'DP e RH\' ORDER BY updated_at DESC').bind(a.ownerId).all(),
   processMembers(DB,a)
  ]);
  return {templates:catalog.templates,indicators:catalog.indicators,runs:records.results.map(decode),...members,canDP,canEdit:allowed(a,'processes',true),canEditDP:allowed(a,'peopleProcesses',true)};
 }
 if(request.method==='POST'&&path==='create'){
  requirePermission(a,'processes',true);const body=await request.json() as any;
  const template=catalog.templates.find(t=>t.id===body.templateId);if(!template)fail('Modelo não encontrado.');check(a,template.sector,true);
  const title=clean(body.title,180);if(!title)fail('Dê um nome ao processo.');
  const run={id:crypto.randomUUID(),templateId:template.id,sector:template.sector,templateName:template.name,title,reference:clean(body.reference,200),createdAt:now,updatedAt:now,
   steps:template.steps.map(s=>({...s,assignee:null,due:null,originalDue:null,status:'Não iniciada',notes:'',hours:0,startedAt:null,completedAt:null,blockedAt:null,blockedMs:0})),
   history:[{at:now,actor:a.name,action:'Processo criado com responsáveis em aberto.'}]};
  await DB.prepare('INSERT INTO process_runs(owner_id,id,sector,payload,revision,created_at,updated_at) VALUES(?,?,?,?,1,?,?)').bind(a.ownerId,run.id,run.sector,JSON.stringify(run),now,now).run();return {id:run.id};
 }
 if(request.method==='GET'&&segments[0]==='run'){
  const run=await readRun(DB,a,segments[1]);
  const files=await DB.prepare('SELECT id,step_id AS stepId,name,mime,size,actor,created_at AS createdAt FROM process_files WHERE owner_id=? AND run_id=? ORDER BY created_at').bind(a.ownerId,run.id).all();return {run,files:files.results};
 }
 if(request.method==='POST'&&path==='step'){
  const body=await request.json() as any,run=await readRun(DB,a,clean(body.runId,100),true),step=run.steps.find((s:any)=>s.id===body.stepId);
  if(!step)fail('Etapa não encontrada.',404);if(body.revision!==run.revision)fail('Este processo mudou em outra sessão. Atualize antes de salvar.',409);
  const count=await DB.prepare('SELECT COUNT(*) AS n FROM process_files WHERE owner_id=? AND run_id=? AND step_id=?').bind(a.ownerId,run.id,step.id).first();
  const next=validateStep(step,body,Number(count?.n||0),now);next.assignee=await assignee(DB,a,body.assignee);
  const directory=await processMembers(DB,a);next.assigneeName=directory.members.find(m=>m.id===next.assignee)?.name||null;
  run.steps=run.steps.map((s:any)=>s.id===step.id?next:s);run.updatedAt=now;
  run.history.push({at:now,actor:a.name,action:step.title,before:{status:step.status,due:step.due,assignee:step.assignee,assigneeName:step.assigneeName,hours:step.hours},after:{status:next.status,due:next.due,assignee:next.assignee,assigneeName:next.assigneeName,hours:next.hours},reason:next.reason});
  const result=await DB.prepare('UPDATE process_runs SET payload=?,revision=revision+1,updated_at=? WHERE owner_id=? AND id=? AND revision=?').bind(JSON.stringify(run),now,a.ownerId,run.id,body.revision).run();
  if(result.meta.changes!==1)fail('Outra sessão atualizou este processo. Recarregue para continuar.',409);return {saved:true};
 }
 if(request.method==='POST'&&path==='upload'){
  if(!bucket)fail('Armazenamento de documentos indisponível.',503);
  const form=await request.formData(),run=await readRun(DB,a,clean(form.get('runId'),100),true),stepId=clean(form.get('stepId'),100);
  if(!run.steps.some((s:any)=>s.id===stepId))fail('Etapa não encontrada.',404);
  const file=form.get('file');if(!(file instanceof File)||file.size<1||file.size>10*1024*1024)fail('Envie um arquivo de até 10 MB.');
  const bytes=new Uint8Array(await file.arrayBuffer());let mime='';
  if(bytes[0]===37&&bytes[1]===80&&bytes[2]===68&&bytes[3]===70&&bytes[4]===45)mime='application/pdf';
  else if(bytes[0]===137&&bytes[1]===80&&bytes[2]===78&&bytes[3]===71&&bytes[4]===13&&bytes[5]===10&&bytes[6]===26&&bytes[7]===10)mime='image/png';
  else if(bytes[0]===255&&bytes[1]===216&&bytes[2]===255)mime='image/jpeg';
  else if(new TextDecoder().decode(bytes.slice(0,4))==='RIFF'&&new TextDecoder().decode(bytes.slice(8,12))==='WEBP')mime='image/webp';
  if(!mime)fail('Formato não aceito. Use PDF, JPG, PNG ou WebP.');
  const n=await DB.prepare('SELECT COUNT(*) AS n FROM process_files WHERE owner_id=? AND run_id=? AND step_id=?').bind(a.ownerId,run.id,stepId).first();if(Number(n?.n)>=30)fail('Limite de 30 anexos por etapa.');
  const id=crypto.randomUUID(),key=`processes/${a.ownerId}/${run.id}/${id}`,name=clean(file.name,180)||'Documento';
  await bucket.put(key,bytes,{httpMetadata:{contentType:mime}});
  try{await DB.prepare('INSERT INTO process_files(owner_id,id,run_id,step_id,object_key,name,mime,size,actor,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(a.ownerId,id,run.id,stepId,key,name,mime,file.size,a.name,now).run();}catch(error){await bucket.delete(key);throw error;}
  return {saved:true,id};
 }
 if(request.method==='GET'&&segments[0]==='file'){
  const f:any=await DB.prepare('SELECT * FROM process_files WHERE owner_id=? AND id=?').bind(a.ownerId,segments[1]).first();if(!f)fail('Documento não encontrado.',404);
  await readRun(DB,a,f.run_id);if(!bucket)fail('Documentos indisponíveis.',503);const object=await bucket.get(f.object_key);if(!object)fail('Documento não disponível.',404);
  return new Response(object.body,{headers:{'Content-Type':f.mime,'Content-Disposition':`attachment; filename*=UTF-8''${encodeURIComponent(f.name)}`,'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 }
 fail('Operação não encontrada.',404);
}
