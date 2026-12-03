// Real Chromium contexts + isolated Docker API/PostgreSQL. Only the test
// document and its static JS assets are route-fulfilled; no API/Hub mocks.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';

const childOrigin='https://arthur200014.github.io';
const childPath='/testing-hosting/EGA/14/stereo-mini.html';
const childModule='/testing-hosting/shared/interactive/v1/tas-lesson-channel.mjs';
const cabinet=String.raw`<!doctype html><meta charset="utf-8"><title>Isolated SDK browser fixture</title><p id="state">Idle</p><main></main>
<script type="module">
import {createInteractiveSessionClient} from '/rt04-fixture/session.mjs';
import {createSandboxedInteractiveFrame} from '/rt04-fixture/broker.mjs';
import {createInteractiveLibrary} from '/rt04-fixture/interactive-library.mjs';
window.openLibrary=({token,role,classes})=>{
 const library=createInteractiveLibrary({origin:location.origin,role,getToken:()=>token,getClasses:()=>classes,enabled:true});
 const root=document.createElement('section');root.dataset.interactiveLibrary='';document.querySelector('main').append(root);library.mount(root);return true;
};
window.openFixture=async({session,token,role})=>{
 const status=document.querySelector('#state');
 let frame;
 const client=createInteractiveSessionClient({origin:location.origin,sessionId:session.id,getAccessToken:async()=>token,
  onStatus:s=>{status.textContent=s.state;frame?.status(s);}});
 window.rtClient=client;
 await client.connect();
 frame=createSandboxedInteractiveFrame({session,client,role});
 document.querySelector('main').append(frame.frame);
 window.closeFixture=()=>frame.close();
 return true;
};
</script>`;
const child=String.raw`<!doctype html><meta charset="utf-8"><title>Sandbox transport fixture (not the lesson)</title>
<button id="point">Move point</button><button id="answer">Answer privately</button>
<output id="ready">Starting</output><output id="ack"></output><output id="events"></output>
<script type="module">
import {acceptTasLessonChannel} from '/testing-hosting/shared/interactive/v1/tas-lesson-channel.mjs';
const channel=await acceptTasLessonChannel();
const events=[];let storageBlocked=false,parentBlocked=false;
try{localStorage.getItem('token')}catch{storageBlocked=true}
try{parent.document.body}catch{parentBlocked=true}
document.querySelector('#ready').textContent=storageBlocked&&parentBlocked&&origin==='null'?'isolated':'NOT ISOLATED';
for(const stream of channel.capabilities.streams)channel.subscribe(stream,event=>{
 events.push({stream,event});document.querySelector('#events').textContent=JSON.stringify(events);
});
function action(stream,kind,target,value){
 document.querySelector('#ack').textContent='pending';
 channel.send(stream,kind,target,value).then(x=>document.querySelector('#ack').textContent='saved '+x.revision,e=>document.querySelector('#ack').textContent=e.code||e.message);
}
document.querySelector('#point').onclick=()=>action(channel.session.mode==='personal'?'personal':'shared','object','point-a',{x:12,y:7});
document.querySelector('#answer').onclick=()=>action('personal','answer','q1','private-42');
</script>`;
export async function runInteractiveBrowser({api,accounts,group,call}){
 assert.equal(process.env.TAS_INTERACTIVE_TEST_ONLY,'1');
 assert.equal(api,'http://127.0.0.1:18081');
 assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
 assert.equal(process.env.POSTGRES_DB,'calendar_browser_test');
 assert.equal(process.env.JWT_SIGNING_KEY,undefined);
 const north=accounts.north,south=accounts.south;
 const catalog=await call('teacher/interactive-lessons/catalog',north.token);
 assert.equal(catalog.length,2);
 const session=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),
  materialId:'ege-task14-stereo-mini-v1',materialVersion:1,mode:'shared',classKind:'group',classId:group.id});
 const students=await Promise.all(north.students.map(s=>call('student-sessions',null,{workspace:north.workspace,code:s.inviteCode})));
 const assigned=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),
  materialId:'ege-task14-stereo-mini-v1',materialVersion:1,mode:'personal',classKind:'group',classId:group.id,
  participantIds:[north.students[0].membershipId]});
 await call('student/interactive-lessons/sessions/'+assigned.id,students[1].accessToken,undefined,404);
 await call('teacher/interactive-lessons/sessions/'+session.id,south.token,undefined,404);
 const assets={
  '/rt04-fixture/session.mjs':await readFile(new URL('./interactive-session-client.mjs',import.meta.url),'utf8'),
  '/rt04-fixture/broker.mjs':await readFile(new URL('./interactive-lesson-broker.mjs',import.meta.url),'utf8'),
  '/rt04-fixture/interactive-library.mjs':await readFile(new URL('./interactive-library.mjs',import.meta.url),'utf8'),
  '/rt04-fixture/interactive-session-client.mjs':await readFile(new URL('./interactive-session-client.mjs',import.meta.url),'utf8'),
  '/rt04-fixture/interactive-lesson-broker.mjs':await readFile(new URL('./interactive-lesson-broker.mjs',import.meta.url),'utf8'),
  [childModule]:await readFile(new URL('../shared/interactive/v1/tas-lesson-channel.mjs',import.meta.url),'utf8')
 };
 const browser=await chromium.launch({headless:true,args:['--no-sandbox']});
 const errors=[],sockets=[];
 let apiStopped=false;
 const container=execFileSync('docker',['ps','--filter','label=com.docker.compose.project='+process.env.TAS_REAL_COMPOSE_PROJECT,
  '--filter','label=com.docker.compose.service=api','--format','{{.ID}}'],{encoding:'utf8'}).trim();
 assert.match(container,/^[a-f0-9]{12,64}$/);
 async function open(role,token,s=session,libraryClasses=null){
  const c=await browser.newContext({viewport:{width:1100,height:800}});
  await c.route('**/*',route=>{
   const u=new URL(route.request().url());
   if(u.origin===api&&u.pathname==='/rt04-fixture/')return route.fulfill({contentType:'text/html',body:cabinet});
   if(u.origin===childOrigin&&u.pathname===childPath)return route.fulfill({contentType:'text/html',body:child});
   if((u.origin===api&&u.pathname.startsWith('/rt04-fixture/')||u.origin===childOrigin&&u.pathname===childModule)&&Object.hasOwn(assets,u.pathname))
    return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:assets[u.pathname]});
   if(u.origin===api)return route.continue();
   return route.abort();
  });
  const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
  p.on('websocket',ws=>sockets.push(ws.url()));
  await p.goto(api+'/rt04-fixture/');
  await p.waitForFunction(()=>typeof window.openFixture==='function');
  if(libraryClasses){await p.evaluate(args=>window.openLibrary(args),{token,role,classes:libraryClasses});return {c,p};}
  await p.evaluate(args=>window.openFixture(args),{session:s,token,role});
  const f=p.frameLocator('iframe');
  await f.locator('#ready').filter({hasText:/^isolated$/}).waitFor();
  assert.equal(await p.locator('iframe').getAttribute('sandbox'),'allow-scripts');
  return {c,p,f};
 }
 const events=async x=>JSON.parse(await x.f.locator('#events').textContent()||'[]');
 const waitEvent=async(x,kind,value)=>{for(let i=0;i<80;i++){
  const rows=await events(x);if(rows.some(e=>e.event.kind===kind&&JSON.stringify(e.event.value)===JSON.stringify(value)))return;
  await new Promise(r=>setTimeout(r,150));
 }assert.fail('Expected durable event not received: '+kind);};
 const saved=async x=>x.f.locator('#ack').filter({hasText:/^saved [0-9]+$/}).waitFor({timeout:45000});
 try{
  const klass={id:group.id,kind:'group',title:'Тестовая пара',members:north.students.map((s,i)=>({membershipId:s.membershipId,studentName:'Ученик '+(i+1),isApproved:true}))};
  const teacherLibrary=await open('teacher',north.token,session,[klass]);
  await teacherLibrary.p.getByLabel('Учебный материал').selectOption('ege-task17-geometry-freehand-v2');
  await teacherLibrary.p.getByLabel('Режим').selectOption('personal');
  await teacherLibrary.p.getByRole('checkbox',{name:'Ученик 2'}).uncheck();
  await teacherLibrary.p.getByRole('button',{name:'Создать назначение'}).click();
  await teacherLibrary.p.getByRole('status').filter({hasText:'Назначение сохранено.'}).waitFor();
  await teacherLibrary.p.getByText('Планиметрия ЕГЭ №17',{exact:true}).filter({visible:true}).last().waitFor();
  assert.equal(await teacherLibrary.p.getByRole('button',{name:'Открыть урок'}).count(),0,'Unadapted materials must not launch');
  const learnerLibrary=await open('student',students[0].accessToken,session,[klass]);
  await learnerLibrary.p.locator('article').filter({hasText:'Планиметрия ЕГЭ №17'}).waitFor();
  const otherLibrary=await open('student',students[1].accessToken,session,[klass]);
  await otherLibrary.p.locator('article').filter({hasText:'Стереометрия ЕГЭ №14'}).waitFor();
  assert.equal(await otherLibrary.p.locator('article').filter({hasText:'Планиметрия ЕГЭ №17'}).count(),0);
  await teacherLibrary.c.close();await learnerLibrary.c.close();await otherLibrary.c.close();
  console.log('PASS: real library controller, approved participant selection, persisted assignment, student discovery, unadapted launch blocked');
  const t=await open('teacher',north.token),a=await open('student',students[0].accessToken),b=await open('student',students[1].accessToken);
  await t.f.locator('#point').click();await saved(t);
  await waitEvent(a,'object',{x:12,y:7});await waitEvent(b,'object',{x:12,y:7});
  await a.f.locator('#answer').click();await saved(a);await waitEvent(a,'answer','private-42');
  assert.ok(!(await events(b)).some(e=>e.event.kind==='answer'));assert.ok(!(await events(t)).some(e=>e.event.kind==='answer'));
  const inspect=await t.p.evaluate(async member=>{
   const values=[];const stream='student/'+member.replaceAll('-','');
   window.rtClient.subscribe(stream,e=>values.push(e.value));await window.rtClient.flush();return values;
  },north.students[0].membershipId);
  assert.deepEqual(inspect,['private-42']);
  console.log('PASS: actual three Chromium contexts, real SignalR WebSockets, opaque lesson iframe, private answer isolation and teacher inspection');
  await a.c.close();const fresh=await open('student',students[0].accessToken);
  await waitEvent(fresh,'object',{x:12,y:7});await waitEvent(fresh,'answer','private-42');
  const personal=await open('student',students[0].accessToken,assigned);
  assert.deepEqual(await events(personal),[]);
  // Stop real API, queue a change and ensure no false saved indication.
  execFileSync('docker',['stop',container],{stdio:'pipe'});apiStopped=true;
  await personal.f.locator('#point').click();
  await personal.p.locator('#state').filter({hasText:/^offline$/}).waitFor();
  assert.equal(await personal.f.locator('#ack').textContent(),'pending');
  execFileSync('docker',['start',container],{stdio:'pipe'});apiStopped=false;
  await saved(personal);await waitEvent(personal,'object',{x:12,y:7});
  const reopened=await open('student',students[0].accessToken,assigned);await waitEvent(reopened,'object',{x:12,y:7});
  assert.ok(!(await events(reopened)).some(e=>e.event.kind==='answer'));
  console.log('PASS: real API restart, pending edit not falsely saved, replay in fresh browser, separate personal assignment');
  await call('teacher/students/'+north.students[0].membershipId+'/archive',north.token,{},200);
  await reopened.p.locator('iframe').waitFor({state:'detached',timeout:45000});
  assert.ok(sockets.length>=5&&sockets.every(s=>s===api.replace('http:','ws:')+'/hubs/interactives'));
  assert.deepEqual(errors,[]);
  console.log('PASS: revoked participant channel closed; no token in WebSocket URL and no legacy transport');
 }finally{
  if(apiStopped)execFileSync('docker',['start',container],{stdio:'pipe'});
  await browser.close();
 }
}
