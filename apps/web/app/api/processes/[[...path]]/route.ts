import {env} from 'cloudflare:workers';
import {resolveAccess,AccessError} from '../../../../lib/access';
import {processRequest} from '../../../../lib/processes';
export const dynamic='force-dynamic';
async function handle(request:Request){
 const json=(v:any,s=200)=>Response.json(v,{status:s,headers:{'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
 try{
  if(!env.DB)return json({error:'Base de processos indisponível.'},503);
  const a=await resolveAccess(env.DB,request);
  if(request.method==='POST'){
   if(request.headers.get('origin')!==new URL(request.url).origin)throw new AccessError('Origem não permitida.');
   if(Number(request.headers.get('content-length')||0)>11*1024*1024)throw new AccessError('Arquivo acima de 10 MB.',413);
   if(!/application\/json|multipart\/form-data/.test(request.headers.get('content-type')||''))throw new AccessError('Formato inválido.',415);
  }
  const path=new URL(request.url).pathname.replace(/^\/api\/processes\/?/,'').split('/').filter(Boolean);
  const result=await processRequest(request,env.DB,env.BUCKET,a,path);return result instanceof Response?result:json(result);
 }catch(e){return json({error:e instanceof AccessError?e.message:'Não foi possível salvar ou consultar. Tente novamente.'},e instanceof AccessError?e.status:500);}
}
export const GET=handle;export const POST=handle;
