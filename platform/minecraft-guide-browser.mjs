import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,join} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const pagePath='EGA/10/gaid.html',material='ege10-minecraft-guide-v15-stable-ui-systems';
const parent='https://arthur200014-testing-hosting-8c4e.twc1.net',github='https://arthur200014.github.io';
const wireHtml=`<!doctype html><meta charset="utf-8"><style>body{display:flex;gap:12px;margin:6px}iframe{width:calc(50vw - 20px);height:1100px;border:0}</style><script type=module>
import {createSandboxedInteractiveFrame} from '/interactive-lesson-broker.mjs';
const m='${material}',mode=new URLSearchParams(location.search).get('mode')||'shared';
const session={id:'aabbccdd-1111-2222-3333-444455556666',materialId:m,materialVersion:1,mode,participantCount:2};
let streams=new Map(),clients=[],frames=[];
const subscriber=(stream,role,slot)=>stream==='personal'?'student/'+slot:stream;
window.events=[];window.subscriptions=[];
const roster=[{membershipId:'aabbccdd-1111-2222-3333-444455556667',slot:1},{membershipId:'aabbccdd-1111-2222-3333-444455556668',slot:2}];
function client(role,slot){
 const subs=new Map();const c={
  subscribe(stream,fn){const resolved=subscriber(stream,role,slot);window.subscriptions.push({role,slot,stream});subs.set(resolved,fn);
   for(const e of streams.get(resolved)||[])fn(e);
   return ()=>subs.delete(resolved);},
  async send(stream,kind,target,value){
   const resolved=subscriber(stream,role,slot),list=streams.get(resolved)||[],event={revision:list.length+1,kind,target,value};
   list.push(event);streams.set(resolved,list);window.events.push({role,slot,stream:resolved,kind,target,value});
   for(const other of clients)other.subs.get(resolved)?.(event);
   return {revision:event.revision};},
  leave(){subs.clear();}
 };clients.push({subs,c});return c;
}
function add(role,slot){
 const handle=createSandboxedInteractiveFrame({session:{...session,participantSlot:slot},client:client(role,slot),role,teacherRoster:role==='teacher'?roster:null});
 handle.frame.dataset.role=role;document.body.append(handle.frame);frames.push(handle);
 handle.frame.addEventListener('load',()=>setTimeout(()=>handle.status({state:'ready',pending:0}),75),{once:true});
 return handle;
}
add('teacher',0);add('student',1);
window.reopenStudent=()=>{frames[1].close();frames[1]=add('student',1);};
window.block=()=>frames[1].status({state:'blocked',pending:0});
</script>`;
async function fixture(browser,mode){
 const page=await browser.newPage({viewport:{width:2200,height:1200},reducedMotion:'reduce'}),errors=[],requests=[];page.setDefaultTimeout(7000);
 page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());requests.push(url.href);
  if(url.origin===parent&&url.pathname==='/')return route.fulfill({contentType:'text/html;charset=utf-8',body:wireHtml});
  if(url.origin===parent&&url.pathname==='/interactive-lesson-broker.mjs')return route.fulfill({contentType:'text/javascript',body:await readFile(join(root,'platform/interactive-lesson-broker.mjs'),'utf8')});
  if(url.origin===github&&decodeURIComponent(url.pathname)==='/testing-hosting/'+pagePath)return route.fulfill({contentType:'text/html;charset=utf-8',body:await readFile(join(root,pagePath),'utf8')});
  if(url.origin===github&&url.pathname.startsWith('/testing-hosting/shared/interactive/v1/')&&['minecraft-guide-tas-adapter.mjs','anchored-guide-tas-adapter.mjs','bounded-guide-tas-adapter.mjs','tas-lesson-channel.mjs','tas-ink-adapter.mjs'].includes(url.pathname.split('/').at(-1)))return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(root,'shared/interactive/v1',url.pathname.split('/').at(-1)),'utf8')});
  if(url.hostname.endsWith('googleapis.com')||url.hostname.endsWith('gstatic.com')||url.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:url.pathname.endsWith('.js')?'text/javascript':'text/css',body:''});
  return route.abort();
 });
 await page.goto(parent+'/?mode='+mode);
 const teacher=page.frameLocator('iframe[data-role="teacher"]'),student=page.frameLocator('iframe[data-role="student"]');
 try{await teacher.getByText('TAS · Сохранено',{exact:true}).waitFor();await student.getByText('TAS · Сохранено',{exact:true}).waitFor()}catch(e){console.error('fixture errors',errors,requests,await teacher.locator('#collabStatus').textContent().catch(()=>''));throw e}
 return {page,teacher,student,errors,requests};
}
const launch=()=>chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--mute-audio']});
async function saved(frame){await frame.getByText('TAS · Сохранено',{exact:true}).waitFor();}
async function waitValue(frame,selector,value){await frame.locator(selector).first().evaluate((el,v)=>new Promise((resolve,reject)=>{const end=Date.now()+6500;function check(){if(String(el.value)===String(v))return resolve();if(Date.now()>end)return reject(Error('Got '+el.value+' expected '+v));requestAnimationFrame(check)}check()}),String(value))}
async function waitText(frame,selector,value){await frame.locator(selector).first().evaluate((el,v)=>new Promise((resolve,reject)=>{const end=Date.now()+6500;function check(){if(el.textContent.includes(v))return resolve();if(Date.now()>end)return reject(Error('Got '+el.textContent+' expected '+v));requestAnimationFrame(check)}check()}),String(value))}
async function input(frame,selector,value,event='input'){await frame.locator(selector).evaluate((el,{value,event})=>{el.value=String(value);el.dispatchEvent(new Event(event,{bubbles:true}))},{value,event})}
function noLegacy(requests){assert.ok(!requests.some(url=>/firebase|script\.google|interactive-lesson-runtime/i.test(url)));}
test('original file URL retains offline arithmetic labs, worked solutions and practice',async()=>{
 const browser=await launch();try{const page=await browser.newPage({viewport:{width:1200,height:1000}}),errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));await page.route('http**/*',r=>{requests.push(r.request().url());return r.abort()});await page.goto(pathToFileURL(join(root,pagePath)).href);await input(page,'#priceBase',8000);await input(page,'#pricePct',25);await waitText(page,'#priceNew','6000');await page.locator('#p1 .guide-next').first().click();await waitText(page,'#p1 .step-count','ШАГ 2');await page.locator('#p1 [data-practice-dir="1"]').click();await waitText(page,'#p1 .practice-carousel-count','2 / 3');assert.deepEqual(errors,[]);noLegacy(requests)}finally{await browser.close()}});
