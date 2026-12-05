import catalogData from './questionnaire-catalog.json';
import financeData from './finance-questionnaire-banks.json';
import {AccessError} from './access';
const catalog:any=catalogData,finance:any=financeData;
const fail=(m:string):never=>{throw new AccessError(m,400)};
const text=(v:any,max=12000)=>{if(typeof v!=='string'||v.length>max)fail('Texto inválido ou acima do limite.');return v.trim();};
export const questionnaires=[...['manutencao','instalacao','aux_instalacao','adm_olinda','adm_paiva','supervisor'].map(id=>({id,title:catalog[id].title,version:catalog[id].version,count:catalog[id].questions.length,url:'/questionarios/index.html?vaga='+id})),{id:'financeiro',title:'Analista Administrativo/Financeiro',version:'FIN-2 existente',count:24,url:'/questionarios/financeiro.html'}];
export function analyzeQuestionnaire(input:any){
 if(!input||typeof input!=='object'||Array.isArray(input))fail('Arquivo de respostas inválido.');
 const x=input;let name='',role='',schema='',date='',details:any[]=[],open:any[]=[],total=0,max=0,exact=0;
 if(x.version==='ZARTIC-FIN-1'||x.version==='ZARTIC-FIN-2'){
  schema=x.version;role='financeiro';name=text(x.name,200);date=text(x.finished||x.started,50);
  if(!x.answers||typeof x.answers!=='object'||Array.isArray(x.answers))fail('Respostas financeiras ausentes.');
  for(const q of finance[schema]){
   const answer=x.answers[q.id];
   if(q.options){
    const valid=typeof q.options[0]==='string'?Number.isInteger(answer)&&answer>=0&&answer<q.options.length:q.options.some((o:any)=>o.id===answer);
    if(!valid)fail('Resposta ausente ou inválida: '+q.id);
    const correct=answer===q.correct;const chosen=typeof q.options[0]==='string'?q.options[answer]:q.options.find((o:any)=>o.id===answer).text;
    const expected=typeof q.options[0]==='string'?q.options[q.correct]:q.options.find((o:any)=>o.id===q.correct).text;
    const points=correct?2.5:0;total+=points;max+=2.5;exact+=Number(correct);details.push({number:q.id,question:q.title,competency:q.axis,chosen,expected,points,max:2.5,exact:correct});
   }else open.push({id:q.id,question:q.title,answer:text(answer),criteria:q.criteria});
  }
 }else{
  role=typeof x.vaga==='string'?x.vaga:'';const c=Object.hasOwn(catalog,role)?catalog[role]:null;
  if(!c||x.schema!==c.schema)fail('Vaga ou versão incompatível. Use o JSON gerado pelo questionário correspondente.');
  schema=x.schema;name=text(x.nome,200);date=text(x.data,50);
  if(!Array.isArray(x.respostas)||x.respostas.length!==c.questions.length)fail('Quantidade de respostas incompatível com a vaga.');
  details=c.questions.map((q:any,i:number)=>{
   const a=x.respostas[i],k=c.key[i],b=typeof a?.best==='string'&&a.best.length===1?'ABCD'.indexOf(a.best):-1,w=typeof a?.worst==='string'&&a.worst.length===1?'ABCD'.indexOf(a.worst):-1;
   if(b<0||w<0||b===w)fail('Escolhas inválidas na questão '+(i+1));
   const points=(k.scores[b]-1)+(4-k.scores[w]),best=k.scores.indexOf(4),worst=k.scores.indexOf(1),match=b===best&&w===worst;
   total+=points;max+=6;exact+=Number(match);
   return {number:i+1,question:q.q,competency:k.competency,chosen:a.best+'/'+a.worst,expected:'ABCD'[best]+'/'+'ABCD'[worst],points,max:6,exact:match,options:q.options};
  });
  open=[{id:'caso',question:'Problema profissional e revisão da decisão',answer:text(x.caso)},{id:'relato',question:'Relacionamento e negociação',answer:text(x.relato)}];
 }
 if(!name||!Number.isFinite(Date.parse(date)))fail('Nome ou data inválidos.');
 if(open.some(q=>!q.answer))fail('Respostas abertas incompletas. Exporte o questionário finalizado.');
 if(x.partial===true)fail('Arquivo parcial: finalize o questionário antes de importar.');
 const competencies:any={};for(const d of details){const c=competencies[d.competency]??={points:0,max:0,count:0};c.points+=d.points;c.max+=d.max;c.count++;}
 const dimensions=Object.entries(competencies).map(([name,v]:any)=>({name,...v,percent:Math.round(v.points/v.max*100)})).sort((a,b)=>a.percent-b.percent);
 const title=questionnaires.find(q=>q.id===role)!.title;
 const response={schema,role,name,date,answers:details.map(d=>d.chosen),open:open.map(q=>q.answer)};
 return {response,name,role,title,schema,date,score:Math.round(total/max*100),points:total,max,exact,totalQuestions:details.length,dimensions,details,open,summary:`${exact}/${details.length} correspondências exatas. Explorar em entrevista: ${dimensions.slice(0,3).map(d=>d.name+' ('+d.percent+'%)').join(', ')}.`,notes:'',reviewStatus:'A revisar',scope:role==='financeiro'?'Pontuação objetiva sobre 40 pontos; práticas pendentes de avaliação humana.':'Pontuação situacional; respostas abertas pendentes de avaliação humana.'};
}
export async function questionnaireId(analysis:any){const bytes=new TextEncoder().encode(JSON.stringify(analysis.response));return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))).map(b=>b.toString(16).padStart(2,'0')).join('');}
