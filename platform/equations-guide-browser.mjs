import vm from 'node:vm';
import assert from 'node:assert/strict';
import {bankSteps} from '../shared/interactive/v1/equations-guide-tas-adapter.mjs';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,join} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const pagePath='EGA/13/gaid.html',material='ege13-guide-corporation-equations-v9';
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
  if(url.origin===github&&url.pathname.startsWith('/testing-hosting/shared/interactive/v1/')&&['equations-guide-tas-adapter.mjs','anchored-guide-tas-adapter.mjs','bounded-guide-tas-adapter.mjs','tas-lesson-channel.mjs','tas-ink-adapter.mjs'].includes(url.pathname.split('/').at(-1)))return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(root,'shared/interactive/v1',url.pathname.split('/').at(-1)),'utf8')});
  if(url.hostname.endsWith('googleapis.com')||url.hostname.endsWith('gstatic.com')||url.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:url.pathname.endsWith('.js')?'text/javascript':'text/css',body:''});
  return route.abort();
 });
 await page.goto(parent+'/?mode='+mode);
 const teacher=page.frameLocator('iframe[data-role="teacher"]'),student=page.frameLocator('iframe[data-role="student"]');
 await teacher.getByText('TAS · Сохранено',{exact:true}).waitFor();await student.getByText('TAS · Сохранено',{exact:true}).waitFor();
 return {page,teacher,student,errors,requests};
}
const launch=()=>chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--mute-audio']});
async function saved(frame){await frame.getByText('TAS · Сохранено',{exact:true}).waitFor();}
function noLegacy(requests){assert.ok(!requests.some(url=>/firebase|script\.google|interactive-lesson-runtime|gaid-v8-backup/i.test(url)));}
const angle=(frame,v)=>frame.locator('#angleRange').evaluate((n,v)=>{n.value=String(v);n.dispatchEvent(new Event('input',{bubbles:true}))},v);
const angleIs=(frame,v)=>frame.locator('#angleRange').evaluate((n,v)=>new Promise((resolve,reject)=>{const end=Date.now()+7000;const check=()=>Number(n.value)===v?resolve():Date.now()>end?reject(Error('Incorrect angle: '+n.value)):requestAnimationFrame(check);check()}),v);
const card=(f,id,slot=0)=>f.locator('[data-practice="'+id+'"] .practice-task').nth(slot);
const seed=f=>f.locator('[data-b-generator]').getAttribute('data-gen-seed');
async function center(node){await node.evaluate(n=>n.scrollIntoView({block:'center',behavior:'instant'}));}
async function click(node){await center(node);await node.click();}
async function draw(page,f){await click(f.locator('[data-page-tool="pen"]'));const area=f.locator('#base');await center(area);const b=await area.boundingBox();const x=b.x+b.width*.5,y=Math.max(200,Math.min(800,b.y+b.height*.5));await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+92,y+24,{steps:10});await page.mouse.up();await saved(f);await click(f.locator('[data-page-tool="cursor"]'));}
test('offline downloaded equations guide: authored solutions and seed generation without network',async()=>{
 const browser=await launch();try{const page=await browser.newPage({viewport:{width:1250,height:1000}}),errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));await page.route('http**/*',r=>{requests.push(r.request().url());return r.abort()});await page.goto(pathToFileURL(join(root,pagePath)).href);
  assert.equal(await seed(page),'173');await angle(page,120);await click(page.locator('#p1 .section-head'));await click(card(page,'p1').locator('[data-practice-show]'));assert.equal(await card(page,'p1').locator('.practice-solution-step.shown').count(),1);await click(card(page,'p1').locator('[data-practice-next]'));assert.equal(await card(page,'p1').locator('.practice-solution-step.shown').count(),2);await click(page.locator('#partb .section-head'));await click(page.locator('[data-b-generate]'));assert.notEqual(await seed(page),'173');
  const actual=await page.evaluate(()=>Object.fromEntries(Array.from({length:9},(_,i)=>'p'+(i+1)).map(id=>{const wrap=document.querySelector('[data-practice="'+id+'"]');const count=()=>[...wrap.querySelectorAll('.practice-task')].map(c=>c.querySelectorAll('.practice-solution-step').length);const first=count();wrap.querySelector('[data-practice-all]').click();return [id,[...first,...count()]]})));assert.deepEqual(actual,bankSteps);assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});
