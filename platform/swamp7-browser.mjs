import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,join} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const pagePath='EGA/7/gaid.html',material='ege07-swamp-guide-shrek-scroll-v3';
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
 page.on('pageerror',e=>errors.push(String(e)));page.on('console',m=>{if(m.text().startsWith('SWAMPDEBUG'))console.error(m.text())});
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());requests.push(url.href);
  if(url.origin===parent&&url.pathname==='/')return route.fulfill({contentType:'text/html;charset=utf-8',body:wireHtml});
  if(url.origin===parent&&url.pathname==='/interactive-lesson-broker.mjs')return route.fulfill({contentType:'text/javascript',body:await readFile(join(root,'platform/interactive-lesson-broker.mjs'),'utf8')});
  if(url.origin===github&&decodeURIComponent(url.pathname)==='/testing-hosting/'+pagePath)return route.fulfill({contentType:'text/html;charset=utf-8',body:await readFile(join(root,pagePath),'utf8')});
  if(url.origin===github&&url.pathname.startsWith('/testing-hosting/shared/interactive/v1/')&&['swamp7-tas-adapter.mjs','swamp7-tas-page.mjs','anchored-guide-tas-adapter.mjs','bounded-guide-tas-adapter.mjs','tas-lesson-channel.mjs','tas-ink-adapter.mjs'].includes(url.pathname.split('/').at(-1)))return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(root,'shared/interactive/v1',url.pathname.split('/').at(-1)),'utf8')});
  if(url.hostname.endsWith('googleapis.com')||url.hostname.endsWith('gstatic.com')||url.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:url.pathname.endsWith('.js')?'text/javascript':'text/css',body:''});
  return route.abort();
 });
 await page.goto(parent+'/?mode='+mode);
 const teacher=page.frameLocator('iframe[data-role="teacher"]'),student=page.frameLocator('iframe[data-role="student"]');
 try{await teacher.getByText('TAS · Сохранено',{exact:true}).waitFor();await student.getByText('TAS · Сохранено',{exact:true}).waitFor();}catch(e){console.error('DEBUG',errors,requests.filter(u=>u.includes('tas-')||u.includes('gaid.html')),await teacher.locator('#sessionStatus').textContent().catch(()=>'?'));throw e;}
 return {page,teacher,student,errors,requests};
}
const launch=()=>chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--mute-audio']});
async function saved(frame){await frame.getByText('TAS · Сохранено',{exact:true}).waitFor();}
function noLegacy(requests){assert.ok(!requests.some(url=>/firebase|script\.google|interactive-lesson-runtime/i.test(url)));}
const slot=(frame,name)=>frame.locator('[data-pair-slot="'+name+'"]');
async function question(frame,name){return slot(frame,name).evaluate(el=>({tex:window.GuidePair.active[el.dataset.pairSlot].tex,answer:window.GuidePair.active[el.dataset.pairSlot].answer}));}
async function same(frame,name,want){return slot(frame,name).evaluate((el,v)=>new Promise((resolve,reject)=>{const end=Date.now()+6500;function check(){const a=window.GuidePair.active[el.dataset.pairSlot];if(a?.tex===v.tex&&a?.answer===v.answer)return resolve();if(Date.now()>end)return reject(Error('Recipe not synchronized'));requestAnimationFrame(check)}check()}),want);}
test('historical offline guide preserves all 41 families + mixed aliases, local practice',async()=>{const browser=await launch();try{const page=await browser.newPage({viewport:{width:1200,height:1000}}),errors=[],requests=[];page.on('pageerror',e=>errors.push(String(e)));await page.route('http**/*',r=>{requests.push(r.request().url());return r.abort()});await page.goto(pathToFileURL(join(root,pagePath)).href);const cases=await page.evaluate(()=>{const g=window.GuidePair;return ['powers','roots','logs','trig','mixed'].map(topic=>({topic,count:g.prototypeCount(topic),valid:Array.from({length:g.prototypeCount(topic)},(_,kind)=>[0,1,53,999,29999].map(seed=>{const a=g.pdfPrototype(topic,kind+seed*g.prototypeCount(topic)),b=g.pdfPrototype(topic,kind+seed*g.prototypeCount(topic));return a.tex===b.tex&&a.answer===b.answer&&Number.isFinite(a.answer)&&a.steps.length>=2&&a.steps.length<=8})).flat().every(Boolean)}));});assert.deepEqual(cases.map(c=>c.count),[7,7,12,15,41]);assert.ok(cases.every(c=>c.valid));const a=await question(page,'powers-a');await slot(page,'powers-a').locator('input').fill(String(a.answer));await slot(page,'powers-a').locator('.pair-check').click();assert.ok((await slot(page,'powers-a').locator('.pair-feedback').textContent()).includes('Правильно'));await page.locator('[data-property-next="powers"]').click();assert.equal(await page.locator('[data-property-counter="powers"]').textContent(),'2 / 4');assert.deepEqual(errors,[]);noLegacy(requests);}finally{await browser.close()}});
test('real sandbox broker synchronized topics/prototypes, teacher solution, private screen and no answer writes',async()=>{const browser=await launch();try{const {page,teacher,student,errors,requests}=await fixture(browser,'shared');await teacher.locator('[data-property-next="powers"]').click();await saved(teacher);await student.getByText('2 / 4',{exact:true}).waitFor();await teacher.locator('[data-pair-topic="powers"] .pair-other-prototype').click();await saved(teacher);const q=await question(teacher,'powers-a');await same(student,'powers-a',q);assert.notDeepEqual(q,await question(teacher,'powers-b'));await teacher.locator('[data-pair-slot="powers-a"] .pair-new').click();await saved(teacher);const r=await question(teacher,'powers-a');assert.notDeepEqual(r,q);await same(student,'powers-a',r);assert.ok(await student.locator('[data-pair-slot="powers-a"] .pair-solve').isDisabled());await teacher.locator('[data-pair-slot="powers-a"] .pair-solve').click();await saved(teacher);await student.locator('[data-pair-slot="powers-a"] .pair-step').first().waitFor();await teacher.locator('[data-pair-slot="powers-a"] .pair-next-step').click();await saved(teacher);assert.equal(await student.locator('[data-pair-slot="powers-a"] .pair-step').count(),2);const before=await page.evaluate(()=>window.events.filter(e=>e.value?.type!=='cursor'&&!e.target.endsWith(':cursor')).length);await slot(student,'powers-a').locator('input').fill(String(r.answer));await slot(student,'powers-a').locator('.pair-check').click();assert.ok((await slot(student,'powers-a').locator('.pair-feedback').textContent()).includes('Правильно'));assert.equal(await slot(teacher,'powers-a').locator('input').inputValue(),'');const formula=student.locator('[data-ct-formula]').first();await formula.locator('input').fill(await formula.getAttribute('data-ct-formula'));await formula.locator('.ct-check').click();assert.ok((await formula.locator('.ct-ex-feedback').textContent()).includes('Верно'));assert.equal(await teacher.locator('[data-ct-formula]').first().locator('input').inputValue(),'');assert.equal(await page.evaluate(()=>window.events.filter(e=>!e.target.endsWith(':cursor')).length),before);await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);await student.locator('[data-pair-topic="logs"] .pair-other-prototype').click();await saved(student);const priv=await question(student,'logs-a');assert.notDeepEqual(priv,await question(teacher,'logs-a'));await student.getByRole('button',{name:'Общий экран'}).click();await saved(student);await teacher.locator('#practice-mixed').evaluate(el=>window.scrollTo({top:el.getBoundingClientRect().top+scrollY+30,behavior:'instant'}));await teacher.locator('#boardPull').click();await saved(teacher);await student.locator('#practice-mixed').evaluate(el=>new Promise((res,rej)=>{const end=Date.now()+6000;function check(){const a=el.getBoundingClientRect();if(a.top<innerHeight&&a.bottom>0)return res();if(Date.now()>end)return rej(Error('Pull'));requestAnimationFrame(check)}check()}));assert.ok(await page.evaluate(()=>window.events.some(e=>e.value?.type==='pull'&&e.value.anchor==='practice-mixed')));await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);await student.locator('[data-board-tool="pen"]').click();const section=student.locator('#practice-logs');await section.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));const coords=await section.evaluate(el=>new Promise((resolve,reject)=>requestAnimationFrame(()=>requestAnimationFrame(()=>{const box=el.getBoundingClientRect(),ink=document.querySelector('#globalBoard');for(const fy of [.4,.5,.6])for(const fx of [.4,.5,.6]){const x=innerWidth*fx,y=innerHeight*fy;if(x>=box.left&&x+55<=box.right&&y>=box.top&&y+20<=box.bottom&&document.elementFromPoint(x,y)===ink&&document.elementFromPoint(x+55,y+20)===ink)return resolve({dx:x-box.left,dy:y-box.top});}reject(Error('Pen surface unavailable'));}))));const box=await section.boundingBox(),x=box.x+coords.dx,y=box.y+coords.dy;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+55,y+20,{steps:6});await page.mouse.up();await student.locator('#globalBoard .board-stroke').first().waitFor({state:'attached'});await saved(student);assert.equal(await teacher.locator('#globalBoard .board-stroke').count(),0);await page.evaluate(()=>window.reopenStudent());await saved(student);await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);await same(student,'logs-a',priv);await student.locator('#globalBoard .board-stroke').first().waitFor({state:'attached'});await student.locator('#boardUndo').click();await saved(student);await student.locator('#globalBoard .board-stroke').first().waitFor({state:'detached'});assert.equal(await student.locator('[data-pair-slot="powers-a"] .pair-step').count(),0);assert.deepEqual(errors,[]);noLegacy(requests);const wire=await page.evaluate(()=>window.events);assert.ok(wire.every(e=>!Object.hasOwn(e.value,'answer')&&!Object.hasOwn(e.value,'tex')&&!Object.hasOwn(e.value,'score')));}finally{await browser.close()}});
test('teacher-led permits private practice but not learner shared mutations, revoke closes frame',async()=>{const browser=await launch();try{const {page,teacher,student,errors,requests}=await fixture(browser,'teacher-led');assert.ok(await student.locator('[data-property-next="powers"]').isDisabled());assert.ok(await student.locator('[data-pair-slot="powers-a"] .pair-new').isDisabled());assert.ok(await student.locator('[data-pair-slot="powers-a"] input').isEnabled());await teacher.locator('[data-pair-topic="powers"] .pair-other-prototype').click();await saved(teacher);await same(student,'powers-a',await question(teacher,'powers-a'));await page.evaluate(()=>window.block());await page.locator('iframe[data-role="student"]').waitFor({state:'detached'});assert.deepEqual(errors,[]);noLegacy(requests);}finally{await browser.close()}});
const fakeFirebase=String.raw`
const ROOT='sharedGuides/ege07-swamp-guide-shrek-scroll-v3/currentSession';
let tree={sharedGuides:{'ege07-swamp-guide-shrek-scroll-v3':{currentSession:{meta:{schemaVersion:4,appId:'ege07-swamp-guide-shrek-scroll-v3',active:true},state:{version:1,schemaVersion:4,boardEpoch:0,strokes:{},studentLimit:999999,students:{},ui:{practice:{},revealedAnswers:{},exampleSteps:{},propertySlides:{}}},strokes:{},pads:{},interactions:{},members:{host:{role:'teacher',name:'Synthetic teacher',online:true}},messages:{}}}}};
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
test('direct URL keeps historical schema and sole synthetic Firebase writer',async()=>{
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
  await page.locator('#joinFab').click();await page.getByRole('button',{name:'✏️ Войти как ученик'}).click();await page.locator('#studentCode').fill('SYNTHETIC-CODE');await page.getByRole('button',{name:'Проверить и войти',exact:true}).click();
  await page.locator('#sessionWho').filter({hasText:'Synthetic learner'}).waitFor({state:'attached'});await page.locator('[data-pair-slot="powers-a"] .pair-new').click();
  await page.waitForFunction(()=>window.__legacyWrites?.some(x=>x.path.endsWith('/questions')));
  const writes=await page.evaluate(()=>window.__legacyWrites);assert.ok(writes.every(x=>x.path.startsWith('sharedGuides/ege07-swamp-guide-shrek-scroll-v3/currentSession/')));
  assert.ok(writes.some(x=>x.path.endsWith('/state')&&x.value.schemaVersion===4));
  assert.ok(writes.some(x=>x.path.endsWith('/questions')&&typeof x.value.items['powers-a'].item.tex==='string'));
  assert.deepEqual(auth,['SYNTHETIC-CODE']);assert.ok(!requests.some(u=>u.includes('tas-lesson-channel.mjs')||u.includes('submitTest')));assert.deepEqual(errors,[]);
 }finally{await browser.close()}
});
