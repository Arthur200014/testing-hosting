import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture,dimensions} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
// Canonical manifest-pinned cabinets, synthetic transport fixture only.
// The matching C# native contract/replay and isolated PostgreSQL HTTP tests
// independently verify the authoritative transition and durable ACL.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),stamp='2026-12-31T00:00:00Z';
const id='00009990-0000-4000-8000-000000009990',attemptId='00009991-0000-4000-8000-000000009991';
const {cases}=JSON.parse(await readFile(new URL('../tests/Platform.Api.IntegrationTests/Fixtures/studio-proof-bridge.json',import.meta.url)));
const {definition:d}=cases.find(c=>c.id==='ege-17-25-a'),{version,rules,explanation,...config}=d,title='QA: Мост доказательств',block='bridge-a';
const teacherDoc={schemaVersion:1,title,pages:[{id:'p0',blocks:[{id:'q',type:'numeric-question',version:1,config:{prompt:'Вычислите 2 + 3.'},rubric:{correctAnswer:5,tolerance:0}},{id:block,type:'proof-bridge',version,config,rubric:{rules,explanation}}]}]};
const studentDoc={schemaVersion:1,title,pages:[{id:'p0',blocks:[{id:'q',type:'numeric-question',version:1,config:{prompt:'Вычислите 2 + 3.'}},{id:block,type:'proof-bridge',version,config:{title:config.title,claimCount:config.claims.length,goalCount:config.goalIds.length}}]}]};
const teacherRoot='teacher/studio/lessons',assignRoot='teacher/studio/assignments',studentRoot='student/studio/assignments';
const relative=url=>url.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const expected=[
 ['prove','goal','converse',[]],['hint',undefined,undefined,undefined],
 ['prove','ratio','centroid',['medians']],['prove','half','substitution',['ratio','given']],['prove','mid','median-def',['medians']],
 ['prove','equal','segments',['half','mid']],['prove','circle','circle-def',['equal','mid']],['prove','goal','thales',['circle']],['finish',undefined,undefined,undefined],
];
const accepted=['d02','d03','d01','d05','d06','d07'],calls=[],bad=[],errors=[],writes=[];
let assignment=null,attempt=null,browser,lost=false;
function stateAt(count){
 const steps=accepted.slice(0,Math.max(0,Math.min(6,count-2))).map(i=>{const r=rules.find(r=>r.id===i);return {claimId:r.claimId,reasonId:r.reasonId,premiseIds:r.premiseIds};});
 const known=new Set([...config.givenIds,...steps.map(s=>s.claimId)]),completed=count===9;
 return {...config,steps,establishedIds:config.claims.filter(c=>known.has(c.id)).map(c=>c.id),moves:count,mistakes:count>=1?1:0,hintsUsed:count>=2?1:0,
  lastOutcome:count===0?null:count===1?'wrong':count===2?'hint':completed?'finished':'correct',
  feedback:count===0?null:count===1?'Не хватает основания: '+rules.find(r=>r.id==='d04').premiseIds.map(i=>config.claims.find(c=>c.id===i).label.trimEnd().replace(/[.;:]+$/,'' )).join('; ')+'. '+rules.find(r=>r.id==='d04').hint:
   count===2?'Один из возможных шагов: '+config.claims.find(c=>c.id==='mid').label.trimEnd().replace(/[.;:]+$/,'')+'. '+rules.find(r=>r.id==='d01').hint:completed?explanation:count===8?'Все требуемые утверждения доказаны. Проверь цепочку и заверши мост.':'Связь обоснована. Можно использовать новое утверждение в следующих шагах.',completed};
}
async function dispatch(route){
 const req=route.request(),u=new URL(req.url()),path=relative(u),method=req.method();
 if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))bad.push('unexpected origin '+u.hostname);return route.abort('blockedbyclient');}
 if(!path.includes('/studio/'))return route.continue();
 const teacher=req.headers().authorization==='Bearer synthetic-qa-north',learner=req.headers().authorization==='Bearer synthetic-qa-pupil';
 const reply=(status,json)=>{if(learner)assert.doesNotMatch(JSON.stringify(json),/"(?:rubric|rules|explanation|correctAnswer|tolerance)"/);return route.fulfill({status,json,headers:{'cache-control':'no-store'}});};
 try{
  if(path.startsWith('teacher/')&&!teacher||path.startsWith('student/')&&!learner)return reply(403,{code:'forbidden'});
  if(method==='GET'&&path===teacherRoot)return reply(200,[{id,title,draftRevision:1,latestVersion:1,updatedAt:stamp}]);
  if(method==='GET'&&path===teacherRoot+'/'+id)return reply(200,{id,title,draftRevision:1,latestVersion:1,updatedAt:stamp,document:teacherDoc});
  if(method==='GET'&&path===teacherRoot+'/'+id+'/versions/1')return reply(200,{id,version:1,sourceDraftRevision:1,publishedAt:stamp,document:teacherDoc});
  if(method==='GET'&&path===assignRoot)return reply(200,{items:assignment?[assignment]:[],nextOffset:null});
  if(method==='PUT'&&path.startsWith(assignRoot+'/')){
   const body=req.postDataJSON();assert.equal(assignment,null);assert.equal(body.studioLessonId,id);assert.equal(body.version,1);assert.equal(body.recipientMembershipId,dimensions.memberId);
   assert.equal(body.classId,dimensions.classId);assert.equal(body.classKind,'individual');assignment={id:path.slice(assignRoot.length+1),...body,lessonId:null,createdAt:stamp};writes.push(body);return reply(201,assignment);
  }
  if(method==='GET'&&path==='student/studio/sessions')return reply(200,[]);
  if(method==='GET'&&path===studentRoot)return reply(200,{items:assignment?[{id:assignment.id,title,version:1,createdAt:stamp,status:attempt?'submitted':'assigned'}]:[],nextOffset:null});
  if(assignment&&path===studentRoot+'/'+assignment.id&&method==='GET')return reply(200,{id:assignment.id,title,version:1,document:studentDoc,attempt});
  // Dedicated formative fixture: the protected bank sidecar is intentionally off.
  // Admit only the exact own-assignment read probe, never a bank write.
  if(assignment&&path===studentRoot+'/'+assignment.id+'/bank-assessment'&&method==='GET')return reply(404,{code:'bank_assessment_unavailable'});
  if(assignment&&path===studentRoot+'/'+assignment.id+'/games/proof-bridge/'+block+'/progress'){
   if(method==='GET')return reply(200,{commands:calls.at(-1)?.commands??[],state:stateAt(calls.length)});
   if(attempt||method!=='POST')return reply(409,{code:'already_submitted'});
   const body=req.postDataJSON();assert.deepEqual(Object.keys(body),['commands']);
   if(lost){assert.deepEqual(body,calls.at(-1),'exact lost-response retry');lost=false;return reply(200,stateAt(calls.length));}
   assert.equal(body.commands.length,calls.length+1);assert.deepEqual(body.commands.slice(0,-1),calls.at(-1)?.commands??[]);
   assert.deepEqual(body.commands.map(c=>[c.kind,c.claimId,c.reasonId,c.premiseIds]),expected.slice(0,body.commands.length));
   assert.equal(new Set(body.commands.map(c=>c.operationId)).size,body.commands.length);
   for(const c of body.commands)assert.match(c.operationId,/^[a-f0-9-]{36}$/i);
   calls.push(structuredClone(body));
   if(calls.length===1){lost=true;return reply(503,{code:'temporary_after_commit'});}
   return reply(200,stateAt(calls.length));
  }
  if(assignment&&path===studentRoot+'/'+assignment.id+'/attempt'&&method==='POST'){
   const body=req.postDataJSON();assert.equal(calls.length,9);assert.equal(body.submit,true);assert.equal(body.expectedRevision,0);assert.deepEqual(body.answers,[{blockId:'q',value:5}]);
   assert.equal(attempt,null);attempt={id:attemptId,revision:1,status:'submitted',answers:body.answers,submittedAt:stamp,points:1,maxPoints:1};writes.push(body);return reply(200,attempt);
  }
  assert.fail('Unexpected Studio request '+method+' '+path);
 }catch(e){bad.push(String(e));return reply(500,{code:'test_contract_error'});}
}
async function open(role,size,hash=''){
 const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:size,reducedMotion:'reduce',serviceWorkers:'block'});
 await context.route('**/*',dispatch);
 await context.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:f.origin,httpOnly:true}]);
 if(role==='student')await context.addInitScript(()=>{
  window.__proofAudio={created:0,tones:[]};
  const context=function(){window.__proofAudio.created++;this.state='running';this.currentTime=1;this.destination={};};
  context.prototype.resume=function(){return Promise.resolve();};
  context.prototype.createOscillator=function(){const values={frequency:0,type:''};return {get type(){return values.type;},set type(v){values.type=v;},frequency:{setValueAtTime(v){values.frequency=v;},linearRampToValueAtTime(){}},connect(){},disconnect(){},start(){window.__proofAudio.tones.push({...values});},stop(){}};};
  context.prototype.createGain=function(){return {gain:{value:0,setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},disconnect(){}};};
  Object.defineProperty(window,'AudioContext',{value:context,configurable:true});
 });
 const p=await context.newPage();p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(String(e)));
 await p.goto(f.url+role+'.html'+hash);
 const shell=p.locator('[data-tas-react-shell][data-cabinet-role="'+role+'"]'),retry=p.getByRole('button',{name:'Повторить',exact:true});
 await shell.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await shell.waitFor();
 return {context,p};
}
const button=(root,name)=>root.getByRole('button',{name,exact:true});
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const {context:tctx,p:t}=await open('teacher',{width:1440,height:900});
 await t.locator('[data-cabinet-nav="studio"]').click();
 const studio=t.locator('[data-tas-studio]');await button(studio,'Открыть: '+title).click();await button(studio,'Изменить этап').click();
 const inspector=studio.locator('[data-studio-author-block="'+block+'"]');
 await inspector.getByRole('button',{name:'Настроить блок 2'}).click();
 await inspector.getByLabel('Условие задачи').waitFor();
 assert.equal(await inspector.getByLabel('Условие задачи').inputValue(),config.statement);
 await inspector.getByText('Допустимые связи · только учителю',{exact:true}).waitFor();
 await button(studio,'Назначить ученику').click();
 const dialog=t.getByRole('dialog',{name:'Назначить урок ученику',exact:true});
 await chooseSelect(dialog.getByRole('combobox',{name:'Опубликованная версия'}),'1');
 await chooseSelect(dialog.getByRole('combobox',{name:'Класс'}),'individual:'+dimensions.classId);
 await chooseSelect(dialog.getByRole('combobox',{name:'Ученик'}),dimensions.memberId);
 await button(dialog,'Назначить урок').click();
 await studio.getByText('Урок назначен. Версия 1.',{exact:true}).waitFor();assert(assignment);await tctx.close();
 const {p}=await open('student',{width:390,height:844},'#studio-assignment='+assignment.id);
 const detail=p.locator('[data-tas-studio-assignment-id="'+assignment.id+'"]');
 const game=detail.locator('[data-studio-block="proof-bridge"]'),audio=()=>p.evaluate(()=>window.__proofAudio);
 const toggle=detail.getByRole('button',{name:'Звуки проверки',exact:true});await toggle.waitFor();
 assert.equal(await toggle.getAttribute('aria-pressed'),'true');
 assert.deepEqual(await audio(),{created:0,tones:[]},'hydrate does not arm audio');
 const choose=(claim)=>game.locator('[data-bridge-claim="'+claim+'"]').click();
 const premise=(id)=>game.locator('[data-bridge-premise="'+id+'"]').click();
 const reason=(id)=>game.locator('[data-bridge-reason="'+id+'"]').click();
 const check=()=>button(game,'Проверить связь').click();
 await choose('goal');await reason('converse');await check();
 await game.getByRole('alert').getByText(/Ход не подтверждён/).waitFor();
 assert.deepEqual((await audio()).tones,[],'unconfirmed move stays silent');
 await button(game,'Повторить отправку').click();await game.locator('[data-bridge-outcome="wrong"]').waitFor();
 assert.deepEqual((await audio()).tones,[{frequency:245,type:'triangle'}],'one confirmed wrong retry tone');
 if(process.env.TAS_STUDIO_QA_ARTIFACTS){
  const dir=process.env.TAS_STUDIO_QA_ARTIFACTS;await mkdir(dir,{recursive:true});
  await game.locator('[data-bridge-outcome="wrong"]').scrollIntoViewIfNeeded();
  await p.screenshot({path:join(dir,'student-proof-bridge-mobile.png'),animations:'disabled'});
  const viewport=p.viewportSize();await p.setViewportSize({width:1280,height:1080});
  await game.locator('[data-bridge-outcome="wrong"]').scrollIntoViewIfNeeded();
  await p.screenshot({path:join(dir,'student-proof-bridge.png'),animations:'disabled'});
  if(viewport)await p.setViewportSize(viewport);
 }
 assert.equal(await button(game,'Завершить мост').isEnabled(),false);
 await button(game,'Подсказка').click();await game.locator('[data-bridge-outcome="hint"]').waitFor();
 assert.equal((await audio()).tones.length,1,'hints are silent');
 await button(game,'Выбрать другое утверждение').click();
 const moves=[
  ['ratio',['medians'],'centroid'],['half',['ratio','given'],'substitution'],['mid',['medians'],'median-def'],
  ['equal',['half','mid'],'segments'],['circle',['equal','mid'],'circle-def'],['goal',['circle'],'thales']
 ];
 for(const [claim,premises,rule] of moves){
  await choose(claim);for(const id of premises)await premise(id);await reason(rule);
  if(claim==='ratio')await button(game,'Проверить связь').press('Enter');else await check();
  await game.locator('[data-bridge-step="'+claim+'"]').waitFor();
 }
 assert.equal(await game.locator('[data-bridge-step]').count(),6);
 assert.equal((await audio()).created,1);assert.deepEqual((await audio()).tones,[{frequency:245,type:'triangle'},...Array.from({length:6},()=>({frequency:660,type:'sine'}))]);
 assert.equal(await button(game,'Завершить мост').isEnabled(),true);
 await button(game,'Завершить мост').click();await game.getByText(/Мост построен. Все цели доказаны!/).waitFor();
 assert.equal((await audio()).tones.length,7,'finish is silent');
 if(process.env.TAS_STUDIO_QA_ARTIFACTS){
  const dir=process.env.TAS_STUDIO_QA_ARTIFACTS;await mkdir(dir,{recursive:true});
  await game.getByText(/Мост построен/).scrollIntoViewIfNeeded();
  await p.screenshot({path:join(dir,'student-proof-bridge-result.png'),animations:'disabled'});
 }
 assert.equal(calls.length,9);assert.equal(writes.length,1);assert.equal(attempt,null);
 await p.reload();await game.getByText(/Мост построен. Все цели доказаны!/).waitFor();assert.equal(calls.length,9);assert.deepEqual(await audio(),{created:0,tones:[]},'durable read is silent');
 await detail.getByRole('textbox',{name:'Вычислите 2 + 3.',exact:true}).fill('5');
 await button(detail,'Сдать урок').click();await button(p,'Подтвердить сдачу').click();
 await detail.getByRole('heading',{name:'Результат: 1 из 1'}).waitFor();
 assert.equal(attempt.points,1);assert.equal(attempt.maxPoints,1);assert.equal(writes.length,2);assert.deepEqual(await audio(),{created:0,tones:[]},'official grade does not replay game feedback');
 await p.reload();await game.getByText(/Мост построен. Все цели доказаны!/).waitFor();assert.equal(calls.length,9);assert.deepEqual(await audio(),{created:0,tones:[]},'durable read is silent');
 const sizes=await detail.evaluate(el=>({page:document.documentElement.clientWidth,body:document.body.scrollWidth,detail:el.scrollWidth}));assert(sizes.body<=sizes.page+1,JSON.stringify(sizes));
 assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS native Proof Bridge canonical teacher author/assignment, alternate EGE proof path, wrong premise, hint, exact retry, durable re-open, separate official grade, confirmed prove-only audio with keyboard, silent hint/finish/read/replay, 390px. Synthetic HTTP + AudioContext fixture.');
}finally{await browser?.close();await f.close();}
