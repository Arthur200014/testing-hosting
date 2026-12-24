import {registerPupil,loginPupil} from '../test-fixtures/student-password.mjs';
import {hasInvitationRelease} from './hosted-student-version.mjs';
import assert from 'node:assert/strict';
import {spawnSync, execFileSync} from 'node:child_process';
import {randomBytes, randomUUID, createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';

// Default public acceptance is read-only. The historical synthetic lifecycle requires an explicit manual event.
const origin = 'https://arthur200014-testing-hosting-8c4e.twc1.net';
const published = 'https://arthur200014.github.io/testing-hosting/platform/';
const hosted = origin + '/board-pilot/cabinet/';
const [mode='--admission-only',...extra]=process.argv.slice(2);
assert.ok(!extra.length&&['--admission-only','--synthetic-lifecycle'].includes(mode),'Invalid hosted board mode');
const lifecycle=mode==='--synthetic-lifecycle';
if(lifecycle){
  assert.equal(process.env.GITHUB_ACTIONS,'true','Manual hosted lifecycle requires GitHub Actions');
  assert.equal(process.env.GITHUB_EVENT_NAME,'workflow_dispatch');
  assert.equal(process.env.GITHUB_REF,'refs/heads/main');
  assert.equal(process.env.TAS_LIVE_SYNTHETIC_LIFECYCLE,'1');
  const event=JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH,'utf8'));
  assert.ok(event.inputs?.run_synthetic_lifecycle===true||event.inputs?.run_synthetic_lifecycle==='true','Explicit manual synthetic lifecycle approval required');
}

const password = 'Synthetic-9!' + randomBytes(24).toString('hex');
const run = randomUUID();
const secretValues = [password];
const signalrSockets = new Set();
function watchTransport(page) {
  page.on('websocket', socket => {
    const u = new URL(socket.url());
    if (u.pathname === '/board-pilot/hubs/board' && u.protocol === 'wss:' && u.host === new URL(origin).host) signalrSockets.add(page);
  });
  page.on('request', request => {
    if (/socket\.io/i.test(new URL(request.url()).pathname)) legacyRequests++;
  });
  page.on('websocket', socket => {
    if (/socket\.io/i.test(new URL(socket.url()).pathname)) legacyRequests++;
  });
}
let legacyRequests = 0;

async function api(path, token, method = 'GET', body, status = 200) {
  const response = await fetch(origin + path, {
    method, headers:{...(token ? {Authorization:'Bearer ' + token} : {}),
      ...(body ? {'Content-Type':'application/json'} : {})},
    body:body ? JSON.stringify(body) : undefined, signal:AbortSignal.timeout(20000)
  });
  assert.equal(response.status, status, method + ' ' + path.replace(/[0-9a-f-]{36}/g, '[id]'));
  return status === 204 || status === 404 ? null : response.json();
}

// Readiness is an admission gate, not a PASS of the published board or proof of a declared build SHA.
const expectedCommit=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
const expectedSource=execFileSync('bash',['platform/scripts/release-source-id.sh'],{encoding:'utf8'}).trim();
assert.match(expectedCommit,/^[0-9a-f]{40}$/);
assert.match(expectedSource,/^[0-9a-f]{64}$/);
if (process.env.GITHUB_ACTIONS==='true') {
  assert.equal(process.env.GITHUB_REF,'refs/heads/main','Hosted board admission requires main');
  assert.equal(process.env.GITHUB_SHA,expectedCommit,'Checkout is not the event head');
}
const gate=spawnSync('python3',['-B','platform/scripts/hosted-board-admission.py','--commit',expectedCommit,'--source',expectedSource,'--attempts',lifecycle?'8':'16'],
  {encoding:'utf8',timeout:330000,maxBuffer:16384});
const gateNote=(gate.stdout||'').trim();
assert.ok(gate.status===0 && /^ADMITTED: (?:COMMIT_AND_SOURCE|SOURCE_ONLY_COMMIT_UNVERIFIED); 2 consecutive exact-source snapshots x 9 probes; not a release verdict$/.test(gateNote),
  'BLOCKED before synthetic signup: exact hosted release readiness was not stable');
