import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,teacherPassword} from './react-integration-fixture.mjs';

// Real manifest-pinned owner profile. Local synthetic read/control journal
// tests explicit UI interactions and server-receipt reconciliation; actual PG
// queue/role/revocation/usage assertions belong to paired .NET integration.
// No hidden support identity, billing, provider, grade or production write.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),date='2026-12-24T00:00:00Z';
const uid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
const uuid=x=>typeof x==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(x);
const clone=x=>structuredClone(x);
const ownerToken='Bearer synthetic-qa-north',staffToken='Bearer synthetic-qa-south',pupilToken='Bearer synthetic-qa-pupil';
const usagePath='teacher/workspace-access/usage',controlPath='teacher/workspace-access/feature-controls';
const pathOf=url=>url.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const jobs={homework:[{id:'H1',state:'queued'},{id:'H2',state:'running'},{id:'H3',state:'ready'}],studio:[{id:'S1',state:'queued'},{id:'S2',state:'ready'}]};
const businessHistory={grades:[{id:uid(14100),score:0},{id:uid(14101),score:78}],published:[{id:uid(14200),version:1}],drafts:[{id:uid(14201),revision:2}]};
const initialHistory=clone(businessHistory),initialReady=clone([jobs.homework[2],jobs.studio[1]]);
let revision=0,homeworkEnabled=true,studioEnabled=true,localAvailable=true,loseFirst=true,holdUsage=false,enteredUsage=false,releaseUsage,failUsage=false;
const events=[],ops=new Map(),reads=[],writes=[],bad=[],errors=[];let browser;
const pendingJobs=kind=>jobs[kind].filter(j=>['queued','running'].includes(j.state));
const ownerActor=uid(81);
function controls(){return {revision,homeworkEnabled,studioEnabled,changedAt:revision?date:null,changedBy:revision?ownerActor:null,localAvailable,recent:clone(events)};}
function usage(){
 return {asOf:date,ai:{budgetDayUtc:'2026-12-24',available:localAvailable,provider:'local-deterministic',acceptedToday:7,dailyLimit:50,generationToday:3,generationDailyLimit:10,
  outstanding:pendingJobs('homework').length+pendingJobs('studio').length,outstandingLimit:4,generationOutstanding:pendingJobs('studio').length,generationOutstandingLimit:1,reservedTokens:0,reservedCostMicros:0},
  studio:{lessonCount:2,lessonLimit:100,versionsPerLesson:40},storage:{libraryBytes:30720,homeworkReservedBytes:20480,combinedBytes:51200,combinedLimitBytes:104857600,homeworkLimitBytes:52428800,maxFileBytes:5242880,homeworkReservations:5,homeworkReservationLimit:200},
  features:{studio:true,localHomeworkEvaluation:homeworkEnabled&&localAvailable,localLessonGeneration:studioEnabled&&localAvailable,libraryDirectS3:true,homeworkAttachments:true,inAppReminders:true,externalAi:false,externalReminders:false,recordingAvailable:false,saasBillingEnabled:false}};
}
function apply(body){
 let cancelledHomework=0,cancelledStudio=0;
 if(homeworkEnabled&&!body.homeworkEnabled){for(const j of pendingJobs('homework')){j.state='cancelled';cancelledHomework++;}}
 if(studioEnabled&&!body.studioEnabled){for(const j of pendingJobs('studio')){j.state='cancelled';cancelledStudio++;}}
 homeworkEnabled=body.homeworkEnabled;studioEnabled=body.studioEnabled;revision++;
 events.unshift({revision,homeworkEnabled,studioEnabled,changedAt:date,changedBy:ownerActor,cancelledHomework,cancelledStudio});
}
async function dispatch(route){
 const q=route.request(),u=new URL(q.url()),path=pathOf(u),method=q.method();
 if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))bad.push('Unexpected request origin '+u.hostname);return route.abort('blockedbyclient');}
 if(path!==usagePath&&path!==controlPath)return route.continue();
 const auth=q.headers().authorization,role=auth===ownerToken?'owner':auth===staffToken?'staff':auth===pupilToken?'pupil':'other';
 const out=(status,json)=>route.fulfill({status,json,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
 try{
  assert.equal(u.search,'');if(method==='GET')reads.push({path,role});
  if(role!=='owner')return out(403,{code:'forbidden'});
  if(path===usagePath&&method==='GET'){
   if(failUsage){failUsage=false;return out(503,{code:'unavailable'});}
   if(holdUsage){holdUsage=false;const old=usage();await new Promise(resolve=>{releaseUsage=resolve;enteredUsage=true;});try{return await out(200,old);}catch(e){if(/aborted|cancelled|closed|already handled|interception/i.test(String(e)))return;throw e;}}
   return out(200,usage());
  }
  if(path===controlPath&&method==='GET')return out(200,controls());
  if(path===controlPath&&method==='PATCH'){
   const body=q.postDataJSON();assert.deepEqual(Object.keys(body).sort(),['expectedRevision','homeworkEnabled','operationId','studioEnabled']);assert.ok(uuid(body.operationId));assert.ok(Number.isInteger(body.expectedRevision));assert.equal(typeof body.homeworkEnabled,'boolean');assert.equal(typeof body.studioEnabled,'boolean');
   writes.push({path,method,body:clone(body)});
   const prior=ops.get(body.operationId);
   if(prior){assert.deepEqual(prior,body,'uncertain retry must keep exact identity and revision');return out(200,controls());}
   if(body.expectedRevision!==revision)return out(409,{code:'feature_control_conflict'});
   assert.ok(body.homeworkEnabled!==homeworkEnabled||body.studioEnabled!==studioEnabled,'empty change must not write policy');
   ops.set(body.operationId,clone(body));apply(body);
   if(loseFirst){loseFirst=false;return route.abort('failed');}
   return out(200,controls());
  }
  assert.fail('Unexpected owner usage request '+method+' '+path);
 }catch(e){bad.push(String(e));return out(500,{code:'fixture_contract_error'});}
}
const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
const root=p=>p.locator('[data-tas-workspace-usage]');
const homework=r=>r.locator('[data-tas-feature-control=homework]'),studio=r=>r.locator('[data-tas-feature-control=studio]');
const limits=r=>r.getByRole('button',{name:'Обновить использование',exact:true});
const accepted=r=>r.getByRole('progressbar',{name:'Принято запросов за сутки',exact:true});
const outstanding=r=>r.getByRole('progressbar',{name:'Незавершённые запросы',exact:true});
const generationDaily=r=>r.getByRole('progressbar',{name:'Создание уроков за сутки',exact:true});
const generationPending=r=>r.getByRole('progressbar',{name:'Незавершённое создание уроков',exact:true});
async function context(teacher=true,viewport={width:1440,height:900}){const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport,reducedMotion:'reduce',serviceWorkers:'block'});await ctx.route('**/*',dispatch);await ctx.addCookies([{name:teacher?'qa_teacher':'qa_student',value:teacher?'north':'1',url:f.origin,httpOnly:true}]);return ctx;}
async function cabinet(ctx,kind='teacher'){const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));await p.goto(f.url+kind+'.html');const ready=p.locator('[data-tas-react-shell][data-cabinet-role="'+kind+'"]'),retry=button(p,'Повторить');await ready.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await ready.waitFor();return p;}
async function waitFor(fn,label){for(let i=0;i<100;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100));}assert.fail(label);}
async function response(p,method,path,act){const [r]=await Promise.all([p.waitForResponse(r=>r.request().method()===method&&pathOf(new URL(r.url()))===path),act()]);return r;}
function unchanged(){assert.deepEqual(businessHistory,initialHistory);assert.deepEqual([jobs.homework[2],jobs.studio[1]],initialReady);assert.equal(usage().ai.acceptedToday,7);assert.equal(usage().ai.generationToday,3);assert.equal(usage().ai.reservedCostMicros,0);}
async function budget(r,n,g){await waitFor(async()=>await accepted(r).getAttribute('value')==='7'&&await outstanding(r).getAttribute('value')===String(n)&&await generationPending(r).getAttribute('value')===String(g),'usage did not reflect exact current durable counters');assert.equal(await accepted(r).getAttribute('max'),'50');assert.equal(await generationDaily(r).getAttribute('value'),'3');assert.equal(await generationDaily(r).getAttribute('max'),'10');unchanged();}
async function openUsage(p){await p.locator('[data-cabinet-nav=profile]').click();await button(p,'Использование и лимиты').click();const r=root(p);await r.waitFor();await limits(r).waitFor();return r;}
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const ctx=await context(),p=await cabinet(ctx);assert.equal(reads.length,0);await p.locator('[data-cabinet-nav=profile]').click();assert.equal(reads.length,0);
 await button(p,'Использование и лимиты').click();const r=root(p);await r.waitFor();await budget(r,3,1);
 const access=r.getByRole('region',{name:'Доступность функций',exact:true});await access.getByText('Платные тарифы TAS',{exact:true}).waitFor();
 for(const label of ['Платные тарифы TAS','Внешние ИИ-провайдеры','Внешние уведомления','Запись звонков']){
  const status=access.locator('dl > div').filter({hasText:label});assert.equal(await status.locator('dd').innerText(),'Недоступно');
 }
 await r.getByText(/Резерв внешних затрат — 0/).waitFor();assert.equal(await button(r,/Подключить тариф|Оплатить|Выдать доступ поддержке/).count(),0);
 assert.equal(writes.length,0);
 // Opening and canceling explicit pause confirmation is read-only.
 await button(homework(r),'Приостановить проверку').click();let dialog=p.getByRole('dialog',{name:'Приостановить проверку?',exact:true});await dialog.waitFor();
 await dialog.getByText(/Уже готовые рекомендации, сохранённые оценки/).waitFor();await dialog.getByText(/Использованный лимит не возвращается/).waitFor();
 await button(dialog,'Отмена').click();await dialog.waitFor({state:'hidden'});assert.equal(writes.length,0);assert.equal(events.length,0);
 // First explicit pause response is lost after durable commit. Current
 // aggregate already shows cancellation of homework only, and retry is the
 // same immutable request, not another revision or quota refund.
 await button(homework(r),'Приостановить проверку').click();dialog=p.getByRole('dialog',{name:'Приостановить проверку?',exact:true});await button(dialog,'Приостановить').click();
 await waitFor(()=>revision===1,'first explicit action did not reach fixture');await button(r,'Повторить изменение').waitFor();
 await budget(r,1,1);assert.equal(homeworkEnabled,false);assert.equal(studioEnabled,true);assert.equal(events[0].cancelledHomework,2);assert.equal(events[0].cancelledStudio,0);
 assert.deepEqual(writes[0].body.expectedRevision,0);assert.deepEqual(writes[0].body.homeworkEnabled,false);
 const replay=await response(p,'PATCH',controlPath,()=>button(r,'Повторить изменение').click());assert.ok(replay.ok());await r.getByText('Настройки функций сохранены.',{exact:true}).waitFor();
 assert.equal(revision,1);assert.equal(events.length,1);assert.equal(writes.length,2);assert.deepEqual(writes[0].body,writes[1].body);await budget(r,1,1);
 await r.getByText('История изменений',{exact:true}).click();await r.getByText('Отменено проверок: 2 · Отменено созданий: 0',{exact:true}).waitFor();
 // Separate feature pause cancels only remaining generation, then resume of
 // homework leaves old canceled jobs terminated.
 await button(studio(r),'Приостановить создание уроков').click();dialog=p.getByRole('dialog',{name:'Приостановить создание уроков?',exact:true});
 const paused=await response(p,'PATCH',controlPath,()=>button(dialog,'Приостановить').click());assert.ok(paused.ok());await budget(r,0,0);
 assert.equal(revision,2);assert.deepEqual(events[0],{revision:2,homeworkEnabled:false,studioEnabled:false,changedAt:date,changedBy:ownerActor,cancelledHomework:0,cancelledStudio:1});
 await r.getByText('Отменено проверок: 0 · Отменено созданий: 1',{exact:true}).waitFor();
 const resumed=await response(p,'PATCH',controlPath,()=>button(homework(r),'Возобновить проверку').click());assert.ok(resumed.ok());await budget(r,0,0);assert.equal(revision,3);assert.equal(homeworkEnabled,true);assert.equal(studioEnabled,false);
 assert.equal(events[0].cancelledHomework+events[0].cancelledStudio,0);assert.ok(jobs.homework.slice(0,2).every(j=>j.state==='cancelled'));assert.equal(jobs.studio[0].state,'cancelled');
 await waitFor(async()=>await button(homework(r),'Приостановить проверку').isEnabled()&&await button(studio(r),'Возобновить создание уроков').isEnabled(),'resume flags did not refresh before stale revision test');
 // Simulate another authorized owner session changing revision while this tab
 // is stale. Existing mutation must respond conflict and refresh actual flags.
 apply({homeworkEnabled:true,studioEnabled:true});assert.equal(revision,4);
 const conflict=await response(p,'PATCH',controlPath,()=>button(studio(r),'Возобновить создание уроков').click());assert.equal(conflict.status(),409);
 await r.getByText('Настройки уже изменились. Загружаем актуальные данные.',{exact:true}).waitFor();await button(studio(r),'Приостановить создание уроков').waitFor();
 assert.equal(revision,4);assert.equal(writes.at(-1).body.expectedRevision,3);assert.equal(ops.size,3,'stale action received no durable receipt');await budget(r,0,0);
 // Runtime unavailable is distinct from owner policy; an outage can't create
 // a provider or sell a plan. Refresh is GET-only; recover via another GET.
 localAvailable=false;const beforeWrites=writes.length;await limits(r).click();await r.getByText(/Локальный помощник выключен на сервере/).waitFor();await r.getByText(/Локальный помощник сейчас недоступен/).waitFor();assert.equal(writes.length,beforeWrites);
 failUsage=true;await limits(r).click();await r.getByRole('alert').filter({hasText:'Не удалось получить фактические показатели использования.'}).waitFor();assert.equal(await accepted(r).count(),0);
 localAvailable=true;await limits(r).click();await budget(r,0,0);assert.equal(writes.length,beforeWrites);
 for(const width of [390,320]){await p.setViewportSize({width,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);}
 // A held owner aggregate after logout must not become visible to a regular
 // instructor. No usage/control request originates from staff/pupil UI.
 await p.setViewportSize({width:1440,height:900});holdUsage=true;await limits(r).click();await waitFor(()=>enteredUsage,'held owner usage read missing');
 try{await button(p,'Выйти').click();await p.getByLabel('Почта преподавателя',{exact:true}).fill('south@example.invalid');await p.getByLabel('Пароль',{exact:true}).fill(teacherPassword);await button(p,'Войти').click();await p.locator('[data-cabinet-nav=profile]').click();await p.getByRole('region',{name:'Профиль преподавателя'}).waitFor();}finally{releaseUsage?.();}
 assert.equal(await button(p,'Использование и лимиты').count(),0);assert.equal(await root(p).count(),0);
 const pupilCtx=await context(false),s=await cabinet(pupilCtx,'student');assert.equal(await root(s).count(),0);assert.equal(await button(s,'Использование и лимиты').count(),0);
 assert.deepEqual(reads.filter(x=>x.role!=='owner'),[]);assert.equal(writes.length,5);assert.equal(events.length,4);unchanged();
 assert.deepEqual(f.requests.filter(x=>!['GET','HEAD'].includes(x.method)&&!x.path.includes('sessions')),[],'no support, billing, legacy or grade writes');
 assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS SA13 owner usage and pause canonical browser: explicit confirm/cancel, exact lost-response retry, per-feature cancellation and resume, stale revision, no refund/history changes, actual usage and unavailable runtime, mobile and owner scope. Synthetic HTTP journal.');
}finally{releaseUsage?.();await browser?.close();await f.close();}
