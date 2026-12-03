import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
import {openSignalRCompatibilityFixture,switchSignalRFixtureWriter} from './postgres.mjs';
import {editorSnapshot} from './browser-probes.mjs';
import {png,pdf} from './file-fixtures.mjs';
import {createSignalRTransport} from './editor/signalr-transport.mjs';

export async function runApiBoardBrowser({api,accounts,group,call}){
  assert.equal(process.env.TAS_SIGNALR_HOSTED_TEST_ONLY,'1');
  assert.equal(process.env.TAS_SIGNALR_RT02_TEST_ONLY,'1');
  assert.equal(api,'http://127.0.0.1:18081');
  assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
  const connection=process.env.BOARD_TEST_DATABASE_URL;
  const journal=await openSignalRCompatibilityFixture(connection);await journal.close();
  await switchSignalRFixtureWriter(connection,'socketio','signalr');
  const north=accounts.north,base=api+'/board-pilot',classPath='/board-prototype/classes/group/'+group.id+'/permit';
  const tokens=await Promise.all(north.students.map(s=>call('student-sessions',null,{workspace:north.workspace,code:s.inviteCode})));
  const teacherHtml=await fetch(base+'/cabinet/teacher.html');
  assert.equal(teacherHtml.status,200);assert.match(await teacherHtml.text(),/name="tas-board-transport" content="signalr-test"/);
  assert.equal((await fetch(base+'/cabinet/package.json')).status,404);
  assert.equal((await fetch(base+'/board/../cabinet/package.json')).status,404);
  assert.equal((await fetch(base+'/socket.io/?EIO=4&transport=polling')).status,404);
  const permit=await fetch(base+'/api/v1/teacher'+classPath,{method:'POST',headers:{Authorization:'Bearer '+north.token}});
  assert.equal(permit.status,200);
  const room=await permit.json();
  const foreign=await fetch(base+'/api/v1/teacher'+classPath,{method:'POST',headers:{Authorization:'Bearer '+accounts.south.token}});
  assert.equal(foreign.status,404);
  const badOrigin=await fetch(base+'/hubs/board/negotiate?negotiateVersion=1',{method:'POST',headers:{Origin:'https://foreign.invalid'}});
  assert.equal(badOrigin.status,403);
  const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
  const sockets=[],errors=[];
  async function open(role,token){
    const c=await browser.newContext({viewport:{width:1348,height:926}});
    await c.route('**/*',route=>new URL(route.request().url()).origin===api||['data:','blob:'].includes(new URL(route.request().url()).protocol)?route.continue():route.abort());
    const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
    p.on('websocket',ws=>sockets.push(ws.url()));
    await p.goto(base+'/cabinet/'+role+'.html');
    // Exercise the real cabinet controller and old class URL; authorization
    // remains the genuine API session. No mock scene or relay.
    await p.evaluate(async ({api,token,role,id})=>{
      const {createLessonBoard}=await import('/board-pilot/cabinet/lesson-board-ui.mjs');
      history.replaceState(null,'','#class-board=group/'+id);
      if(!createLessonBoard(api,()=>token,role).restoreClass())throw new Error('Class link did not open');
    },{api,token,role,id:group.id});
    const frame=p.frameLocator('dialog iframe');
    await frame.locator('#status').filter({hasText:/^Сохранено$/}).waitFor({timeout:45000});
    return {p,c,f:p.frames().find(f=>f.url()===base+'/board/')};
  }
  async function draw(x,offset){
    await x.f.getByTitle(/Rectangle/).first().click();
    const bounds=await x.p.locator('dialog iframe').boundingBox();
    await x.p.mouse.move(bounds.x+300+offset,bounds.y+220);await x.p.mouse.down();
    await x.p.mouse.move(bounds.x+395+offset,bounds.y+285,{steps:5});await x.p.mouse.up();
  }
  async function converge(list,count){
    for(const x of list)await x.f.waitForFunction(n=>window.__BOARD_EDITOR?.getSceneElements().length===n,count);
    let prior;
    for(let i=0;i<100;i++){
      const snapshots=await Promise.all(list.map(x=>x.f.evaluate(editorSnapshot)));
      if(snapshots.every(s=>s.status==='Сохранено'&&s.hash&&s.hash===snapshots[0].hash)){
        if(prior===snapshots[0].hash)return snapshots[0];
        prior=snapshots[0].hash;
      }
      await new Promise(r=>setTimeout(r,200));
    }
    throw new Error('Hosted scene failed to converge');
  }
  try{
    const teacher=await open('teacher',north.token);
    const pupil=await open('student',tokens[0].accessToken);
    await draw(teacher,0);await converge([teacher,pupil],1);
    await draw(pupil,130);await converge([teacher,pupil],2);
    await teacher.f.getByTestId('board-file').setInputFiles({name:'hosted.png',mimeType:'image/png',buffer:png});
    await converge([teacher,pupil],3);
    await pupil.f.getByTestId('board-file').setInputFiles({name:'hosted.pdf',mimeType:'application/pdf',buffer:pdf});
    for(const x of [teacher,pupil])await x.f.getByRole('button',{name:'hosted.pdf',exact:true}).waitFor();
    await teacher.f.getByTestId('board-checkpoint').click();
    await teacher.f.getByTestId('checkpoint-status').filter({hasText:/Контрольная точка: [0-9]+/}).waitFor();
    const saved=await converge([teacher,pupil],3);
    await pupil.c.close();const fresh=await open('student',tokens[0].accessToken);
    assert.deepEqual(await converge([teacher,fresh],3),saved);
    assert.ok(sockets.length>=3);
    assert.ok(sockets.every(url=>url==='ws://127.0.0.1:18081/board-pilot/hubs/board'),'Unexpected or credential-bearing socket');
    assert.deepEqual(errors,[]);
    console.log('PASS: C# hosted cabinet and original class link; direct same-origin SignalR Hub, genuine teacher/pupil sessions, draw, PNG/PDF, checkpoint, fresh recovery, foreign access/origin denied; no Socket.IO endpoint or socket.');
  }finally{await browser.close();}
}
