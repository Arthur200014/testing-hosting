import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,join} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const pagePath='EGA/7/лог-теория.html',material='ege06-log-academy-shrek-guide';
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
  if(url.origin===github&&url.pathname.startsWith('/testing-hosting/shared/interactive/v1/')&&['log-theory-tas-adapter.mjs','anchored-guide-tas-adapter.mjs','bounded-guide-tas-adapter.mjs','tas-lesson-channel.mjs','tas-ink-adapter.mjs'].includes(url.pathname.split('/').at(-1)))return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(root,'shared/interactive/v1',url.pathname.split('/').at(-1)),'utf8')});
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
async function ladder(page,frame,levels){const a=frame.locator('#ogre1');await a.evaluate(node=>node.scrollIntoView({block:'center',behavior:'instant'}));const p=await a.boundingBox();const x=p.x+p.width/2,y=p.y+p.height/2;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x,y-levels*48,{steps:10});await page.mouse.up();}
async function expected(frame,selector,value){await frame.locator(selector).evaluate((node,v)=>new Promise((resolve,reject)=>{const end=Date.now()+6500;function check(){if(node.textContent.trim()===v)return resolve();if(Date.now()>end)return reject(Error('Got '+node.textContent+' expected '+v));requestAnimationFrame(check)}check()}),String(value));}
async function drag(page,source,target){await source.scrollIntoViewIfNeeded();await target.scrollIntoViewIfNeeded();const a=await source.boundingBox(),b=await target.boundingBox();assert.ok(a&&b);await page.mouse.move(a.x+a.width/2,a.y+a.height/2);await page.mouse.down();await page.mouse.move(b.x+b.width/2,b.y+b.height/2,{steps:15});await page.mouse.up();}
function noLegacy(requests){assert.ok(!requests.some(url=>/firebase|script\.google|interactive-lesson-runtime/i.test(url)));}
test('downloaded logarithm guide runs offline, controls the real ladder and domino',async()=>{
 const browser=await launch();try{
  const page=await browser.newPage({viewport:{width:1200,height:1150}}),requests=[],errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.route('http**/*',r=>{requests.push(r.request().url());return r.abort()});await page.goto(pathToFileURL(join(root,pagePath)).href);
  await page.locator('#s1base button[data-v="5"]').click();await ladder(page,page,2);await expected(page,'#s1n',2);assert.equal(await page.locator('#chip-s1.done').count(),1);
  await drag(page,page.locator('#s6shelf .domino[data-l="3"][data-r="2"]'),page.locator('#s6chain'));assert.equal(await page.locator('#s6chain .domino').count(),1);
  assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});
test('TAS shared logarithm guide deterministic domino, ladder, anchored ink, private scope and restore',async()=>{
 const browser=await launch();try{
  const {page,teacher,student,errors,requests}=await fixture(browser,'shared');
  const order=async frame=>frame.locator('#s6shelf .domino').evaluateAll(nodes=>nodes.map(x=>x.dataset.l+'-'+x.dataset.r));assert.deepEqual(await order(teacher),['2-5','7-9','3-2','5-7']);assert.deepEqual(await order(teacher),await order(student));
  await teacher.locator('#s1base button[data-v="5"]').click();await ladder(page,teacher,3);await expected(student,'#s1n',3);await saved(teacher);await student.locator('#chip-s1.done').waitFor({state:'attached'});
  await drag(page,student.locator('#s6shelf .domino[data-l="3"][data-r="2"]'),student.locator('#s6chain'));await teacher.locator('#s6chain .domino').waitFor({state:'attached'});await saved(student);
  await teacher.locator('#toolPen').click();const area=teacher.locator('[data-board-anchor="s2"]');await area.scrollIntoViewIfNeeded();const p=await area.boundingBox();const y=Math.max(240,p.y+200);await page.mouse.move(p.x+360,y);await page.mouse.down();await page.mouse.move(p.x+460,y+50,{steps:10});await student.locator('#s2 [data-stroke]').first().waitFor({state:'attached'});await page.mouse.up();await saved(teacher);
  await student.getByRole('button',{name:'Свой экран'}).click();await expected(student,'#s1n',0);assert.equal(await student.locator('[data-stroke]').count(),0);
  await ladder(page,student,1);await expected(student,'#s1n',1);await saved(student);await expected(teacher,'#s1n',3);
  await page.evaluate(()=>window.reopenStudent());await saved(student);await student.getByRole('button',{name:'Свой экран'}).click();await expected(student,'#s1n',1);await student.getByRole('button',{name:'Общий экран'}).click();await expected(student,'#s1n',3);assert.equal(await student.locator('[data-stroke]').count(),1);
  assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});
test('guided pupil private practice has finite hints, reset and no shared result writer',async()=>{
 const browser=await launch();try{
  const {page,teacher,student,errors,requests}=await fixture(browser,'teacher-led');
  assert.equal(await student.locator('#s7').getAttribute('inert'),'');await student.getByRole('button',{name:'Свой экран'}).click();
  const token=v=>student.locator('#s7toks .tok').filter({hasText:new RegExp('^'+v+'$')});const item=student.locator('#q7c0 .drop');
  await drag(page,token('1'),item);await saved(student);assert.match(await student.locator('#s7hint').textContent(),/Не то.*Стоишь на земле/);
  await drag(page,token('0'),item);await expected(student,'#s7sc','1 / 8');await saved(student);await expected(teacher,'#s7sc','0 / 8');
  assert.ok(await page.evaluate(()=>window.events.filter(e=>e.role==='student').every(e=>e.stream==='student/1'&&(!e.value?.patch?.s7||!Object.hasOwn(e.value.patch.s7,'hint')))));
  await page.evaluate(()=>window.reopenStudent());await saved(student);await student.getByRole('button',{name:'Свой экран'}).click();await expected(student,'#s7sc','1 / 8');await student.locator('#s7reset').click();await expected(student,'#s7sc','0 / 8');await saved(student);
  assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});
const fakeFirebase=String.raw`
const ROOT='sharedGuides/ege06-log-academy-shrek-guide/currentSession';
let tree={sharedGuides:{'ege06-log-academy-shrek-guide':{currentSession:{meta:{schemaVersion:1},state:{guide:{done:[],s1:{a:2,n:0},s2:{n:0,touched:0},s3:{A:null,B:null,OP:null},s4:{k:0},s5:{a:null},s6:{order:['3-2','2-5','5-7','7-9'],placed:[]},s7:{solved:{},hint:'Тащи жетон на карточку.',tip:'Начни с тех, где основание и число — соседи по лестнице.'}},participants:{}},pads:{boardEpoch:0,strokes:{}},members:{host:{role:'teacher',name:'Synthetic teacher',online:true}},messages:{},strokes:{}}}}};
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
  await page.locator('#lessonFab').click();await page.locator('#asStudent').click();await page.locator('#studentJoinCode').fill('SYNTHETIC-CODE');await page.locator('#studentJoin').click();
  await page.locator('#lessonRole').filter({hasText:'Synthetic learner'}).waitFor();await page.locator('#s1base button[data-v="5"]').click();await ladder(page,page,2);
  await page.waitForFunction(()=>window.__legacyWrites?.filter(p=>p.endsWith('/state')).length>=3);
  const writes=await page.evaluate(()=>window.__legacyWrites);assert.ok(writes.every(p=>p.startsWith('sharedGuides/ege06-log-academy-shrek-guide/currentSession/')));
  assert.deepEqual(auth,['SYNTHETIC-CODE']);assert.ok(!requests.some(u=>u.includes('tas-lesson-channel.mjs')||u.includes('submitTest')));assert.deepEqual(errors,[]);
 }finally{await browser.close()}
});