test('protected task 10 synchronizes bounded labs, practice, scoped drawing and restore',async()=>{
 const browser=await launch();try{const {page,teacher,student,errors,requests}=await fixture(browser,'shared');
 await input(teacher,'#priceBase',8000);await input(teacher,'#pricePct',25);await waitValue(student,'#priceBase',8000);await waitText(student,'#priceNew','6000');await saved(teacher);
 await teacher.locator('[data-pmode="up"]').click();await waitText(student,'#priceNew','10000');await saved(teacher);
 await teacher.locator('[data-eqmode="system"]').click();for(let i=0;i<7;i++)await teacher.locator('#eqStackNext').click();await saved(teacher);await student.locator('#eqStack .visible-step').nth(7).waitFor({state:'attached'});
 await teacher.locator('#mixPour').click();await saved(teacher);assert.equal(await page.evaluate(()=>events.filter(e=>e.value.type==='pulse').length),1);
 await teacher.locator('#p1 .guide-next').first().click();await waitText(student,'#p1 .step-count','ШАГ 2');await saved(teacher);
 await teacher.locator('#p1 [data-practice-dir="1"]').click();await waitText(student,'#p1 .practice-carousel-count','2 / 3');await saved(teacher);
 const selects=teacher.locator('#p1 [data-practice] select[data-answer]');for(let i=0;i<await selects.count();i++){const el=selects.nth(i);await el.selectOption(await el.getAttribute('data-answer'));}
 await student.locator('#p1 .equation-step.unlocked').waitFor({state:'attached'});await saved(teacher);
 const correct=teacher.locator('#p1 .eq-choice').filter({hasText:'12·0,25 + 0,45x = 0,35(12+x)'});await correct.click();await waitText(student,'#p1 .practice-score','2 / 2');await saved(teacher);
 await teacher.locator('#p1 .practice-solution-next').click();await student.locator('#p1 .practice-solution-step.show').waitFor({state:'attached'});await saved(teacher);
 await teacher.locator('#toggleBoardBtn').click();await teacher.locator('[data-board-tool="pencil"]').click();const area=teacher.locator('#p2 h2');await area.scrollIntoViewIfNeeded();const p=await area.boundingBox();await page.mouse.move(p.x+40,p.y+10);await page.mouse.down();await page.mouse.move(p.x+100,p.y+25,{steps:10});await page.mouse.up();await student.locator('#sharedBoardLayer [data-stroke-id]').waitFor({state:'attached'});await saved(teacher);
 await student.getByRole('button',{name:'Свой экран'}).click();await waitValue(student,'#priceBase',6000);assert.equal(await student.locator('#sharedBoardLayer [data-stroke-id]').count(),0);await input(student,'#priceBase',7000);await saved(student);await waitValue(teacher,'#priceBase',8000);
 await page.evaluate(()=>window.reopenStudent());await saved(student);await student.getByRole('button',{name:'Свой экран'}).click();await waitValue(student,'#priceBase',7000);await student.getByRole('button',{name:'Общий экран'}).click();await waitValue(student,'#priceBase',8000);await waitText(student,'#p1 .practice-score','2 / 2');await student.locator('#sharedBoardLayer [data-stroke-id]').waitFor({state:'attached'});
 assert.ok(await page.evaluate(()=>events.every(e=>['object','ink'].includes(e.kind)&&e.target.startsWith('minecraft-guide:')&&!('key'in e.value)&&!('selector'in e.value))));assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}});

