import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile,mkdir} from 'node:fs/promises';
import {join} from 'node:path';
import {makeIntegrationFixture,dimensions} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
// Actual manifest-pinned cabinets, synthetic authenticated transport only.
// Independent C# reducer and PostgreSQL HTTP tests verify authoritative state.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),stamp='2026-12-31T00:00:00Z';
const id='00009980-0000-4000-8000-000000009980',attemptId='00009981-0000-4000-8000-000000009981';
const {cases}=JSON.parse(await readFile(new URL('../tests/Platform.Api.IntegrationTests/Fixtures/studio-math-sort.json',import.meta.url)));
const title='QA: Математическая сортировка',all=cases.find(x=>x.id==='power-structures').definition,one=cases.find(x=>x.id==='equation-methods').definition;
const make=(block,d)=>{const {version,rules,explanation,...config}=d;return {id:block,type:'math-sort',version,config,rubric:{rules,explanation}};};
const publicBlock=(block,d)=>({id:block,type:'math-sort',version:1,config:{title:d.title,mode:d.mode,cardCount:d.cards.length,bucketCount:d.buckets.length}});
const q={id:'q',type:'numeric-question',version:1,config:{prompt:'Вычислите 2 + 3.'}};
const teacherDoc={schemaVersion:1,title,pages:[{id:'p0',blocks:[{...q,rubric:{correctAnswer:5,tolerance:0}},make('sort-all',all)]},{id:'p1',blocks:[make('sort-one',one)]}]};
const studentDoc={schemaVersion:1,title,pages:[{id:'p0',blocks:[q,publicBlock('sort-all',all)]},{id:'p1',blocks:[publicBlock('sort-one',one)]}]};
const teacherRoot='teacher/studio/lessons',assignRoot='teacher/studio/assignments',studentRoot='student/studio/assignments';
const relative=url=>url.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const expectedAll=[['place','card-01',['nested'],undefined],['place','card-02',['product','quotient'],undefined],['hint','card-01',undefined,undefined],['correct','card-01',undefined,'a'],['correct','card-01',undefined,'b'],['place','card-01',['product','nested'],undefined],...all.rules.slice(2).map(r=>['place',r.cardId,r.acceptedPlacements[0],undefined]),['finish',undefined,undefined,undefined]];
const expectedOne=[...one.rules.map((r,i)=>['place',r.cardId,i===3?['discriminant']:r.acceptedPlacements[0],undefined]),['finish',undefined,undefined,undefined]];
const games=new Map([['sort-all',{d:all,expected:expectedAll,calls:[]}],['sort-one',{d:one,expected:expectedOne,calls:[]}]]),bad=[],errors=[],writes=[],reads=[];
let assignment=null,attempt=null,browser,lost=false,currentPage;
function stateAt(game){
 const {version,rules,explanation,cards,...config}=game.d,states=cards.map(c=>({...c,phase:'unplaced',placedBucketIds:[],remediation:null,mistakes:0,feedback:null}));
 let mistakes=0,hintsUsed=0,lastOutcome=null,feedback=null,completed=false;
 for(const c of game.calls.at(-1)?.commands??[]){
  if(c.kind==='finish'){assert(states.every(x=>x.phase==='placed'));completed=true;lastOutcome='finished';feedback=explanation;continue;}
  const r=rules.find(x=>x.cardId===c.cardId),s=states.find(x=>x.id===c.cardId);
  if(c.kind==='place'){
   assert.equal(s.phase,'unplaced');if(r.acceptedPlacements.some(set=>set.length===c.bucketIds.length&&set.every(x=>c.bucketIds.includes(x)))){s.phase='placed';s.placedBucketIds=config.buckets.filter(b=>c.bucketIds.includes(b.id)).map(b=>b.id);feedback=r.explanation;lastOutcome='correct';}
   else{s.phase='remedial';s.remediation={prompt:r.correction.prompt,choices:r.correction.choices};s.mistakes++;mistakes++;feedback=r.hint;lastOutcome='wrong';}
  }else if(c.kind==='correct'){
   assert.equal(s.phase,'remedial');if(c.choiceId===r.correction.correctChoiceId){s.phase='unplaced';s.remediation=null;feedback=r.correction.explanation+' Теперь заново распредели исходную карточку.';lastOutcome='correct';}
   else{s.mistakes++;mistakes++;feedback=r.correction.hint;lastOutcome='wrong';}
  }else if(c.kind==='hint'){hintsUsed++;feedback=s.phase==='remedial'?r.correction.hint:r.hint;lastOutcome='hint';}else assert.fail(c.kind);
  s.feedback=feedback;
 }
 return {...config,cards:states,moves:game.calls.length,mistakes,hintsUsed,lastOutcome,feedback,completed};
}
async function dispatch(route){
 const req=route.request(),u=new URL(req.url()),path=relative(u),method=req.method();
 if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))bad.push('unexpected origin '+u.hostname);return route.abort('blockedbyclient');}
 if(!path.includes('/studio/'))return route.continue();
 const teacher=req.headers().authorization==='Bearer synthetic-qa-north',learner=req.headers().authorization==='Bearer synthetic-qa-pupil';
 const reply=(status,json)=>{if(learner)assert.doesNotMatch(JSON.stringify(json),/"(?:rubric|rules|acceptedPlacements|correctChoiceId|explanation|correctAnswer|tolerance)"/);return route.fulfill({status,json,headers:{'cache-control':'no-store'}});};
 try{
  if(path.startsWith('teacher/')&&!teacher||path.startsWith('student/')&&!learner)return reply(403,{code:'forbidden'});
  if(method==='GET'&&path===teacherRoot)return reply(200,[{id,title,draftRevision:1,latestVersion:1,updatedAt:stamp}]);
  if(method==='GET'&&path===teacherRoot+'/'+id)return reply(200,{id,title,draftRevision:1,latestVersion:1,updatedAt:stamp,document:teacherDoc});
  if(method==='GET'&&path===teacherRoot+'/'+id+'/versions/1')return reply(200,{id,version:1,sourceDraftRevision:1,publishedAt:stamp,document:teacherDoc});
  if(method==='GET'&&path===assignRoot)return reply(200,{items:assignment?[assignment]:[],nextOffset:null});
  if(method==='PUT'&&path.startsWith(assignRoot+'/')){const body=req.postDataJSON();assert.equal(assignment,null);assert.equal(body.studioLessonId,id);assert.equal(body.version,1);assert.equal(body.recipientMembershipId,dimensions.memberId);assert.equal(body.classId,dimensions.classId);assert.equal(body.classKind,'individual');assignment={id:path.slice(assignRoot.length+1),...body,lessonId:null,createdAt:stamp};writes.push(body);return reply(201,assignment);}
  if(method==='GET'&&path==='student/studio/sessions')return reply(200,[]);
  if(method==='GET'&&path===studentRoot)return reply(200,{items:assignment?[{id:assignment.id,title,version:1,createdAt:stamp,status:attempt?'submitted':'assigned'}]:[],nextOffset:null});
  if(assignment&&path===studentRoot+'/'+assignment.id&&method==='GET')return reply(200,{id:assignment.id,title,version:1,document:studentDoc,attempt});
  // Dedicated formative fixture: the protected bank sidecar is intentionally off.
  // Admit only the exact own-assignment read probe, never a bank write.
  if(assignment&&path===studentRoot+'/'+assignment.id+'/bank-assessment'&&method==='GET')return reply(404,{code:'bank_assessment_unavailable'});
  const block=assignment&&path.startsWith(studentRoot+'/'+assignment.id+'/games/math-sort/')?path.split('/').at(-2):null,game=games.get(block);
  if(game){
   if(method==='GET'){reads.push({block,moves:game.calls.length});return reply(200,{commands:game.calls.at(-1)?.commands??[],state:stateAt(game)});}
   if(attempt||method!=='POST')return reply(409,{code:'already_submitted'});
   const body=req.postDataJSON();assert.deepEqual(Object.keys(body),['commands']);
   if(lost){assert.equal(block,'sort-all');assert.deepEqual(body,game.calls.at(-1),'exact lost-response retry');lost=false;return reply(200,stateAt(game));}
   assert.equal(body.commands.length,game.calls.length+1);assert.deepEqual(body.commands.slice(0,-1),game.calls.at(-1)?.commands??[]);
   assert.deepEqual(body.commands.map(c=>[c.kind,c.cardId,c.bucketIds,c.choiceId]),game.expected.slice(0,body.commands.length));assert.equal(new Set(body.commands.map(c=>c.operationId)).size,body.commands.length);
   for(const c of body.commands)assert.match(c.operationId,/^[a-f0-9-]{36}$/i);
   game.calls.push(structuredClone(body));if(block==='sort-all'&&game.calls.length===1){lost=true;return reply(503,{code:'temporary_after_commit'});}
   return reply(200,stateAt(game));
  }
  if(assignment&&path===studentRoot+'/'+assignment.id+'/attempt'&&method==='POST'){
   const body=req.postDataJSON();assert.equal(games.get('sort-all').calls.length,expectedAll.length);assert.equal(games.get('sort-one').calls.length,expectedOne.length);assert.equal(body.submit,true);assert.equal(body.expectedRevision,0);assert.deepEqual(body.answers,[{blockId:'q',value:5}]);assert.equal(attempt,null);attempt={id:attemptId,revision:1,status:'submitted',answers:body.answers,submittedAt:stamp,points:1,maxPoints:1};writes.push(body);return reply(200,attempt);
  }
  assert.fail('Unexpected Studio request '+method+' '+path);
 }catch(e){bad.push(String(e));return reply(500,{code:'test_contract_error'});}
}
async function open(role,size,hash=''){
 const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:size,...(size.width<=390?{hasTouch:true,isMobile:true,deviceScaleFactor:1}:{}),reducedMotion:'reduce',serviceWorkers:'block'});await context.route('**/*',dispatch);await context.addCookies([{name:role==='teacher'?'qa_teacher':'qa_student',value:role==='teacher'?'north':'1',url:f.origin,httpOnly:true}]);
 if(role==='student')await context.addInitScript(()=>{
  window.__sortAudio={created:0,tones:[]};const context=function(){window.__sortAudio.created++;this.state='running';this.currentTime=1;this.destination={};};context.prototype.resume=function(){return Promise.resolve();};context.prototype.createOscillator=function(){const values={frequency:0,type:''};return {get type(){return values.type;},set type(v){values.type=v;},frequency:{setValueAtTime(v){values.frequency=v;},linearRampToValueAtTime(){}},connect(){},disconnect(){},start(){window.__sortAudio.tones.push({...values});},stop(){}};};context.prototype.createGain=function(){return {gain:{value:0,setValueAtTime(){},linearRampToValueAtTime(){},exponentialRampToValueAtTime(){}},connect(){},disconnect(){}};};Object.defineProperty(window,'AudioContext',{value:context,configurable:true});
 });
 const p=await context.newPage();currentPage=p;p.setDefaultTimeout(15000);p.on('pageerror',e=>errors.push(String(e)));await p.goto(f.url+role+'.html'+hash);
 const shell=p.locator('[data-tas-react-shell][data-cabinet-role="'+role+'"]'),retry=p.getByRole('button',{name:'Повторить',exact:true});await shell.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await shell.waitFor();return {context,p};
}
const button=(root,name)=>root.getByRole('button',{name,exact:true});
const card=(game,id)=>game.locator('[data-sort-card="'+id+'"]');const target=(game,id)=>game.locator('[data-sort-target="'+id+'"]');
const placed=(game,id)=>game.locator('[data-sort-placed="'+id+'"]').first();
async function capture(p,name,locator){if(!process.env.TAS_STUDIO_QA_ARTIFACTS)return;const dir=process.env.TAS_STUDIO_QA_ARTIFACTS;await mkdir(dir,{recursive:true});if(locator)await locator.scrollIntoViewIfNeeded();await p.screenshot({path:join(dir,name),animations:'disabled'});}
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const {context:tctx,p:t}=await open('teacher',{width:1440,height:900});await t.locator('[data-cabinet-nav="studio"]').click();
 const studio=t.locator('[data-tas-studio]');await button(studio,'Открыть: '+title).click();await button(studio,'Изменить этап').click();const inspector=studio.locator('[data-studio-author-block="sort-all"]');await inspector.getByRole('button',{name:'Настроить блок 2'}).click();await inspector.getByLabel('Название сортировки').waitFor();assert.equal(await inspector.getByLabel('Название сортировки').inputValue(),all.title);await inspector.getByText('Корзины и критерии',{exact:true}).waitFor();
 await button(studio,'Назначить ученику').click();const dialog=t.getByRole('dialog',{name:'Назначить урок ученику',exact:true});await chooseSelect(dialog.getByRole('combobox',{name:'Опубликованная версия'}),'1');await chooseSelect(dialog.getByRole('combobox',{name:'Класс'}),'individual:'+dimensions.classId);await chooseSelect(dialog.getByRole('combobox',{name:'Ученик'}),dimensions.memberId);await button(dialog,'Назначить урок').click();await studio.getByText('Урок назначен. Версия 1.',{exact:true}).waitFor();assert(assignment);await tctx.close();
 let {context,p}=await open('student',{width:1280,height:1080},'#studio-assignment='+assignment.id);
 const detail=()=>p.locator('[data-tas-studio-assignment-id="'+assignment.id+'"]');const game=()=>detail().locator('[data-studio-block="math-sort"]');const audio=()=>p.evaluate(()=>window.__sortAudio);
 await detail().getByRole('button',{name:'Звуки проверки',exact:true}).waitFor();await card(game(),'card-01').waitFor();assert.deepEqual(await audio(),{created:0,tones:[]});
 // Actual same-board HTML drag, then full-set submission. A subset is not enough.
 await p.evaluate(()=>{window.__sortDragEvents=[];for(const event of ['dragstart','dragenter','dragover','drop','dragend'])document.addEventListener(event,e=>window.__sortDragEvents.push({kind:event,card:e.target.closest?.('[data-sort-card]')?.getAttribute('data-sort-card'),bucket:e.target.closest?.('[data-sort-bucket]')?.getAttribute('data-sort-bucket'),data:event==='drop'||event==='dragstart'?e.dataTransfer?.getData('text/plain'):undefined}),true);});
 const source=card(game(),'card-01'),destination=game().locator('[data-sort-bucket="nested"]');await destination.scrollIntoViewIfNeeded();
 // Real pointer input, not a synthetic drop event. Ensure both endpoints are
 // visible and use consecutive moves so the browser emits dragover before up.
 await source.scrollIntoViewIfNeeded();const from=await source.boundingBox(),to=await destination.boundingBox();assert(from&&to);
 const start={x:from.x+14,y:from.y+14},end={x:to.x+18,y:to.y+18};assert(start.y>=0&&end.y>=0&&start.y<1080&&end.y<1080);
 await p.mouse.move(start.x,start.y);await p.mouse.down();await p.mouse.move(start.x+8,start.y+8,{steps:4});await p.mouse.move(end.x,end.y,{steps:12});await p.mouse.move(end.x+2,end.y+2);await p.mouse.up();
 try{await p.waitForFunction(()=>document.querySelector('[data-sort-target="nested"]')?.getAttribute('aria-pressed')==='true',null,{timeout:3000});}catch(e){console.error('Drag trace:',await p.evaluate(()=>window.__sortDragEvents));await capture(p,'math-sort-drag-debug.png',destination);throw e;}
 assert.equal(await target(game(),'nested').getAttribute('aria-pressed'),'true');await game().locator('[data-sort-check]').click();await game().getByRole('alert').getByText(/Ход не подтверждён/).waitFor();assert.deepEqual((await audio()).tones,[]);
 await button(game(),'Повторить отправку').click();await game().locator('[data-sort-remedial="card-01"]').waitFor();assert.deepEqual((await audio()).tones,[{frequency:245,type:'triangle'}]);await capture(p,'student-math-sort.png',game().locator('[data-sort-bucket="nested"]'));
 assert.equal(await button(game(),'Завершить сортировку').isEnabled(),false);
 // Keyboard chooses another card while the original still needs correction.
 await card(game(),'card-02').press('Enter');await target(game(),'product').press('Space');await target(game(),'quotient').press('Enter');await game().locator('[data-sort-check]').press('Enter');await placed(game(),'card-02').waitFor();assert.equal(await game().locator('[data-sort-remedial="card-01"]').count(),1);assert.deepEqual((await audio()).tones,[{frequency:245,type:'triangle'},{frequency:660,type:'sine'}]);
 await p.reload();await game().locator('[data-sort-remedial="card-01"]').waitFor();await placed(game(),'card-02').waitFor();assert.deepEqual(await audio(),{created:0,tones:[]});
 await context.close();({context,p}=await open('student',{width:390,height:844},'#studio-assignment='+assignment.id));await game().locator('[data-sort-remedial="card-01"]').waitFor();await placed(game(),'card-02').waitFor();assert.deepEqual(await audio(),{created:0,tones:[]},'reopen is silent');assert(await p.evaluate(()=>navigator.maxTouchPoints>0));assert(await p.evaluate(()=>document.documentElement.clientWidth)<=391);
 const remedial=()=>game().locator('[data-sort-remedial="card-01"]');await button(remedial(),'Подсказка к исправлению').click();await game().locator('[data-sort-outcome="hint"]').waitFor();assert.deepEqual((await audio()).tones,[]);
 await remedial().locator('[data-sort-correction="a"]').click();await game().locator('[data-sort-outcome="wrong"]').waitFor();await remedial().locator('[data-sort-correction="b"]').click();await card(game(),'card-01').waitFor();assert.equal(await remedial().count(),0);assert.equal(await placed(game(),'card-01').count(),0,'repair cannot sort original');
 await card(game(),'card-01').tap();assert.equal(await game().getAttribute('data-sort-compact-active'),'true');assert.equal(await game().locator('[data-sort-card]').count(),1);await target(game(),'product').tap();await target(game(),'nested').tap();await game().locator('[data-sort-check]').tap();await placed(game(),'card-01').waitFor();assert.equal(await game().locator('[data-sort-placed="card-01"]').count(),2);assert.equal(await game().getAttribute('data-sort-compact-active'),'false');assert.equal(await game().locator('[data-sort-card]').count(),6);
 for(const r of all.rules.slice(2)){await card(game(),r.cardId).tap();if(r.cardId==='card-03')await capture(p,'student-math-sort-mobile.png',game().locator('[data-sort-bucket="nested"]'));for(const b of r.acceptedPlacements[0])await target(game(),b).tap();await game().locator('[data-sort-check]').tap();await placed(game(),r.cardId).waitFor();}
 const soundsBefore=(await audio()).tones.length;assert.equal(soundsBefore,9);assert.deepEqual((await audio()).tones,[{frequency:245,type:'triangle'},...Array.from({length:8},()=>({frequency:660,type:'sine'}))]);await button(game(),'Завершить сортировку').click();await game().getByText('Все карточки распределены!',{exact:true}).waitFor();assert.equal((await audio()).tones.length,soundsBefore,'finish silent');assert.equal(games.get('sort-all').calls.length,expectedAll.length);assert.equal(attempt,null);
 await button(detail(),'Страница 2').click();await card(game(),'card-01').waitFor();
 // The fourth quadratic has three valid authored methods. Choose the third.
 for(const [kind,id,bs] of expectedOne.filter(x=>x[0]==='place')){await card(game(),id).tap();await target(game(),bs[0]).tap();await placed(game(),id).waitFor();}
 await button(game(),'Завершить сортировку').click();await game().getByText('Все карточки распределены!',{exact:true}).waitFor();assert.equal(games.get('sort-one').calls.length,expectedOne.length);assert.equal((await audio()).tones.length,17,'eight confirmed alternatives and no finish tone');assert.equal(await game().locator('[data-sort-bucket="discriminant"] [data-sort-placed="card-04"]').count(),1);
 await capture(p,'student-math-sort-result.png',game().locator('[data-sort-completed=true]').or(game().getByText('Все карточки распределены!',{exact:true})).first());
 await p.reload();await game().getByText('Все карточки распределены!',{exact:true}).waitFor();assert.deepEqual(await audio(),{created:0,tones:[]});await button(detail(),'Страница 2').click();await game().getByText('Все карточки распределены!',{exact:true}).waitFor();assert.deepEqual(await audio(),{created:0,tones:[]});
 await button(detail(),'Страница 1').click();await detail().getByRole('textbox',{name:'Вычислите 2 + 3.',exact:true}).fill('5');await button(detail(),'Сдать урок').click();await button(p,'Подтвердить сдачу').click();await detail().getByRole('heading',{name:'Результат: 1 из 1'}).waitFor();assert.equal(attempt.points,1);assert.equal(attempt.maxPoints,1);assert.equal(writes.length,2);assert.deepEqual(await audio(),{created:0,tones:[]});
 await p.reload();await game().getByText('Все карточки распределены!',{exact:true}).waitFor();assert.deepEqual(await audio(),{created:0,tones:[]});
 const sizes=await detail().evaluate(el=>({page:document.documentElement.clientWidth,body:document.body.scrollWidth,detail:el.scrollWidth}));assert(sizes.body<=sizes.page+1,JSON.stringify(sizes));
 assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);console.log('PASS native MathSort canonical teacher author/assignment, actual drag/drop + keyboard + 390px genuine touch taps and compact selected-card board, full property sets, independent correction, alternative valid category, exact retry, dual durable decks, separate grade and confirmed-only audio. Synthetic HTTP + AudioContext fixture.');
}catch(error){console.error('Fixture failures:',bad,errors,f.failures);console.error('Accepted lengths:',[...games].map(([key,g])=>[key,g.calls.length]),'Reads:',reads);if(currentPage){console.error('Current URL:',currentPage.url());console.error('Visible body:',(await currentPage.locator('body').innerText()).slice(0,3500));await capture(currentPage,'math-sort-browser-debug.png').catch(()=>{});}throw error;}finally{await browser?.close();await f.close();}
