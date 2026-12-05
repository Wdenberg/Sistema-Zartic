import { articles } from '../../../../lib/articles';
import { env } from 'cloudflare:workers';
import { createAuvoClient,auvoPages,normalizeCustomer,normalizeOperation,operationFilter,technicalDetail,AuvoError } from '../../../../lib/auvo';
import { sealCredentials,unsealCredentials } from '../../../../lib/secret-vault';
import { reviewPayload,periodPayload,ReportValidationError } from '../../../../lib/report-review';
import { resolveAccess,publicAccess,allowed,requirePermission,adminData,saveMember,AccessError } from '../../../../lib/access';
export const dynamic='force-dynamic';
type E={DB:D1Database,AUVO_API_KEY?:string,AUVO_API_TOKEN?:string,INTEGRATION_VAULT_KEY?:string};
const json=(value:any,status=200)=>Response.json(value,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
function safeText(value:any,max=250){return typeof value==='string'?value.trim().slice(0,max):'';}
async function auvoCredentials(e:E,user:string){
 const rows=await e.DB.prepare('SELECT sealed FROM connection_secrets WHERE owner_id = ? AND provider = ?').bind(user,'auvo').all();
 if(rows.results.length){if(!e.INTEGRATION_VAULT_KEY)throw new AuvoError('A configuração segura da conexão está indisponível.',503);return unsealCredentials(e.INTEGRATION_VAULT_KEY,user,String(rows.results[0].sealed));}
 return {apiKey:e.AUVO_API_KEY||'',apiToken:e.AUVO_API_TOKEN||''};
}
async function handler(request:Request){
 const subject=request.headers.get('oai-authenticated-user-id');if(!subject)return json({error:'Entre com sua conta ChatGPT para acessar a base real.'},401);
 const e=env as unknown as E;
 if(!e.DB)return json({error:'A base persistente ainda está sendo provisionada.'},503);
 if(request.method!=='GET'){
  const origin=request.headers.get('origin');if(!origin||origin!==new URL(request.url).origin)return json({error:'Origem da solicitação não permitida.'},403);
  if(!request.headers.get('content-type')?.includes('application/json'))return json({error:'Formato inválido.'},415);
  if(Number(request.headers.get('content-length')||0)>2_000_000)return json({error:'Arquivo acima do limite.'},413);
 }
 const path=new URL(request.url).pathname.replace('/api/internal/','');
 try{
  const access=await resolveAccess(e.DB,request),user=access.ownerId;
  if(request.method==='GET'&&path==='articles'){requirePermission(access,'articles');return json({articles});}
  if(request.method==='GET'&&path==='access')return json({access:publicAccess(access)});
  if(request.method==='GET'&&path==='admin/users')return json(await adminData(e.DB,access));
  if(request.method==='POST'&&path==='admin/users')return json(await saveMember(e.DB,access,await request.json()));
  if(request.method==='POST'){
   if(path==='customers')requirePermission(access,'customers',true);
   if(path==='reports/review'||path==='reports/notes')requirePermission(access,'reports',true);
   if(['auvo/configure','auvo/operations','auvo/customers-preview'].includes(path))requirePermission(access,'integrations',true);
   if(path==='auvo/customers-preview')requirePermission(access,'customers',true);
   if(path==='auvo/technical-detail'&&!allowed(access,'records',true)&&!allowed(access,'reports',true))throw new AccessError('Você não tem permissão para atualizar fichas de atendimento.');
  }
  if(request.method==='GET'&&path==='data'){
   if(!['home','customers','records','reports','integrations'].some(m=>allowed(access,m as any)))throw new AccessError('Você não tem permissão para consultar a base operacional.');
   const [customers,records,history,connection,sync,reviews,notes]=await Promise.all([
    e.DB.prepare('SELECT payload FROM customers WHERE owner_id = ? ORDER BY name').bind(user).all(),
    e.DB.prepare('SELECT payload FROM integration_records WHERE owner_id = ?').bind(user).all(),
    e.DB.prepare('SELECT kind,count,created_at AS createdAt FROM import_history WHERE owner_id = ? ORDER BY created_at DESC LIMIT 15').bind(user).all(),
    e.DB.prepare('SELECT updated_at AS testedAt FROM connection_secrets WHERE owner_id = ? AND provider = ?').bind(user,'auvo').all(),
    e.DB.prepare('SELECT resource,period,status,count,upstream_status AS upstreamStatus,error_message AS errorMessage,updated_at AS updatedAt FROM sync_state WHERE owner_id = ? ORDER BY updated_at DESC').bind(user).all(),
    e.DB.prepare('SELECT kind,record_id,customer_id,payload FROM record_reviews WHERE owner_id = ?').bind(user).all(),
    e.DB.prepare('SELECT customer_id,start_date,end_date,payload FROM report_notes WHERE owner_id = ?').bind(user).all()
   ]);
   const reviewMap=new Map(reviews.results.map((r:any)=>[r.customer_id+':'+r.kind+':'+r.record_id,JSON.parse(r.payload)]));
   const canReports=allowed(access,'reports'),canCustomers=allowed(access,'customers')||canReports,canRecords=allowed(access,'records')||canReports,canIntegrations=allowed(access,'integrations');
   const cs=customers.results.map((r:any)=>JSON.parse(r.payload)),rs=records.results.map((r:any)=>JSON.parse(r.payload));
   const ts=rs.filter((r:any)=>r.kind==='ticket'),unmapped=!sync.results.some((r:any)=>r.resource==='tickets'&&r.status==='succeeded')||ts.some((r:any)=>r.needsMapping);
   return json({access:publicAccess(access),overview:allowed(access,'home')?{customers:cs.length,open:unmapped?null:ts.filter((r:any)=>!r.closedAt).length,done:unmapped?null:ts.filter((r:any)=>r.closedAt&&Date.parse(r.closedAt)<=Date.now()).length}:null,reportNotes:canReports?notes.results.map((r:any)=>({customerId:r.customer_id,...JSON.parse(r.payload)})):[],customers:canCustomers?cs:[],records:canRecords?rs.map((p:any)=>({...p,review:canReports?reviewMap.get(p.customerId+':'+p.kind+':'+p.id)||null:null})):[],history:canIntegrations?history.results:[],sync:canRecords||canIntegrations?sync.results:[],configured:canIntegrations&&!!(connection.results.length&&e.INTEGRATION_VAULT_KEY||e.AUVO_API_KEY&&e.AUVO_API_TOKEN),secureEntryAvailable:canIntegrations&&!!e.INTEGRATION_VAULT_KEY,connectionTestedAt:canIntegrations?connection.results[0]?.testedAt||null:null});
  }
  if(request.method==='POST'&&(path==='reports/review'||path==='reports/notes')){
   const body=await request.json() as any,customerId=safeText(body.customerId,100);
   const exists=await e.DB.prepare('SELECT id FROM customers WHERE owner_id = ? AND id = ?').bind(user,customerId).all();
   if(!exists.results.length)return json({error:'Cliente não encontrado nesta base.'},404);
   const now=new Date().toISOString();
   try{
    if(path==='reports/review'){
     if(body.kind!=='task'&&body.kind!=='ticket')return json({error:'Tipo de registro inválido.'},400);
     const kind=body.kind,recordId=safeText(body.recordId,100);
     const owned=await e.DB.prepare('SELECT id FROM integration_records WHERE owner_id = ? AND kind = ? AND id = ? AND customer_id = ?').bind(user,kind,recordId,customerId).all();
     if(!owned.results.length)return json({error:'Atendimento não encontrado para este cliente.'},404);
     const payload={...reviewPayload(body.review),updatedAt:now};
     await e.DB.prepare('INSERT INTO record_reviews (owner_id,kind,record_id,customer_id,payload,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(owner_id,kind,record_id) DO UPDATE SET customer_id=excluded.customer_id,payload=excluded.payload,updated_at=excluded.updated_at').bind(user,kind,recordId,customerId,JSON.stringify(payload),now).run();
     return json({saved:true});
    }
    const payload={...periodPayload(body.notes),updatedAt:now};
    await e.DB.prepare('INSERT INTO report_notes (owner_id,customer_id,start_date,end_date,payload,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(owner_id,customer_id,start_date,end_date) DO UPDATE SET payload=excluded.payload,updated_at=excluded.updated_at').bind(user,customerId,payload.startDate,payload.endDate,JSON.stringify(payload),now).run();
    return json({saved:true});
   }catch(error){if(error instanceof ReportValidationError)return json({error:error.message},400);throw error;}
  }
  if(request.method==='POST'&&path==='auvo/technical-detail'){
   const body=await request.json() as any,id=safeText(body.recordId,100),customerId=safeText(body.customerId,100);
   const found=await e.DB.prepare('SELECT payload FROM integration_records WHERE owner_id = ? AND kind = ? AND id = ? AND customer_id = ?').bind(user,'task',id,customerId).all();
   if(!found.results.length)return json({error:'OS não encontrada para este cliente.'},404);
   const stored=JSON.parse(String(found.results[0].payload));if(!/^\d+$/.test(stored.sourceId))return json({error:'Identificador Auvo inválido.'},400);
   const credentials=await auvoCredentials(e,user),client=await createAuvoClient(credentials.apiKey,credentials.apiToken,user);
   const response=await client(new URL('https://api.auvo.com.br/v2/tasks/'+stored.sourceId));
   if(!response.ok)throw new AuvoError('O Auvo não retornou a ficha desta OS (HTTP '+response.status+').',502);
   const data=await response.json() as any,raw=data?.result;
   if(!raw||typeof raw!=='object'||Array.isArray(raw))throw new AuvoError('A ficha retornou em formato não reconhecido. Complete a análise a partir da OS no Auvo.');
   if(raw.taskID!=null&&String(raw.taskID)!==String(stored.sourceId)||raw.customerId!=null&&'auvo:'+raw.customerId!==customerId)throw new AuvoError('A ficha retornada não corresponde à OS / cliente solicitado.');
   const auvoDetail=technicalDetail(raw);await e.DB.prepare('UPDATE integration_records SET payload = ?,updated_at = ? WHERE owner_id = ? AND kind = ? AND id = ? AND customer_id = ?').bind(JSON.stringify({...stored,auvoDetail,ticketId:raw.ticketId!=null?String(raw.ticketId):stored.ticketId}),new Date().toISOString(),user,'task',id,customerId).run();
   return json({saved:true,answers:auvoDetail.answers.length});
  }
  if(request.method==='POST'&&path==='auvo/configure'){
   if(!e.INTEGRATION_VAULT_KEY)throw new AuvoError('A configuração segura ainda não foi habilitada no servidor.',503);
   const body=await request.json() as any,apiKey=safeText(body.apiKey,2000),apiToken=safeText(body.apiToken,2000);
   if(!apiKey||!apiToken)throw new AuvoError('Preencha a API Key e o API Token.',400);
   // A new test session validates both credentials without reusing a prior JWT.
   const client=await createAuvoClient(apiKey,apiToken,user+':setup:'+crypto.randomUUID());
   const probe=await client(new URL('https://api.auvo.com.br/v2/customers?page=1&pageSize=1'));
   if(!probe.ok)throw new AuvoError('As credenciais autenticaram, mas o Auvo não permitiu consultar clientes. Confira as permissões da API.',probe.status===403||probe.status===429?429:502);
   const probeBody=await probe.json() as any;if(!Array.isArray(probeBody?.result?.entityList))throw new AuvoError('A consulta de clientes retornou um formato não reconhecido.');
   const sealed=await sealCredentials(e.INTEGRATION_VAULT_KEY,user,{apiKey,apiToken}),now=new Date().toISOString();
   await e.DB.prepare('INSERT INTO connection_secrets (owner_id,provider,sealed,updated_at) VALUES (?,?,?,?) ON CONFLICT(owner_id,provider) DO UPDATE SET sealed=excluded.sealed,updated_at=excluded.updated_at').bind(user,'auvo',sealed,now).run();
   return json({configured:true,testedAt:now,credentialsReturned:false});
  }
  if(request.method==='POST'&&path==='customers'){
   const body=await request.json() as any;
   if(!Array.isArray(body.customers)||!body.customers.length||body.customers.length>1000)return json({error:'Informe de 1 a 1000 clientes por importação.'},400);
   const customers=body.customers.map((c:any)=>{
    const name=safeText(c.name),sourceId=safeText(c.sourceId,80),source=c.source==='auvo'?'auvo':c.source==='csv'?'csv':'manual';
    if(!name)throw new AuvoError('Todo cliente precisa ter nome.',400);
    if((source==='csv'||source==='auvo')&&!sourceId)throw new AuvoError('A importação exige um ID por cliente.',400);
    return {id:source==='manual'?'manual:'+crypto.randomUUID():source+':'+sourceId,sourceId,source,name,document:safeText(c.document,30),active:c.active!==false,address:safeText(c.address),city:safeText(c.city),contact:safeText(c.contact),email:safeText(c.email),phone:safeText(c.phone),updatedAt:new Date().toISOString()};
   });
   if(new Set(customers.map((c:any)=>c.id)).size!==customers.length)return json({error:'A importação contém IDs repetidos. Corrija antes de salvar.'},400);
   const stmts=customers.map((c:any)=>e.DB.prepare('INSERT INTO customers (owner_id,id,name,source,source_id,document,active,payload,updated_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,id) DO UPDATE SET name=excluded.name,source=excluded.source,source_id=excluded.source_id,document=excluded.document,active=excluded.active,payload=excluded.payload,updated_at=excluded.updated_at').bind(user,c.id,c.name,c.source,c.sourceId,c.document,c.active?1:0,JSON.stringify(c),c.updatedAt));
   stmts.push(e.DB.prepare('INSERT INTO import_history (owner_id,id,kind,count,created_at) VALUES (?,?,?,?,?)').bind(user,crypto.randomUUID(),'Clientes · '+customers[0].source,customers.length,new Date().toISOString()));
   await e.DB.batch(stmts);return json({count:customers.length});
  }
  if(request.method==='POST'&&path==='auvo/customers-preview'){
   const {apiKey,apiToken}=await auvoCredentials(e,user),access=await createAuvoClient(apiKey,apiToken,user);
   const customers=(await auvoPages('customers',access)).map(normalizeCustomer);
   if(new Set(customers.map(c=>c.id)).size!==customers.length)throw new AuvoError('A consulta retornou IDs repetidos. Nenhum cadastro foi salvo.');
   return json({customers,count:customers.length,readOnly:true});
  }
  if(request.method==='POST'&&path==='auvo/operations'){
   const body=await request.json() as any,month=safeText(body.month,7),resource=body.resource;
   if(resource!=='tickets'&&resource!=='tasks')throw new AuvoError('Atualize a página e escolha a competência para sincronizar os atendimentos.',400);
   operationFilter(month,resource);
   try{
    const {apiKey,apiToken}=await auvoCredentials(e,user),access=await createAuvoClient(apiKey,apiToken,user);
    // Each resource uses an independent request, so a ticket error never blocks
    // field visits. A monthly range bounds history and Worker subrequests.
    const raw=await auvoPages(resource,access,undefined,{month,maxPages:40}),kind=resource==='tickets'?'ticket':'task';
    const rows=raw.map(r=>({...normalizeOperation(kind,r),sourcePeriod:month}));
    if(new Set(rows.map(r=>r.id)).size!==rows.length)throw new AuvoError('O Auvo retornou IDs repetidos em '+resource+'.',502,{resource});
    const now=new Date().toISOString();
    const stmts=rows.map(r=>e.DB.prepare('INSERT INTO integration_records (owner_id,kind,id,customer_id,payload,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(owner_id,kind,id) DO UPDATE SET customer_id=excluded.customer_id,payload=json_patch(integration_records.payload,excluded.payload),updated_at=excluded.updated_at').bind(user,r.kind,r.id,r.customerId,JSON.stringify(r),r.updatedAt));
    for(let i=0;i<stmts.length;i+=100)await e.DB.batch(stmts.slice(i,i+100));
    await e.DB.batch([
     e.DB.prepare('INSERT INTO import_history (owner_id,id,kind,count,created_at) VALUES (?,?,?,?,?)').bind(user,crypto.randomUUID(),'Auvo · '+(resource==='tickets'?'Chamados':'Visitas / tarefas')+' · '+month,rows.length,now),
     e.DB.prepare('INSERT INTO sync_state (owner_id,resource,period,status,count,upstream_status,error_message,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,resource,period) DO UPDATE SET status=excluded.status,count=excluded.count,upstream_status=excluded.upstream_status,error_message=excluded.error_message,updated_at=excluded.updated_at').bind(user,resource,month,'succeeded',rows.length,200,null,now)
    ]);
    return json({resource,month,status:'succeeded',count:rows.length,needsMapping:true});
   }catch(error){
    const upstreamStatus=error instanceof AuvoError?error.upstreamStatus||null:null;
    const message=error instanceof AuvoError?error.message:'Falha ao consultar ou salvar esta etapa. A sincronização precisa ser repetida.';
    const now=new Date().toISOString();
    await e.DB.prepare('INSERT INTO sync_state (owner_id,resource,period,status,count,upstream_status,error_message,updated_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(owner_id,resource,period) DO UPDATE SET status=excluded.status,count=excluded.count,upstream_status=excluded.upstream_status,error_message=excluded.error_message,updated_at=excluded.updated_at').bind(user,resource,month,'failed',null,upstreamStatus,message,now).run();
    console.error('auvo_sync_failed',JSON.stringify({resource,month,upstreamStatus,page:error instanceof AuvoError?error.page||null:null}));
    return json({error:message,resource,month,status:'failed',upstreamStatus},error instanceof AuvoError?error.status:502);
   }
  }
  return json({error:'Operação não encontrada.'},404);
 }catch(error){
  if(error instanceof AccessError)return json({error:error.message},error.status);
  if(error instanceof AuvoError)return json({error:error.message},error.status);
  return json({error:'Não foi possível concluir a operação. Verifique a conexão e tente novamente.'},502);
 }
}
export const GET=handler;export const POST=handler;