test('TAS passive collaborator chrome leaves a real overlapped equation choice clickable',async()=>{
 const browser=await launch();try{
  const {page,teacher,student,errors,requests}=await fixture(browser,'shared');
  // A phone-sized child frame puts the fixed collaboration panel at the bottom,
  // exactly where a short equation control may sit after scrolling.
  await page.setViewportSize({width:1360,height:1200});
  await saved(student);
  await teacher.locator('#p1 [data-practice-dir="1"]').click();await waitText(student,'#p1 .practice-carousel-count','2 / 3');await saved(teacher);
  const selects=student.locator('#p1 [data-practice] select[data-answer]');
  for(let i=0;i<await selects.count();i++){const el=selects.nth(i);await el.selectOption(await el.getAttribute('data-answer'));}
  await teacher.locator('#p1 .equation-step.unlocked').waitFor({state:'attached'});await saved(student);
  const correct=student.locator('#p1 .eq-choice[data-value="12·0,25 + 0,45x = 0,35(12+x)"]');
  await correct.waitFor();
  const point=await correct.evaluate(async el=>{
   const settle=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const status=document.querySelector('#collabStatus');
   if(!(status instanceof HTMLElement))throw Error('Missing collaborator status');
   el.scrollIntoView({block:'center',behavior:'instant'});await settle();
   let r=el.getBoundingClientRect(),s=status.getBoundingClientRect();
   window.scrollBy({top:r.top+r.height/2-s.top-s.height/2,behavior:'instant'});await settle();
   r=el.getBoundingClientRect();s=status.getBoundingClientRect();
   const left=Math.max(r.left,s.left,1),right=Math.min(r.right,s.right,innerWidth-1);
   const top=Math.max(r.top,s.top,1),bottom=Math.min(r.bottom,s.bottom,innerHeight-1);
   if(right-left<4||bottom-top<4)throw Error('The equation must actually overlap the passive status: '+JSON.stringify({r,s,w:innerWidth,h:innerHeight}));
   const x=(left+right)/2,y=(top+bottom)/2,hit=document.elementFromPoint(x,y);
   return {x:x-r.left,y:y-r.top,hit:hit?.closest('[id]')?.id||hit?.tagName,choiceHit:el.contains(hit),
     statusPointer:getComputedStyle(status).pointerEvents,panelPointer:getComputedStyle(status.parentElement).pointerEvents,
     narrow:innerWidth<=700};
  });
  assert.equal(point.narrow,true);assert.equal(point.choiceHit,true,'real overlapped content is hit, not passive chrome: '+JSON.stringify(point));
  assert.equal(point.statusPointer,'none');assert.equal(point.panelPointer,'none');
  const box=await correct.boundingBox();assert.ok(box);
  // A real pointer action at the exact overlapped point, not force, dispatchEvent,
  // or a locator allowed to search for another unobscured point.
  await page.mouse.click(box.x+point.x,box.y+point.y);await saved(student);await waitText(teacher,'#p1 .practice-score','2 / 2');
  await student.locator('#toggleBoardBtn').click();await student.locator('#boardToolbar:not([hidden])').waitFor();
  await student.getByRole('button',{name:'Свой экран'}).click();await waitText(student,'#p1 .practice-score','0 / 2');await saved(student);
  await student.getByRole('button',{name:'Общий экран'}).click();await waitText(student,'#p1 .practice-score','2 / 2');await saved(student);
  assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});

test('teacher-led scope only permits private edits and revocation closes the opaque frame',async()=>{
 const browser=await launch();try{const {page,teacher,student,errors,requests}=await fixture(browser,'teacher-led');
 assert.ok(await student.locator('main').evaluate(el=>el.inert));assert.ok(await student.locator('#toggleBoardBtn').isDisabled());
 await input(teacher,'#priceBase',8000);await saved(teacher);await waitValue(student,'#priceBase',8000);
 await input(student,'#priceBase',7500);assert.equal(await page.evaluate(()=>events.filter(e=>e.role==='student').length),0);
 await student.getByRole('button',{name:'Свой экран'}).click();await waitValue(student,'#priceBase',6000);await input(student,'#priceBase',7000);await saved(student);await waitValue(teacher,'#priceBase',8000);
 await student.getByRole('button',{name:'Общий экран'}).click();await waitValue(student,'#priceBase',8000);assert.ok(await student.locator('main').evaluate(el=>el.inert));
 await teacher.locator('#p5 h2').scrollIntoViewIfNeeded();await teacher.locator('#pullStudentsBtn').click();await saved(teacher);
 assert.equal(await page.evaluate(()=>events.filter(e=>e.value.type==='pull'&&e.role==='teacher').length),1);
 assert.ok(await page.evaluate(()=>events.filter(e=>e.role==='student').every(e=>e.stream==='student/1')));
 await page.evaluate(()=>block());await page.locator('iframe[data-role="student"]').waitFor({state:'detached'});
 assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});

const fakeFirebase=String.raw`
const ROOT='sharedGuides/ege10-minecraft-guide-v15-stable-ui-systems/currentSession';
let tree={sharedGuides:{'ege10-minecraft-guide-v15-stable-ui-systems':{currentSession:{meta:{schemaVersion:4,appId:'ege10-minecraft-guide-v15-stable-ui-systems',sessionId:"synthetic-session",active:true},state:{version:1,schemaVersion:4,boardEpoch:0,strokes:{},sessionId:"synthetic-session",guide:{students:{}},ui:{actionSeq:0,actionLog:{}}},strokes:{},pads:{},interactions:{},members:{host:{role:'teacher',name:'Synthetic teacher',sessionId:"synthetic-session",online:true}},messages:{}}}}};
const listeners=new Map();
window.__legacyWrites=[];
const copy=v=>v==null?v:JSON.parse(JSON.stringify(v));
const read=path=>path==='.info/connected'?true:path==='.info/serverTimeOffset'?0:(path||'').split('/').filter(Boolean).reduce((o,k)=>o?.[k],tree)??null;
const snapshot=path=>({key:path.split('/').at(-1),exists:()=>read(path)!==null,val:()=>copy(read(path))});
function assign(path,value){
 const keys=path.split('/').filter(Boolean);let node=tree;
 for(const k of keys.slice(0,-1)){node[k]??={};node=node[k];}
 if(value===null)delete node[keys.at(-1)];else node[keys.at(-1)]=copy(value);
 window.__legacyWrites.push({path,value:copy(value)});for(const [p,set] of listeners)if(p===path||path.startsWith(p+'/')||p.startsWith(path+'/'))for(const cb of set)queueMicrotask(()=>cb(snapshot(p)));
}
export const getDatabase=()=>({}),ref=(_db,path)=>({path}),get=async r=>snapshot(r.path);
export const set=async(r,v)=>{assign(r.path,v)},remove=async r=>{assign(r.path,null)},push=r=>({path:r.path+'/synthetic',key:'synthetic'});
export const update=async(r,values)=>{for(const [k,v] of Object.entries(values))assign(r.path+'/'+k,v)};
export const runTransaction=async(r,fn)=>{const next=fn(copy(read(r.path)));if(next===undefined)return {committed:false,snapshot:snapshot(r.path)};assign(r.path,next);return {committed:true,snapshot:snapshot(r.path)};};
export const onValue=(r,fn)=>{let set=listeners.get(r.path);if(!set)listeners.set(r.path,set=new Set());set.add(fn);queueMicrotask(()=>fn(snapshot(r.path)));return ()=>set.delete(fn);};
export const onChildAdded=()=>()=>{},onChildChanged=()=>()=>{},onChildRemoved=()=>()=>{};
export const onDisconnect=()=>({cancel:async()=>{},update:async()=>{},remove:async()=>{}});
export const serverTimestamp=()=>Date.now(),connectDatabaseEmulator=()=>{};
`;

test('direct URL retains historical session ID/namespace and sole synthetic provider writer',async()=>{
 const browser=await launch();try{
  const page=await browser.newPage({viewport:{width:1200,height:1000}}),errors=[],requests=[],auth=[];page.setDefaultTimeout(9000);page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/*',async r=>{
   const u=new URL(r.request().url());requests.push(u.href);
   if(u.origin===github&&decodeURIComponent(u.pathname)==='/testing-hosting/'+pagePath)return r.fulfill({contentType:'text/html;charset=utf-8',body:await readFile(join(root,pagePath),'utf8')});
   if(u.origin===github&&/^\/testing-hosting\/shared\/interactive\/v1\/[a-z0-9-]+\.js$/.test(u.pathname))return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(root,'shared/interactive/v1',u.pathname.split('/').at(-1)),'utf8')});
   if(u.hostname==='www.gstatic.com'&&u.pathname.endsWith('/firebase-app.js'))return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:'export const initializeApp=()=>({});'});
   if(u.hostname==='www.gstatic.com'&&u.pathname.endsWith('/firebase-database.js'))return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:fakeFirebase});
   if(u.hostname==='script.google.com'&&u.searchParams.get('action')==='validateStudent'){
    const cb=u.searchParams.get('callback');assert.match(cb,/^[A-Za-z0-9_]+$/);auth.push(u.searchParams.get('code'));
    return r.fulfill({contentType:'text/javascript',body:cb+'({ok:true,student:{studentId:"synthetic-learner",name:"Synthetic learner"}})'});}
   if(u.hostname.endsWith('googleapis.com')||u.hostname.endsWith('gstatic.com')||u.hostname==='cdn.jsdelivr.net')return r.fulfill({contentType:u.pathname.endsWith('.js')?'text/javascript':'text/css',body:''});
   return r.abort();
  });
  await page.goto(github+'/testing-hosting/'+pagePath);assert.ok(!requests.some(u=>u.includes('interactive-lesson-runtime.js')));
  await page.locator('#collabLauncher').click();await page.locator('#chooseStudent').click();await page.locator('#studentPersonalCode').fill('SYNTHETIC-CODE');await page.locator('#studentJoinBtn').click();
  await page.locator('#collabName').filter({hasText:'Synthetic learner'}).waitFor({state:'attached'});assert.equal(await page.locator('#collabPanel').evaluate(el=>getComputedStyle(el).pointerEvents),'auto','direct legacy panel remains unchanged');await input(page,'#priceBase',8000);
  await page.waitForFunction(()=>window.__legacyWrites?.some(x=>x.path.includes('/interactions/')&&x.value?.key==='id:priceBase'));
  const writes=await page.evaluate(()=>window.__legacyWrites);assert.ok(writes.every(x=>x.path.startsWith('sharedGuides/ege10-minecraft-guide-v15-stable-ui-systems/currentSession/')));
  assert.ok(writes.some(x=>x.path.endsWith('/state')&&x.value.schemaVersion===4));assert.deepEqual(auth,['SYNTHETIC-CODE']);assert.ok(!requests.some(u=>u.includes('tas-lesson-channel.mjs')||u.includes('submitTest')));assert.deepEqual(errors,[]);
 }finally{await browser.close()}
});
