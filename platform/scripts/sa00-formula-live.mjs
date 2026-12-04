import assert from 'node:assert/strict';
import {randomBytes,randomUUID} from 'node:crypto';
import {chromium} from 'playwright';

// Explicitly scoped production smoke, following hosted-board-browser.mjs.
// Never use real accounts, existing workspaces, imported pupils or legacy writers.
assert.equal(process.env.TAS_LIVE_SYNTHETIC,'1','explicit synthetic live smoke required');
const origin='https://arthur200014-testing-hosting-8c4e.twc1.net';
const hosted=origin+'/board-pilot/cabinet/';
const run=randomUUID();
const email='tas-formula-smoke-'+run+'@example.invalid';
const password='Synthetic-9!'+randomBytes(24).toString('hex');
const secrets=[password,email];
const legacy=[];
const sockets=[];
let browser;

async function api(path,token,body,expected=200){
 const response=await fetch(origin+'/api/v1/'+path,{method:body===undefined?'GET':'POST',
  headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body===undefined?{}:{'Content-Type':'application/json'})},
  body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(20000),cache:'no-store'});
 assert.equal(response.status,expected,path.replace(/[0-9a-f-]{36}/g,'[id]')+' status');
 return expected===204?null:response.json();
}
function guard(context){
 return context.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(/firebase|script\.google(?:usercontent)?\.com|sheets\.googleapis\.com/i.test(u.hostname+u.pathname)){
   legacy.push(u.hostname);return route.abort('blockedbyclient');
  }
  return route.continue();
 });
}
function watch(page){
 page.setDefaultTimeout(45000);
 page.on('websocket',socket=>{
  const u=new URL(socket.url());if(u.origin===origin.replace('https:','wss:')&&u.pathname==='/hubs/interactives')sockets.push(page);
  if(/firebase|socket\.io/i.test(u.hostname+u.pathname))legacy.push(u.hostname);
 });
}
try{
 // Fail before registering anything if published cabinet does not enable pilot.
 const response=await fetch(hosted+'teacher.html',{cache:'no-store',signal:AbortSignal.timeout(20000)});
 assert.equal(response.status,200);
 const html=await response.text();
 assert.match(html,/<meta name="tas-interactives" content="1">/,'published interactive feature marker');
 assert.ok(html.includes('lessonInteractiveSection'),'published lesson shortcut');
 const material=await fetch('https://arthur200014.github.io/testing-hosting/EGA/17/formula.html',{cache:'no-store',signal:AbortSignal.timeout(20000)});
 assert.equal(material.status,200);
 assert.ok((await material.text()).includes('tasRequested'),'published dual-mode formula');
 console.log('PASS: public cabinet flag and formula asset, before synthetic writes');

 await api('teacher-signups',null,{email,password},201);
 const session=await api('teacher-sessions',null,{email,password});
 secrets.push(session.accessToken);
 assert.match(session.workspace,/^teacher-[a-f0-9]{32}$/);
 assert.equal(session.workspaceRole,'owner');
 const [program]=await api('teacher/programs',session.accessToken);
 assert.ok(program?.id);
 const catalog=await api('teacher/interactive-lessons/catalog',session.accessToken);
 assert.equal(catalog.find(x=>x.id==='ege-task17-planimetry-kitchen-v1')?.launchReady,true);
 const initialFeed=await api('teacher/interactive-lessons/practice-results',session.accessToken);
 assert.equal(initialFeed.enabled,true);assert.equal(initialFeed.rows.length,0);
 const pupil=await api('teacher/students',session.accessToken,{requestId:randomUUID(),programId:program.id,studentName:'Synthetic SA-00 formula pupil'},201);
 secrets.push(pupil.inviteCode);
 const klass=await api('teacher/classes',session.accessToken,{requestId:randomUUID(),studentMembershipId:pupil.membershipId,title:'Synthetic SA-00 formula class',durationMinutes:60},201);
 const lesson=await api('teacher/lessons',session.accessToken,{requestId:randomUUID(),title:'Synthetic SA-00 formula lesson',lessonAt:'2030-01-02T10:00:00Z',individualClassId:klass.id,participants:[{membershipId:pupil.membershipId,durationMinutes:60,attendanceStatus:'Unknown'}]},201);
 console.log('PASS: fresh synthetic workspace only; authenticated catalog and empty initial practice feed');

 browser=await chromium.launch({headless:true});
 const teacherContext=await browser.newContext({viewport:{width:1348,height:926},locale:'ru-RU'});await guard(teacherContext);
 const teacher=await teacherContext.newPage();watch(teacher);
 await teacher.goto(hosted+'teacher.html');
 await teacher.locator('#loginForm [name="email"]').fill(email);
 await teacher.locator('#loginForm [name="password"]').fill(password);
 await teacher.locator('#loginForm button[type="submit"]').click();
 await teacher.locator('#app:not([hidden])').waitFor();
 await teacher.locator('#teacherNav [data-view="overview"]').click();
 await teacher.locator('[data-open-class="'+klass.id+'"]').click();
 await teacher.locator('.class-detail-tabs [data-class-detail-tab="schedule"]').click();
 await teacher.locator('[data-open-class-lesson="'+lesson.lessonId+'"]').click();
 const panel=teacher.locator('[data-lesson-interactive]');
 await panel.getByRole('heading',{name:'Кухня формул · №17'}).waitFor();
 await panel.getByRole('checkbox').first().waitFor();
 assert.equal(await panel.getByRole('checkbox').count(),1);
 await panel.getByRole('combobox',{name:/^Режим:/}).click();
 await teacher.getByRole('option',{name:'Самостоятельная работа',exact:true}).click();
 assert.equal(await panel.locator('select[data-int-focus="mode"]').inputValue(),'personal');
 await panel.getByRole('button',{name:'Создать и открыть'}).click();
 const frame=teacher.frameLocator('dialog iframe');
 await frame.locator('[data-tas-status]').filter({hasText:'Только просмотр'}).waitFor();
 await teacher.getByRole('button',{name:'Закрыть урок'}).click();
 await panel.getByRole('heading',{name:'Кухня формул · №17'}).waitFor();
 assert.equal(await teacher.locator('.class-lesson-detail').count(),1);
 const rows=await api('teacher/interactive-lessons/sessions?classKind=individual&classId='+klass.id,session.accessToken);
 assert.equal(rows.length,1);const assignment=rows[0];assert.equal(assignment.mode,'personal');
 console.log('PASS: actual published teacher lesson shortcut, create, open and return');

 const pupilContext=await browser.newContext({viewport:{width:1348,height:926},locale:'ru-RU'});await guard(pupilContext);
 const learner=await pupilContext.newPage();watch(learner);
 await learner.goto(hosted+'student.html#interactive='+assignment.id);
 await learner.locator('#loginForm [name="workspace"]').fill(session.workspace);
 await learner.locator('#loginForm [name="code"]').fill(pupil.inviteCode);
 const exchange=learner.waitForResponse(r=>r.url().endsWith('/api/v1/student-sessions')&&r.request().method()==='POST');
 await learner.locator('#loginForm button[type="submit"]').click();
 const learnerReply=await exchange;assert.equal(learnerReply.status(),200);
 const studentSession=await learnerReply.json();secrets.push(studentSession.accessToken);
 const ff=learner.frameLocator('dialog iframe');
 await ff.locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
 await ff.locator('#formula-launch').click();
 await ff.locator('#k-options .k-option').first().click();
 await ff.locator('#k-feedback').waitFor();
 await ff.locator('#j-finish').click();
 await ff.locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
 await learner.getByRole('button',{name:'Закрыть урок'}).click();
 const resultPath='teacher/interactive-lessons/sessions/'+assignment.id+'/formula-results';
 const result=await api(resultPath,session.accessToken);
 assert.equal(result.length,1);assert.equal(result[0].membershipId,pupil.membershipId);assert.equal(result[0].attemptCount,1);
 const studentResult=await api('student/interactive-lessons/sessions/'+assignment.id+'/formula-results',studentSession.accessToken);
 assert.deepEqual(studentResult,result);
 const practice=await api('teacher/interactive-lessons/practice-results',session.accessToken);
 assert.equal(practice.rows.length,1);assert.equal(practice.rows[0].sessionId,assignment.id);
 assert.equal(practice.rows[0].attemptCount,1);
 await learner.reload();
 await learner.frameLocator('dialog iframe').locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
 assert.deepEqual(await api(resultPath,session.accessToken),result,'reload does not duplicate result');
 assert.ok(sockets.includes(teacher)&&sockets.includes(learner),'teacher and learner connected via live SignalR');
 assert.equal(legacy.length,0,'no Firebase/GAS/Socket.IO calls in TAS mode');
 console.log('PASS: published student formula, durable completed round, teacher/student results, reload and no legacy writer');
 console.log('PASS: SA-00 authenticated production smoke; one fresh synthetic workspace retained for audit, no existing data changed');
}catch(error){
 let message=String(error?.message||error);
 for(const value of secrets.filter(Boolean))message=message.replaceAll(value,'[redacted]');
 console.error('FAIL: '+message);process.exitCode=1;
}finally{await browser?.close();}
