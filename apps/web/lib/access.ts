export class AccessError extends Error { constructor(message:string,public status=403){super(message);} }
export const modules=[
 {id:'recruitment',label:'Recrutamento',editable:true,description:'Currículos, seleções e revisão de aderência profissional.'},
 {id:'home',label:'Visão geral',editable:false,description:'Indicadores resumidos da operação.'},
 {id:'processes',label:'Processos e prazos',editable:true,description:'Modelos, processos, etapas e documentos internos.'},
 {id:'peopleProcesses',label:'Processos de DP',editable:true,description:'Dados e documentos restritos de Departamento Pessoal; exige também acesso a Processos.'},
 {id:'customers',label:'Clientes',editable:true,description:'Consultar a carteira; editar permite cadastrar e importar clientes.'},
 {id:'records',label:'Atendimentos',editable:true,description:'Consultar chamados e visitas; editar permite atualizar a ficha consultada do Auvo, sem alterar a origem.'},
 {id:'reports',label:'Relatórios mensais',editable:true,description:'Consultar e exportar relatórios; editar permite revisar fichas, conclusões e planos de ação.'},
 {id:'articles',label:'Artigos 360',editable:false,description:'Leitura dos artigos internos. A edição de conteúdo ainda não está disponível.'},
 {id:'integrations',label:'Integrações',editable:true,description:'Consultar a conexão; editar permite configurar credenciais e executar sincronizações.'},
 {id:'admin',label:'Administração',editable:true,description:'Consultar usuários e histórico; editar permite cadastrar usuários e alterar permissões.'}
] as const;
export type ModuleId=typeof modules[number]['id'];
export type Level='none'|'view'|'edit';
export type Permissions=Record<ModuleId,Level>;
export const fullPermissions=Object.fromEntries(modules.map(m=>[m.id,m.editable?'edit':'view'])) as Permissions;
export function validatePermissions(value:any):Permissions {
 if(!value||typeof value!=='object'||Array.isArray(value)||Object.keys(value).some(k=>!modules.some(m=>m.id===k)))throw new AccessError('Matriz de permissões inválida.',400);
 const permissions={} as Permissions;
 for(const m of modules){const level=value[m.id]??(['processes','peopleProcesses','recruitment'].includes(m.id)?'none':undefined);if(!['none','view','edit'].includes(level)||!m.editable&&level==='edit')throw new AccessError('Permissão inválida em '+m.label+'.',400);permissions[m.id]=level;}
 return permissions;
}
export type Access={ownerId:string,userId:string,email:string,name:string,isOwner:boolean,memberId:string|null,permissions:Permissions};
const parsed=(row:any)=>JSON.parse(String(row.permissions));
export function allowed(access:Access,module:ModuleId,edit=false){const level=access.permissions[module];return edit?level==='edit':level==='view'||level==='edit';}
export function requirePermission(access:Access,module:ModuleId,edit=false){if(!allowed(access,module,edit))throw new AccessError('Você não tem permissão para '+(edit?'editar':'visualizar')+' esta área.');}
export async function resolveAccess(DB:D1Database,request:Request):Promise<Access>{
 const userId=request.headers.get('oai-authenticated-user-id');if(!userId)throw new AccessError('Entre com sua conta ChatGPT para acessar o sistema.',401);
 const email=(request.headers.get('oai-authenticated-user-email')||'').trim().toLowerCase();
 let owner=(await DB.prepare('SELECT owner_id,name,email FROM system_workspaces WHERE owner_id = ?').bind(userId).all()).results[0];
 if(!owner){
  // Preserve the existing, authenticated data owner. Unknown visitors cannot
  // bootstrap an administrator or create a new workspace on their first visit.
  const legacy=await DB.prepare('SELECT owner_id FROM customers WHERE owner_id = ? UNION SELECT owner_id FROM connection_secrets WHERE owner_id = ? UNION SELECT owner_id FROM integration_records WHERE owner_id = ? LIMIT 1').bind(userId,userId,userId).all();
  if(legacy.results.length){
   await DB.prepare('INSERT INTO system_workspaces (owner_id,name,email,created_at) VALUES (?,?,?,?) ON CONFLICT(owner_id) DO NOTHING').bind(userId,'Proprietário Zartic',email,new Date().toISOString()).run();
   owner=(await DB.prepare('SELECT owner_id,name,email FROM system_workspaces WHERE owner_id = ?').bind(userId).all()).results[0];
  }
 }
 if(owner)return {ownerId:userId,userId,email:email||String(owner.email),name:'Proprietário Zartic',isOwner:true,memberId:null,permissions:fullPermissions};
 if(!email)throw new AccessError('Não foi possível confirmar seu e-mail de acesso. Entre novamente.');
 // A bound identity cannot be replaced by another identity with the same email.
 const matches=await DB.prepare('SELECT * FROM system_members WHERE subject_id = ? OR (email = ? AND subject_id IS NULL)').bind(userId,email).all();
 const candidates=matches.results.filter((r:any)=>r.status==='active');
 if(candidates.length!==1)throw new AccessError(candidates.length>1?'Há mais de um vínculo de acesso. Solicite a conferência ao administrador.':'Seu usuário não está autorizado ou está suspenso. Solicite acesso ao administrador Zartic.');
 let member:any=candidates[0];
 if(member.subject_id==null){
  await DB.prepare('UPDATE system_members SET subject_id = ?,last_access_at = ? WHERE owner_id = ? AND id = ? AND subject_id IS NULL AND status = ?').bind(userId,new Date().toISOString(),member.owner_id,member.id,'active').run();
  member=(await DB.prepare('SELECT * FROM system_members WHERE owner_id = ? AND id = ?').bind(member.owner_id,member.id).all()).results[0];
 }
 if(!member||member.subject_id!==userId||member.status!=='active')throw new AccessError('Este vínculo de acesso não está disponível.');
 return {ownerId:String(member.owner_id),userId,email,name:String(member.name),isOwner:false,memberId:String(member.id),permissions:validatePermissions(parsed(member))};
}
export function publicAccess(access:Access){return {name:access.name,email:access.email,isOwner:access.isOwner,memberId:access.memberId,permissions:access.permissions};}
function publicMember(row:any){return {id:row.id,name:row.name,email:row.email,status:row.status,permissions:validatePermissions(parsed(row)),revision:row.revision,linked:!!row.subject_id,createdAt:row.created_at,updatedAt:row.updated_at,lastAccessAt:row.last_access_at};}
export async function adminData(DB:D1Database,access:Access){
 requirePermission(access,'admin');
 const [users,history,owner]=await Promise.all([
  DB.prepare('SELECT * FROM system_members WHERE owner_id = ? ORDER BY name').bind(access.ownerId).all(),
  DB.prepare('SELECT id,actor_name AS actorName,action,target_name AS targetName,details,created_at AS createdAt FROM system_access_audit WHERE owner_id = ? ORDER BY created_at DESC LIMIT 40').bind(access.ownerId).all(),
  DB.prepare('SELECT name,email FROM system_workspaces WHERE owner_id = ?').bind(access.ownerId).all()
 ]);
 return {users:users.results.map(publicMember),history:history.results.map((r:any)=>({...r,details:JSON.parse(r.details)})),owner:{name:'Proprietário Zartic',email:owner.results[0]?.email||access.email},access:publicAccess(access),modules};
}
export async function saveMember(DB:D1Database,access:Access,body:any){
 requirePermission(access,'admin',true);
 const name=typeof body.name==='string'?body.name.trim():'',email=typeof body.email==='string'?body.email.trim().toLowerCase():'';
 if(!name||name.length>120||email.length>254||!/^\S+@\S+\.\S+$/.test(email))throw new AccessError('Informe um nome e um e-mail válidos.',400);
 const permissions=validatePermissions(body.permissions),status=body.status;
 if(status!=='active'&&status!=='paused')throw new AccessError('Situação de usuário inválida.',400);
 const now=new Date().toISOString(),id=typeof body.id==='string'?body.id:'',existing=id?(await DB.prepare('SELECT * FROM system_members WHERE owner_id = ? AND id = ?').bind(access.ownerId,id).all()).results[0]:null;
 if(id&&!existing)throw new AccessError('Usuário não encontrado nesta equipe.',404);
 if(id===access.memberId)throw new AccessError('Peça a outro administrador para alterar seu próprio acesso.');
 if(existing&&existing.email!==email)throw new AccessError('O e-mail identifica o vínculo. Suspenda o cadastro e crie outro para trocar o e-mail.',400);
 const owner=(await DB.prepare('SELECT email FROM system_workspaces WHERE owner_id = ?').bind(access.ownerId).all()).results[0];
 if(email===String(owner?.email||'').toLowerCase())throw new AccessError('O proprietário já tem acesso completo e protegido.',400);
 const duplicate=(await DB.prepare('SELECT id FROM system_members WHERE owner_id = ? AND email = ?').bind(access.ownerId,email).all()).results[0];
 if(duplicate&&duplicate.id!==id)throw new AccessError('Este e-mail já está cadastrado. Edite o usuário existente.',409);
 const memberId=id||crypto.randomUUID(),auditId=crypto.randomUUID();
 const oldPermissions=existing?parsed(existing):null;
 const changes=modules.filter(m=>oldPermissions?.[m.id]!==permissions[m.id]).map(m=>({module:m.label,before:oldPermissions?.[m.id]||'none',after:permissions[m.id]}));
 const details=JSON.stringify({email,status,changes});
 if(existing){
  if(!Number.isInteger(body.revision)||body.revision!==existing.revision)throw new AccessError('Este cadastro mudou em outra sessão. Atualize a lista e tente novamente.',409);
  const results:any[]=await DB.batch([
   DB.prepare('INSERT INTO system_access_audit (owner_id,id,actor_id,actor_name,action,target_name,details,created_at) SELECT ?,?,?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM system_members WHERE owner_id = ? AND id = ? AND revision = ?)').bind(access.ownerId,auditId,access.userId,access.name,existing.status!==status?(status==='paused'?'Usuário suspenso':'Usuário reativado'):'Permissões / cadastro atualizados',name,details,now,access.ownerId,id,body.revision),
   DB.prepare('UPDATE system_members SET name = ?,status = ?,permissions = ?,revision = revision + 1,updated_at = ? WHERE owner_id = ? AND id = ? AND revision = ?').bind(name,status,JSON.stringify(permissions),now,access.ownerId,id,body.revision)
  ]);
  if(Number(results[1]?.meta?.changes??results[1]?.changes)!==1)throw new AccessError('Este cadastro mudou em outra sessão. Atualize e tente novamente.',409);
 }else{
  try{await DB.batch([
   DB.prepare('INSERT INTO system_members (owner_id,id,name,email,status,permissions,revision,created_at,updated_at) VALUES (?,?,?,?,?,?,1,?,?)').bind(access.ownerId,memberId,name,email,status,JSON.stringify(permissions),now,now),
   DB.prepare('INSERT INTO system_access_audit (owner_id,id,actor_id,actor_name,action,target_name,details,created_at) VALUES (?,?,?,?,?,?,?,?)').bind(access.ownerId,auditId,access.userId,access.name,'Usuário cadastrado',name,details,now)
  ]);}catch(error){if(String(error).toLowerCase().includes('unique'))throw new AccessError('Este e-mail já está cadastrado.',409);throw error;}
 }
 return {saved:true,id:memberId};
}
