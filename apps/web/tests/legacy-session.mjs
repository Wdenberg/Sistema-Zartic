import vm from 'node:vm';import {readFileSync,readdirSync} from 'node:fs';import assert from 'node:assert/strict';
// F03 (ADR-013 §2.3): o legado lê a sessão e os escopos do /me pela ponte window.ZarticSession, desenha só a área de
// conteúdo no contêiner que o React entrega (window.ZarticLegacyMount) e não roda nada sozinho ao carregar.
const files=['core.js','icons.js','processes.js','recruitment-questionnaires.js','recruitment.js','internal.js'];

function load(session,hash='#/reports'){
 const calls=[],listeners=new Map(),observers=[];
 const element=()=>({addEventListener(){},classList:{add(){},remove(){}},open:false,textContent:''});
 const window={
  addEventListener(type,fn){listeners.set(type,fn);},removeEventListener(type,fn){if(listeners.get(type)===fn)listeners.delete(type);},
  scrollTo(){},
  ZarticSession:{current:()=>session},
  ZarticApi:{request:async(method,path)=>{calls.push(`${method} ${path}`);if(path==='/api/internal/data')return {customers:[{id:'cliente-ficticio',name:'Cliente fictício',source:'manual',active:true}],records:[{id:'tarefa-ficticia',kind:'task',title:'Visita fictícia',customerId:'cliente-ficticio',finished:true,owner:'Técnico fictício'}],history:[],configured:false,access:{permissions:{admin:'edit'}}};if(path.startsWith('/api/recruitment'))throw new Error('Recrutamento fictício indisponível.');return {};}},
 };
 const ctx={window,location:{hash},setInterval:()=>0,setTimeout:()=>0,clearTimeout(){},Intl,Date,FormData:class{},
  MutationObserver:class{constructor(fn){this.fn=fn;this.active=false;observers.push(this);}observe(){this.active=true;}disconnect(){this.active=false;}},
  document:{getElementById:element,addEventListener(){},querySelectorAll:()=>[]}};
 vm.createContext(ctx);
 for(const file of files)vm.runInContext(readFileSync('public/legacy/'+file,'utf8'),ctx);
 return {ctx,calls,listeners,observers,run:code=>vm.runInContext(code,ctx)};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function container(){return {innerHTML:'',cleared:0,replaceChildren(){this.innerHTML='';this.cleared++;}};}

const member={user:{id:'u1',organizationId:'o1',name:'Pessoa Fictícia',email:'pessoa@empresa.invalid',role:'member'},scopes:['home:view','reports:view']};

// Carregar o script não desenha nem chama a API: espera a montagem.
let legacy=load(member);
assert.equal(typeof legacy.ctx.window.ZarticLegacyMount,'function');
await settle();
assert.deepEqual(legacy.calls,[]);assert.ok(!legacy.listeners.has('hashchange'));

// can(): `<módulo>:view` para ver e `<módulo>:edit` para agir. Sem ponte ou sem sessão, nada é permitido.
assert.equal(legacy.run("can('reports')"),true);assert.equal(legacy.run("can('reports',true)"),false);assert.equal(legacy.run("can('admin')"),false);
assert.equal(load({...member,scopes:['reports:view','reports:edit']}).run("can('reports',true)"),true);
assert.equal(load(null).run("can('home')"),false);
// Clientes migrou (F04): a tela, o cadastro e a importação saíram do legado.
for(const gone of ['customersPage','showImport','showNewCustomer','importPreview'])assert.equal(legacy.run('typeof '+gone),'undefined',gone);
// Nenhum botão do legado ficou apontando para uma ação de Clientes que saiu (ele apareceria e não faria nada).
const internalJs=readFileSync('public/legacy/internal.js','utf8');
for(const action of ['import','new-customer','confirm-import','auvo-preview','csv-model','client-report'])assert.ok(!internalJs.includes('data-action="'+action+'"'),action);
// Atendimentos e Integrações migraram (F04): as telas, as janelas, a sincronização e a configuração do Auvo saíram do
// legado, com as ações, os formulários e as chamadas às rotas antigas.
for(const gone of ['recordsPage','integrationsPage','showRecord','showSync','runSync','showConfigure','support','syncOverview','filteredRecords'])assert.equal(legacy.run('typeof '+gone),'undefined',gone);
for(const action of ['record','configure','operations','support','refresh-record-detail'])assert.ok(!internalJs.includes('data-action="'+action+'"')&&!internalJs.includes("case'"+action+"'"),action);
for(const id of ['sync-form','auvo-config-form','record-search','record-filter'])assert.ok(!internalJs.includes(id),id);
for(const call of ["api('auvo/configure'","api('auvo/operations'"])assert.ok(!internalJs.includes(call),call);
// Relatórios migraram (F04): a tela, o cálculo (reporting.js, report360*.js), a revisão das fichas, as notas, a consulta
// das fichas e o CSV saíram do legado. O cálculo é da API; os scripts não existem mais.
for(const gone of ['reportsPage','reportContext','reportHtml','showTechnicalReview','showReportNotes','exportReport','activePeriod','resetReportFilters'])assert.equal(legacy.run('typeof '+gone),'undefined',gone);
for(const gone of ['Zartic360','Zartic360UI','Zartic360Forms','ZarticReporting'])assert.equal(legacy.ctx.window[gone],undefined,gone);
for(const action of ['print','csv-report','report-jump','review-record','report-enrich','report-notes','review-add','review-remove','suggest-review','fetch-technical'])assert.ok(!internalJs.includes("case'"+action+"'"),action);
for(const id of ['technical-review-form','report-notes-form','report-view',"api('auvo/technical-detail'","api('reports/"])assert.ok(!internalJs.includes(id),id);
for(const file of ['reporting.js','report360.js','report360-ui.js','report360-forms.js'])assert.ok(!readdirSync('public/legacy').includes(file),file);
// A visão geral legada ainda usa R.ms (datas da API em milissegundos), que ficou no internal.js.
assert.equal(legacy.run("R.ms('2026-11-20T10:00:00')"),Date.parse('2026-11-20T13:00:00Z'));assert.equal(legacy.run("R.ms('')"),null);assert.equal(legacy.run("R.ms('sem data')"),null);

// Montagem: a sessão vem da ponte, a tela vai para o contêiner e a página atual vai para o React.
const pages=[];const host=container();
const unmount=legacy.run('window.ZarticLegacyMount')(host,{onPage:page=>pages.push(page)});
assert.ok(legacy.listeners.has('hashchange'));assert.ok(legacy.observers.at(-1).active);
await settle();
assert.equal(legacy.run('currentAccess.email'),'pessoa@empresa.invalid');assert.equal(legacy.run('currentAccess.isOwner'),false);
// O acesso vem só da ponte: um `access` na resposta de dados é ignorado.
assert.equal(legacy.run('currentAccess.permissions'),undefined);assert.equal(legacy.run("can('admin')"),false);
assert.deepEqual(legacy.calls,['GET /api/internal/data']);
// #/reports não é mais tela legada (o React redireciona): o legado mostra a primeira área liberada.
assert.equal(pages.at(-1),'home');assert.match(host.innerHTML,/Clientes cadastrados/);assert.ok(!/Relatórios técnicos/.test(host.innerHTML));
for(const old of ['data-action="menu"','data-action="mode"','class="sidebar','class="topbar','id="main"'])assert.ok(!host.innerHTML.includes(old),old+' é do shell em React');
assert.throws(()=>legacy.run('window.ZarticLegacyMount')(container(),{onPage(){}}),/já estão montadas/);

// Desmontagem: tira o listener e o observer, limpa o contêiner e para de desenhar.
unmount();
assert.ok(!legacy.listeners.has('hashchange'));assert.ok(!legacy.observers.at(-1).active);assert.equal(host.cleared,1);
legacy.run('shell()');assert.equal(host.innerHTML,'');unmount();assert.equal(host.cleared,1);

// StrictMode: montar, desmontar e montar de novo antes de a primeira carga terminar. A carga da primeira montagem para
// (guarda `mounted!==id`): só a segunda desenha e carrega a tela. Em Recrutamento, que não tem trava de carga em
// andamento, sem a guarda sairiam duas GET /api/recruitment/.
legacy=load({...member,scopes:['recruitment:view']},'#/recruitment');const first=container(),second=container();
legacy.run('window.ZarticLegacyMount')(first,{onPage(){}})();
legacy.run('window.ZarticLegacyMount')(second,{onPage(){}});
await settle();
assert.equal(first.innerHTML,'');assert.notEqual(second.innerHTML,'');
assert.deepEqual(legacy.calls.filter(call=>call.startsWith('GET /api/recruitment')),['GET /api/recruitment/']);

// Sem sessão na ponte (não deveria acontecer: o React só monta com o /me carregado), nenhuma chamada e um aviso sem links.
legacy=load(null);const empty=container();legacy.run('window.ZarticLegacyMount')(empty,{onPage(){}});await settle();
assert.deepEqual(legacy.calls,[]);assert.match(empty.innerHTML,/Sessão não encontrada/);

// O modo de identidade do ChatGPT e o seletor de demonstração saíram (ADR-013 §2.13).
for(const file of [...readdirSync('public/legacy').map(f=>'public/legacy/'+f),'index.html']){
 const text=readFileSync(file,'utf8');
 for(const gone of [/chatgpt/i,/signin-with/,/zartic360-data-mode/,/data-action="mode"/,/function switches\(/,/function setMode\(/])assert.ok(!gone.test(text),`${file}: ${gone}`);
}
console.log('Legacy session bridge, scope-based can(), mount/unmount in the React container and removal of ChatGPT and demo selector verified.');