test('TAS shared slider, authored practice cards, seeded generator, and document-space ink',async()=>{
 const browser=await launch();try{const {page,teacher,student,errors,requests}=await fixture(browser,'shared');assert.equal(await teacher.locator('#sharedLessonLauncher').isVisible(),false);
  await angle(teacher,150);await student.locator('[data-sync-detail="base:2"]').evaluate(n=>n.open=true);await angleIs(student,150);await saved(teacher);await saved(student);assert.equal(await teacher.locator('[data-sync-detail="base:2"]').evaluate(n=>n.open),true);
  await angle(teacher,135);await angleIs(student,135);await saved(teacher);
  await click(card(teacher,'p1').locator('[data-practice-change]'));await student.locator('[data-practice="p1"] .practice-task[data-practice-index="3"]').waitFor();await saved(teacher);
  await click(card(teacher,'p1').locator('[data-practice-show]'));await card(student,'p1').locator('.practice-solution-step.shown').waitFor();await saved(teacher);
  await click(card(teacher,'p1').locator('[data-practice-next]'));await card(student,'p1').locator('.practice-solution-step.shown').nth(1).waitFor();await saved(teacher);
  await click(teacher.locator('[data-b-generate]'));await saved(teacher);const chosen=await seed(teacher);assert.notEqual(chosen,'173');assert.equal(await seed(student),chosen);assert.equal(await teacher.locator('[data-bgen-points]').textContent(),await student.locator('[data-bgen-points]').textContent());
  await draw(page,teacher);await student.locator('.page-board-layer path[data-stroke-id]').waitFor({state:'attached'});const d0=await student.locator('.page-board-layer path[data-stroke-id]').first().getAttribute('d');assert.ok(d0.length>20);
  await click(teacher.locator('[data-sync-detail="base:1"] summary'));await saved(teacher);assert.equal(await student.locator('[data-sync-detail="base:1"]').evaluate(n=>n.open),true);assert.equal(await student.locator('.page-board-layer path[data-stroke-id]').first().getAttribute('d'),d0);
  await center(teacher.locator('#p5 .section-head'));await click(teacher.locator('[data-page-pull]'));await saved(teacher);await student.locator('#p5').evaluate(n=>new Promise((resolve,reject)=>{const end=Date.now()+7000;const check=()=>Math.abs(n.getBoundingClientRect().top)<innerHeight?resolve():Date.now()>end?reject(Error('Teacher pull did not reach section')):requestAnimationFrame(check);check()}));
  await student.getByRole('button',{name:'Свой экран'}).click();await angle(student,315);await saved(student);await angleIs(teacher,135);
  await page.evaluate(()=>window.reopenStudent());await saved(student);await student.getByRole('button',{name:'Свой экран'}).click();await angleIs(student,315);await student.getByRole('button',{name:'Общий экран'}).click();await angleIs(student,135);assert.equal(await seed(student),chosen);assert.equal(await student.locator('.page-board-layer path[data-stroke-id]').count(),1);
  assert.ok(await page.evaluate(()=>window.events.filter(e=>e.role==='student').every(e=>e.stream==='student/1'||e.value?.patch?.details?.['base:2']===true)));assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});
test('TAS guided learner follows shared and works only in separate personal stream',async()=>{
 const browser=await launch();try{const {page,teacher,student,errors,requests}=await fixture(browser,'teacher-led');await angle(teacher,240);await angleIs(student,240);assert.equal(await student.locator('.layout').evaluate(n=>n.inert),true);
  await click(teacher.locator('#circleReferenceBtn'));await student.locator('#circleReferenceOverlay').waitFor();await saved(teacher);assert.equal(await student.locator('#circleReferenceOverlay').evaluate(n=>n.inert),true);await student.locator('body').evaluate(n=>n.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})));assert.equal(await student.locator('#circleReferenceOverlay').isVisible(),true);
  await student.getByRole('button',{name:'Свой экран'}).click();await student.locator('#circleReferenceOverlay').waitFor({state:'hidden'});await angle(student,60);await saved(student);await angleIs(teacher,240);await student.getByRole('button',{name:'Общий экран'}).click();await angleIs(student,240);
  assert.ok(await page.evaluate(()=>window.events.filter(e=>e.role==='student').every(e=>e.stream==='student/1')));await page.evaluate(()=>window.block());await page.locator('iframe[data-role="student"]').waitFor({state:'detached'});assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});
const fakeFirebase=String.raw`
const ROOT='sharedGuides/ege13-guide-corporation-equations-v9/currentSession';
let tree={sharedGuides:{'ege13-guide-corporation-equations-v9':{currentSession:{meta:{schemaVersion:3,status:'active'},state:{version:1,schemaVersion:3,boardEpoch:0,strokes:{},ui:{}},members:{},messages:{}}}}};
const listeners=new Map();
window.__legacyWrites=[];
const copy=v=>v==null?v:JSON.parse(JSON.stringify(v));
const read=path=>path==='.info/connected'?true:path==='.info/serverTimeOffset'?0:(path||'').split('/').filter(Boolean).reduce((o,k)=>o?.[k],tree)??null;
const snapshot=path=>({key:path.split('/').at(-1),exists:()=>read(path)!==null,val:()=>copy(read(path))});
function assign(path,value){
 const keys=path.split('/').filter(Boolean);let node=tree;
 for(const k of keys.slice(0,-1)){node[k]??={};node=node[k];}
 if(value===null)delete node[keys.at(-1)];else node[keys.at(-1)]=copy(value);
 window.__legacyWrites.push(path);for(const [p,set] of listeners)if(p===path||path.startsWith(p+'/')||p.startsWith(path+'/'))for(const cb of set)queueMicrotask(()=>cb(snapshot(p)));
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
test('direct URL historical namespace and auth remain exactly one writer',async()=>{
 const browser=await launch();try{
  const page=await browser.newPage({viewport:{width:1000,height:850}}),errors=[],requests=[],auth=[];page.setDefaultTimeout(9000);page.on('pageerror',e=>errors.push(String(e)));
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
  await page.locator('#sharedLessonLauncher').click();await page.locator('[data-shared-role="student"]').click();await page.locator('#studentCodeInput').fill('SYNTHETIC-CODE');await page.locator('#studentConnectBtn').click();
  await page.waitForFunction(()=>document.querySelector('#sharedMe')?.textContent.includes('Synthetic learner'));await page.locator('#angleRange').evaluate(n=>{n.value='90';n.dispatchEvent(new Event('input',{bubbles:true}))});
  await page.waitForFunction(()=>window.__legacyWrites?.some(p=>p.endsWith('/state/ui')));
  const writes=await page.evaluate(()=>window.__legacyWrites);assert.ok(writes.every(p=>p.startsWith('sharedGuides/ege13-guide-corporation-equations-v9/currentSession/')));
  assert.deepEqual(auth,['SYNTHETIC-CODE']);assert.ok(!requests.some(u=>u.includes('tas-lesson-channel.mjs')||u.includes('submitTest')));assert.deepEqual(errors,[]);
 }finally{await browser.close()}
});
