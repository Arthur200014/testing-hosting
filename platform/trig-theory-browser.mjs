import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,join} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const pagePath='EGA/6/триг-теория.html',material='ege13-trig-diary-shared-guide-v1';
const parent='https://arthur200014-testing-hosting-8c4e.twc1.net',github='https://arthur200014.github.io';
const wireHtml=`<!doctype html><meta charset="utf-8"><style>body{display:flex;gap:12px;margin:6px}iframe{width:calc(50vw - 20px);height:850px;border:0}</style><script type=module>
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
 const page=await browser.newPage({viewport:{width:1600,height:920},reducedMotion:'reduce'}),errors=[],requests=[];page.setDefaultTimeout(7000);
 page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());requests.push(url.href);
  if(url.origin===parent&&url.pathname==='/')return route.fulfill({contentType:'text/html;charset=utf-8',body:wireHtml});
  if(url.origin===parent&&url.pathname==='/interactive-lesson-broker.mjs')return route.fulfill({contentType:'text/javascript',body:await readFile(join(root,'platform/interactive-lesson-broker.mjs'),'utf8')});
  if(url.origin===github&&decodeURIComponent(url.pathname)==='/testing-hosting/'+pagePath)return route.fulfill({contentType:'text/html;charset=utf-8',body:await readFile(join(root,pagePath),'utf8')});
  if(url.origin===github&&url.pathname.startsWith('/testing-hosting/shared/interactive/v1/')&&['trig-theory-tas-adapter.mjs','bounded-guide-tas-adapter.mjs','tas-lesson-channel.mjs','tas-ink-adapter.mjs'].includes(url.pathname.split('/').at(-1)))return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(root,'shared/interactive/v1',url.pathname.split('/').at(-1)),'utf8')});
  if(url.hostname.endsWith('googleapis.com')||url.hostname.endsWith('gstatic.com'))return route.fulfill({contentType:'text/css',body:''});
  return route.abort();
 });
 await page.goto(parent+'/?mode='+mode);
 const teacher=page.frameLocator('iframe[data-role="teacher"]'),student=page.frameLocator('iframe[data-role="student"]');
 await teacher.getByText('TAS · Сохранено',{exact:true}).waitFor();await student.getByText('TAS · Сохранено',{exact:true}).waitFor();
 return {page,teacher,student,errors,requests};
}
const active=frame=>frame.locator('.screen.active').getAttribute('id');
async function waitActive(frame,id){await frame.locator('#'+id+'.active').waitFor();}
async function silence(page){await page.waitForTimeout(300);}
test('standalone downloaded HTML works offline without starting Firebase/GAS',async()=>{
 const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--mute-audio']});
 try{
  const page=await browser.newPage({viewport:{width:900,height:850}}),requests=[],errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.route('http**/*',r=>{requests.push(r.request().url());return r.abort()});
  await page.goto(pathToFileURL(join(root,pagePath)).href);
  await page.getByRole('button',{name:'Практика (полный цикл)'}).click();await page.locator('#game.active').waitFor();
  assert.match(await page.locator('#eq').textContent(),/sin x = 1\/2/);
  assert.deepEqual(errors,[]);assert.ok(!requests.some(url=>/firebase|script\.google|interactive-lesson-runtime/i.test(url)));
 }finally{await browser.close();}
});
test('TAS opaque iframe through trusted broker: teacher/student shared actions/ink, private restore, no legacy network',async()=>{
 const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--mute-audio']});
 try{
  const {page,teacher,student,errors,requests}=await fixture(browser,'shared');
  assert.equal(await teacher.locator('#collabLaunch').isVisible(),false);assert.equal(await student.locator('#collabLaunch').isVisible(),false);
  assert.deepEqual(await page.evaluate(()=>window.subscriptions.filter(x=>x.role==='teacher').map(x=>x.stream)),['shared']);
  await teacher.getByRole('button',{name:'Практика (полный цикл)'}).click();
  await waitActive(teacher,'game');await waitActive(student,'game');
  assert.equal(await teacher.locator('#eq').textContent(),await student.locator('#eq').textContent());
  // Shared answer action advances the same worksheet view.
  await student.locator('#axisY').click({force:true});
  // A direct visible tab change still exercises verified shared replay.
  await teacher.locator('#btnHome').click();await waitActive(student,'menu');
  await student.getByRole('button',{name:'Таблица значений'}).click();await waitActive(teacher,'sort');
  assert.equal(await teacher.locator('.sort-card').count(),9);assert.equal(await student.locator('.sort-card').count(),9);
  // A teacher stroke is visible remotely while pointer is still held down.
  await teacher.locator('#toolPen').click();const area=await teacher.locator('#sort.active').boundingBox();
  await page.mouse.move(area.x+70,area.y+85);await page.mouse.down();await page.mouse.move(area.x+180,area.y+140,{steps:10});
  await student.locator('#globalInkSvg path').first().waitFor({timeout:5000});
  await page.mouse.up();await silence(page);
  assert.equal(await student.locator('#globalInkSvg path').count(),1);
  // Teacher cursor is bounded; ink is journal-only and own seat is in target.
  assert.ok(await page.evaluate(()=>window.events.some(x=>x.kind==='ink'&&x.target.startsWith('trig:stroke:0:'))));
  await student.getByRole('button',{name:'Свой экран'}).click();await waitActive(student,'menu');
  assert.equal(await student.locator('#globalInkSvg path').count(),0);
  await student.getByRole('button',{name:'Практика (полный цикл)'}).click();await waitActive(student,'game');assert.equal(await active(teacher),'sort');
  await page.evaluate(()=>window.reopenStudent());await student.getByText('TAS · Сохранено',{exact:true}).waitFor();
  await student.getByRole('button',{name:'Свой экран'}).click();await waitActive(student,'game');
  await student.getByRole('button',{name:'Общий экран'}).click();await waitActive(student,'sort');assert.equal(await student.locator('#globalInkSvg path').count(),1);
  await page.evaluate(()=>window.block());await page.locator('iframe[data-role="student"]').waitFor({state:'detached'});
  assert.deepEqual(errors,[]);assert.ok(!requests.some(url=>/firebase|script\.google|interactive-lesson-runtime/i.test(url)),requests.join('\n'));
  await page.close();
 }finally{await browser.close();}
});
test('teacher-led learner cannot edit guided scene but may use own practice',async()=>{
 const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--mute-audio']});
 try{
  const {page,teacher,student,errors,requests}=await fixture(browser,'teacher-led');
  assert.equal(await student.locator('#menu').getAttribute('inert'),'');
  await teacher.getByRole('button',{name:'Таблица значений'}).click();await waitActive(student,'sort');
  assert.equal(await student.locator('#sort').getAttribute('inert'),'');
  await student.getByRole('button',{name:'Свой экран'}).click();await waitActive(student,'menu');
  assert.equal(await student.locator('#menu').getAttribute('inert'),null);
  await student.getByRole('button',{name:'Начать обучение'}).click();await waitActive(student,'levels');assert.equal(await active(teacher),'sort');
  assert.ok(await page.evaluate(()=>window.events.filter(e=>e.role==='student').every(e=>e.stream==='student/1')));
  assert.deepEqual(errors,[]);assert.ok(!requests.some(url=>/firebase|script\.google|interactive-lesson-runtime/i.test(url)));
 }finally{await browser.close();}
});
const fakeFirebase=String.raw`
const ROOT='sharedGuides/ege13-trig-diary-shared-guide-v1/currentSession';
let tree={sharedGuides:{'ege13-trig-diary-shared-guide-v1':{currentSession:{meta:{schemaVersion:3},state:{version:1,schemaVersion:3,boardEpoch:0,screen:'menu',game:null,assemble:null,sort:null,effect:null},members:{host:{role:'teacher',name:'Synthetic teacher',online:true}},messages:{},strokes:{}}}}};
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
test('direct URL retains historical Firebase namespace and JSONP auth using actual common runtime with synthetic provider',async()=>{
 const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--mute-audio']});
 try{
  const page=await browser.newPage({viewport:{width:1000,height:850}}),errors=[],requests=[],auth=[];
  page.setDefaultTimeout(7000);page.on('pageerror',e=>errors.push(String(e)));
  await page.route('**/*',async r=>{
   const u=new URL(r.request().url());requests.push(u.href);
   if(u.origin===github&&decodeURIComponent(u.pathname)==='/testing-hosting/'+pagePath)return r.fulfill({contentType:'text/html;charset=utf-8',body:await readFile(join(root,pagePath),'utf8')});
   if(u.origin===github&&/^\/testing-hosting\/shared\/interactive\/v1\/[a-z0-9-]+\.js$/.test(u.pathname))
    return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(root,'shared/interactive/v1',u.pathname.split('/').at(-1)),'utf8')});
   if(u.hostname==='www.gstatic.com'&&u.pathname.endsWith('/firebase-app.js'))return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:'export const initializeApp=()=>({});'});
   if(u.hostname==='www.gstatic.com'&&u.pathname.endsWith('/firebase-database.js'))return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:fakeFirebase});
   if(u.hostname==='script.google.com'&&u.searchParams.get('action')==='validateStudent'){
    const cb=u.searchParams.get('callback');assert.match(cb,/^[A-Za-z0-9_]+$/);
    auth.push({action:u.searchParams.get('action'),code:u.searchParams.get('code')});
    return r.fulfill({contentType:'text/javascript',body:cb+'({ok:true,student:{studentId:"synthetic-learner",name:"Synthetic learner"}})'});
   }
   if(u.hostname.endsWith('googleapis.com')||u.hostname.endsWith('gstatic.com'))return r.fulfill({contentType:'text/css',body:''});
   return r.abort();
  });
  await page.goto(github+'/testing-hosting/'+pagePath);
  assert.ok(!requests.some(u=>u.includes('interactive-lesson-runtime.js')));
  await page.locator('#collabLaunch').click();await page.locator('#studentRole').click();
  await page.locator('#collabStudentCode').fill('SYNTHETIC-CODE');await page.locator('#studentJoin').click();
  await page.locator('#sessionStatus').filter({hasText:'Synthetic learner'}).waitFor();
  await page.getByRole('button',{name:'Практика (полный цикл)'}).click();await page.locator('#game.active').waitFor();
  assert.match(await page.locator('#eq').textContent(),/sin x = 1\/2/);
  const writes=await page.evaluate(()=>window.__legacyWrites);
  assert.ok(writes.some(p=>p==='sharedGuides/ege13-trig-diary-shared-guide-v1/currentSession/state'));
  assert.ok(writes.every(p=>p.startsWith('sharedGuides/ege13-trig-diary-shared-guide-v1/currentSession/')));
  assert.deepEqual(auth,[{action:'validateStudent',code:'SYNTHETIC-CODE'}]);
  assert.ok(!requests.some(u=>u.includes('tas-lesson-channel.mjs')||u.includes('submitTest')));
  assert.deepEqual(errors,[]);
 }finally{await browser.close();}
});