console.log(gateNote);
const teacherEntry=await fetch(hosted + 'teacher.html',{signal:AbortSignal.timeout(15000),cache:'no-store',redirect:'error'});
const teacherHtml=await teacherEntry.text();
assert.ok(teacherEntry.ok && teacherEntry.headers.get('x-tas-source')===expectedSource && teacherHtml.includes('aria-label="Доски классов"') &&
  teacherHtml.includes('id="sessionStartup"') && teacherHtml.includes('name="tas-board-transport" content="signalr"') &&
  await hasInvitationRelease(hosted,teacherHtml),'BLOCKED before signup: hosted teacher and invitation assets disagree');
const boardResponse = await fetch(origin + '/board-pilot/board/', {signal:AbortSignal.timeout(15000),cache:'no-store'});
assert.equal(boardResponse.status,200);
assert.equal(boardResponse.headers.get('x-tas-source'),expectedSource,'Board source changed before browser start');
assert.ok((await boardResponse.text()).includes('name="tas-board-transport" content="signalr"'), 'Production editor must serve SignalR marker');
const oldResponse = await fetch(origin + '/board-pilot/socket.io/?EIO=4&transport=polling', {signal:AbortSignal.timeout(15000)});
assert.equal(oldResponse.status,404,'Legacy Socket.IO endpoint must be gone');
console.log('PASS: hosted SignalR marker and legacy endpoint absent');
const studentEntry=await fetch(hosted+'student.html',{signal:AbortSignal.timeout(15000),cache:'no-store',redirect:'error'});
assert.equal(studentEntry.status,200);assert.equal(studentEntry.headers.get('x-tas-source'),expectedSource);
const studentHtml=await studentEntry.text();
const teacherReact=teacherHtml.includes('<meta name="tas-react-teacher" content="1">');
const studentReact=studentHtml.includes('<meta name="tas-react-student" content="1">');
assert.ok(studentHtml.includes('name="tas-board-transport" content="signalr"'),'Student SignalR marker absent');
if(!lifecycle){
  assert.ok(teacherReact&&studentReact,'Expected both React cabinets on the primary site');
  const manifest=JSON.parse(await readFile('platform/frontend/react-cabinets-dist/react-cabinets.manifest.json','utf8'));
  for(const name of ['teacher-react.mjs','teacher-react.css','student-react.mjs','student-react.css']){
    const row=manifest.files.find(x=>x.fileName===name);assert.ok(row,'Missing pinned '+name);
    const response=await fetch(hosted+'react/'+name,{cache:'no-store',redirect:'error',signal:AbortSignal.timeout(20000)});
    assert.equal(response.status,200);assert.equal(response.headers.get('x-tas-source'),expectedSource);
    const bytes=Buffer.from(await response.arrayBuffer());assert.equal(bytes.length,row.bytes);assert.equal(createHash('sha256').update(bytes).digest('hex'),row.sha256,'Hosted React bytes differ: '+name);
  }
  console.log('READ_ONLY_ADMITTED: hosted source/capability and pinned React entries matched; board lifecycle NOT_RUN');
}else{
// The historical lifecycle uses legacy entry, catalogue and login selectors. On a
// React cabinet, refuse before creating ANY synthetic workspace until the new
// lifecycle fixture is explicitly authorized and validated. No silent cleanup.
assert.ok(!teacherReact&&!studentReact,'BLOCKED before signup: React hosted lifecycle requires the authorized React fixture; NOT_RUN');
const {chromium}=await import('playwright');
const browser = await chromium.launch({headless:true});
try {
  async function signup(side) {
    const context = await browser.newContext({viewport:{width:1348,height:926}, locale:'ru-RU'});
    const page = await context.newPage();
    watchTransport(page);
    page.setDefaultTimeout(30000);
    const email = 'tas-board-' + run + '-' + side + '@example.invalid';
    await page.goto(published + 'teacher.html');
    await page.waitForURL(hosted + 'teacher.html');
    await page.getByRole('button', {name:'Зарегистрироваться', exact:true}).click();
    await page.locator('#registerForm [name="email"]').fill(email);
    await page.locator('#registerForm [name="password"]').fill(password);
    await page.locator('#registerForm [name="confirmPassword"]').fill(password);
    const sessionResponse = page.waitForResponse(r => r.url().endsWith('/api/v1/teacher-sessions') && r.request().method() === 'POST');
    await page.locator('#registerForm button[type="submit"]').click();
    const response = await sessionResponse;
    assert.equal(response.status(), 200);
    const session = await response.json();
    secretValues.push(session.accessToken);
    await page.locator('#app:not([hidden])').waitFor();
    return {page,context,email,session};
  }
  async function watchSignInFlash(page, loginId) {
    await page.addInitScript(id => {
      window.loginWasVisible = false;
      const check = () => {
        const login = document.getElementById(id);
        if (login && !login.hidden && login.getClientRects().length) window.loginWasVisible = true;
      };
      const observer = new MutationObserver(check);
      observer.observe(document, {subtree:true, childList:true, attributes:true, attributeFilter:['hidden']});
      document.addEventListener('DOMContentLoaded', check, {once:true});
    }, loginId);
  }
  async function count(frame, expected) {
    await frame.waitForFunction(n => window.__BOARD_EDITOR?.getSceneElements().filter(x => !x.isDeleted).length === n, expected);
    await frame.locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
  }
  async function draw(page, frame, offset = 0) {
    await frame.getByTitle(/^Прямоугольник/).first().click();
    await frame.waitForFunction(() => window.__BOARD_EDITOR?.getAppState().activeTool.type === 'rectangle');
    const bounds = await page.locator('dialog iframe').boundingBox();
    await page.mouse.move(bounds.x + 310 + offset, bounds.y + 225);
    await page.mouse.down();
    await page.mouse.move(bounds.x + 405 + offset, bounds.y + 290, {steps:5});
    await page.mouse.up();
  }
  const first = await signup('first');
  const second = await signup('second');
  assert.notEqual(first.session.workspaceId, second.session.workspaceId);
  const [program] = await api('/api/v1/teacher/programs', first.session.accessToken);
  const pupil = await api('/api/v1/teacher/students', first.session.accessToken, 'POST',
    {requestId:randomUUID(),programId:program.id,studentName:'Synthetic live board pupil'}, 201);
  const classroom = await api('/api/v1/teacher/classes', first.session.accessToken, 'POST',
    {requestId:randomUUID(),studentMembershipId:pupil.membershipId,title:'Synthetic permanent class ' + run.slice(0, 8),durationMinutes:60}, 201);
  const lessons = [];
  for (let day = 1; day <= 2; day++) lessons.push(await api('/api/v1/teacher/lessons', first.session.accessToken, 'POST', {
    requestId:randomUUID(),title:'Synthetic class lesson ' + day,lessonAt:`2030-01-0${day}T10:00:00Z`,individualClassId:classroom.id,
    participants:[{membershipId:pupil.membershipId,durationMinutes:60,attendanceStatus:'Unknown'}]
  }, 201));
  await api('/board-pilot/api/v1/teacher/board-prototype/classes/individual/' + classroom.id + '/permit', second.session.accessToken, 'POST', undefined, 404);
  // The fixtures were created through the API after the cabinet loaded its class list.
  // The current cabinet opens Home, not the class list. Navigate before
  // asserting visibility; refresh alone does not change the active view.
  await first.page.getByRole('button', {name:'Мои классы',exact:true}).click();
  await first.page.locator('#refresh').click();
  await first.page.locator('[data-open-class="' + classroom.id + '"]').waitFor();
  await first.page.getByRole('button', {name:'Доски',exact:true}).click();
  const catalog = first.page.locator('[data-board-cards]');
  const teacherBoard = '[data-open-class-board="' + classroom.id + '"]';
  await catalog.locator(teacherBoard).waitFor();
  assert.equal(await catalog.locator('article').count(), 1);
  assert.equal(await first.page.getByText('Доски прежних занятий', {exact:true}).count(), 0);
  assert.equal(await first.page.getByRole('button', {name:'Новая доска',exact:true}).count(), 0);
  await first.page.getByRole('button', {name:'Мои классы',exact:true}).click();
  await first.page.locator('[data-open-class="' + classroom.id + '"]').click();
  await first.page.locator('.class-detail-tabs [data-class-detail-tab="schedule"]').click();
  for (const lesson of lessons) {
    await first.page.locator('[data-open-class-lesson="' + lesson.lessonId + '"]').click();
    const detail = first.page.locator('.class-lesson-detail');
    await detail.locator('h1').waitFor();
    const lessonBoard = detail.locator('[data-open-class-board="'+classroom.id+'"][data-class-kind="individual"]');
        assert.equal(await detail.locator('[data-open-class-board]').count(),1,'one board shortcut in saved lesson');
        await lessonBoard.waitFor({state:'visible'});
        assert.equal(await lessonBoard.textContent(),'Доска','shortcut targets the existing permanent class board');
    await first.page.locator('[data-back-class-lessons]').click();
  }
  await first.page.locator('.class-detail-banner').locator(teacherBoard).click();
  await first.page.frameLocator('dialog iframe').locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
  const classFrame = first.page.frame({url:origin + '/board-pilot/board/'});
  await draw(first.page, classFrame);
  await count(classFrame, 1);

  const pupilContext = await browser.newContext({viewport:{width:1348,height:926}});
  const pupilPage = await pupilContext.newPage();
  watchTransport(pupilPage);
  pupilPage.setDefaultTimeout(30000);
  await pupilPage.goto(published + 'student.html');
  await pupilPage.waitForURL(hosted + 'student.html');
  const call=(path,token,body)=>api('/api/v1/'+path,token,body?'POST':'GET',body);
  const {credentials}=await registerPupil(call,first.session.accessToken,classroom.id);
  secretValues.push(credentials.password);
  await loginPupil(pupilPage,credentials,{api:origin});
  const pupilBoards = pupilPage.locator('#studentBoardList');
  const pupilBoard = pupilBoards.locator('[data-open-class-board="individual/' + classroom.id + '"]');
  await pupilBoard.waitFor();
  assert.equal(await pupilBoards.getByRole('button').count(), 1);
  await pupilBoard.click();
  await pupilPage.frameLocator('dialog iframe').locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
  const pupilClassFrame = pupilPage.frame({url:origin + '/board-pilot/board/'});
  await count(pupilClassFrame, 1);
  await draw(pupilPage, pupilClassFrame, 150);
  await count(pupilClassFrame, 2);
  await count(classFrame, 2);
  await first.page.getByRole('button', {name:'Назад к классу',exact:true}).click();
  await first.page.getByRole('button', {name:'Доски',exact:true}).click();
  await catalog.locator(teacherBoard).click();
  await first.page.frameLocator('dialog iframe').locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
  await count(first.page.frame({url:origin + '/board-pilot/board/'}), 2);
  await watchSignInFlash(first.page, 'loginScreen');
  await watchSignInFlash(pupilPage, 'login');
  await first.page.reload();
  await first.page.frameLocator('dialog iframe').locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
  assert.equal(await first.page.locator('#loginForm').isVisible(), false);
  assert.equal(await first.page.evaluate(() => window.loginWasVisible), false);
  assert.equal(await first.page.locator('[data-view="boards"]').getAttribute('aria-current'), 'page');
  await count(first.page.frame({url:origin + '/board-pilot/board/'}), 2);
  await pupilPage.reload();
  await pupilPage.frameLocator('dialog iframe').locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
  assert.equal(await pupilPage.locator('#inviteAuth').isVisible(), false);
  assert.equal(await pupilPage.evaluate(() => window.loginWasVisible), false);
  await count(pupilPage.frame({url:origin + '/board-pilot/board/'}), 2);
  const storage = await first.context.storageState();
  assert.ok(storage.cookies.some(cookie => cookie.httpOnly && cookie.name === 'tas_teacher_session'));
  await first.context.close();
  const restarted = await browser.newContext({storageState:storage,viewport:{width:1348,height:926}});
  const restartedPage = await restarted.newPage();
  watchTransport(restartedPage);
  await restartedPage.goto(published + 'teacher.html#class-board=individual/' + classroom.id);
  await restartedPage.frameLocator('dialog iframe').locator('#status').filter({hasText:/^Сохранено$/}).waitFor({state:'attached'});
  await count(restartedPage.frame({url:origin + '/board-pilot/board/'}), 2);
  await second.page.locator('#logout').click();
  await second.page.locator('#loginScreen:not([hidden])').waitFor();
  const finalPage=second.page;
  const http={document:new Set(),current:new Set(),modules:new Set()};
  const bucket=request=>{
    const u=new URL(request.url());
    if (u.origin!==origin || request.method()!=='GET') return null;
    if (u.pathname==='/api/v1/teacher-sessions/current') return 'current';
    if (u.pathname==='/board-pilot/cabinet/teacher.html' && request.resourceType()==='document') return 'document';
    if (u.pathname.startsWith('/board-pilot/cabinet/') && request.resourceType()==='script') return 'modules';
    return null;
  };
  const capture=(request,code)=>{
    const category=bucket(request);
    if (category && Number.isInteger(code) && code>=0 && code<=599) http[category].add(code);
  };
  const observeResponse=response=>capture(response.request(),response.status());
  const observeFailure=request=>capture(request,0);
  finalPage.on('response',observeResponse);
  finalPage.on('requestfailed',observeFailure);
  let finished=false;
  try {
    await finalPage.reload();
    await finalPage.locator('#loginForm button[type="submit"]:enabled').waitFor();
    const only=(group,valid)=>group.size>0 && [...group].every(valid);
    finished=only(http.document,status=>status===200) && only(http.current,status=>status===204||status===401) &&
      [...http.modules].every(status=>(status>=200&&status<300)||status===304) &&
      !(await finalPage.locator('#app').isVisible()) && !(await finalPage.locator('#sessionStartupRetry').isVisible());
  } catch { /* Report only allowlisted statuses and form state, never a body or raw browser error. */ }
  finally {
    finalPage.off('response',observeResponse);
    finalPage.off('requestfailed',observeFailure);
  }
  if (!finished) {
    const visible=selector=>finalPage.locator(selector).isVisible().catch(()=>false);
    const diagnostics={...Object.fromEntries(Object.entries(http).map(([field,values])=>[field,[...values].sort((a,b)=>a-b)])),
      login:await visible('#loginForm'),retry:await visible('#sessionStartupRetry'),app:await visible('#app')};
    console.log('FINAL_LOGOUT_RELOAD_DIAGNOSTICS '+JSON.stringify(diagnostics));
    throw new Error('Final logout/reload is not verified');
  }
  assert.ok(signalrSockets.has(first.page) && signalrSockets.has(pupilPage) && signalrSockets.has(restartedPage), 'All editors must actually open production SignalR WSS');
  assert.equal(legacyRequests, 0, 'No Socket.IO requests or connections allowed');
  console.log('PASS: teacher, pupil and reopened session used SignalR WSS exclusively');
  console.log('PASS: persistent teacher/pupil login without sign-in flash, same teacher section, class-only cabinet and catalog, joint drawings, reload and new browser context, logout and tenant isolation on Timeweb');
} catch (error) {
  let message = String(error.message);
  for (const secret of secretValues.filter(Boolean)) message = message.replaceAll(secret, '[redacted]');
  console.error('FAIL: ' + message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
}
