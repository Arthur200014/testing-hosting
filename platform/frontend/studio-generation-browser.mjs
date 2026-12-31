import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,teacherPassword} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';

// Real manifest-pinned React Studio UI. The route journal is deliberately
// synthetic, isolating browser contracts from actual PG/child/generator math,
// tenant and immutable provenance checks in paired .NET tests. No production.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(), date='2026-12-24T08:00:00Z';
const uid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const hash=x=>createHash('sha256').update(x).digest('hex');
const clone=x=>structuredClone(x);
const teacherToken='Bearer synthetic-qa-north',studentToken='Bearer synthetic-qa-pupil';
const gen='teacher/studio/generations',lessons='teacher/studio/lessons',pupils='student/studio/assignments';
const pathOf=url=>url.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const actualTitle='QA Созданный урок: параметр',editedTitle='QA Отредактированный урок',failTitle='QA Не прошедший проверку',cancelTitle='QA Отменённый запрос';
const oldId=uid(12101),oldAssignment=uid(12102),oldAttemptId=uid(12103);
const oldTitle='QA Ранее назначенный урок';
const oldDocument={schemaVersion:1,title:oldTitle,pages:[{id:'p0',blocks:[{id:'q0',type:'numeric-question',version:1,config:{prompt:'Вычислите 2 + 2.'},rubric:{correctAnswer:4,tolerance:0}}]}]};
const oldStudentDocument={schemaVersion:1,title:oldTitle,pages:[{id:'p0',blocks:[{id:'q0',type:'numeric-question',version:1,config:{prompt:'Вычислите 2 + 2.'}}]}]};
const oldAttempt={id:oldAttemptId,revision:1,status:'submitted',answers:[{blockId:'q0',value:4}],submittedAt:date,points:1,maxPoints:1};
const oldStudent={id:oldAssignment,title:oldTitle,version:1,document:oldStudentDocument,attempt:oldAttempt};
const initialOldStudent=clone(oldStudent);
const capabilities={available:true,provider:'local-deterministic',schemaVersion:1,maxBytes:4096,templates:[
 {id:'parameter-level',label:'Параметр как уровень графика'},{id:'right-triangle',label:'Прямоугольный треугольник'},{id:'circle-radius',label:'Окружность'},{id:'cube',label:'Куб'},{id:'cuboid',label:'Прямоугольный параллелепипед'},{id:'square-pyramid',label:'Квадратная пирамида'},{id:'fact-matching',label:'Теория и сопоставление по вашим фактам'}
]};
function version(id,number,revision,document){return {id,version:number,sourceDraftRevision:revision,publishedAt:date,document:clone(document)};}
const draftRows=new Map([[oldId,{document:clone(oldDocument),revision:1,versions:new Map([[1,version(oldId,1,1,oldDocument)]])}]]);
const draft=(id,r)=>({id,title:r.document.title,draftRevision:r.revision,latestVersion:r.versions.size||null,updatedAt:date,document:clone(r.document)});
const genRows=new Map(),operations=new Map(),writes=[],reads=[],bad=[],errors=[];
let browser,loseEnqueue=true,loseMaterialize=true,holdStatus=false,enteredStatus=false,releaseStatus;
function generated(spec){
 const levels=spec.options.levels;assert.equal(spec.template,'parameter-level');assert.ok(Array.isArray(levels)&&levels.length);
 return {schemaVersion:1,title:spec.title,pages:[{id:'page-1',blocks:[
  {id:'theory-1',type:'theory',version:1,config:{text:'Число решений уравнения x² = a равно числу точек пересечения графика y = x² и горизонтальной прямой y = a. При a < 0 решений нет, при a = 0 решение одно, при a > 0 два.'}},
  {id:'graph-1',type:'graph',version:1,config:{label:'График y = x² и уровень a',points:Array.from({length:33},(_,i)=>{const x=(i-16)/4;return{x,y:x*x};}),parameter:{label:'a',min:-10,max:10,step:1,initial:levels[0]}}},
  ...levels.map((a,i)=>({id:'question-'+(i+1),type:'numeric-question',version:1,config:{prompt:'Сколько решений уравнения x² = a, если a = '+a+'?'},rubric:{correctAnswer:a<0?0:a===0?1:2,tolerance:0}}))
 ]}]};
}
function receipt(r,detail=true){
 return {id:r.id,state:r.state,title:r.spec.title,template:r.spec.template,templateVersion:'studio-template-v1',provider:'local-deterministic',model:'template-v1',inputSha256:hash(JSON.stringify(r.spec)),documentSha256:r.state==='ready'?hash(JSON.stringify(r.document)):null,document:r.state==='ready'&&detail?clone(r.document):null,createdAt:date,completedAt:['ready','failed','cancelled'].includes(r.state)?date:null,promptVersion:'studio-template-spec-v1',promptSha256:hash('local fixture prompt'),schemaVersion:1,schemaSha256:hash('local fixture schema'),originLessonId:r.origin||null};
}
const generatedRow=title=>[...genRows.values()].find(x=>x.spec.title===title);
const materializations=()=>writes.filter(w=>w.path.startsWith(gen+'/')&&w.path.endsWith('/draft'));
const saves=()=>writes.filter(w=>w.path.startsWith(lessons+'/')&&w.path.endsWith('/draft'));
const publishes=()=>writes.filter(w=>w.path.startsWith(lessons+'/')&&w.path.endsWith('/publish'));
const genWrites=()=>writes.filter(w=>w.path===gen);
function noDerived(message){assert.equal(materializations().length,0,message);assert.equal(draftRows.size,1,message);assert.equal(saves().length,0,message);assert.equal(publishes().length,0,message);}
async function dispatch(route){
 const q=route.request(),u=new URL(q.url()),path=pathOf(u),method=q.method();
 if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))bad.push('Unexpected request origin '+u.hostname);return route.abort('blockedbyclient');}
 if(!path.includes('/studio/'))return route.continue();
 const auth=q.headers().authorization,teacher=auth===teacherToken,pupil=auth===studentToken,role=teacher?'north':pupil?'pupil':'other';
 const out=(status,json)=>{if(pupil)assert.doesNotMatch(JSON.stringify(json),/"(?:rubric|correctAnswer|tolerance|documentSha256|inputSha256|provider|promptVersion|originLessonId)"/);return route.fulfill({status,json,headers:{'cache-control':'no-store'}});};
 try{
  if(method==='GET'&&(teacher||pupil)&&/^(?:teacher|student)\/studio\/assignments\/[a-f0-9-]{36}\/bank-assessment$/.test(path))return out(404,{code:'bank_assessment_unavailable'});
  if(method==='GET')reads.push({path,role});
  if(path===gen+'/capabilities'&&method==='GET')return teacher?out(200,capabilities):out(200,capabilities);
  if(path===gen&&method==='GET'){assert.equal(u.searchParams.get('offset'),'0');return out(200,{items:teacher?[...genRows.values()].reverse().map(x=>receipt(x,false)):[],nextOffset:null});}
  if(path===gen&&method==='POST'){
   assert.ok(teacher);const body=q.postDataJSON();assert.deepEqual(Object.keys(body).sort(),['operationId','spec']);assert.ok(uuid(body.operationId));assert.deepEqual(Object.keys(body.spec).sort(),['options','schemaVersion','template','title']);assert.equal(body.spec.schemaVersion,1);
   const spec=body.spec;assert.ok([actualTitle,failTitle,cancelTitle].includes(spec.title));assert.equal(spec.template,'parameter-level');assert.deepEqual(Object.keys(spec.options),['levels']);
   assert.ok(spec.options.levels.every(x=>Number.isInteger(x)&&x>=-10&&x<=10));assert.ok(new Set(spec.options.levels).size===spec.options.levels.length);
   writes.push({path,method,body:clone(body)});
   const prior=operations.get(body.operationId);if(prior){assert.deepEqual(prior.spec,spec);return out(200,{requestId:prior.id,code:null});}
   assert.ok(!generatedRow(spec.title),'retry must not create another durable generation');
   const r={id:uid(12210+genRows.size),state:'queued',spec:clone(spec),document:generated(spec),origin:null};
   genRows.set(r.id,r);operations.set(body.operationId,r);
   if(spec.title===actualTitle&&loseEnqueue){loseEnqueue=false;return route.abort('failed');}
   return out(202,{requestId:r.id,code:null});
  }
  if(path.startsWith(gen+'/')){
   const [id,resource,...extra]=path.slice(gen.length+1).split('/');assert.deepEqual(extra,[]);const r=genRows.get(id);
   if(!teacher||!r)return out(404,{code:'not_found'});
   if(method==='GET'&&!resource){
    if(holdStatus&&r.spec.title===actualTitle){holdStatus=false;await new Promise(resolve=>{releaseStatus=resolve;enteredStatus=true;});try{return await out(200,receipt(r));}catch(e){if(/aborted|cancelled|closed|already handled|interception/i.test(String(e)))return;throw e;}}
    return out(200,receipt(r));
   }
   if(method==='POST'&&resource==='cancel'){assert.ok(['queued','running'].includes(r.state));assert.equal(q.postData(),null);writes.push({path,method,body:null});r.state='cancelled';return out(200,{id:r.id,state:'cancelled'});}
   if(method==='PUT'&&resource==='draft'){
    const body=q.postDataJSON();assert.deepEqual(Object.keys(body),['lessonId']);assert.ok(uuid(body.lessonId));writes.push({path,method,body:clone(body)});
    assert.equal(r.spec.title,actualTitle,'only validated ready candidate may materialize');assert.equal(r.state,'ready');
    if(r.origin){assert.equal(body.lessonId,r.origin,'materialization retry must match immutable lesson ID');return out(200,draft(r.origin,draftRows.get(r.origin)));}
    assert.ok(!draftRows.has(body.lessonId));r.origin=body.lessonId;draftRows.set(r.origin,{document:clone(r.document),revision:1,versions:new Map()});
    if(loseMaterialize){loseMaterialize=false;return route.abort('failed');}
    return out(201,draft(r.origin,draftRows.get(r.origin)));
   }
  }
  if(path===lessons&&method==='GET')return out(200,teacher?[...draftRows].map(([id,r])=>{const{document,...summary}=draft(id,r);return summary;}):[]);
  if(path.startsWith(lessons+'/')){
   const [id,operation,n,...extra]=path.slice(lessons.length+1).split('/');assert.deepEqual(extra,[]);assert.ok(uuid(id));const r=draftRows.get(id);
   if(!teacher||!r)return out(404,{code:'not_found'});
   if(method==='GET'&&!operation)return out(200,draft(id,r));
   if(method==='GET'&&operation==='versions'){assert.ok(r.versions.has(Number(n)));return out(200,clone(r.versions.get(Number(n))));}
   if(method==='PUT'&&operation==='draft'){const body=q.postDataJSON();assert.deepEqual(Object.keys(body).sort(),['document','expectedRevision']);assert.equal(id,generatedRow(actualTitle).origin);assert.equal(body.expectedRevision,r.revision);assert.equal(body.document.title,editedTitle);writes.push({path,method,body:clone(body)});r.document=clone(body.document);r.revision++;return out(200,draft(id,r));}
   if(method==='POST'&&operation==='publish'){const body=q.postDataJSON();assert.deepEqual(Object.keys(body),['expectedRevision']);assert.equal(id,generatedRow(actualTitle).origin);assert.equal(body.expectedRevision,r.revision);assert.equal(r.document.title,editedTitle);assert.equal(r.versions.size,0);const v=version(id,1,r.revision,r.document);r.versions.set(1,v);writes.push({path,method,body:clone(body)});return out(200,clone(v));}
  }
  if(path==='student/studio/sessions'&&method==='GET'&&pupil)return out(200,[]);
  if(path===pupils&&method==='GET'&&pupil)return out(200,{items:[{id:oldAssignment,title:oldTitle,version:1,createdAt:date,status:'submitted'}],nextOffset:null});
  if(path===pupils+'/'+oldAssignment&&method==='GET'&&pupil)return out(200,clone(oldStudent));
  assert.fail('Unexpected Studio request '+method+' '+path);
 }catch(e){bad.push(String(e));return out(500,{code:'fixture_contract_error'});}
}
const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
const studio=p=>p.locator('[data-tas-studio]');
const generation=p=>p.getByRole('dialog',{name:'Создание по шаблону',exact:true});
const titleField=scope=>scope.getByLabel('Название урока',{exact:true});
const start=scope=>button(scope,'Сформировать черновик');
const openEditor=scope=>button(scope,'Открыть в редакторе');
async function context(teacher=true,viewport={width:1440,height:900}){const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport,reducedMotion:'reduce',serviceWorkers:'block'});await ctx.route('**/*',dispatch);await ctx.addCookies([{name:teacher?'qa_teacher':'qa_student',value:teacher?'north':'1',url:f.origin,httpOnly:true}]);return ctx;}
async function cabinet(ctx,kind='teacher'){const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));await p.goto(f.url+kind+'.html');const ready=p.locator('[data-tas-react-shell][data-cabinet-role="'+kind+'"]'),retry=button(p,'Повторить');await ready.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await ready.waitFor();return p;}
async function waitFor(fn,label){for(let i=0;i<100;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100));}assert.fail(label);}
async function response(p,method,path,act){const [r]=await Promise.all([p.waitForResponse(r=>r.request().method()===method&&pathOf(new URL(r.url()))===path),act()]);return r;}
async function otherWays(root){const trigger=root.getByText('Другие способы',{exact:true});await trigger.waitFor();if(!(await trigger.evaluate(el=>el.closest('details').open)))await trigger.click();}
async function openGeneration(p){await otherWays(studio(p));await button(studio(p),'Сгенерировать урок').click();const g=generation(p);await g.waitFor();await titleField(g).waitFor();return g;}
async function submitGeneration(p,g,title){await titleField(g).fill(title);await start(g).click();await waitFor(()=>generatedRow(title),'durable fixture generation missing');return generatedRow(title);}
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const learner=await context(false),s=await cabinet(learner,'student');await s.locator('[data-cabinet-nav=studio]').click();await button(s,'Открыть: '+oldTitle).click();await s.locator('[data-tas-studio-assignment-id="'+oldAssignment+'"]').waitFor();await s.getByText('Версия 1 · Сдано',{exact:true}).first().waitFor();
 const teacher=await context(),p=await cabinet(teacher);await p.locator('[data-cabinet-nav=studio]').click();await studio(p).waitFor();
 await otherWays(studio(p));const startGoals=studio(p).getByRole('region',{name:'Цель урока',exact:true});await startGoals.getByRole('button',{name:'Новый урок',exact:true}).waitFor(); assert.equal(await startGoals.getByRole('button',{name:'Новый урок',exact:true}).innerText(),'Новый урок');
 await startGoals.getByRole('button',{name:'Сгенерировать урок',exact:true}).waitFor(); assert.equal(await startGoals.getByRole('button',{name:'Сгенерировать урок',exact:true}).innerText(),'Сгенерировать урок');
 await startGoals.getByRole('button',{name:'Настроить сопоставление',exact:true}).waitFor(); assert.match(await startGoals.innerText(),/Проверить понимание/);
 assert.equal(await startGoals.getByRole('button',{name:'Урок с параметром',exact:true}).count(),0);
 await studio(p).getByRole('region',{name:'Предметные примеры',exact:true}).getByRole('button',{name:'Урок с параметром',exact:true}).waitFor();
 await startGoals.getByRole('button',{name:'Настроить сопоставление',exact:true}).click();
 await studio(p).getByRole('heading',{name:'Сопоставление',exact:true,level:2}).waitFor();
 for(const role of ['Левая','Правая'])for(const i of [1,2])assert.equal(await studio(p).getByLabel(role+' часть '+i,{exact:true}).inputValue(),'');
 assert.equal(await studio(p).getByText(/Медиана/).count(),0,'manual subject-neutral starter contains no borrowed math answers');
 await button(studio(p),'Предпросмотр').click();await studio(p).getByRole('alert').waitFor();
 assert.equal(await p.getByRole('dialog',{name:'Предпросмотр урока',exact:true}).count(),0,'no preview without authored pairs');
 noDerived('goal buttons cannot save or publish');p.once('dialog',d=>d.accept());await button(studio(p),'К списку уроков').click();
 let g=await openGeneration(p);await g.getByText(/Локальн/).first().waitFor();
 assert.match(await g.getByRole('combobox',{name:'Шаблон урока',exact:true}).innerText(),/Любой предмет · Теория и сопоставление/);
 await g.getByLabel('Введение',{exact:true}).waitFor();
 assert.equal(await g.getByLabel('Термин 1',{exact:true}).inputValue(),'');
 await titleField(g).fill('<script>unsafe</script>');await start(g).click();await g.getByRole('alert').waitFor();noDerived('invalid local form must not write');assert.equal(genWrites().length,0);
 await titleField(g).fill(actualTitle);
 await chooseSelect(g.getByRole('combobox',{name:'Шаблон урока',exact:true}),'parameter-level');
 // Distinct typed levels plus a negative client admission check.
 await g.getByLabel('Уровень 3',{exact:true}).fill('0');await start(g).click();assert.equal(genWrites().length,0);
 await g.getByLabel('Уровень 3',{exact:true}).fill('3');
 const good=await submitGeneration(p,g,actualTitle);
 const retryGeneration=button(g,'Повторить запрос');
 await retryGeneration.waitFor();await retryGeneration.click();
 await waitFor(async()=>await g.getByText(/В очереди/).first().isVisible(),'queued state after uncertain enqueue');
 assert.equal(genRows.size,1);assert.equal(genWrites().length,2);assert.deepEqual(genWrites()[0].body,genWrites()[1].body);assert.deepEqual(good.spec.options.levels,[-2,0,3]);
 noDerived('generation enqueue and retry cannot create drafts');
 good.state='running';await button(g,'Обновить состояние').click();await g.getByRole('region',{name:'Состояние создания урока',exact:true}).getByText('Создаём урок',{exact:true}).waitFor();
 good.state='ready';await button(g,'Обновить состояние').click();await openEditor(g).waitFor();noDerived('ready artifact must not create draft');
 const candidate=clone(good.document),candidateHash=receipt(good).documentSha256;
 await g.getByText('Происхождение и версии',{exact:true}).click();await g.getByText(candidateHash,{exact:true}).waitFor();await g.getByText('local-deterministic',{exact:true}).waitFor();await g.getByText('template-v1',{exact:true}).waitFor();
 // Same production renderer: graph level moves and numeric answers from the
 // fixture's independently known signs, all before materialization.
 const preview=g.getByRole('region',{name:'Состояние создания урока',exact:true});await preview.getByRole('heading',{name:'Предпросмотр созданного урока',exact:true}).waitFor();
 const slider=preview.getByRole('slider');await slider.waitFor();const beforeValue=await slider.inputValue(),line=preview.locator('[data-studio-level]'),beforeLine=await line.getAttribute('y1');
 await slider.press(beforeValue==='10'?'ArrowLeft':'ArrowRight');assert.notEqual(await slider.inputValue(),beforeValue);assert.notEqual(await line.getAttribute('y1'),beforeLine);
 for(const level of good.spec.options.levels){const field=preview.getByRole('textbox',{name:'Сколько решений уравнения x² = a, если a = '+level+'?',exact:true});await field.fill(String(level<0?0:level===0?1:2));}
 await button(preview,'Проверить ответ').first().click();await preview.getByText('Верно. Это проверка в предпросмотре.',{exact:true}).waitFor();noDerived('preview only');
 // Explicit materialization. Lost ACK after draft exists must recover exactly
 // one lesson ID and never publish as side effect.
 await openEditor(g).click();await waitFor(()=>good.origin!==null,'fixture materialization missing');
 const recoveredMaterialize=button(g,'Открыть существующий черновик');await recoveredMaterialize.waitFor();await recoveredMaterialize.click();
 await waitFor(async()=>await titleField(studio(p)).isVisible(),'ordinary editor did not recover materialized draft');
 const root=studio(p);assert.equal(await titleField(root).inputValue(),actualTitle);assert.equal(draftRows.size,2);assert.equal(draftRows.get(good.origin).revision,1);assert.equal(draftRows.get(good.origin).versions.size,0);
 assert.equal(materializations().length,1);assert.equal(publishes().length,0);assert.equal(saves().length,0);
 await titleField(root).fill(editedTitle);const save=await response(p,'PUT',lessons+'/'+good.origin+'/draft',()=>button(root,'Сохранить черновик').click());assert.ok(save.ok());await root.getByText('Черновик сохранён.',{exact:true}).waitFor();assert.equal(draftRows.get(good.origin).revision,2);assert.deepEqual(good.document,candidate);assert.equal(receipt(good).documentSha256,candidateHash);
 // Navigate to exact same generation history and reopen existing editor;
 // server remains free to replay current revised draft, but never resets it.
 await button(root,'К списку уроков').click();g=await openGeneration(p);
 await button(g,'Открыть запрос: '+actualTitle).click();await button(g,'Открыть существующий черновик').click();await titleField(root).waitFor();assert.equal(await titleField(root).inputValue(),editedTitle);assert.equal(draftRows.get(good.origin).revision,2);assert.deepEqual(good.document,candidate);assert.equal(draftRows.size,2);
 // Standard publication confirmation only, no automatic version from queue,
 // preview or draft creation.
 await button(root,'Опубликовать').click();let confirm=p.getByRole('dialog',{name:'Публикация урока',exact:true});await confirm.waitFor();await button(confirm,'Закрыть').click();assert.equal(publishes().length,0);
 await button(root,'Опубликовать').click();confirm=p.getByRole('dialog',{name:'Публикация урока',exact:true});const published=await response(p,'POST',lessons+'/'+good.origin+'/publish',()=>button(confirm,'Опубликовать версию').click());assert.ok(published.ok());await root.getByText('Опубликована версия 1.',{exact:true}).waitFor();assert.equal(publishes().length,1);assert.equal(draftRows.get(good.origin).versions.get(1).document.title,editedTitle);
 // Explicit failed/canceled generation cannot preview/materialize.
 await button(root,'К списку уроков').click();g=await openGeneration(p);await chooseSelect(g.getByRole('combobox',{name:'Шаблон урока',exact:true}),'parameter-level');const failed=await submitGeneration(p,g,failTitle);failed.state='failed';
 await g.getByRole('region',{name:'Состояние создания урока',exact:true}).getByText('Создание не удалось',{exact:true}).waitFor();
 assert.equal(await openEditor(g).count(),0);assert.equal(draftRows.size,2);
 // New request after terminal state remains a new explicit typed action.
 const cancelled=await submitGeneration(p,g,cancelTitle);await button(g,'Отменить запрос').click();await waitFor(()=>cancelled.state==='cancelled','queued generation cancel not sent');await g.getByRole('region',{name:'Состояние создания урока',exact:true}).getByText('Отменён',{exact:true}).waitFor();assert.equal(await openEditor(g).count(),0);
 assert.equal(genRows.size,3);assert.equal(genWrites().length,4);assert.equal(materializations().length,1);assert.equal(draftRows.size,2);assert.equal(publishes().length,1);assert.equal(saves().length,1);
 // Mobile form and existing learner attempt. Prior pinned pupil never sees
 // the candidate/created artifact without a separate explicit assignment.
 for(const width of [390,320]){await p.setViewportSize({width,height:844});assert.equal(await g.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);}
 await s.reload();await s.locator('[data-tas-react-shell][data-cabinet-role=student]').waitFor();if(!await s.locator('[data-tas-studio-assignment-id="'+oldAssignment+'"]').isVisible()){await s.locator('[data-cabinet-nav=studio]').click();await button(s,'Открыть: '+oldTitle).click();}await s.locator('[data-tas-studio-assignment-id="'+oldAssignment+'"]').waitFor();await s.getByText('Версия 1 · Сдано',{exact:true}).first().waitFor();assert.deepEqual(oldStudent,initialOldStudent);await s.getByRole('heading',{name:'Результат: 1 из 1',exact:true}).waitFor();const oldAnswer=s.getByRole('textbox',{name:'Вычислите 2 + 2.',exact:true});assert.equal(await oldAnswer.inputValue(),'4');assert.ok(await oldAnswer.isDisabled()||await oldAnswer.evaluate(el=>el.readOnly));assert.deepEqual(draftRows.get(oldId).versions.get(1).document,oldDocument);
 assert.equal(await s.getByText(actualTitle,{exact:true}).count(),0);assert.equal(await s.getByText(editedTitle,{exact:true}).count(),0);assert(!reads.some(r=>r.role==='pupil'&&r.path.startsWith('teacher/')));
 // Existing account switch after close cannot retain the prior generation.
 holdStatus=true;await button(g,'Открыть запрос: '+actualTitle).click();await waitFor(()=>enteredStatus,'held generation detail never started');
 try{await button(g,'Закрыть').click();await p.setViewportSize({width:1440,height:900});await button(p,'Выйти').click();await p.getByLabel('Почта преподавателя',{exact:true}).fill('south@example.invalid');await p.getByLabel('Пароль',{exact:true}).fill(teacherPassword);await button(p,'Войти').click();await p.locator('[data-cabinet-nav=studio]').click();await studio(p).waitFor();g=await openGeneration(p);}finally{releaseStatus?.();}
 await g.getByText('Запросов создания пока нет.',{exact:true}).waitFor();assert.equal(await g.getByText(actualTitle,{exact:true}).count(),0);assert.equal(await g.getByRole('slider').count(),0);
 assert.deepEqual(f.requests.filter(r=>!['GET','HEAD'].includes(r.method)&&!r.path.includes('sessions')),[],'no legacy/gradebook mutations');assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS Studio generation canonical browser: typed local template, exact retry, preview, one draft, editor save and explicit publish, immutable original, cancel/failure, existing learner attempt, mobile and workspace boundary. Synthetic HTTP journal.');
}finally{releaseStatus?.();await browser?.close();await f.close();}
