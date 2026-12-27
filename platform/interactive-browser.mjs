// Real Chromium contexts + isolated Docker API/PostgreSQL. Only the test
// document and its static JS assets are route-fulfilled; no API/Hub mocks.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {chromium} from 'playwright';
import {checkFormula17Entry} from './interactive-17-direct-browser.mjs';

const childOrigin='https://arthur200014.github.io';
const childPath='/testing-hosting/EGA/14/stereo-mini.html';
const planimetryPath='/testing-hosting/EGA/17/picture.html';
const formulaPath='/testing-hosting/EGA/17/formula.html';
const trigPath='/testing-hosting/EGA/6/триг-теория.html';
const trigId='ege13-trig-diary-shared-guide-v1';
const mudId='ege07-mud-academy-trig-any-angle-guide',mudPath='/testing-hosting/EGA/7/привидение.html';
const logId='ege06-log-academy-shrek-guide',logPath='/testing-hosting/EGA/7/лог-теория.html';
const algebraId='ege9-algebra-bikini-bottom-guide-v2',algebraPath='/testing-hosting/EGA/9/алгебра.html';
const prob5Id='ege05-probability-minion-guide-v3',prob5Path='/testing-hosting/EGA/5/gaid.html';
const mcId='ege10-minecraft-guide-v15-stable-ui-systems',mcPath='/testing-hosting/EGA/10/gaid.html';
const equationsId='ege13-guide-corporation-equations-v9',equationsPath='/testing-hosting/EGA/13/gaid.html';
const swampId='ege07-swamp-guide-shrek-scroll-v3',swampPath='/testing-hosting/EGA/7/gaid.html';
const derivativeId='ege-task12-derivatives-guide-v1',derivativePath='/testing-hosting/EGA/12/gaid.html';
const vector2Id='ege-task02-vector-worksheets-v1',vector2Path='/testing-hosting/EGA/2/prototip.html';
const finance16Id='ege-task16-finance-worksheets-v1',finance16Path='/testing-hosting/EGA/16/prot.html';
const spongeId='ege9-spongebob-guide-current-v1',spongePath='/testing-hosting/EGA/9/gaid.html';
const sim16Id='ege16-simpsons-guide-v5-realbank',sim16Path='/testing-hosting/EGA/16/gaid.html';
const childModule='/testing-hosting/shared/interactive/v1/tas-lesson-channel.mjs';
const cabinet=String.raw`<!doctype html><meta charset="utf-8"><title>Isolated SDK browser fixture</title><p id="state">Idle</p><main></main>
<script type="module">
import {createInteractiveSessionClient} from '/rt04-fixture/session.mjs';
import {createSandboxedInteractiveFrame} from '/rt04-fixture/broker.mjs';
import {createInteractiveLibrary} from '/rt04-fixture/interactive-library.mjs';
window.openLibrary=({token,role,classes,lessonContext=false})=>{
 const library=createInteractiveLibrary({origin:location.origin,role,getToken:()=>token,getClasses:()=>classes,enabled:true,lessonContext});
 const root=document.createElement('section');root.dataset.interactiveLibrary='';document.querySelector('main').append(root);library.mount(root);return true;
};
window.openFixture=async({session,token,role,inspection=null,teacherRoster=null})=>{
 const status=document.querySelector('#state');
 let frame;
 const client=createInteractiveSessionClient({origin:location.origin,sessionId:session.id,getAccessToken:async()=>token,
  onStatus:s=>{status.textContent=s.state;frame?.status(s);}});
 window.rtClient=client;window.fixturePublicTurns=[];
 const subscribe=client.subscribe;client.subscribe=(stream,fn,opts)=>subscribe(stream,e=>{
  if(stream==='shared'&&e.target==='planimetry:game-public'&&e.value.open&&e.value.cardId!==null)window.fixturePublicTurns.push(e.value);
  fn(e);
 },opts);
 const joined=await client.connect();window.rtJoined=joined;
 frame=createSandboxedInteractiveFrame({session:joined,client,role,inspection,teacherRoster,onPdf:async(blob,mode)=>{window.lastPdf={mode,size:blob.size,header:await blob.slice(0,5).text()};}});
 frame.frame.style.cssText='display:block;width:100%;height:calc(100vh - 60px);border:0';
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
 assert.equal(catalog.length,17);
 const tasks=catalog.find(x=>x.id==='ege-task17-planimetry-tasks-v1');
 assert.equal(tasks.path,'EGA/17/tasks.html');assert.equal(tasks.version,1);assert.equal(tasks.launchReady,true);
 assert.equal(catalog.find(x=>x.id==='ege-task17-planimetry-kitchen-v1').launchReady,true);
 const trigMaterial=catalog.find(x=>x.id===trigId);assert.equal(trigMaterial.path,'EGA/6/триг-теория.html');assert.equal(trigMaterial.launchReady,true);
 assert.equal(catalog.find(x=>x.id===mudId&&x.launchReady===true).path,'EGA/7/привидение.html');
 assert.equal(catalog.find(x=>x.id===logId&&x.launchReady===true).path,'EGA/7/лог-теория.html');
 assert.equal(catalog.find(x=>x.id===algebraId&&x.launchReady===true).path,'EGA/9/алгебра.html');
 assert.equal(catalog.find(x=>x.id===prob5Id&&x.launchReady===true).path,'EGA/5/gaid.html');
 assert.equal(catalog.find(x=>x.id===mcId&&x.launchReady===true).path,'EGA/10/gaid.html');
 assert.equal(catalog.find(x=>x.id===equationsId&&x.launchReady===true).path,'EGA/13/gaid.html');
 assert.equal(catalog.find(x=>x.id===swampId&&x.launchReady===true).path,'EGA/7/gaid.html');
 assert.equal(catalog.find(x=>x.id===derivativeId&&x.launchReady===true).path,'EGA/12/gaid.html');
 assert.equal(catalog.find(x=>x.id===vector2Id&&x.launchReady===true).path,'EGA/2/prototip.html');
 assert.equal(catalog.find(x=>x.id===finance16Id&&x.launchReady===true).path,'EGA/16/prot.html');
 assert.equal(catalog.find(x=>x.id===spongeId&&x.launchReady===true).path,'EGA/9/gaid.html');
 assert.equal(catalog.find(x=>x.id===sim16Id&&x.launchReady===true).path,'EGA/16/gaid.html');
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
 async function newFixture(realPage,finiteGuide=false,simpsons=false){
  const c=await browser.newContext({viewport:{width:1100,height:800}});
  if(simpsons)await c.addInitScript(()=>{window.__mediaPlay=0;window.__audioCtor=0;const ctor=function(){window.__audioCtor++;throw Error("audio forbidden in synthetic test")};Object.defineProperty(window,"AudioContext",{value:ctor});Object.defineProperty(window,"webkitAudioContext",{value:ctor});HTMLMediaElement.prototype.play=function(){window.__mediaPlay++;throw Error("audio forbidden in synthetic test")};});
  const forbidden=[];
  await c.route('**/*',async route=>{
   const u=new URL(route.request().url());
   if(u.origin===api&&u.pathname==='/rt04-fixture/')return route.fulfill({contentType:'text/html',body:cabinet});
   if(u.origin===childOrigin&&(u.pathname===childPath||realPage&&(u.pathname===planimetryPath||u.pathname===formulaPath)))return route.fulfill({contentType:'text/html',body:realPage?await readFile(new URL(u.pathname===formulaPath?'../EGA/17/formula.html':u.pathname===planimetryPath?'../EGA/17/picture.html':'../EGA/14/stereo-mini.html',import.meta.url),'utf8'):child});
   if(realPage&&simpsons&&u.origin===childOrigin&&u.pathname===sim16Path){
    // Never serve/decode the original inert local audio data in CI.
    const html=(await readFile(new URL('../EGA/16/gaid.html',import.meta.url),'utf8')).replace(/(<template id="simpsons16OriginalAudio">)[\s\S]*?(<\/template>)/,'$1$2');
    return route.fulfill({contentType:'text/html',headers:{'Content-Security-Policy':"media-src 'none'"},body:html});
   }
   if(realPage&&finiteGuide&&u.origin===childOrigin&&[trigPath,mudPath,logPath,algebraPath,prob5Path,mcPath,equationsPath,swampPath,derivativePath,vector2Path,finance16Path,spongePath].includes(decodeURIComponent(u.pathname)))
    return route.fulfill({contentType:'text/html',...(decodeURIComponent(u.pathname)===spongePath?{headers:{'Content-Security-Policy':"media-src 'none'"}}:{}),body:await readFile(new URL(decodeURIComponent(u.pathname)===spongePath?'../EGA/9/gaid.html':decodeURIComponent(u.pathname)===finance16Path?'../EGA/16/prot.html':decodeURIComponent(u.pathname)===vector2Path?'../EGA/2/prototip.html':decodeURIComponent(u.pathname)===derivativePath?'../EGA/12/gaid.html':decodeURIComponent(u.pathname)===swampPath?'../EGA/7/gaid.html':decodeURIComponent(u.pathname)===equationsPath?'../EGA/13/gaid.html':decodeURIComponent(u.pathname)===mcPath?'../EGA/10/gaid.html':decodeURIComponent(u.pathname)===prob5Path?'../EGA/5/gaid.html':decodeURIComponent(u.pathname)===algebraPath?'../EGA/9/алгебра.html':decodeURIComponent(u.pathname)===logPath?'../EGA/7/лог-теория.html':decodeURIComponent(u.pathname)===mudPath?'../EGA/7/привидение.html':'../EGA/6/триг-теория.html',import.meta.url),'utf8')});
   // The original diary imports public font CSS; keep static typography separate
   // from Firebase/GAS credentials/results. The CI itself never loads it.
   if(finiteGuide&&(u.hostname==='fonts.googleapis.com'||u.hostname==='cdn.jsdelivr.net'))return route.fulfill({contentType:u.pathname.endsWith('.js')?'text/javascript':'text/css',body:''});
   if(realPage&&u.origin===childOrigin&&u.pathname==='/testing-hosting/EGA/17/picture-consequences.js')return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(new URL('../EGA/17/picture-consequences.js',import.meta.url),'utf8')});
   if(realPage&&u.origin===childOrigin&&/^\/testing-hosting\/shared\/interactive\/v1\/[a-z0-9-]+\.(?:js|mjs)$/.test(u.pathname)){
    const name=u.pathname.split('/').pop();
    return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(new URL('../shared/interactive/v1/'+name,import.meta.url),'utf8')});
   }
   if((u.origin===api&&u.pathname.startsWith('/rt04-fixture/')||u.origin===childOrigin&&u.pathname===childModule)&&Object.hasOwn(assets,u.pathname))
    return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:assets[u.pathname]});
   if(u.origin===api)return route.continue();
   if(realPage&&/firebase|googleapis|script\.google/i.test(u.hostname))forbidden.push(u.hostname);
   return route.abort();
  });
  const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
  p.on('websocket',ws=>sockets.push(ws.url()));
  return {c,p,forbidden};
 }
 async function open(role,token,s=session,libraryClasses=null,realPage=false,inspection=null,lessonContext=false){
  const {c,p,forbidden}=await newFixture(realPage,[trigId,mudId,logId,algebraId,prob5Id,mcId,equationsId,swampId,derivativeId,vector2Id,finance16Id,spongeId,sim16Id].includes(s.materialId),s.materialId===sim16Id);
  await p.goto(api+'/rt04-fixture/');
  await p.waitForFunction(()=>typeof window.openFixture==='function');
  if(libraryClasses){await p.evaluate(args=>window.openLibrary(args),{token,role,classes:libraryClasses,lessonContext});return {c,p};}
  const teacherRoster=realPage&&role==='teacher'&&!inspection&&s.mode!=='personal'?
   await call('teacher/interactive-lessons/sessions/'+s.id+'/participants',token):null;
  await p.evaluate(args=>window.openFixture(args),{session:s,token,role,inspection,teacherRoster});
  const f=p.frameLocator('iframe');
  if(realPage)try{await f.locator('[data-tas-status]').filter({hasText:inspection?/TAS · Только просмотр/:/TAS · Сохранено/}).waitFor({timeout:30000});}
  catch(e){console.error('Real lesson initialization',s.materialId,await f.locator('[data-tas-status]').textContent({timeout:1000}).catch(()=>'<no status>'),errors.slice(-5));throw e;}
  else await f.locator('#ready').filter({hasText:/^isolated$/}).waitFor();
  assert.equal(await p.locator('iframe').getAttribute('sandbox'),'allow-scripts');
  return {c,p,f,forbidden};
 }
 const events=async x=>JSON.parse(await x.f.locator('#events').textContent()||'[]');
 const waitEvent=async(x,kind,value)=>{for(let i=0;i<80;i++){
  const rows=await events(x);if(rows.some(e=>e.event.kind===kind&&JSON.stringify(e.event.value)===JSON.stringify(value)))return;
  await new Promise(r=>setTimeout(r,150));
 }assert.fail('Expected durable event not received: '+kind);};
 const saved=async x=>x.f.locator('#ack').filter({hasText:/^saved [0-9]+$/}).waitFor({timeout:45000});
 async function drawIn(x,areaSelector,inkSelector){
  const area=x.f.locator(areaSelector);await area.scrollIntoViewIfNeeded();
  const b=await area.boundingBox();assert.ok(b&&b.width>100&&b.height>50);
  // Real pointer input, but only on the visible drawing surface rather than
  // a clipped part of the full-page SVG outside the iframe viewport.
  const target=await area.evaluate((e,selector)=>{
   const r=e.getBoundingClientRect(),ink=document.querySelector(selector);
   for(const fy of [.35,.45,.55,.65])for(const fx of [.2,.3,.4]){
    const x=r.left+r.width*fx,y=r.top+r.height*fy,x2=x+Math.min(60,r.width*.15),y2=y+Math.min(25,r.height*.1);
    if(document.elementFromPoint(x,y)===ink&&document.elementFromPoint(x2,y2)===ink)return {dx:x-r.left,dy:y-r.top,dx2:x2-r.left,dy2:y2-r.top};
   }return null;
  },inkSelector);
  assert.ok(target,'Visible pen target must be actual sheet SVG');
  await x.p.mouse.move(b.x+target.dx,b.y+target.dy);await x.p.mouse.down();
  await x.p.mouse.move(b.x+target.dx2,b.y+target.dy2,{steps:10});await x.p.mouse.up();
  await x.f.locator(inkSelector+' path[data-ink-id]').first().waitFor();
 }
 try{
  const klass={id:group.id,kind:'group',title:'Тестовая пара',members:north.students.map((s,i)=>({membershipId:s.membershipId,studentName:'Ученик '+(i+1),isApproved:true}))};
  const teacherLibrary=await open('teacher',north.token,session,[klass],true);
  await teacherLibrary.p.getByLabel('Учебный материал').selectOption('ege-task17-geometry-freehand-v2');
  await teacherLibrary.p.getByLabel('Режим').selectOption('personal');
  await teacherLibrary.p.getByRole('checkbox',{name:'Ученик 2'}).uncheck();
  await teacherLibrary.p.getByRole('button',{name:'Создать назначение'}).click();
  await teacherLibrary.p.getByRole('status').filter({hasText:'Назначение сохранено.'}).waitFor();
  await teacherLibrary.p.getByText('Планиметрия ЕГЭ №17',{exact:true}).filter({visible:true}).last().waitFor();
  const teacherCard=teacherLibrary.p.locator('article').filter({hasText:'Планиметрия ЕГЭ №17'});
  await teacherCard.getByRole('button',{name:'Открыть урок'}).click();
  await teacherLibrary.p.frameLocator('iframe').locator('[data-tas-status]').filter({hasText:'Только просмотр'}).waitFor();
  await teacherLibrary.p.getByRole('button',{name:'Закрыть урок'}).click();
  const learnerLibrary=await open('student',students[0].accessToken,session,[klass],true);
  const learnerCard=learnerLibrary.p.locator('article').filter({hasText:'Планиметрия ЕГЭ №17'});
  await learnerCard.getByRole('button',{name:'Открыть урок'}).click();
  await learnerLibrary.p.frameLocator('iframe').locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
  await learnerLibrary.p.frameLocator('iframe').locator('#next').click();
  await learnerLibrary.p.frameLocator('iframe').locator('.slide.active[data-block="2"]').waitFor();
  await learnerLibrary.p.getByRole('button',{name:'Закрыть урок'}).click();
  const otherLibrary=await open('student',students[1].accessToken,session,[klass]);
  await otherLibrary.p.locator('article').filter({hasText:'Стереометрия ЕГЭ №14'}).waitFor();
  assert.equal(await otherLibrary.p.locator('article').filter({hasText:'Планиметрия ЕГЭ №17'}).count(),0);
  await teacherLibrary.c.close();await learnerLibrary.c.close();await otherLibrary.c.close();
  console.log('PASS: real library controller, approved participant selection, persisted assignment, student discovery, real teacher inspection and learner launch from library');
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
  // Actual repository HTML and modules, not the simplified transport fixture.
  const real=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),
   materialId:'ege-task14-stereo-mini-v1',materialVersion:1,mode:'personal',classKind:'group',classId:group.id,participantIds:[north.students[0].membershipId]});
  const stereo=await open('student',students[0].accessToken,real,null,true);
  // Place only the real pointer on an unobscured, stable content target. The fixed
  // historical collab panel can otherwise intercept Playwright auto-scroll.
  const clickContent=async loc=>{
   const pos=await loc.evaluate(el=>new Promise((resolve,reject)=>{
    const levels=[.68,.42,.8,.28],deadline=performance.now()+4000;let index=0,previous=null,stable=0,blocker='';
    el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
    function tick(){
     if(!el.isConnected||performance.now()>deadline){reject(Error('No stable unobscured target: '+blocker));return;}
     const r=el.getBoundingClientRect(),box=[r.left,r.top,r.width,r.height];
     stable=previous&&box.every((v,i)=>Math.abs(v-previous[i])<.5)?stable+1:0;previous=box;
     if(stable>=2&&r.width>0&&r.height>0){
      for(const fy of [.5,.25,.75])for(const fx of [.5,.25,.75]){
       const x=r.left+fx*r.width,y=r.top+fy*r.height;if(x<1||x>=innerWidth-1||y<1||y>=innerHeight-1)continue;
       const hit=document.elementFromPoint(x,y);if(hit&&el.contains(hit)){resolve({x:x-r.left,y:y-r.top});return;}
       blocker=hit?.closest('[id]')?.id||hit?.tagName||'outside';
      }
      if(index<levels.length){window.scrollBy({top:r.top+r.height/2-innerHeight*levels[index++],behavior:'instant'});previous=null;stable=0;}
     }
     requestAnimationFrame(tick);
    }tick();
   }));
   await loc.click({position:pos});
  };
  const ready=async x=>x.f.locator('[data-tas-status]').filter({hasText:/^TAS · Сохранено$/}).waitFor({timeout:30000});
  const startTitle=await stereo.f.locator('#tasknum').textContent();
  // First task has multiple-choice answers. Capture a real local answer.
  await stereo.f.locator('#answers [data-o]').first().click();
  await stereo.f.locator('#feedback').filter({hasText:/Верно|Пока неверно/}).waitFor();
  await ready(stereo);
  await stereo.f.locator('#next').click();
  await stereo.f.locator('#tasknum').filter({hasNotText:startTitle}).waitFor();
  await ready(stereo);const nextTitle=await stereo.f.locator('#tasknum').textContent();
  const figure=stereo.f.locator('#svg'),before=await figure.innerHTML();
  await figure.focus();await stereo.p.keyboard.press('ArrowRight');
  assert.notEqual(await figure.innerHTML(),before,'Real stereometry rotation must change drawing');
  await ready(stereo);
  const rotated=await figure.innerHTML();
  await stereo.f.locator('#boardToolbar [data-board-tool=pen]').click();
  await drawIn(stereo,'#paperA','#inkA');
  await ready(stereo);
  await stereo.f.locator('#lesson-menu summary').click();
  await stereo.f.locator('#pdfNotes').click();
  await stereo.p.waitForFunction(()=>window.lastPdf?.header==='%PDF-'&&window.lastPdf?.size>1000,{},{timeout:45000});
  assert.equal(await stereo.p.evaluate(()=>window.lastPdf.mode),'notes');
  await stereo.f.locator('#lesson-menu summary').click();
  // Inspect the actual durable event stream from a fresh trusted teacher connection.
  const check=await t.p.evaluate(async({sessionId,token,member})=>{
   const {createInteractiveSessionClient}=await import('/rt04-fixture/session.mjs');
   const c=createInteractiveSessionClient({origin:location.origin,sessionId,getAccessToken:async()=>token,autoPoll:false});
   const values=[];c.subscribe('student/'+member.replaceAll('-',''),e=>values.push(e));await c.connect();await c.flush();c.leave();return values;
  },{sessionId:real.id,token:north.token,member:north.students[0].membershipId});
  assert.ok(check.some(e=>e.kind==='object'&&e.target.startsWith('stereo:work:')));
  assert.ok(check.some(e=>e.kind==='page'));assert.ok(check.some(e=>e.kind==='camera'));
  assert.ok(check.some(e=>e.kind==='ink'&&e.value.done===true),'Durable completed stroke required');
  assert.deepEqual(stereo.forbidden,[],'TAS page must not contact Firebase or GAS');
  await stereo.c.close();
  const restored=await open('student',students[0].accessToken,real,null,true);
  assert.equal(await restored.f.locator('#tasknum').textContent(),nextTitle);
  assert.equal(await restored.f.locator('#svg').innerHTML(),rotated);
  await restored.f.locator('#inkA path[data-ink-id]').first().waitFor();
  await restored.f.locator('#boardToolbar [data-board-tool=cursor]').click();
  await restored.f.locator('#prev').click();await restored.f.locator('#tasknum').filter({hasText:startTitle}).waitFor();
  await restored.f.locator('#feedback').filter({hasText:/Верно|Пока неверно/}).waitFor();await ready(restored);
  assert.deepEqual(restored.forbidden,[]);
  const personalRoster=await call('teacher/interactive-lessons/sessions/'+real.id+'/participants',north.token);
  assert.equal(personalRoster.length,1);
  const inspectStereo=await open('teacher',north.token,real,null,true,personalRoster[0]);
  assert.equal(await inspectStereo.f.locator('body').evaluate(b=>b.inert),true);
  await inspectStereo.f.locator('#tasknum').filter({hasText:startTitle}).waitFor();
  await inspectStereo.f.locator('#feedback').filter({hasText:/Верно|Пока неверно/}).waitFor();
  assert.deepEqual(inspectStereo.forbidden,[]);await inspectStereo.c.close();
  console.log('PASS: real stereo-mini.html personal mode: answer, page, rotation, completed ink, fresh browser restore and read-only teacher inspection; no Firebase/GAS');
  await restored.c.close();
  // Real paired stereometry: stable server slots, teacher navigation and
  // private answer streams; the old Firebase lobby must remain unused.
  const paired=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),
   materialId:'ege-task14-stereo-mini-v1',materialVersion:1,mode:'shared',classKind:'group',classId:group.id,
   participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const pairTeacher=await open('teacher',north.token,paired,null,true);
  const pairStudents=await Promise.all(students.slice(0,2).map(x=>open('student',x.accessToken,paired,null,true)));
  const slots=await Promise.all(pairStudents.map(x=>x.p.evaluate(()=>window.rtJoined.participantSlot)));
  assert.deepEqual([...slots].sort(),[1,2]);
  const aStudent=pairStudents[slots.indexOf(1)],bStudent=pairStudents[slots.indexOf(2)];
  assert.equal(await pairTeacher.f.locator('#variantB').isVisible(),true);
  assert.equal(await aStudent.f.locator('#next').isDisabled(),true);
  assert.equal(await bStudent.f.locator('#next').isDisabled(),true);
  const titles=await Promise.all(pairStudents.map(x=>x.f.locator('#tasknum').textContent()));
  await pairTeacher.f.locator('#next').click();
  await Promise.all(pairStudents.map((x,i)=>x.f.locator('#tasknum').filter({hasNotText:titles[i]}).waitFor()));
  await aStudent.f.locator('#answers [data-o]').first().click();
  await aStudent.f.locator('#feedback').filter({hasText:/Верно|Пока неверно/}).waitFor();await ready(aStudent);
  const pairPrivate=await pairTeacher.p.evaluate(async({sessionId,token,member})=>{
   const {createInteractiveSessionClient}=await import('/rt04-fixture/session.mjs');
   const c=createInteractiveSessionClient({origin:location.origin,sessionId,getAccessToken:async()=>token,autoPoll:false});
   const values=[];c.subscribe('student/'+member.replaceAll('-',''),e=>values.push(e));await c.connect();
   const until=Date.now()+15000;
   while(!values.some(e=>e.target.startsWith('stereo:work:'))&&Date.now()<until){await c.flush();await new Promise(r=>setTimeout(r,150));}
   c.leave();return values;
  },{sessionId:paired.id,token:north.token,member:north.students[slots.indexOf(1)].membershipId});
  assert.ok(pairPrivate.some(e=>e.target.startsWith('stereo:work:')));
  await pairTeacher.f.locator('#feedback').filter({hasText:/Верно|Пока неверно/}).waitFor();
  assert.deepEqual(pairTeacher.forbidden,[]);for(const x of pairStudents)assert.deepEqual(x.forbidden,[]);
  await pairTeacher.c.close();for(const x of pairStudents)await x.c.close();
  console.log('PASS: real paired stereo teacher navigation, stable A/B roles and private answer');
  const geometry=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),
   materialId:'ege-task17-geometry-freehand-v2',materialVersion:1,mode:'personal',classKind:'group',classId:group.id,participantIds:[north.students[0].membershipId]});
  const geo=await open('student',students[0].accessToken,geometry,null,true);
  await geo.f.locator('#next').click();await geo.f.locator('#page').waitFor();
  assert.equal(await geo.f.locator('#page').inputValue(),'2');await ready(geo);
  await geo.f.locator('#worksheet-quiz-toggle').click();
  await geo.f.locator('.slide.active [data-quiz-action=yes]').click();
  await geo.f.locator('.slide.active .worksheet-quiz-feedback').waitFor();await ready(geo);
  await geo.f.locator('#worksheet-quiz-toggle').click();
  await geo.f.locator('[data-jtool=pen]').click();
  await drawIn(geo,'.slide.active .free-panel[data-slot="1"] .free-paper','#joint-ink');await ready(geo);
  await geo.f.locator('[data-jtool=cursor]').click();
  await geo.f.locator('#export-pdf').click();
  await geo.p.waitForFunction(()=>window.lastPdf?.header==='%PDF-'&&window.lastPdf?.size>1000,{},{timeout:45000});
  await geo.f.locator('[data-jtool=cursor]').click();
  await geo.f.locator('#formula-launch').click();
  await geo.f.locator('#k-options .k-option').first().click();await geo.f.locator('#k-feedback').waitFor();await ready(geo);
  const question=await geo.f.locator('#k-question').textContent();
  const selected=await geo.f.locator('#k-options button').evaluateAll(bs=>bs.every(b=>b.disabled));
  assert.equal(selected,true);
  const geoCheck=await t.p.evaluate(async({sessionId,token,member})=>{
   const {createInteractiveSessionClient}=await import('/rt04-fixture/session.mjs');
   const c=createInteractiveSessionClient({origin:location.origin,sessionId,getAccessToken:async()=>token,autoPoll:false});
   const values=[];c.subscribe('student/'+member.replaceAll('-',''),e=>values.push(e));await c.connect();
   const until=Date.now()+15000;
   const complete=()=>values.some(e=>e.target==='planimetry:game'&&e.value.selected!==null)&&
    values.some(e=>e.target==='planimetry:quiz:2:1'&&e.value.answers.length===1)&&values.some(e=>e.kind==='ink'&&e.value.done===true);
   while(!complete()&&Date.now()<until){await c.flush();await new Promise(r=>setTimeout(r,150));}
   c.leave();return values;
  },{sessionId:geometry.id,token:north.token,member:north.students[0].membershipId});
  assert.ok(geoCheck.some(e=>e.target==='planimetry:game'&&e.value.selected!==null));
  assert.ok(geoCheck.some(e=>e.target==='planimetry:quiz:2:1'&&e.value.answers.length===1));
  assert.ok(geoCheck.some(e=>e.kind==='ink'&&e.value.done===true));
  assert.deepEqual(geo.forbidden,[]);await geo.c.close();
  const geoRestored=await open('student',students[0].accessToken,geometry,null,true);
  await geoRestored.f.locator('#fq.open').waitFor();
  assert.equal(await geoRestored.f.locator('#k-question').textContent(),question);
  assert.equal(await geoRestored.f.locator('#k-options button').evaluateAll(bs=>bs.every(b=>b.disabled)),true);
  await geoRestored.f.locator('#fq-close').click();assert.equal(await geoRestored.f.locator('#page').inputValue(),'2');
  await geoRestored.f.locator('#joint-ink path[data-ink-id]').first().waitFor();
  await geoRestored.f.locator('#worksheet-quiz-toggle').click();
  await geoRestored.f.locator('.slide.active .worksheet-quiz-feedback').waitFor();
  assert.deepEqual(geoRestored.forbidden,[]);await geoRestored.c.close();
  console.log('PASS: actual picture.html worksheet navigation, quiz, ink, kitchen answer and fresh restore, no Firebase/GAS');
  const geoPair=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),
   materialId:'ege-task17-geometry-freehand-v2',materialVersion:1,mode:'teacher-led',classKind:'group',classId:group.id,
   participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const geoTeacher=await open('teacher',north.token,geoPair,null,true);
  const geoStudents=await Promise.all(students.slice(0,2).map(x=>open('student',x.accessToken,geoPair,null,true)));
  const geoSlots=await Promise.all(geoStudents.map(x=>x.p.evaluate(()=>window.rtJoined.participantSlot)));
  assert.deepEqual([...geoSlots].sort(),[1,2]);
  await geoTeacher.f.locator('#next').click();
  await Promise.all(geoStudents.map(x=>x.f.locator('.slide.active[data-block="2"]').waitFor()));
  const geoB=geoStudents[geoSlots.indexOf(2)];
  assert.equal(await geoB.f.locator('#next').isDisabled(),true);
  await geoTeacher.f.locator('.slide.active .free-reveal[data-ref="1"]').click();
  await geoStudents[geoSlots.indexOf(1)].f.locator('.slide.active .free-panel[data-slot="1"] .free-reference').waitFor();
  await geoB.f.locator('#worksheet-quiz-toggle').click();
  await geoB.f.locator('.slide.active .free-panel[data-slot="2"] [data-quiz-action="yes"]').click();
  await ready(geoB);
  const bPrivate=await geoTeacher.p.evaluate(async({sessionId,token,member})=>{
   const {createInteractiveSessionClient}=await import('/rt04-fixture/session.mjs');
   const c=createInteractiveSessionClient({origin:location.origin,sessionId,getAccessToken:async()=>token,autoPoll:false});
   const values=[];c.subscribe('student/'+member.replaceAll('-',''),e=>values.push(e));await c.connect();
   const until=Date.now()+15000;
   while(!values.some(e=>e.target==='planimetry:quiz:2:2')&&Date.now()<until){await c.flush();await new Promise(r=>setTimeout(r,150));}
   c.leave();return values;
  },{sessionId:geoPair.id,token:north.token,member:north.students[geoSlots.indexOf(2)].membershipId});
  assert.ok(bPrivate.some(e=>e.target==='planimetry:quiz:2:2'));
  await geoTeacher.f.locator('#worksheet-quiz-b').click();
  await geoTeacher.f.locator('.slide.active .free-panel[data-slot="2"] .worksheet-quiz-feedback').waitFor();
  assert.equal(await geoTeacher.f.locator('.slide.active .free-panel[data-slot="2"] [data-quiz-action="next"]').isDisabled(),true);
  await geoTeacher.f.locator('#worksheet-quiz-b').click();
  await geoTeacher.f.locator('#formula-launch').click();
  await Promise.all(geoStudents.map(x=>x.f.locator('#fq.open').waitFor()));
  const geoA=geoStudents[geoSlots.indexOf(1)];
  await geoA.f.locator('#k-options .k-option').first().click();
  await geoTeacher.f.locator('#k-feedback').waitFor();
  assert.equal(await geoB.f.locator('#k-feedback').isVisible(),false);
  await geoTeacher.f.locator('#k-continue').click();
  await ready(geoTeacher);
  console.log('PASS: actual shared kitchen teacher presentation, private active-seat answer and teacher advancement');
  for(const x of [geoTeacher,...geoStudents]){assert.deepEqual(x.forbidden,[]);await x.c.close();}
  console.log('PASS: actual paired planimetry teacher-led worksheet, per-slot quiz privacy and teacher reveal');
  const formula=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),
   materialId:'ege-task17-planimetry-kitchen-v1',materialVersion:1,mode:'personal',classKind:'group',classId:group.id,participantIds:[north.students[0].membershipId]});
  const fm=await open('student',students[0].accessToken,formula,null,true);
  await fm.f.locator('#next').click();assert.equal(await fm.f.locator('#page').inputValue(),'2');
  await fm.f.locator('[data-jtool=pen]').click();await drawIn(fm,'.slide.active','#joint-ink');await ready(fm);
  await fm.f.locator('[data-jtool=cursor]').click();await fm.f.locator('#export-pdf').click();
  await fm.p.waitForFunction(()=>window.lastPdf?.header==='%PDF-'&&window.lastPdf?.size>1000,{},{timeout:45000});
  await fm.f.locator('#formula-launch').click();await fm.f.locator('#k-options .k-option').first().click();await fm.f.locator('#k-feedback').waitFor();await ready(fm);
  const formulaQuestion=await fm.f.locator('#k-question').textContent();
  const formulaStored=await t.p.evaluate(async({sessionId,token,member})=>{
   const {createInteractiveSessionClient}=await import('/rt04-fixture/session.mjs');
   const c=createInteractiveSessionClient({origin:location.origin,sessionId,getAccessToken:async()=>token,autoPoll:false});
   const values=[];c.subscribe('student/'+member.replaceAll('-',''),e=>values.push(e));await c.connect();
   const until=Date.now()+15000;const complete=()=>values.some(e=>e.target==='planimetry:game'&&e.value.selected!==null)&&values.some(e=>e.kind==='ink'&&e.value.done===true);
   while(!complete()&&Date.now()<until){await c.flush();await new Promise(r=>setTimeout(r,150));}
   c.leave();return values;
  },{sessionId:formula.id,token:north.token,member:north.students[0].membershipId});
  assert.ok(formulaStored.some(e=>e.target==='planimetry:game'&&e.value.selected!==null));assert.ok(formulaStored.some(e=>e.kind==='ink'&&e.value.done===true));
  assert.deepEqual(fm.forbidden,[]);await fm.c.close();
  const fmRestore=await open('student',students[0].accessToken,formula,null,true);
  await fmRestore.f.locator('#fq.open').waitFor();assert.equal(await fmRestore.f.locator('#k-question').textContent(),formulaQuestion);
  assert.equal(await fmRestore.f.locator('#k-options button').evaluateAll(bs=>bs.every(b=>b.disabled)),true);
  await fmRestore.f.locator('#fq-close').click();assert.equal(await fmRestore.f.locator('#page').inputValue(),'2');
  await fmRestore.f.locator('#joint-ink path[data-ink-id]').first().waitFor();assert.deepEqual(fmRestore.forbidden,[]);await fmRestore.c.close();
  console.log('PASS: formula.html TAS personal game, durable ink and PDF, fresh replay, no legacy network');
  const formulaPair=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),
   materialId:'ege-task17-planimetry-kitchen-v1',materialVersion:1,mode:'shared',classKind:'group',classId:group.id,
   participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const fmTeacher=await open('teacher',north.token,formulaPair,null,true);
  const fmStudents=await Promise.all(students.slice(0,2).map(x=>open('student',x.accessToken,formulaPair,null,true)));
  const fmSlots=await Promise.all(fmStudents.map(x=>x.p.evaluate(()=>window.rtJoined.participantSlot)));
  assert.deepEqual([...fmSlots].sort(),[1,2]);
  const fmA=fmStudents[fmSlots.indexOf(1)],fmB=fmStudents[fmSlots.indexOf(2)];
  const formulaSheets=await fmTeacher.f.locator('#deck > .slide').count();
  assert.ok(formulaSheets>98);
  await fmTeacher.f.locator('#next').click();
  await Promise.all([fmTeacher,...fmStudents].map(async x=>{
   assert.equal(await x.f.locator('#deck > .slide').count(),formulaSheets);
   await x.f.locator('#index').filter({hasText:new RegExp('^2 / '+formulaSheets+'$')}).waitFor();
  }));
  assert.equal(await fmB.f.locator('#next').isDisabled(),true);
  await fmTeacher.f.locator('#formula-launch').click();await Promise.all(fmStudents.map(x=>x.f.locator('#fq.open').waitFor()));
  assert.equal(await fmB.f.locator('#k-options button').evaluateAll(bs=>bs.every(b=>b.disabled)),true);
  const getTurn=async(x,previous=0)=>{
   await x.p.waitForFunction(previous=>window.fixturePublicTurns.some(v=>v.nonce>previous),previous);
   return x.p.evaluate(previous=>window.fixturePublicTurns.filter(v=>v.nonce>previous).at(-1),previous);
  };
  const firstTurn=await getTurn(fmTeacher);assert.equal(firstTurn.turn,1);
  await fmA.f.locator('#k-options .k-option').nth(firstTurn.order.findIndex(x=>x!==0)).click();
  await fmTeacher.f.locator('#k-feedback.bad').waitFor();assert.equal(await fmB.f.locator('#k-feedback').isVisible(),false);
  await fmTeacher.f.locator('#k-continue').click();await ready(fmTeacher);
  await fmTeacher.f.locator('#k-feedback').waitFor({state:'hidden'});
  const retry=await getTurn(fmTeacher,firstTurn.nonce);assert.equal(retry.cardId,firstTurn.cardId);assert.equal(retry.turn,1);
  await fmA.f.locator('#k-options .k-option').nth(retry.order.indexOf(0)).click();
  await fmTeacher.f.locator('#k-feedback:not(.bad)').waitFor();
  await fmTeacher.f.locator('#k-continue').click();await ready(fmTeacher);
  await fmTeacher.f.locator('#k-feedback').waitFor({state:'hidden'});
  const second=await getTurn(fmTeacher,retry.nonce);assert.equal(second.turn,2);assert.notEqual(second.cardId,retry.cardId);
  await fmB.f.locator('#k-options .k-option').nth(second.order.indexOf(0)).click();
  await fmTeacher.f.locator('#k-feedback:not(.bad)').waitFor();
  await fmTeacher.f.locator('#j-finish').click();await ready(fmTeacher);
  await fmA.f.locator('#k-question').filter({hasText:'Результат'}).waitFor();
  const results=await call('teacher/interactive-lessons/sessions/'+formulaPair.id+'/formula-results',north.token);
  const bySlot=slot=>results.find(r=>r.membershipId===north.students[fmSlots.indexOf(slot)].membershipId);
  assert.deepEqual([bySlot(1).attemptCount,bySlot(1).answeredCount,bySlot(1).correctCount,bySlot(1).completedCount,bySlot(1).percent],[2,1,0,1,0]);
  assert.deepEqual([bySlot(2).attemptCount,bySlot(2).answeredCount,bySlot(2).correctCount,bySlot(2).completedCount,bySlot(2).percent],[1,1,1,1,100]);
  const privateRows=await call('student/interactive-lessons/sessions/'+formulaPair.id+'/formula-results',students[fmSlots.indexOf(1)].accessToken);
  assert.deepEqual(privateRows,[bySlot(1)]);
  await call('teacher/interactive-lessons/sessions/'+formulaPair.id+'/formula-results',south.token,undefined,404);
  for(const x of [fmTeacher,...fmStudents]){assert.deepEqual(x.forbidden,[]);await x.c.close();}
  console.log('PASS: formula.html shared teacher presentation and private active-seat attempt on real SignalR/PostgreSQL');
  const formulaLibrary=await open('teacher',north.token,formula,[klass],true);
  await formulaLibrary.p.getByLabel('Учебный материал').selectOption('ege-task17-planimetry-kitchen-v1');
  await formulaLibrary.p.getByLabel('Режим').selectOption('personal');
  await formulaLibrary.p.getByRole('checkbox',{name:'Ученик 2'}).uncheck();
  await formulaLibrary.p.getByRole('button',{name:'Создать назначение'}).click();
  await formulaLibrary.p.getByRole('status').filter({hasText:'Назначение сохранено.'}).waitFor();
  const formulaCard=formulaLibrary.p.locator('article').filter({hasText:'Формулы планиметрии ЕГЭ №17'}).filter({hasText:'Самостоятельная работа'}).first();
  await formulaCard.getByRole('button',{name:'Открыть урок'}).click();
  await formulaLibrary.p.frameLocator('iframe').locator('[data-tas-status]').filter({hasText:'Только просмотр'}).waitFor();
  await formulaLibrary.p.getByRole('button',{name:'Закрыть урок'}).click();
  const formulaLearner=await open('student',students[0].accessToken,formula,[klass],true);
  const learnerFormulaCard=formulaLearner.p.locator('article').filter({hasText:'Формулы планиметрии ЕГЭ №17'}).filter({hasText:'Самостоятельная работа'}).first();
  await learnerFormulaCard.getByRole('button',{name:'Открыть урок'}).click();
  const ff=formulaLearner.p.frameLocator('iframe');
  await ff.locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
  await ff.locator('#formula-launch').click();await ff.locator('#k-options .k-option').first().click();
  await ff.locator('#k-feedback').waitFor();await ff.locator('#j-finish').click();
  await ff.locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
  await formulaLearner.p.getByRole('button',{name:'Закрыть урок'}).click();
  await learnerFormulaCard.getByRole('button',{name:'Результаты игры'}).click();
  await learnerFormulaCard.getByText('Ваш результат ·',{exact:false}).waitFor();
  assert.match(await learnerFormulaCard.textContent(),/попыток: 1/);
  await formulaCard.getByRole('button',{name:'Результаты игры'}).click();
  await formulaCard.getByText('попыток: 1',{exact:false}).waitFor();
  await formulaLearner.c.close();await formulaLibrary.c.close();
  console.log('PASS: formula library assignment, teacher inspection, real learner launch and completed practice result');
  const shortcut=await open('teacher',north.token,formula,[{...klass,members:klass.members.slice(0,1)}],true,null,true);
  await shortcut.p.getByRole('heading',{name:'Кухня формул · №17'}).waitFor();
  await shortcut.p.getByRole('checkbox').first().waitFor();
  assert.equal(await shortcut.p.getByLabel('Класс',{exact:true}).count(),0);
  assert.equal(await shortcut.p.getByRole('checkbox').count(),1);
  await shortcut.p.getByRole('button',{name:'Создать и открыть'}).click();
  await shortcut.p.frameLocator('iframe').locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
  await shortcut.p.getByRole('button',{name:'Закрыть урок'}).click();
  await shortcut.p.getByRole('heading',{name:'Кухня формул · №17'}).waitFor();
  await shortcut.c.close();
  console.log('PASS: lesson-context formula launch and return without navigating away');
  // SA-11 RT-05: actual ungraded circle diary, native TAS channel, real
  // PostgreSQL/SignalR. It has no test-attempt/Sheets writer in either mode.
  const trigAttemptsBefore=await call('teacher/tests/attempts',north.token);
  const trig=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),
   materialId:trigId,materialVersion:1,mode:'shared',classKind:'group',classId:group.id,
   participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const trigTeacher=await open('teacher',north.token,trig,null,true);
  const trigA=await open('student',students[0].accessToken,trig,null,true);
  const trigB=await open('student',students[1].accessToken,trig,null,true);
  await trigTeacher.f.getByRole('button',{name:'Практика (полный цикл)'}).click();
  await Promise.all([trigTeacher,trigA,trigB].map(x=>x.f.locator('#game.active').waitFor()));
  assert.match(await trigA.f.locator('#eq').textContent(),/sin x = 1\/2/);
  await trigTeacher.f.locator('#btnHome').click();await Promise.all([trigA,trigB].map(x=>x.f.locator('#menu.active').waitFor()));
  await trigA.f.getByRole('button',{name:'Таблица значений'}).click();await Promise.all([trigTeacher,trigB].map(x=>x.f.locator('#sort.active').waitFor()));
  assert.equal(await trigB.f.locator('.sort-card').count(),9);
  await ready(trigTeacher);
  await trigTeacher.f.locator('#toolPen').click();const drawing=await trigTeacher.f.locator('#sort.active').boundingBox();
  assert.ok(drawing&&drawing.width>200&&drawing.height>150);
  await trigTeacher.p.mouse.move(drawing.x+70,drawing.y+85);await trigTeacher.p.mouse.down();
  await trigTeacher.p.mouse.move(drawing.x+180,drawing.y+145,{steps:10});
  await Promise.all([trigA,trigB].map(x=>x.f.locator('#globalInkSvg path[data-id]').first().waitFor({timeout:15000})));
  await trigTeacher.p.mouse.up();await ready(trigTeacher);
  await trigA.f.getByRole('button',{name:'Свой экран'}).click();await trigA.f.locator('#menu.active').waitFor();
  assert.equal(await trigA.f.locator('#globalInkSvg path[data-id]').count(),0);
  await trigA.f.getByRole('button',{name:'Практика (полный цикл)'}).click();await trigA.f.locator('#game.active').waitFor();await ready(trigA);
  assert.equal(await trigB.f.locator('#sort.active').count(),1);
  await trigA.c.close();const trigRestored=await open('student',students[0].accessToken,trig,null,true);
  await trigRestored.f.getByRole('button',{name:'Свой экран'}).click();await trigRestored.f.locator('#game.active').waitFor();
  await trigRestored.f.getByRole('button',{name:'Общий экран'}).click();await trigRestored.f.locator('#sort.active').waitFor();
  assert.equal(await trigRestored.f.locator('#globalInkSvg path[data-id]').count(),1);
  for(const x of [trigTeacher,trigB,trigRestored]){assert.deepEqual(x.forbidden,[]);await x.c.close();}
  const trigLed=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),materialId:trigId,materialVersion:1,
   mode:'teacher-led',classKind:'group',classId:group.id,participantIds:[north.students[0].membershipId]});
  const guidedTeacher=await open('teacher',north.token,trigLed,null,true),guidedLearner=await open('student',students[0].accessToken,trigLed,null,true);
  await guidedTeacher.f.getByRole('button',{name:'Таблица значений'}).click();await guidedLearner.f.locator('#sort.active[inert]').waitFor();
  await guidedLearner.f.getByRole('button',{name:'Свой экран'}).click();await guidedLearner.f.locator('#menu.active:not([inert])').waitFor();
  await guidedLearner.f.getByRole('button',{name:'Начать обучение'}).click();await guidedLearner.f.locator('#levels.active').waitFor();await ready(guidedLearner);
  assert.equal(await guidedTeacher.f.locator('#sort.active').count(),1);
  for(const x of [guidedTeacher,guidedLearner]){assert.deepEqual(x.forbidden,[]);await x.c.close();}
  assert.deepEqual(await call('teacher/tests/attempts',north.token),trigAttemptsBefore);
  console.log('PASS: RT05 trig diary real shared/guided actions, in-progress ink, private restore, no legacy result writer');
  const mud=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),materialId:mudId,materialVersion:1,mode:'shared',classKind:'group',classId:group.id,participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const mudTeacher=await open('teacher',north.token,mud,null,true),mudLearner=await open('student',students[0].accessToken,mud,null,true);
  const changeAngle=async(x,value)=>x.f.locator('#angleSlider').evaluate((node,v)=>{node.value=String(v);node.dispatchEvent(new Event('input',{bubbles:true}));},value);
  const angleIs=async(x,value)=>x.f.locator('#angleSlider').evaluate((node,v)=>new Promise((resolve,reject)=>{const end=Date.now()+15000;function check(){if(+node.value===v)return resolve();if(Date.now()>end)return reject(Error('Incorrect angle: '+node.value));requestAnimationFrame(check)}check()}),value);
  await mudTeacher.f.locator('#startJourneyBtn').click();await mudLearner.f.locator('#journey.active').waitFor();
  await changeAngle(mudTeacher,600);await angleIs(mudLearner,600);await ready(mudTeacher);
  await mudLearner.f.locator('.bridge-step[data-step="3"]').click();await mudTeacher.f.locator('#chip2.done').waitFor();await ready(mudLearner);
  await mudTeacher.f.locator('#toolPen').click();const mudArea=mudTeacher.f.locator('[data-board-anchor="station2"]');await mudArea.scrollIntoViewIfNeeded();const mudBox=await mudArea.boundingBox();assert.ok(mudBox&&mudBox.width>400&&mudBox.height>200);
  const mudY=Math.max(240,mudBox.y+200);await mudTeacher.p.mouse.move(mudBox.x+360,mudY);await mudTeacher.p.mouse.down();await mudTeacher.p.mouse.move(mudBox.x+460,mudY+50,{steps:10});
  await mudLearner.f.locator('[data-board-anchor="station2"] [data-tas-ink]').first().waitFor({state:'attached',timeout:15000});await mudTeacher.p.mouse.up();await ready(mudTeacher);
  await mudLearner.f.getByRole('button',{name:'Свой экран'}).click();await mudLearner.f.locator('#startJourneyBtn').waitFor();assert.equal(await mudLearner.f.locator('[data-tas-ink]').count(),0);
  await mudLearner.f.locator('#startJourneyBtn').click();await changeAngle(mudLearner,-315);await ready(mudLearner);await angleIs(mudTeacher,600);
  await mudLearner.c.close();const mudRestored=await open('student',students[0].accessToken,mud,null,true);await mudRestored.f.getByRole('button',{name:'Свой экран'}).click();await angleIs(mudRestored,-315);
  await mudRestored.f.getByRole('button',{name:'Общий экран'}).click();await angleIs(mudRestored,600);assert.equal(await mudRestored.f.locator('[data-tas-ink]').count(),1);
  for(const x of [mudTeacher,mudRestored]){assert.deepEqual(x.forbidden,[]);await x.c.close();}
  assert.deepEqual(await call('teacher/tests/attempts',north.token),trigAttemptsBefore);
  console.log('PASS: RT05 second ungraded finite guide, shared slider/bridge, anchored ink, private restore; no result writer');
  const log=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),materialId:logId,materialVersion:1,mode:'shared',classKind:'group',classId:group.id,participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const logTeacher=await open('teacher',north.token,log,null,true),logLearner=await open('student',students[0].accessToken,log,null,true);
  const logLadder=async(x,n)=>{const a=x.f.locator('#ogre1');await a.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));const r=await a.boundingBox();const px=r.x+r.width/2,py=r.y+r.height/2;await x.p.mouse.move(px,py);await x.p.mouse.down();await x.p.mouse.move(px,py-48*n,{steps:10});await x.p.mouse.up();};
  const textIs=async(x,selector,v)=>x.f.locator(selector).evaluate((node,value)=>new Promise((resolve,reject)=>{const end=Date.now()+15000;function check(){if(node.textContent.trim()===value)return resolve();if(Date.now()>end)return reject(Error('Incorrect value: '+node.textContent));requestAnimationFrame(check)}check()}),String(v));
  const order=async x=>x.f.locator('#s6shelf .domino').evaluateAll(nodes=>nodes.map(i=>i.dataset.l+'-'+i.dataset.r));assert.deepEqual(await order(logTeacher),['2-5','7-9','3-2','5-7']);assert.deepEqual(await order(logTeacher),await order(logLearner));
  await logTeacher.f.locator('#s1base button[data-v="5"]').click();await logLadder(logTeacher,2);await textIs(logLearner,'#s1n',2);await ready(logTeacher);
  await logLearner.f.locator('#s6shelf .domino[data-l="3"][data-r="2"]').dragTo(logLearner.f.locator('#s6chain'));await logTeacher.f.locator('#s6chain .domino').waitFor({state:'attached'});await ready(logLearner);
  await logTeacher.f.locator('#toolPen').click();const area=logTeacher.f.locator('#s2');await area.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));const box=await area.boundingBox();
  const pair=await area.evaluate(el=>{const r=el.getBoundingClientRect(),ink=el.querySelector('svg.shared-board-layer');for(const fy of [.35,.45,.55,.65])for(const fx of [.35,.45,.55,.65]){const x=r.left+r.width*fx,y=r.top+r.height*fy,x2=x+60,y2=y+25;if(document.elementFromPoint(x,y)===ink&&document.elementFromPoint(x2,y2)===ink)return {x:x-r.left,y:y-r.top,x2:x2-r.left,y2:y2-r.top}}return null});assert.ok(pair,'visible anchored pen surface');
  await logTeacher.p.mouse.move(box.x+pair.x,box.y+pair.y);await logTeacher.p.mouse.down();await logTeacher.p.mouse.move(box.x+pair.x2,box.y+pair.y2,{steps:10});await logLearner.f.locator('#s2 [data-stroke]').first().waitFor({state:'attached',timeout:15000});await logTeacher.p.mouse.up();await ready(logTeacher);
  await logLearner.f.getByRole('button',{name:'Свой экран'}).click();await textIs(logLearner,'#s1n',0);assert.equal(await logLearner.f.locator('[data-stroke]').count(),0);await logLadder(logLearner,1);await ready(logLearner);await textIs(logTeacher,'#s1n',2);
  await logLearner.c.close();const logRestored=await open('student',students[0].accessToken,log,null,true);await logRestored.f.getByRole('button',{name:'Свой экран'}).click();await textIs(logRestored,'#s1n',1);await logRestored.f.getByRole('button',{name:'Общий экран'}).click();await textIs(logRestored,'#s1n',2);assert.equal(await logRestored.f.locator('[data-stroke]').count(),1);
  for(const x of [logTeacher,logRestored]){assert.deepEqual(x.forbidden,[]);await x.c.close();}
  assert.deepEqual(await call('teacher/tests/attempts',north.token),trigAttemptsBefore);
  console.log('PASS: RT05 third ungraded finite guide, ladder, deterministic domino, anchored ink, private restore; no result writer');
  const algebra=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),materialId:algebraId,materialVersion:1,mode:'shared',classKind:'group',classId:group.id,participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const algTeacher=await open('teacher',north.token,algebra,null,true),algLearner=await open('student',students[0].accessToken,algebra,null,true);
  const algStation=(x,name)=>x.f.locator('#stationGrid .station').filter({hasText:name});const algOptions=x=>x.f.locator('#optionGrid .option').allTextContents();
  await algStation(algTeacher,'Гараж скобок').click();await algLearner.f.locator('#stationTitle').filter({hasText:'Гараж скобок'}).waitFor();await ready(algTeacher);
  await algTeacher.f.locator('[data-mode="self"]').click();await algLearner.f.locator('#optionGrid .option').first().waitFor();await ready(algTeacher);
  assert.deepEqual(await algOptions(algTeacher),await algOptions(algLearner));assert.equal(await algTeacher.f.locator('.formulaStage').first().textContent(),await algLearner.f.locator('.formulaStage').first().textContent());
  await algLearner.f.locator('#optionGrid .option').first().click();await algTeacher.f.locator('#feedback.good,#feedback.bad').waitFor();await ready(algLearner);assert.equal(await algLearner.f.locator('#feedback').textContent(),await algTeacher.f.locator('#feedback').textContent());
  await algTeacher.f.locator('[data-board-tool="pencil"]').click();const algArea=algTeacher.f.locator('#mainLesson');await algArea.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));const abox=await algArea.boundingBox();
  const apair=await algArea.evaluate(el=>{const r=el.getBoundingClientRect(),ink=document.querySelector('#sharedBoardSvg');for(const fy of [.35,.45,.55,.65])for(const fx of [.35,.45,.55,.65]){const x=r.left+r.width*fx,y=r.top+r.height*fy,x2=x+50,y2=y+25;if(document.elementFromPoint(x,y)===ink&&document.elementFromPoint(x2,y2)===ink)return {x:x-r.left,y:y-r.top,x2:x2-r.left,y2:y2-r.top}}return null});assert.ok(apair,'visible algebra pen target');
  await algTeacher.p.mouse.move(abox.x+apair.x,abox.y+apair.y);await algTeacher.p.mouse.down();await algTeacher.p.mouse.move(abox.x+apair.x2,abox.y+apair.y2,{steps:10});await algLearner.f.locator('#sharedBoardSvg path[data-stroke-id]').first().waitFor({state:'attached',timeout:15000});await algTeacher.p.mouse.up();await ready(algTeacher);
  await algLearner.f.getByRole('button',{name:'Свой экран'}).click();await algLearner.f.locator('#mapView:not(.hidden)').waitFor();assert.equal(await algLearner.f.locator('#sharedBoardSvg path').count(),0);
  await algStation(algLearner,'Весы Мистера Крабса').click();await algLearner.f.locator('[data-mode="self"]').click();await algLearner.f.locator('#optionGrid .option').first().waitFor();await ready(algLearner);const ownOptions=await algOptions(algLearner);
  await algLearner.c.close();const algRestored=await open('student',students[0].accessToken,algebra,null,true);await algRestored.f.getByRole('button',{name:'Свой экран'}).click();await algRestored.f.locator('#stationTitle').filter({hasText:'Весы Мистера Крабса'}).waitFor();assert.deepEqual(await algOptions(algRestored),ownOptions);
  await algRestored.f.getByRole('button',{name:'Общий экран'}).click();await algRestored.f.locator('#stationTitle').filter({hasText:'Гараж скобок'}).waitFor();assert.deepEqual(await algOptions(algRestored),await algOptions(algTeacher));assert.equal(await algRestored.f.locator('#sharedBoardSvg path').count(),1);
  for(const x of [algTeacher,algRestored]){assert.deepEqual(x.forbidden,[]);await x.c.close();}
  assert.deepEqual(await call('teacher/tests/attempts',north.token),trigAttemptsBefore);
  console.log('PASS: RT05 fourth seeded algebra guide, options/feedback reconstructed locally, ink and private restore; no result writer');
  const prob=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),materialId:prob5Id,materialVersion:1,mode:'shared',classKind:'group',classId:group.id,participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const probTeacher=await open('teacher',north.token,prob,null,true),probLearner=await open('student',students[0].accessToken,prob,null,true);
  const probView=(x,k)=>x.f.locator('#p'+k).evaluate((_,n)=>window.Probability5.tasView(n),k);
  const expectProbView=(x,k,wanted)=>x.f.locator('#p'+k).evaluate((_,v)=>new Promise((resolve,reject)=>{const end=Date.now()+15000;function check(){if(JSON.stringify(window.Probability5.tasView(v.k))===JSON.stringify(v.wanted))return resolve();if(Date.now()>end)return reject(Error('Probability recipe mismatch'));requestAnimationFrame(check)}check()}),{k,wanted});
  await probTeacher.f.locator('#p1 .bank-next').click();await probTeacher.f.locator('#p1 .prob5-new').first().click();await ready(probTeacher);await expectProbView(probLearner,1,await probView(probTeacher,1));
  assert.deepEqual(await probTeacher.f.locator('#p1').evaluate(()=>window.Probability5.state[1].tasks.map(t=>[t.q,t.a])),await probLearner.f.locator('#p1').evaluate(()=>window.Probability5.state[1].tasks.map(t=>[t.q,t.a])));
  await probTeacher.f.locator('#p1 .prob5-solve').first().click();await ready(probTeacher);await expectProbView(probLearner,1,await probView(probTeacher,1));
  const probAnswer=String(await probLearner.f.locator('#p1 .prob5-input').first().evaluate(()=>window.Probability5.state[1].tasks[0].a));
  await probLearner.f.locator('#p1 .prob5-input').first().fill(probAnswer);await probLearner.f.locator('#p1 .prob5-check').first().click();await probLearner.f.locator('#p1 .prob5-feedback').first().filter({hasText:'Верно'}).waitFor();
  assert.equal(await probTeacher.f.locator('#p1 .prob5-input').first().inputValue(),'');
  await probTeacher.f.locator('#p4').evaluate(node=>window.scrollTo({top:node.getBoundingClientRect().top+scrollY+50,behavior:'instant'}));await probLearner.f.locator('#p1').evaluate(node=>window.scrollTo({top:node.getBoundingClientRect().top+scrollY,behavior:'instant'}));
  const probRatio=await probTeacher.f.locator('#p4').evaluate(node=>{const r=node.getBoundingClientRect(),focus=Math.min(innerHeight*.38,320);if(r.top>focus||r.bottom<=focus)throw Error('Teacher not on p4');return Math.round((focus-r.top)/r.height*1000);});
  await probTeacher.f.locator('#boardPull').click();await ready(probTeacher);
  await probLearner.f.locator('#p4').evaluate((node,ratio)=>new Promise((resolve,reject)=>{const end=Date.now()+15000;function check(){const r=node.getBoundingClientRect(),focus=Math.min(innerHeight*.38,320);if(r.top<innerHeight&&r.bottom>0&&Math.abs(r.top+r.height*ratio/1000-focus)<=3)return resolve();if(Date.now()>end)return reject(Error('Probability pull missed teacher anchor'));requestAnimationFrame(check)}check()}),probRatio);
  await probLearner.f.getByRole('button',{name:'Свой экран'}).click();await ready(probLearner);await probLearner.f.locator('#p2 .bank-next').click();await ready(probLearner);const ownProb=await probView(probLearner,2);
  assert.notDeepEqual(ownProb,await probView(probTeacher,2));
  await probLearner.f.locator('[data-board-tool="pen"]').click();const probDraw=probLearner.f.locator('#prob5-grid-p2');await probDraw.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));const probBox=await probDraw.boundingBox();assert.ok(probBox&&probBox.width>100);
  const probPair=await probDraw.evaluate(el=>{const r=el.getBoundingClientRect(),ink=document.querySelector('#globalBoard');for(const fy of [.35,.45,.55,.65])for(const fx of [.35,.45,.55,.65]){const x=r.left+r.width*fx,y=r.top+r.height*fy,x2=x+50,y2=y+25;if(document.elementFromPoint(x,y)===ink&&document.elementFromPoint(x2,y2)===ink)return {x:x-r.left,y:y-r.top,x2:x2-r.left,y2:y2-r.top}}return null});assert.ok(probPair,'visible probability pen target');
  await probLearner.p.mouse.move(probBox.x+probPair.x,probBox.y+probPair.y);await probLearner.p.mouse.down();await probLearner.p.mouse.move(probBox.x+probPair.x2,probBox.y+probPair.y2,{steps:10});await probLearner.p.mouse.up();await ready(probLearner);await probLearner.f.locator('#globalBoard path[data-stroke-id]').first().waitFor({state:'attached',timeout:15000});
  assert.equal(await probTeacher.f.locator('#globalBoard path[data-stroke-id]').count(),0);
  await probLearner.c.close();const probRestored=await open('student',students[0].accessToken,prob,null,true);await probRestored.f.getByRole('button',{name:'Свой экран'}).click();await expectProbView(probRestored,2,ownProb);await probRestored.f.locator('#globalBoard path[data-stroke-id]').first().waitFor({state:'attached'});
  await probRestored.f.getByRole('button',{name:'Общий экран'}).click();await expectProbView(probRestored,1,await probView(probTeacher,1));assert.equal(await probRestored.f.locator('#globalBoard path[data-stroke-id]').count(),0);
  for(const x of [probTeacher,probRestored]){assert.deepEqual(x.forbidden,[]);await x.c.close();}
  assert.deepEqual(await call('teacher/tests/attempts',north.token),trigAttemptsBefore);
  console.log('PASS: RT05 fifth probability guide, deterministic cards, local answer, teacher pull, private ink and restore, no result writer');
  const mc=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),materialId:mcId,materialVersion:1,mode:'shared',classKind:'group',classId:group.id,participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const mcTeacher=await open('teacher',north.token,mc,null,true),mcLearner=await open('student',students[0].accessToken,mc,null,true);
  const mcInput=(x,selector,value)=>x.f.locator(selector).evaluate((node,v)=>{node.value=String(v);node.dispatchEvent(new Event('input',{bubbles:true}));},value);
  const mcValue=(x,selector,value)=>x.f.locator(selector).evaluate((node,v)=>new Promise((resolve,reject)=>{const end=Date.now()+15000;function check(){if(String(node.value)===v)return resolve();if(Date.now()>end)return reject(Error('Minecraft value mismatch: '+node.value));requestAnimationFrame(check)}check()}),String(value));
  await mcInput(mcTeacher,'#priceBase',8000);await mcInput(mcTeacher,'#pricePct',25);await ready(mcTeacher);await mcValue(mcLearner,'#priceBase',8000);await textIs(mcLearner,'#priceNew','6000 ₽');
  await clickContent(mcTeacher.f.locator('[data-eqmode="system"]'));for(let i=0;i<7;i++)await clickContent(mcTeacher.f.locator('#eqStackNext'));await ready(mcTeacher);await mcLearner.f.locator('#eqStack .visible-step').nth(7).waitFor({state:'attached',timeout:15000});
  await clickContent(mcTeacher.f.locator('#p1 .guide-next').first());await ready(mcTeacher);await mcLearner.f.locator('#p1 .step-count').first().filter({hasText:'ШАГ 2'}).waitFor();
  await clickContent(mcTeacher.f.locator('#p1 [data-practice-dir="1"]'));await ready(mcTeacher);await textIs(mcLearner,'#p1 .practice-carousel-count','2 / 3');
  const mcSelects=mcLearner.f.locator('#p1 [data-practice] select[data-answer]');for(let i=0;i<await mcSelects.count();i++){const el=mcSelects.nth(i);await el.selectOption(await el.getAttribute('data-answer'));}await ready(mcLearner);
  await mcTeacher.f.locator('#p1 .equation-step.unlocked').waitFor({state:'attached',timeout:15000});
  await clickContent(mcLearner.f.locator('#p1 .eq-choice[data-value="12·0,25 + 0,45x = 0,35(12+x)"]'));await ready(mcLearner);await textIs(mcTeacher,'#p1 .practice-score','2 / 2');
  await mcTeacher.f.locator('#toggleBoardBtn').click();await mcTeacher.f.locator('[data-board-tool="pencil"]').click();const mcDraw=mcTeacher.f.locator('#p2 h2');await mcDraw.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));const mcBox=await mcDraw.boundingBox();assert.ok(mcBox&&mcBox.width>100&&mcBox.height>15);
  const mcPair=await mcDraw.evaluate(el=>{const r=el.getBoundingClientRect();for(const fy of [.3,.45,.6])for(const fx of [.15,.3,.45,.6]){const x=r.left+r.width*fx,y=r.top+r.height*fy,x2=x+50,y2=y+8;const usable=(px,py)=>{const target=document.elementFromPoint(px,py);return target?.closest('section')?.id==='p2'&&!target.closest('button,input,select,textarea,a,summary,#collabRoot,.board-toolbar,.toc');};if(usable(x,y)&&usable(x2,y2))return {x:x-r.left,y:y-r.top,x2:x2-r.left,y2:y2-r.top}}return null});assert.ok(mcPair,'visible Minecraft pen target');
  await mcTeacher.p.mouse.move(mcBox.x+mcPair.x,mcBox.y+mcPair.y);await mcTeacher.p.mouse.down();await mcTeacher.p.mouse.move(mcBox.x+mcPair.x2,mcBox.y+mcPair.y2,{steps:10});await mcLearner.f.locator('#sharedBoardLayer [data-stroke-id]').first().waitFor({state:'attached',timeout:15000});await mcTeacher.p.mouse.up();await ready(mcTeacher);
  await mcLearner.f.getByRole('button',{name:'Свой экран'}).click();await mcValue(mcLearner,'#priceBase',6000);assert.equal(await mcLearner.f.locator('#sharedBoardLayer [data-stroke-id]').count(),0);
  await mcInput(mcLearner,'#priceBase',7000);await ready(mcLearner);await mcValue(mcTeacher,'#priceBase',8000);
  await mcLearner.c.close();const mcRestored=await open('student',students[0].accessToken,mc,null,true);await mcRestored.f.getByRole('button',{name:'Свой экран'}).click();await mcValue(mcRestored,'#priceBase',7000);
  await mcRestored.f.getByRole('button',{name:'Общий экран'}).click();await mcValue(mcRestored,'#priceBase',8000);await textIs(mcRestored,'#p1 .practice-score','2 / 2');await mcRestored.f.locator('#sharedBoardLayer [data-stroke-id]').first().waitFor({state:'attached'});
  for(const x of [mcTeacher,mcRestored]){assert.deepEqual(x.forbidden,[]);await x.c.close();}
  assert.deepEqual(await call('teacher/tests/attempts',north.token),trigAttemptsBefore);
  console.log('PASS: RT05 sixth Minecraft guide, finite controls, rapid step reveals, model and equation, shared anchored ink, personal restore, no result writer');
  const eq=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),materialId:equationsId,materialVersion:1,mode:'shared',classKind:'group',classId:group.id,participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const eqTeacher=await open('teacher',north.token,eq,null,true),eqLearner=await open('student',students[0].accessToken,eq,null,true);
  const eqAngle=async(x,v)=>x.f.locator('#angleRange').evaluate((n,v)=>{n.value=String(v);n.dispatchEvent(new Event('input',{bubbles:true}))},v);
  const eqAngleIs=async(x,v)=>x.f.locator('#angleRange').evaluate((n,v)=>new Promise((resolve,reject)=>{const end=Date.now()+15000;const check=()=>Number(n.value)===v?resolve():Date.now()>end?reject(Error('Incorrect angle: '+n.value)):requestAnimationFrame(check);check()}),v);
  const eqClick=clickContent;
  const eqSeedIs=async(x,v)=>x.f.locator('[data-b-generator]').evaluate((node,wanted)=>new Promise((resolve,reject)=>{const end=Date.now()+15000;function check(){if(node.getAttribute('data-gen-seed')===wanted)return resolve();if(Date.now()>end)return reject(Error('Incorrect synchronized seed: '+node.getAttribute('data-gen-seed')));requestAnimationFrame(check)}check()}),v);
  await eqAngle(eqTeacher,135);await eqAngleIs(eqLearner,135);await ready(eqTeacher);
  await eqClick(eqTeacher.f.locator('[data-practice="p1"] .practice-task').first().locator('[data-practice-change]'));await eqLearner.f.locator('[data-practice="p1"] .practice-task[data-practice-index="3"]').waitFor();await ready(eqTeacher);
  await eqClick(eqTeacher.f.locator('[data-b-generate]'));await ready(eqTeacher);const eqSeed=await eqTeacher.f.locator('[data-b-generator]').getAttribute('data-gen-seed');assert.notEqual(eqSeed,'173');await eqSeedIs(eqLearner,eqSeed);assert.equal(await eqLearner.f.locator('[data-b-generator]').getAttribute('data-gen-seed'),eqSeed);assert.equal(await eqTeacher.f.locator('[data-bgen-points]').textContent(),await eqLearner.f.locator('[data-bgen-points]').textContent());
  await eqClick(eqTeacher.f.locator('[data-page-tool="pen"]'));const eqArea=eqTeacher.f.locator('#base');await eqArea.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));const ebox=await eqArea.boundingBox();const ex=ebox.x+ebox.width*.5,ey=Math.max(200,Math.min(800,ebox.y+ebox.height*.5));await eqTeacher.p.mouse.move(ex,ey);await eqTeacher.p.mouse.down();await eqTeacher.p.mouse.move(ex+92,ey+24,{steps:10});await eqTeacher.p.mouse.up();await ready(eqTeacher);
  await eqLearner.f.locator('.page-board-layer path[data-stroke-id]').waitFor({state:'attached'});await eqClick(eqTeacher.f.locator('[data-page-tool="cursor"]'));
  await eqLearner.f.getByRole('button',{name:'Свой экран'}).click();await eqAngle(eqLearner,315);await ready(eqLearner);await eqAngleIs(eqTeacher,135);
  await eqLearner.c.close();const eqRestored=await open('student',students[0].accessToken,eq,null,true);await eqRestored.f.getByRole('button',{name:'Свой экран'}).click();await eqAngleIs(eqRestored,315);await eqRestored.f.getByRole('button',{name:'Общий экран'}).click();await eqAngleIs(eqRestored,135);await eqSeedIs(eqRestored,eqSeed);await eqRestored.f.locator('.page-board-layer path[data-stroke-id]').waitFor({state:'attached'});assert.equal(await eqRestored.f.locator('[data-b-generator]').getAttribute('data-gen-seed'),eqSeed);assert.equal(await eqRestored.f.locator('.page-board-layer path[data-stroke-id]').count(),1);
  for(const x of [eqTeacher,eqRestored]){assert.deepEqual(x.forbidden,[]);await x.c.close();}assert.deepEqual(await call('teacher/tests/attempts',north.token),trigAttemptsBefore);
  console.log('PASS: RT05 equations guide, finite practice/seed, document-space ink, private restore; no result writer');
  const swamp=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),materialId:swampId,materialVersion:1,mode:'shared',classKind:'group',classId:group.id,participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const swTeacher=await open('teacher',north.token,swamp,null,true),swLearner=await open('student',students[0].accessToken,swamp,null,true);
  const swSlot=(x,name)=>x.f.locator('[data-pair-slot="'+name+'"]');
  const swRead=(x,name)=>swSlot(x,name).evaluate(el=>({tex:window.GuidePair.active[el.dataset.pairSlot].tex,answer:window.GuidePair.active[el.dataset.pairSlot].answer}));
  const swSame=(x,name,want)=>swSlot(x,name).evaluate((el,v)=>new Promise((res,rej)=>{const end=Date.now()+15000;function check(){const a=window.GuidePair.active[el.dataset.pairSlot];if(a?.tex===v.tex&&a?.answer===v.answer)return res();if(Date.now()>end)return rej(Error('Recipe not synchronized'));requestAnimationFrame(check)}check()}),want);
  await clickContent(swTeacher.f.locator('[data-property-next="powers"]'));await ready(swTeacher);await swLearner.f.locator('[data-property-counter="powers"]').filter({hasText:'2 / 4'}).waitFor();
  await clickContent(swTeacher.f.locator('[data-pair-topic="powers"] .pair-other-prototype'));await ready(swTeacher);const swQuestion=await swRead(swTeacher,'powers-a');await swSame(swLearner,'powers-a',swQuestion);
  assert.ok(await swSlot(swLearner,'powers-a').locator('.pair-solve').isDisabled());await clickContent(swSlot(swTeacher,'powers-a').locator('.pair-solve'));await ready(swTeacher);await swSlot(swLearner,'powers-a').locator('.pair-step').first().waitFor();
  await swSlot(swLearner,'powers-a').locator('input').fill(String(swQuestion.answer));await clickContent(swSlot(swLearner,'powers-a').locator('.pair-check'));assert.ok((await swSlot(swLearner,'powers-a').locator('.pair-feedback').textContent()).includes('Правильно'));assert.equal(await swSlot(swTeacher,'powers-a').locator('input').inputValue(),'');
  await swLearner.f.getByRole('button',{name:'Свой экран'}).click();await ready(swLearner);await clickContent(swLearner.f.locator('[data-pair-topic="logs"] .pair-other-prototype'));await ready(swLearner);const swPrivate=await swRead(swLearner,'logs-a');assert.notDeepEqual(swPrivate,await swRead(swTeacher,'logs-a'));
  await swLearner.c.close();const swRestore=await open('student',students[0].accessToken,swamp,null,true);await swRestore.f.getByRole('button',{name:'Свой экран'}).click();await swSame(swRestore,'logs-a',swPrivate);
  for(const x of [swTeacher,swRestore]){assert.deepEqual(x.forbidden,[]);await x.c.close();}assert.deepEqual(await call('teacher/tests/attempts',north.token),trigAttemptsBefore);
  console.log('PASS: RT05 bounded swamp guide real protected API, teacher solution, private recipe and no result writer');
  const derivative=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),materialId:derivativeId,materialVersion:1,mode:'shared',classKind:'group',classId:group.id,participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const drTeacher=await open('teacher',north.token,derivative,null,true),drLearner=await open('student',students[0].accessToken,derivative,null,true);
  await clickContent(drTeacher.f.locator('#proto7 .animate-proto'));await ready(drTeacher);await drLearner.f.locator('#proto7[data-step="1"]').waitFor();
  await clickContent(drTeacher.f.locator('#deck .flip').nth(15));await ready(drTeacher);await drLearner.f.locator('[data-tas-flashcard="15"].open').waitFor();
  await drLearner.f.locator('#notesBtn').click();await drLearner.f.locator('#notepad').fill('PRIVATE_NOTE_SYNTHETIC_12');assert.equal(await drTeacher.f.locator('#notepad').inputValue(),'');
  await drLearner.f.locator('#nClose').click();await drLearner.f.getByRole('button',{name:'Свой экран'}).click();await ready(drLearner);await drLearner.f.locator('#proto7[data-step="0"]').waitFor();
  await clickContent(drLearner.f.locator('#proto3 .animate-proto'));await ready(drLearner);assert.equal(await drTeacher.f.locator('#proto3').getAttribute('data-step'),'0');assert.equal(await drLearner.f.locator('#notepad').inputValue(),'PRIVATE_NOTE_SYNTHETIC_12');
  await drLearner.c.close();const drRestore=await open('student',students[0].accessToken,derivative,null,true);await drRestore.f.getByRole('button',{name:'Свой экран'}).click();await drRestore.f.locator('#proto3[data-step="1"]').waitFor();
  assert.equal(await drRestore.f.locator('#notepad').inputValue(),'');
  for(const x of [drTeacher,drRestore]){assert.deepEqual(x.forbidden,[]);await x.c.close();}assert.deepEqual(await call('teacher/tests/attempts',north.token),trigAttemptsBefore);
  console.log('PASS: RT05 derivative guide public steps, private notebook isolation and personal replay, no result writer');
  const vectors=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),materialId:vector2Id,materialVersion:1,mode:'shared',classKind:'group',classId:group.id,participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const vecTeacher=await open('teacher',north.token,vectors,null,true),vecLearner=await open('student',students[0].accessToken,vectors,null,true);
  const vecSheet=(x,p,s)=>x.f.locator('.worksheet.active[data-prototype="'+p+'"][data-sheet="'+s+'"]');
  const vecSelect=async(x,p,s)=>{await clickContent(x.f.locator('[data-open-prototype="'+p+'"]'));await clickContent(x.f.locator('[data-prototype-view="'+p+'"] [data-sheet-target="'+s+'"]'));await vecSheet(x,p,s).waitFor();await ready(x);};
  await vecLearner.p.setViewportSize({width:390,height:900});await vecSelect(vecTeacher,4,1);await vecSheet(vecLearner,4,1).waitFor();
  assert.equal(await vecSheet(vecTeacher,4,1).locator('.task-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
  assert.equal(await vecSheet(vecLearner,4,1).locator('.task-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
  await vecTeacher.f.locator('[data-board-tool="pen"]').click();const vecArea=vecTeacher.f.locator('#p4-s1-t5');await vecArea.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));const vecBox=await vecArea.boundingBox();
  const vecPoint=await vecArea.evaluate(el=>{const r=el.getBoundingClientRect(),ink=document.querySelector('#globalBoard');for(const fy of [.35,.45,.55,.65])for(const fx of [.35,.45,.55,.65]){const x=r.left+r.width*fx,y=r.top+r.height*fy,x2=x+45,y2=y+15;if(x2<=r.right&&y2<=r.bottom&&document.elementFromPoint(x,y)===ink&&document.elementFromPoint(x2,y2)===ink)return {x:x-r.left,y:y-r.top,x2:x2-r.left,y2:y2-r.top};}return null;});assert.ok(vecPoint,'Actual task ink surface');
  await vecTeacher.p.mouse.move(vecBox.x+vecPoint.x,vecBox.y+vecPoint.y);await vecTeacher.p.mouse.down();await vecTeacher.p.mouse.move(vecBox.x+vecPoint.x2,vecBox.y+vecPoint.y2,{steps:10});await vecTeacher.p.mouse.up();await ready(vecTeacher);await vecLearner.f.locator('#globalBoard .board-stroke[d^="M"]').first().waitFor({state:'attached',timeout:15000});
  assert.ok(await vecLearner.f.locator('#p4-s1-t5').evaluate(el=>{const b=el.getBoundingClientRect(),p=document.querySelector('#globalBoard .board-stroke[d^="M"]');const [x,y]=p.getAttribute('d').slice(1).trim().split(/\s+/).slice(0,2).map(Number);return x>=b.left+scrollX-1&&x<=b.right+scrollX+1&&y>=b.top+scrollY-1&&y<=b.bottom+scrollY+1;}));
  await vecLearner.f.getByRole('button',{name:'Свой экран'}).click();await ready(vecLearner);await vecSheet(vecLearner,0,0).waitFor();await vecSelect(vecLearner,2,1);assert.ok(await vecSheet(vecTeacher,4,1).isVisible());
  await vecLearner.c.close();const vecRestore=await open('student',students[0].accessToken,vectors,null,true);await vecRestore.f.getByRole('button',{name:'Свой экран'}).click();await vecSheet(vecRestore,2,1).waitFor();
  for(const x of [vecTeacher,vecRestore]){assert.deepEqual(x.forbidden,[]);await x.c.close();}assert.deepEqual(await call('teacher/tests/attempts',north.token),trigAttemptsBefore);
  console.log('PASS: RT05 vector worksheet responsive task ink, shared and private sheets, no score writer');
  const finance16=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),materialId:finance16Id,materialVersion:1,mode:'shared',classKind:'group',classId:group.id,participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const finTeacher=await open('teacher',north.token,finance16,null,true),finLearner=await open('student',students[0].accessToken,finance16,null,true);
  const finSheet=(x,s)=>x.f.locator('.sheet#s'+s+'.active');
  const finSelect=async(x,s)=>{await clickContent(x.f.locator('.tab[data-index="'+s+'"]'));await finSheet(x,s).waitFor();await ready(x);};
  await finLearner.p.setViewportSize({width:390,height:900});await finSelect(finTeacher,11);await finSheet(finLearner,11).waitFor();
  assert.equal(await finSheet(finTeacher,11).locator('.tasks').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),2);
  assert.equal(await finSheet(finLearner,11).locator('.tasks').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length),1);
  await finTeacher.f.locator('[data-board-tool="pen"]').click();const finArea=finTeacher.f.locator('#s11-t5');await finArea.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));const finBox=await finArea.boundingBox();
  const finPoint=await finArea.evaluate(el=>{const r=el.getBoundingClientRect(),ink=document.querySelector('#globalBoard');for(const fy of [.35,.45,.55,.65])for(const fx of [.45,.55,.65]){const x=r.left+r.width*fx,y=r.top+r.height*fy,x2=x+45,y2=y+15;if(x2<=r.right&&y2<=r.bottom&&document.elementFromPoint(x,y)===ink&&document.elementFromPoint(x2,y2)===ink)return {x:x-r.left,y:y-r.top,x2:x2-r.left,y2:y2-r.top};}return null;});assert.ok(finPoint,'Actual finance worksheet ink surface');
  await finTeacher.p.mouse.move(finBox.x+finPoint.x,finBox.y+finPoint.y);await finTeacher.p.mouse.down();await finTeacher.p.mouse.move(finBox.x+finPoint.x2,finBox.y+finPoint.y2,{steps:10});await finTeacher.p.mouse.up();await ready(finTeacher);await finLearner.f.locator('#globalBoard .board-stroke[d^="M"]').first().waitFor({state:'attached',timeout:15000});
  await clickContent(finTeacher.f.locator('#s11-t5 .solve'));await finTeacher.f.locator('#solutionModal.open').waitFor();assert.equal(await finLearner.f.locator('#solutionModal.open').count(),0);await finTeacher.f.locator('#closeModal').click();
  await finLearner.f.getByRole('button',{name:'Свой экран'}).click();await ready(finLearner);await finSheet(finLearner,0).waitFor();await finSelect(finLearner,3);assert.ok(await finSheet(finTeacher,11).isVisible());
  await finLearner.c.close();const finRestore=await open('student',students[0].accessToken,finance16,null,true);await finRestore.f.getByRole('button',{name:'Свой экран'}).click();await finSheet(finRestore,3).waitFor();
  for(const x of [finTeacher,finRestore]){assert.deepEqual(x.forbidden,[]);await x.c.close();}assert.deepEqual(await call('teacher/tests/attempts',north.token),trigAttemptsBefore);
  console.log('PASS: RT05 finance worksheet task ink, local solutions, personal navigation and no score writer');
  // Board-only EGA9 guide: original local navigation never joins the journal.
  const sponge=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),materialId:spongeId,materialVersion:1,mode:'shared',classKind:'group',classId:group.id,participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const spongeT=await open('teacher',north.token,sponge,null,true),spongeP=await open('student',students[0].accessToken,sponge,null,true);
  assert.equal(await spongeT.f.locator('audio').count(),0);assert.equal(await spongeP.f.locator('audio').count(),0);
  assert.equal(await spongeT.f.locator('[data-board-anchor]').count(),28);
  await spongeT.f.locator('[data-board-tool="pencil"]').click();await spongeT.f.locator('#pad-korni').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await drawIn(spongeT,'#pad-korni','#globalBoard');await ready(spongeT);await spongeP.f.locator('[data-anchor-id="pad-korni"][d^="M"]').waitFor({state:'attached',timeout:15000});
  await spongeP.f.getByRole('button',{name:'Свой экран'}).click();await spongeP.f.locator('[data-anchor-id="pad-korni"]').waitFor({state:'detached'});
  await spongeP.f.locator('[data-board-tool="pencil"]').click();await spongeP.f.locator('#pad-log').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await drawIn(spongeP,'#pad-log','#globalBoard');await ready(spongeP);assert.equal(await spongeT.f.locator('[data-anchor-id="pad-log"]').count(),0);
  await spongeP.c.close();const spongeRestore=await open('student',students[0].accessToken,sponge,null,true);await spongeRestore.f.getByRole('button',{name:'Свой экран'}).click();await spongeRestore.f.locator('[data-anchor-id="pad-log"][d^="M"]').waitFor({state:'attached',timeout:15000});
  for(const x of [spongeT,spongeRestore]){assert.deepEqual(x.forbidden,[]);await x.c.close();}assert.deepEqual(await call('teacher/tests/attempts',north.token),trigAttemptsBefore);
  console.log('PASS: RT05 EGA9 guide bounded shared/private ink and restored personal work, no score or media writer');
  const sim16=await call('teacher/interactive-lessons/sessions',north.token,{requestId:randomUUID(),materialId:sim16Id,materialVersion:1,mode:'shared',classKind:'group',classId:group.id,participantIds:north.students.slice(0,2).map(x=>x.membershipId)});
  const simT=await open('teacher',north.token,sim16,null,true),simP=await open('student',students[0].accessToken,sim16,null,true);
  const simValue=async(x,id,value)=>await x.f.locator('#'+id).evaluate((el,v)=>new Promise((res,rej)=>{const end=Date.now()+15000;function check(){if(el.value===String(v))return res();if(Date.now()>end)return rej(Error(el.id+' did not converge'));requestAnimationFrame(check)}check()}),value);
  const simNumber=async(x,id,value)=>{const loc=x.f.locator('#'+id);await loc.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));await loc.fill(String(value));await ready(x);};
  await simNumber(simT,'pBase',800.125);await simNumber(simT,'pRate',12.5);await simT.f.locator('#pMode').selectOption('dec');await ready(simT);await simValue(simP,'pMode','dec');assert.match(await simP.f.locator('#pOut').textContent(),/= 700,109375/);
  await simNumber(simT,'a1',100);await simNumber(simT,'d',-10);await simNumber(simT,'n',4);await simValue(simP,'n',4);assert.match(await simP.f.locator('#progOut').textContent(),/340/);
  const simChoice=simP.f.locator('#dep3-practice .choice-widget').first(),simCorrect=await simChoice.locator('input').getAttribute('data-answer');await clickContent(simChoice.locator('.choice-trigger'));
  const simOption=simP.f.locator('#choicePortal').getByRole('option',{name:simCorrect,exact:true});await simOption.waitFor();
  // The menu can receive a stale scroll event from pointer focus/auto-scroll.
  // Wait for a settled position first, then require our exact commanded scroll
  // and a real scroll event while the portal remains open and trigger visible.
  const simScroll=await simChoice.locator('.choice-trigger').evaluate(el=>new Promise((resolve,reject)=>{
   let last=scrollY,stable=0,initial=null,observed=false,afterStable=0;
   const portal=document.querySelector('#choicePortal');
   const onScroll=()=>{if(initial!==null&&scrollY-initial===2)observed=true;};
   const cleanup=()=>{clearTimeout(timeout);removeEventListener('scroll',onScroll);};
   const timeout=setTimeout(()=>{cleanup();reject(Error('Choice viewport did not settle or perform exact scroll: '+JSON.stringify({initial,scrollY,observed})));},4000);
   addEventListener('scroll',onScroll,{passive:true});
   const tick=()=>{
    if(!el.isConnected||portal.hidden){cleanup();reject(Error('Choice closed during viewport scroll'));return;}
    if(initial===null){
     stable=scrollY===last?stable+1:0;last=scrollY;
     if(stable>=8){initial=scrollY;scrollBy({top:2,behavior:'instant'});}
    }else{
     afterStable=observed&&scrollY-initial===2?afterStable+1:0;
     if(afterStable>=3){const box=el.getBoundingClientRect();cleanup();resolve({delta:scrollY-initial,visible:box.top>=0&&box.bottom<=innerHeight,open:!portal.hidden});return;}
    }
    requestAnimationFrame(tick);
   };requestAnimationFrame(tick);
  }));assert.deepEqual(simScroll,{delta:2,visible:true,open:true});
  await simOption.click();await clickContent(simP.f.locator('#dep3-practice .check-practice'));assert.equal(await simChoice.locator('input').inputValue(),simCorrect);assert.equal(await simT.f.locator('#dep3-practice .choice-widget').first().locator('input').inputValue(),'');
  await simP.f.getByRole('button',{name:'Свой экран'}).click();await ready(simP);await simNumber(simP,'pBase',777);await simValue(simT,'pBase',800.125);
  await simP.c.close();const simRestore=await open('student',students[0].accessToken,sim16,null,true);await simRestore.f.getByRole('button',{name:'Свой экран'}).click();await ready(simRestore);await simValue(simRestore,'pBase',777);
  for(const x of [simT,simRestore]){assert.deepEqual(x.forbidden,[]);assert.deepEqual(await x.f.locator('body').evaluate(()=>({media:document.querySelectorAll('audio,video').length,play:window.__mediaPlay,ctor:window.__audioCtor})),{media:0,play:0,ctor:0});await x.c.close();}assert.deepEqual(await call('teacher/tests/attempts',north.token),trigAttemptsBefore);
  console.log('PASS: RT05 Simpsons finance guide bounded shared/private calculations, local answers, no media or score writer');
  await checkFormula17Entry({...await newFixture(true),api,north,group});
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
