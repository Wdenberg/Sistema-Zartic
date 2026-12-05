import {env} from 'cloudflare:workers';
import {resolveAccess,requirePermission,AccessError} from '../../../../lib/access';
import {recruitmentRequest} from '../../../../lib/recruitment';
export const dynamic='force-dynamic';
async function handle(request:Request){
 const reply=(v:any,status=200)=>Response.json(v,{status,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 try{
  if(!env.DB)throw new AccessError('Base indisponível.',503);
  const access=await resolveAccess(env.DB,request);requirePermission(access,'recruitment',request.method==='POST');
  if(request.method==='POST'&&request.headers.get('origin')!==new URL(request.url).origin)throw new AccessError('Origem não permitida.');
  const path=new URL(request.url).pathname.replace(/^\/api\/recruitment\/?/,'');
  return reply(await recruitmentRequest(request,env.DB,access.ownerId,access.name,path));
 }catch(e){return reply({error:e instanceof AccessError?e.message:'Não foi possível concluir. Atualize e tente novamente.'},e instanceof AccessError?e.status:500);}
}
export const GET=handle;export const POST=handle;
