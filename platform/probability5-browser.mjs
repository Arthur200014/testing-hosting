import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,join} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const pagePath='EGA/5/gaid.html',material='ege05-probability-minion-guide-v3';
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
async function fixture(browser,mode,reducedMotion="reduce"){
 const page=await browser.newPage({viewport:{width:2200,height:1200},reducedMotion}),errors=[],requests=[];page.setDefaultTimeout(7000);
 page.on('pageerror',e=>errors.push(String(e)));
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());requests.push(url.href);
  if(url.origin===parent&&url.pathname==='/')return route.fulfill({contentType:'text/html;charset=utf-8',body:wireHtml});
  if(url.origin===parent&&url.pathname==='/interactive-lesson-broker.mjs')return route.fulfill({contentType:'text/javascript',body:await readFile(join(root,'platform/interactive-lesson-broker.mjs'),'utf8')});
  if(url.origin===github&&decodeURIComponent(url.pathname)==='/testing-hosting/'+pagePath)return route.fulfill({contentType:'text/html;charset=utf-8',body:await readFile(join(root,pagePath),'utf8')});
  if(url.origin===github&&url.pathname.startsWith('/testing-hosting/shared/interactive/v1/')&&['probability5-tas-adapter.mjs','probability5-tas-page.mjs','anchored-guide-tas-adapter.mjs','bounded-guide-tas-adapter.mjs','tas-lesson-channel.mjs','tas-ink-adapter.mjs'].includes(url.pathname.split('/').at(-1)))return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(root,'shared/interactive/v1',url.pathname.split('/').at(-1)),'utf8')});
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
function noLegacy(requests){assert.ok(!requests.some(url=>/firebase|script\.google|interactive-lesson-runtime/i.test(url)));}
// Mathematical witness independent from the original generators.
const expected=(kind,p)=>{const [a,b,c]=p;switch(kind){
 case 'p05-01':return(a+b)/100;case 'p05-02':return 1-a/100;case 'p05-03':case 'p05-04':case 'p05-05':return b/100;
 case 'p05-06':return(a+b-100)/100;case 'p05-07':return 1-(2*a-b)/100;
 case 'p05-08':{let hits=0;for(let i=1;i<=6;i++)for(let j=1;j<=6;j++)if(i!==a&&j!==a&&i+j===b)hits++;return hits/25}
 case 'p05-09':return a*b/10000;case 'p05-10':return(a/100)**2*(1-a/100)**2;case 'p05-11':return 1-(a/100)**b;
 case 'p05-12':return 2*a*b/((a+b+c)*(a+b+c-1));case 'p05-13':return(a/100)**2+2*(a/100)*(100-a-b)/100;
 case 'p05-14':return a*b/10000+(1-a/100)*c/100;case 'p05-15':return b/100;
 case 'p05-16':return 1-(1-a/100)**b;case 'p05-17':return Math.ceil(Math.log(1-b/100)/Math.log(1-a/100)-1e-10);
 default:throw Error(kind)
}};
test('historical downloaded guide remains offline and local, all 17 generated variants correct',async()=>{
 const browser=await launch();try{
  const page=await browser.newPage({viewport:{width:1200,height:1000}}),requests=[],errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.route('http**/*',r=>{requests.push(r.request().url());return r.abort()});await page.goto(pathToFileURL(join(root,pagePath)).href);
  await page.locator('#p1 .bank-next').click();await page.locator('#p1 .prob5-new').first().click();
  const values=await page.evaluate(()=>Object.keys(window.Probability5.V).flatMap(kind=>Array.from({length:6},()=>({kind,task:window.Probability5.generateVariant(kind)}))));
  for(const {kind,task} of values)assert.ok(Math.abs(task.exact-expected(kind,task.params))<1e-8,kind+' '+JSON.stringify(task.params)+' '+task.exact);
  await page.locator('#p1 .prob5-solve').first().click();assert.ok(await page.locator('#p1 .prob5-detail').first().isVisible());
  assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});
const sameState=async(frame,key)=>frame.locator('#'+key+' .bank-current').evaluate(node=>window.Probability5.tasView(Number(node.closest('.chapter').id.slice(1))));
const expectState=async(frame,key,wanted)=>frame.locator('#'+key+' .bank-current').evaluate((node,v)=>new Promise((resolve,reject)=>{const end=Date.now()+6500;function check(){if(JSON.stringify(window.Probability5.tasView(Number(node.closest('.chapter').id.slice(1))))===JSON.stringify(v))return resolve();if(Date.now()>end)return reject(Error('Recipe not synchronized'));requestAnimationFrame(check)}check()}),wanted);
test('TAS shared deterministic recipes, local answers, private screen, anchored ink and replay',async()=>{
 const browser=await launch();try{
  const {page,teacher,student,errors,requests}=await fixture(browser,'shared','no-preference');
  assert.deepEqual(await sameState(teacher,'p1'),await sameState(student,'p1'));
  await teacher.locator('#p1 .bank-next').click();await teacher.locator('#p1 .prob5-new').first().click();await saved(teacher);
  const a=await sameState(teacher,'p1');await expectState(student,'p1',a);
  const actual=await teacher.locator('#p1').evaluate(node=>window.Probability5.state[1].tasks.map(t=>[t.q,t.a]));
  assert.deepEqual(actual,await student.locator('#p1').evaluate(node=>window.Probability5.state[1].tasks.map(t=>[t.q,t.a])));
  await teacher.locator('#p1 .prob5-solve').first().click();await saved(teacher);await expectState(student,'p1',await sameState(teacher,'p1'));
  await teacher.locator('#p1 .p5-exp-next').first().click();await saved(teacher);await expectState(student,'p1',await sameState(teacher,'p1'));
  // Use document coordinates and explicit instant positioning: the guide's
  // smooth-scroll CSS also applies to numeric scrollTo and can leave the
  // teacher on another chapter when the button is clicked.
  await teacher.locator('#p4').evaluate(node=>window.scrollTo({top:node.getBoundingClientRect().top+scrollY+50,behavior:'instant'}));
  await student.locator('#p1').evaluate(node=>window.scrollTo({top:node.getBoundingClientRect().top+scrollY,behavior:'instant'}));
  assert.ok(await teacher.locator('#p4').evaluate(node=>{const r=node.getBoundingClientRect(),focus=Math.min(innerHeight*.38,320);return r.top<=focus&&r.bottom>focus;}));
  await teacher.locator('#boardPull').click();await saved(teacher);
  const pull=await page.evaluate(()=>window.events.find(e=>e.value?.type==='pull')?.value);
  assert.equal(pull?.chapter,'p4');assert.ok(Number.isInteger(pull.ratio)&&pull.ratio>=0&&pull.ratio<=1000);
  await student.locator('#p4').evaluate((node,ratio)=>new Promise((resolve,reject)=>{const end=Date.now()+6500;function check(){const r=node.getBoundingClientRect(),focus=Math.min(innerHeight*.38,320);if(r.top<innerHeight&&r.bottom>0&&Math.abs(r.top+r.height*ratio/1000-focus)<=3)return resolve();if(Date.now()>end)return reject(Error('Pull did not reach pupil at the teacher anchor'));requestAnimationFrame(check)}check()}),pull.ratio);
  const count=await page.evaluate(()=>window.events.length);
  const answer=await student.locator('#p1 .prob5-input').first().evaluate(node=>window.Probability5.state[1].tasks[0].a);
  await student.locator('#p1 .prob5-input').first().fill(answer);await student.locator('#p1 .prob5-check').first().click();
  assert.ok((await student.locator('#p1 .prob5-feedback').first().textContent()).includes('Верно'));
  assert.equal(await teacher.locator('#p1 .prob5-input').first().inputValue(),'');
  assert.equal(await page.evaluate(()=>window.events.length),count);
  await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);
  await student.locator('#p2 .bank-next').click();await saved(student);
  const privateRecipe=await sameState(student,'p2');assert.notDeepEqual(privateRecipe,await sameState(teacher,'p2'));
  // Draw on an approved anchored section, see it only on private screen.
  await student.locator('[data-board-tool="pen"]').click();
  const section=student.locator('#prob5-grid-p2');await section.scrollIntoViewIfNeeded();
  const r=await section.boundingBox();const x=r.x+r.width*.5,y=r.y+Math.min(85,r.height*.15);
  await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+55,y+20,{steps:6});await page.mouse.up();
  await student.locator('#globalBoard .board-stroke').first().waitFor({state:'attached'});await saved(student);
  assert.equal(await teacher.locator('#globalBoard .board-stroke').count(),0);
  await page.evaluate(()=>window.reopenStudent());
  await saved(student);await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);await expectState(student,'p2',privateRecipe);
  await student.locator('#globalBoard .board-stroke').first().waitFor({state:'attached'});
  await student.locator('#boardUndo').click();await saved(student);await student.locator('#globalBoard .board-stroke').first().waitFor({state:'detached'});
  const wire=await page.evaluate(()=>window.events);assert.ok(wire.some(e=>e.stream==='student/1'&&e.kind==='ink'));
  assert.ok(wire.every(e=>['object','ink'].includes(e.kind)&&!Object.hasOwn(e.value,'answer')&&!Object.hasOwn(e.value,'score')));
  assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});
