import {env} from 'cloudflare:workers';
import {recruitmentRequest} from '../../../lib/recruitment';
import {AccessError,resolveAccess,requirePermission} from '../../../lib/access';
export const dynamic='force-dynamic';
// Owner-private Site only. Sites dispatch requires owner login or its service
// credential before this route. Service access is not a visitor identity.
// Disable this shared updater before widening the Site audience.
async function handle(request:Request){
 const json=(v:any,s=200)=>Response.json(v,{status:s,headers:{'Cache-Control':'private, no-store'}});
 try{
  if(!env.DB)throw new AccessError('Base indisponível.',503);
  if(request.headers.get('oai-authenticated-user-id')){const a=await resolveAccess(env.DB,request);requirePermission(a,'recruitment',request.method==='POST');if(!a.isOwner)throw new AccessError('Importador exclusivo do proprietário.');}
  if(request.method==='POST'&&request.headers.get('origin'))throw new AccessError('Use a importação autenticada da interface.');
  const owners=await env.DB.prepare('SELECT owner_id FROM system_workspaces LIMIT 2').all<any>();
  if(owners.results.length!==1)throw new AccessError('Workspace único não confirmado.',409);
  return json(await recruitmentRequest(request,env.DB,owners.results[0].owner_id,'Robô de recrutamento · análise assistida',request.method==='POST'?'import':''));
 }catch(e){return json({error:e instanceof AccessError?e.message:'Falha no importador.'},e instanceof AccessError?e.status:500);}
}
export const GET=handle;export const POST=handle;
