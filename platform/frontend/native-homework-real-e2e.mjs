import assert from 'node:assert/strict';
import {randomUUID,createHash} from 'node:crypto';
import {mkdir,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {execFileSync} from 'node:child_process';
import {registerPupil} from '../test-fixtures/student-password.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const api=process.env.TAS_REAL_API;
assert.equal(api,'http://127.0.0.1:18081');
assert.equal(process.env.GITHUB_ACTIONS,'true');
assert.equal(process.env.POSTGRES_DB,'platform_tests');
assert.equal(process.env.POSTGRES_USER,'platform_tests');
assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-homework-qa-[0-9]+-[0-9a-f]{8}$/);
assert.ok(process.env.TAS_REAL_TEST_PASSWORD?.length>=16);
const output=process.env.TAS_SCREENSHOT_DIR;
assert.ok(output);await mkdir(output,{recursive:true});
const canonical='/board-pilot/cabinet/';
const dist=new URL('./react-cabinets-dist/',import.meta.url);
const manifest=JSON.parse(await readFile(new URL('react-cabinets.manifest.json',dist),'utf8'));
const assets=new Map();
for(const entry of manifest.files){
 assert.match(entry.fileName,/^[a-zA-Z0-9._-]+$/);
 const bytes=await readFile(new URL(entry.fileName,dist));
 assert.equal(bytes.length,entry.bytes);
 assert.equal(createHash('sha256').update(bytes).digest('hex'),entry.sha256);
 assets.set(entry.fileName,bytes);
}
assert.ok(assets.has('teacher-react.mjs')&&assets.has('student-react.mjs'));
const mime={mjs:'text/javascript',js:'text/javascript',css:'text/css',woff2:'font/woff2',woff:'font/woff',svg:'image/svg+xml',webp:'image/webp',png:'image/png',txt:'text/plain'};
async function call(path,token,body,expected=200,method=body?'POST':'GET'){
 const r=await fetch(api+'/api/v1/'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined,redirect:'manual'});
 const accepted=Array.isArray(expected)?expected:[expected];
 assert.ok(accepted.includes(r.status),method+' '+path+' status '+r.status+' expected '+accepted.join('/'));
 const text=await r.text();return text?JSON.parse(text):null;
}
const study={};
for(const side of ['north','south']){
 const workspace='tas-homework-qa-'+side,email='homework-qa-'+side+'@example.invalid';
 const {accessToken:token}=await call('teacher-sessions',null,{workspace,email,password:process.env.TAS_REAL_TEST_PASSWORD});
 const [program]=await call('teacher/programs',token);assert.ok(program);
 const pupils=[];
 for(let i=1;i<=(side==='north'?2:1);i++){
  const pupil=await call('teacher/students',token,{requestId:randomUUID(),programId:program.id,studentName:'QA '+side+' ученик '+i},201);
  const individual=await call('teacher/classes',token,{requestId:randomUUID(),studentMembershipId:pupil.membershipId,title:'QA '+side+' class '+i,durationMinutes:60},201);
  const registered=await registerPupil(call,token,individual.id);
  pupils.push({...pupil,individual,credentials:registered.credentials,token:registered.session.accessToken});
 }
 const group=side==='north'?await call('teacher/groups',token,{requestId:randomUUID(),title:'QA группа',memberIds:pupils.map(p=>p.membershipId),durationMinutes:60},201):null;
 study[side]={workspace,email,token,program,pupils,group};
}
const {north,south}=study;
const [alice,bob]=north.pupils;const [outsider]=south.pupils;
const path='homework/native/assignments';
const teacher='teacher/'+path;
const tasks='teacher/homework/native/tasks';
const bank=await call('teacher/practice/tasks?'+new URLSearchParams({exam:'ОГЭ',subject:'Математика',limit:'100'}),north.token);
assert.equal(bank.items.length,18,'all synthetic bank tasks present');
// Pin one family deterministically using its source identifiers, not random order.
const pin=(f,n)=>{const t=bank.items.find(t=>t.sourceId==='fixture-'+f+'-'+n);assert.ok(t);return {taskId:t.id,revision:t.revision};};
const p6=pin(1,6),p7=pin(1,7),p8=pin(1,8);
const denied=[403,404];
const privateMarker=/QA_PRIVATE_SOLUTION_|"accepted"\s*:|"acceptedTables"\s*:/;
const noLeak=x=>assert.doesNotMatch(JSON.stringify(x),privateMarker,'no private answer or rubric before policy allows reveal');
const work=(id,token)=>call(path+'/'+id+'/work',token);
const tWork=(id,token=north.token)=>call(teacher+'/'+id+'/work',token);
const policy={timerMinutes:null,allowLate:false,allowResubmission:true,reveal:'afterSubmission'};
const start=(id,token,operationId=randomUUID())=>call(path+'/'+id+'/start',token,{operationId},[200,201]);
const draft=(id,token,version,itemId,values,operationId=randomUUID(),expected=[200,201])=>call(path+'/'+id+'/draft',token,{operationId,version,itemId,...values},expected,'PUT');
const submit=(id,token,version,submissionId=randomUUID(),expected=[200,201])=>call(path+'/'+id+'/submit',token,{submissionId,version},expected);
async function makeTask(title,items,p=policy){
 return call(tasks,north.token,{requestId:randomUUID(),programId:north.program.id,title,prompt:'QA synthetic native homework',items,policy:p},201);
}
async function assign(task,pupil,deadlineAt=new Date(Date.now()+3600000).toISOString()){
 const body={requestId:randomUUID(),taskId:task.id,membershipIds:[pupil.membershipId],deadlineHours:24,deadlineAt,individualClassId:pupil.individual.id};
 const route='teacher/homework/native/context-assignments';
 const ids=await call(route,north.token,body,201);
 const again=await call(route,north.token,body,200);assert.deepEqual(again,ids);
 assert.equal(ids.length,1);return ids[0];
}
function attemptVersion(w){assert.ok(Number.isInteger(w.attempt.version));return w.attempt.version;}
async function poll(fn,predicate,label){
 const deadline=Date.now()+15000;let value;
 do{value=await fn();if(predicate(value))return value;await new Promise(r=>setTimeout(r,150));}while(Date.now()<deadline);
 throw new Error('Timed out: '+label);
}
const browser=await chromium.launch({headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[],failures=[];
async function phase(name,fn){try{await fn();}catch(e){failures.push(name);console.error('FAIL '+name+': '+e.message);}}
async function tab(role){
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 // Canonical candidate entry and exact manifest bytes; only React static assets
 // are locally fulfilled because the production-only admission is not enabled
 // in IntegrationTests. Every API call, login and write reaches true ASP.NET.
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());
  if(u.origin!==api)return r.abort('blockedbyclient');
  if(u.pathname===canonical+role+'.html'&&r.request().method()==='GET'){
   const res=await r.fetch();assert.equal(res.status(),200);
   const html=await res.text(),marker='<meta charset="utf-8">';
   assert.ok(html.includes(marker));
   return r.fulfill({response:res,body:html.replace(marker,marker+'<meta name="tas-react-'+role+'" content="1">')});
  }
  if(u.pathname.startsWith(canonical+'react/')){
   const name=u.pathname.slice((canonical+'react/').length);
   const bytes=assets.get(name);assert.ok(bytes,'only exact candidate manifest assets');
   return r.fulfill({status:200,body:bytes,contentType:mime[name.split('.').at(-1)],headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
  }
  return r.continue();
 });
 const page=await ctx.newPage();page.setDefaultTimeout(20000);
 page.on('pageerror',e=>errors.push(e.name));
 return {ctx,page};
}
async function loginTeacher(page,t){
 await page.goto(api+canonical+'teacher.html?tas-view=homework');
 await page.getByLabel('Почта преподавателя',{exact:true}).fill(t.email);
 await page.getByLabel('Пароль',{exact:true}).fill(process.env.TAS_REAL_TEST_PASSWORD);
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 await page.locator('[data-tas-react-shell][data-cabinet-role="teacher"]').waitFor();
}
async function loginStudent(page,p){
 await page.goto(api+canonical+'student.html');
 await page.getByLabel('Логин',{exact:true}).fill(p.credentials.login);
 await page.getByLabel('Пароль',{exact:true}).fill(p.credentials.password);
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 await page.locator('[data-tas-react-shell][data-cabinet-role="student"]').waitFor();
}
async function go(page,route){
 const row=page.locator('[data-cabinet-nav="'+route+'"]');
 if(!await row.isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();
 await row.click();
 await page.locator('[data-tas-react-shell][data-cabinet-route="'+route+'"]').waitFor();
}
const audits=process.env.TAS_NATIVE_HOMEWORK_DESIGN_AUDIT==='1'?await import('./native-homework-design-audit.mjs'):null;
async function audit(page,label,root,themes=false){
 if(audits){try{await audits.auditHomeworkScreen(page,{label,artifactDir:output,root});if(themes)await audits.auditHomeworkThemes(page,{label,artifactDir:output,root});}catch(e){failures.push('design '+label);console.error('FAIL design '+label+': '+e.message);}}
 await page.screenshot({path:output+'/'+label+'.png'});
}
try{
 await phase('teacher and student browser',async()=>{
 // Require the real teacher composer to create a bank-backed assignment.
 const t=await tab('teacher');await loginTeacher(t.page,north);
 await go(t.page,'homework');
 await audit(t.page,'teacher-queue','[data-tas-react-shell]',true);
 await t.page.getByRole('button',{name:'Назначить ДЗ',exact:true}).click();
 const compose=t.page.getByRole('dialog',{name:'Назначить ДЗ'});
 await compose.waitFor();
 await chooseSelect(compose.getByLabel('Получатель',{exact:true}),alice.membershipId);
 await compose.getByRole('button',{name:'Далее: задание',exact:true}).click();
 await compose.getByLabel('Название задания',{exact:true}).fill('QA native bank homework');
 const builder=compose.locator('[data-tas-native-bank-builder]');
 await builder.waitFor();
 await builder.getByRole('button',{name:'Расширенный конструктор',exact:true}).click();
 await audit(t.page,'teacher-builder','[data-tas-native-bank-builder]');
 await chooseSelect(builder.getByLabel('Экзамен',{exact:true}),'ОГЭ');
 for(const [number,pin] of [[6,p6],[7,p7],[8,p8]]){
  await chooseSelect(builder.getByLabel('Номер',{exact:true}),String(number));
  await builder.locator('[data-tas-bank-task="'+pin.taskId+'"]').getByRole('button',{name:'Добавить',exact:true}).click();
 }
 const title='QA native bank homework';
 await compose.getByRole('button',{name:'Далее: срок',exact:true}).click();
 await chooseSelect(compose.getByLabel('Когда показать решения',{exact:true}),'afterSubmission');
 await audit(t.page,'teacher-settings','dialog[open]');
 const assigned=t.page.waitForResponse(r=>r.request().method()==='POST'&&/homework\/native\/(?:context-)?assignments$/.test(r.url()));
 await compose.getByRole('button',{name:'Создать и назначить',exact:true}).click();
 assert.ok((await assigned).ok());
 await compose.waitFor({state:'hidden'});
 const row=(await call(teacher,north.token)).find(x=>x.title===title&&x.membershipId===alice.membershipId);
 assert.ok(row,'teacher UI must create the exact persisted assignment');
 const id=row.id;
 const before=await work(id,alice.token);assert.equal(before.items.length,3);noLeak(before);
 assert.equal(before.items[0].taskId??p6.taskId,p6.taskId);
 await call(path+'/'+id+'/work',null,undefined,401);
 await call(path+'/'+id+'/work',bob.token,undefined,denied);
 await call(path+'/'+id+'/work',outsider.token,undefined,denied);
 await call(teacher+'/'+id+'/work',south.token,undefined,denied);
 await call(teacher+'/'+id+'/work',alice.token,undefined,denied);
 assert.equal((await call(path,bob.token)).some(x=>x.id===id),false);
 assert.equal((await call(path,outsider.token)).some(x=>x.id===id),false);
 assert.equal((await call(teacher,south.token)).some(x=>x.id===id),false);
 await call('student/practice/tasks/'+p6.taskId+'/solution?revision=1',alice.token,undefined,denied);
 await call('student/practice/tasks/'+p6.taskId+'/solution',alice.token,undefined,denied);
 await call('student/practice/tasks/'+p6.taskId+'/check',alice.token,{revision:1,answer:'8'},denied);
 console.log('PASS teacher bank assignment, two-tenant and peer IDOR, private solution/check denied');

 // Edit actual answer and drawing, wait for persisted API state, and reload.
 const s=await tab('student');await loginStudent(s.page,alice);await go(s.page,'works');
 const cardById=s.page.locator('[data-testid="native-homework-card"][data-assignment-id="'+id+'"]');
 await cardById.getByTestId('native-homework-open').click();
 const player=s.page.getByTestId('native-homework-workspace');await player.waitFor();
 const answer=player.getByTestId('native-homework-answer');
 await answer.fill('8');
 await poll(()=>work(id,alice.token),w=>w.items[0].draft?.answer==='8','answer autosave');
 const board=player.getByTestId('native-homework-board');
 const svg=board.locator('svg[tabindex]').first();await svg.waitFor();const bounds=await svg.boundingBox();assert.ok(bounds);
 await s.page.mouse.move(bounds.x+bounds.width*.25,bounds.y+bounds.height*.25);
 await s.page.mouse.down();await s.page.mouse.move(bounds.x+bounds.width*.50,bounds.y+bounds.height*.55,{steps:10});await s.page.mouse.up();
 const saved=await poll(()=>work(id,alice.token),w=>w.items[0].draft?.drawing?.strokes?.length>0,'drawing autosave');
 noLeak(saved);
 await audit(s.page,'student-player','[data-testid="native-homework-workspace"]',true);
 await s.page.reload();await s.page.locator('[data-tas-react-shell][data-cabinet-role="student"]').waitFor();
 await go(s.page,'works');if(!await player.isVisible())await cardById.getByTestId('native-homework-open').click();
 await answer.waitFor();assert.equal(await answer.inputValue(),'8');
 const reloaded=await work(id,alice.token);assert.deepEqual(reloaded.items[0].draft,saved.items[0].draft);
 await player.getByTestId('native-homework-next').click();
 await player.locator('[data-native-choice][value="10"]').check();
 await poll(()=>work(id,alice.token),w=>w.items[1].draft?.answer==='10','choice autosave');
 await player.getByTestId('native-homework-submit').click();
 const submitted=await poll(()=>work(id,alice.token),w=>!!w.attempt.submittedAt,'partial submit');
 assert.ok(submitted.items[0].result?.correct===true,'auto correct');
 assert.equal(submitted.items[1].result.correct,false,'wrong choice is incorrect');
 assert.ok(!submitted.items[2].draft?.answer,'partial submission with manual item blank allowed');
 await player.getByTestId('native-homework-item-result').getByText('Неверно',{exact:true}).waitFor();
 await player.locator('[data-item-id="'+submitted.items[0].itemId+'"]').click();
 await player.getByTestId('native-homework-item-result').getByText('Верно',{exact:true}).waitFor();
 await audit(s.page,'student-results','[data-testid="native-homework-workspace"]');
 await call(path+'/'+id+'/draft',bob.token,{operationId:randomUUID(),version:attemptVersion(saved),itemId:saved.items[0].itemId,answer:'attacker'},denied,'PUT');
 await call('homework/native/submissions',alice.token,{submissionId:randomUUID(),assignmentId:id,answer:'legacy bypass'},[400,409]);
 assert.deepEqual((await work(id,alice.token)).items[0].draft,saved.items[0].draft);
 // Review exact assignment in teacher queue, preserve pupil ink, add a distinct overlay.
 await t.page.reload();await t.page.locator('[data-tas-react-shell][data-cabinet-role="teacher"]').waitFor();await go(t.page,'homework');
 const reviewCard=t.page.locator('li[data-tas-homework-card]').filter({hasText:title});
 await reviewCard.locator('button.tas-dz-card').click();
 const review=t.page.locator('[data-tas-structured-review]');await review.waitFor();
 await review.getByRole('navigation',{name:'Задания работы'}).getByRole('button',{name:/№ 6/}).click();
 const overlay=review.getByRole('img',{name:'Рукописное решение и замечания'});const tb=await overlay.boundingBox();assert.ok(tb);
 await t.page.mouse.move(tb.x+tb.width*.18,tb.y+tb.height*.15);await t.page.mouse.down();await t.page.mouse.move(tb.x+tb.width*.62,tb.y+tb.height*.2,{steps:10});await t.page.mouse.up();
 await review.getByLabel('Комментарий учителя').fill('QA annotation');
 await review.getByRole('button',{name:'Сохранить проверку'}).click();
 const annotated=await poll(()=>tWork(id),w=>w.items[0].result?.teacherDrawing?.strokes?.length>0,'teacher annotation');
 assert.deepEqual(annotated.items[0].draft.drawing,saved.items[0].draft.drawing,'teacher overlay must not replace student ink');
 await review.getByRole('navigation',{name:'Задания работы'}).getByRole('button',{name:/№ 8/}).click();
 await review.getByRole('button',{name:'Неверно',exact:true}).click();
 await review.getByLabel('Комментарий учителя').fill('QA manual blank');
 await review.getByRole('button',{name:'Сохранить проверку'}).click();
 const graded=await poll(()=>tWork(id),w=>w.scorePercent===33,'final score after teacher review');
 assert.equal(graded.items[2].result.correct,false);
 await audit(t.page,'teacher-review','[data-tas-structured-review]');
 assert.equal((await work(id,alice.token)).scorePercent,33);
 console.log('PASS real teacher review, immutable pupil ink, separate teacher overlay and final persisted grade');
 console.log('PASS persisted answer/board, reload, partial submission, legacy bypass denied');
 });
 await phase('manual review, idempotency, privacy, revision and peer isolation',async()=>{
 // Independent exact backend exercises for operations which cannot be inferred
 // from UI success. A fresh task includes one auto and one manual item.
 const manualTask=await makeTask('QA manual review',[p6,p8],{...policy,reveal:'afterGrading'});
 const mid=await assign(manualTask,bob);
 const startOp=randomUUID();await start(mid,bob.token,startOp);
 let m=await work(mid,bob.token);noLeak(m);
 await start(mid,bob.token,startOp);assert.equal(attemptVersion(await work(mid,bob.token)),attemptVersion(m));
 await call(path+'/'+mid+'/start',bob.token,{operationId:randomUUID()},409);
 await draft(mid,bob.token,attemptVersion(m),randomUUID(),{answer:'outside item'},randomUUID(),404);
 await draft(mid,bob.token,attemptVersion(m),m.items[0].itemId,{answer:'8',drawing:{strokes:[{color:'#222222',width:2,points:[{x:2,y:0}]}]}},randomUUID(),400);
 assert.equal(attemptVersion(await work(mid,bob.token)),attemptVersion(m),'invalid input must not mutate state');
 const op=randomUUID(),version=attemptVersion(m),item=m.items[0].itemId;
 await draft(mid,bob.token,version,item,{answer:'8'},op);
 const first=await work(mid,bob.token);
 await draft(mid,bob.token,version,item,{answer:'8'},op);
 assert.equal(attemptVersion(await work(mid,bob.token)),attemptVersion(first),'idempotent draft must not increment twice');
 await draft(mid,bob.token,version,item,{answer:'7'},randomUUID(),[409]);
 await draft(mid,bob.token,version,item,{answer:'999'},op,[409]);
 m=await work(mid,bob.token);
 const second=m.items[1].itemId;
 await draft(mid,bob.token,attemptVersion(m),second,{answer:'QA manual reasoning'});
 m=await work(mid,bob.token);const sid=randomUUID(),sv=attemptVersion(m);
 await submit(mid,bob.token,sv,sid);await submit(mid,bob.token,sv,sid);
 const done=await work(mid,bob.token);noLeak(done);
 assert.ok(done.attempt.submittedAt);const reviewed=await tWork(mid);
 const hiddenList=(await call(path,bob.token)).find(x=>x.id===mid);assert.equal(hiddenList.scorePercent,null);assert.equal(hiddenList.teacherFeedback,null);
 await call('teacher/homework/native/grades',north.token,{requestId:randomUUID(),assignmentId:mid,scorePercent:100,feedback:'legacy bypass'},409);
 await call(teacher+'/'+mid+'/review-item',south.token,{operationId:randomUUID(),version:attemptVersion(reviewed),itemId:second,correct:true,feedback:'foreign'},denied);
 await call(teacher+'/'+mid+'/review-item',north.token,{operationId:randomUUID(),version:attemptVersion(reviewed),itemId:second,correct:true,feedback:'QA reviewed'},[200,201]);
 const final=await work(mid,bob.token);assert.equal(final.items[1].result.correct,true);
 assert.match(JSON.stringify(final),/QA reviewed/);
 const reopenOp=randomUUID();await call(teacher+'/'+mid+'/reopen',north.token,{operationId:reopenOp},[200,201]);const reopened=await work(mid,bob.token);
 assert.notEqual(reopened.attempt.id,done.attempt.id);assert.equal(reopened.attempt.submittedAt,null);
 await call(teacher+'/'+mid+'/reopen',north.token,{operationId:reopenOp},[200,201]);
 assert.equal((await work(mid,bob.token)).attempt.id,reopened.attempt.id);
 console.log('PASS idempotent and stale versions, manual review, policy reveal and reopen');

 // Real OГЭ linked 1–5 preserve the stimulus family, and two independent
 // assignments preserve different pins. Revision changes are isolated DB data.
 const aPins=[1,2,3,4,5].map(n=>pin(1,n)),bPins=[1,2,3,4,5].map(n=>pin(2,n));
 const aTask=await makeTask('QA OGE family A',aPins,{...policy,reveal:'never'});
 const bTask=await makeTask('QA OGE family B',bPins,{...policy,reveal:'never'});
 const groupRoute='teacher/homework/native/group-assignments';
 const groupAssign=async(task,pupil)=>(await call(groupRoute,north.token,{requestId:randomUUID(),taskId:task.id,membershipIds:[pupil.membershipId],groupClassId:north.group.id,deadlineHours:24},201))[0];
 const a=await groupAssign(aTask,alice),b=await groupAssign(bTask,bob);
 const wa=await tWork(a),wb=await tWork(b);
 assert.deepEqual(wa.items.map(i=>i.taskId),aPins.map(p=>p.taskId));
 assert.deepEqual(wb.items.map(i=>i.taskId),bPins.map(p=>p.taskId));
 assert.deepEqual(wa.items.map(i=>i.number),[1,2,3,4,5]);
 assert.deepEqual(wb.items.map(i=>i.number),[1,2,3,4,5]);
 assert.ok(wa.items.slice(1).every(i=>i.sharedStatement),'linked common stimulus available in later rows');
 const badMix=await call(tasks,north.token,{requestId:randomUUID(),programId:north.program.id,title:'QA invalid mixture',prompt:'QA',items:[aPins[0],bPins[1]],policy},400);assert.equal(badMix.code,'structured_pins_invalid');
 const eqTask=await makeTask('QA equivalent parallel group',[p6,p7],{...policy,reveal:'never'});
 const variantRequest={requestId:randomUUID(),taskId:eqTask.id,membershipIds:[alice.membershipId,bob.membershipId],groupClassId:north.group.id,deadlineHours:24,variantMode:'equivalent'};
 const ids=await call(groupRoute,north.token,variantRequest,201);assert.equal(ids.length,2);
 assert.deepEqual((await call(groupRoute,north.token,variantRequest,200)).sort(),ids.slice().sort());
 const equiv=await Promise.all(ids.map(i=>tWork(i)));assert.deepEqual(equiv.map(w=>w.items.map(i=>i.number)),[[6,7],[6,7]]);
 assert.equal(new Set(equiv.flatMap(w=>w.items.map(i=>i.taskId))).size,4,'group variants must use distinct pins');
 const db=execFileSync('docker',['ps','--filter','label=com.docker.compose.project='+process.env.TAS_REAL_COMPOSE_PROJECT,'--filter','label=com.docker.compose.service=db','--format','{{.ID}}'],{encoding:'utf8'}).trim();assert.match(db,/^[a-f0-9]{12,64}$/);
 assert.match(p6.taskId,/^[0-9a-f-]{36}$/);
 execFileSync('docker',['exec','-i',db,'psql','-U','platform_tests','-d','platform_tests','-v','ON_ERROR_STOP=1'],{input:`
 BEGIN;
 INSERT INTO platform."PracticeTaskRevisions"(workspace_id,task_id,revision,source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,statement,answer_kind,choices,answer_spec,content_digest)
 SELECT workspace_id,task_id,2,source_url,exam,subject,number,topic,subtopic,family_id,difficulty,stimulus_id,stimulus_position,'[{"type":"text","text":"QA updated revision"}]'::jsonb,answer_kind,choices,answer_spec,repeat('b',64)
 FROM platform."PracticeTaskRevisions" WHERE task_id='${p6.taskId}' AND revision=1;
 INSERT INTO platform."PracticeTaskAnswers"(workspace_id,task_id,revision,answer,solutions)
 SELECT workspace_id,task_id,2,'{"kind":"exact","accepted":["999"]}'::jsonb,solutions FROM platform."PracticeTaskAnswers" WHERE task_id='${p6.taskId}' AND revision=1;
 UPDATE platform."PracticeTasks" SET latest_revision=2 WHERE id='${p6.taskId}';
 COMMIT;`,stdio:['pipe','ignore','pipe']});
 const pinned=await tWork(mid);
 assert.equal(pinned.items[0].revision,1);
 assert.equal(pinned.items[0].taskId,p6.taskId);
 assert.doesNotMatch(JSON.stringify(pinned.items[0].statement),/QA updated revision/);
 console.log('PASS OGE linked group families and immutable pinned revision');
 });
 await phase('blank and drawing-only automatic grading',async()=>{
 const pins=[6,7,9,8].map(n=>pin(2,n));
 const blankTask=await makeTask('QA evidence and blank grading',pins,{...policy,reveal:'afterSubmission'});
 const id=await assign(blankTask,alice);await start(id,alice.token);let w=await work(id,alice.token);
 await draft(id,alice.token,attemptVersion(w),w.items[0].itemId,{drawing:{strokes:[{color:'#222222',width:2,points:[{x:0.1,y:0.1},{x:0.4,y:0.4}]}]}});
 w=await work(id,alice.token);await draft(id,alice.token,attemptVersion(w),w.items[2].itemId,{rows:[]});
 w=await work(id,alice.token);await submit(id,alice.token,attemptVersion(w));
 const complete=await tWork(id);assert.deepEqual(complete.items.map(i=>i.result.correct),[false,false,false,null]);
 assert.equal(complete.scorePercent,null,'manual item pending until review');
 await call(teacher+'/'+id+'/review-item',north.token,{operationId:randomUUID(),version:attemptVersion(complete),itemId:complete.items[3].itemId,correct:false,feedback:'QA blank'},[200,201]);
 assert.equal((await work(id,alice.token)).scorePercent,0);
 const otherBank=await call('teacher/practice/tasks?'+new URLSearchParams({exam:'ОГЭ',subject:'Математика',limit:'100'}),south.token);assert.ok(otherBank.items[0]);
 await call(tasks,north.token,{requestId:randomUUID(),programId:north.program.id,title:'QA foreign pin',prompt:'QA',items:[{taskId:otherBank.items[0].id,revision:1}],policy},400);
 console.log('PASS blank exact/choice/table, drawing-only incorrect, manual pending, zero grade and foreign bank pin rejected');
 });
 await phase('deadline, late and timer',async()=>{
 // Actual server deadline/timer. No clock mocking or client time manipulation.
 const lateTask=await makeTask('QA late denied',[p7],{...policy,allowLate:false,reveal:'never'});
 const deadlineId=await assign(lateTask,alice,new Date(Date.now()+5000).toISOString());
 await start(deadlineId,alice.token);const deadline=await work(deadlineId,alice.token);
 await new Promise(resolve=>setTimeout(resolve,5100));
 await draft(deadlineId,alice.token,attemptVersion(deadline),deadline.items[0].itemId,{answer:'9'},randomUUID(),[400,403,409,410,422]);
 assert.equal((await work(deadlineId,alice.token)).items[0].draft?.answer??'', '');
 const timedTask=await makeTask('QA server timer',[p7],{...policy,timerMinutes:1,reveal:'never',allowResubmission:false});
 const timerId=await assign(timedTask,bob);await start(timerId,bob.token);
 const started=await work(timerId,bob.token);
 assert.ok(started.attempt.expiresAt);
 const remain=Date.parse(started.attempt.expiresAt)-Date.now();assert.ok(remain>0&&remain<=60000);
 await new Promise(resolve=>setTimeout(resolve,remain+1000));
 await draft(timerId,bob.token,attemptVersion(started),started.items[0].itemId,{answer:'9'},randomUUID(),[400,403,409,410,422]);
 assert.equal((await work(timerId,bob.token)).items[0].draft?.answer??'', '');
 const allowTask=await makeTask('QA late permitted',[p7],{...policy,allowLate:true,reveal:'afterDeadline',allowResubmission:false});
 const lateId=await assign(allowTask,alice,new Date(Date.now()+7000).toISOString());
 await start(lateId,alice.token);let late=await work(lateId,alice.token);
 await draft(lateId,alice.token,attemptVersion(late),late.items[0].itemId,{answer:'9'});
 late=await work(lateId,alice.token);await submit(lateId,alice.token,attemptVersion(late));
 noLeak(await work(lateId,alice.token));
 await new Promise(resolve=>setTimeout(resolve,7100));
 const revealed=await work(lateId,alice.token);assert.equal(revealed.items[0].result.correct,true);
 await call(teacher+'/'+lateId+'/reopen',north.token,{operationId:randomUUID()},[400,403,409,422]);
 const allowedLateId=await assign(allowTask,bob,new Date(Date.now()+5000).toISOString());
 await start(allowedLateId,bob.token);await new Promise(r=>setTimeout(r,5100));
 const allowedLate=await work(allowedLateId,bob.token);
 await draft(allowedLateId,bob.token,attemptVersion(allowedLate),allowedLate.items[0].itemId,{answer:'9'});
 const allowedDraft=await work(allowedLateId,bob.token);await submit(allowedLateId,bob.token,attemptVersion(allowedDraft));
 assert.ok((await work(allowedLateId,bob.token)).attempt.submittedAt);
 console.log('PASS deadline, server-clock timer, afterDeadline and late allowed; all writes isolated real PostgreSQL');
 });
 assert.deepEqual(errors,[]);assert.deepEqual(failures,[],'independent failed acceptance phases');
}finally{await browser.close();}