test('teacher-led pupil local practice remains available but shared prototype mutation is disabled',async()=>{
 const browser=await launch();try{
  const {page,teacher,student,errors,requests}=await fixture(browser,'teacher-led');
  assert.ok(await student.locator('#p1 .bank-next').isDisabled());assert.ok(await student.locator('#p1 .prob5-input').first().isEnabled());
  await teacher.locator('#p1 .bank-next').click();await saved(teacher);await expectState(student,'p1',await sameState(teacher,'p1'));
  await student.locator('#p1 .prob5-input').first().fill('0.1234');assert.equal(await teacher.locator('#p1 .prob5-input').first().inputValue(),'');
  await page.evaluate(()=>window.block());await page.locator('iframe[data-role="student"]').waitFor({state:'detached'});
  assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});

const fakeFirebase=String.raw`
const ROOT='sharedGuides/ege05-probability-minion-guide-v3/currentSession';
let tree={sharedGuides:{'ege05-probability-minion-guide-v3':{currentSession:{meta:{schemaVersion:4,appId:'ege05-probability-minion-guide-v3',active:true},state:{version:1,schemaVersion:4,boardEpoch:0,strokes:{},studentLimit:999999,students:{},ui:{practice:{},revealedAnswers:{},exampleSteps:{},propertySlides:{}}},strokes:{},pads:{},interactions:{},members:{host:{role:'teacher',name:'Synthetic teacher',online:true}},messages:{}}}}};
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
  await page.locator('#sessionWho').filter({hasText:'Synthetic learner'}).waitFor({state:'attached'});await page.locator('#p1 .bank-next').click();
  await page.waitForFunction(()=>window.__legacyWrites?.some(x=>x.path.endsWith('/interactions/prob5-p1')));
  const writes=await page.evaluate(()=>window.__legacyWrites);assert.ok(writes.every(x=>x.path.startsWith('sharedGuides/ege05-probability-minion-guide-v3/currentSession/')));
  assert.ok(writes.some(x=>x.path.endsWith('/state')&&x.value.schemaVersion===4));
  assert.ok(writes.some(x=>x.path.endsWith('/interactions/prob5-p1')&&Array.isArray(x.value.value.tasks)));
  assert.deepEqual(auth,['SYNTHETIC-CODE']);assert.ok(!requests.some(u=>u.includes('tas-lesson-channel.mjs')||u.includes('submitTest')));assert.deepEqual(errors,[]);
 }finally{await browser.close()}
});
