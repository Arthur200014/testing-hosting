import vm from 'node:vm';
import {algebraSeededRandom,algebraGuideChoiceSignature} from '../shared/interactive/v1/algebra-guide-tas-adapter.mjs';
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,join} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const pagePath='EGA/9/алгебра.html',material='ege9-algebra-bikini-bottom-guide-v2';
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
  if(url.origin===github&&url.pathname.startsWith('/testing-hosting/shared/interactive/v1/')&&['algebra-guide-tas-adapter.mjs','anchored-guide-tas-adapter.mjs','bounded-guide-tas-adapter.mjs','tas-lesson-channel.mjs','tas-ink-adapter.mjs'].includes(url.pathname.split('/').at(-1)))return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(root,'shared/interactive/v1',url.pathname.split('/').at(-1)),'utf8')});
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
const station=(frame,name)=>frame.locator('#stationGrid .station').filter({hasText:name});
const options=frame=>frame.locator('#optionGrid .option').allTextContents();
const currHTML=await readFile(join(root,pagePath),'utf8');const helpers=currHTML.slice(currHTML.indexOf('let curriculumRandom=Math.random;'),currHTML.indexOf('const toast='));const core=currHTML.slice(currHTML.indexOf('const STATIONS='),currHTML.indexOf('let currentStation=null'));const funcs=currHTML.slice(currHTML.indexOf('function practiceShape('),currHTML.indexOf('function dotsHTML('));
const generator=vm.runInNewContext(helpers+core+';let tasMode=true,tasApi={algebraSeededRandom,algebraGuideChoiceSignature},currentStation=null,practiceItems=[],practiceIndex=0,practiceSeed=0,practiceCount=0;'+funcs+';({generate(id,seed,count){currentStation=STATIONS.find(s=>s.id===id);preparePractice(count,seed);return practiceItems},firstXray:XRAYS[0].steps[0][0]})',{algebraSeededRandom,algebraGuideChoiceSignature});
const lastUi=async page=>page.evaluate(()=>window.events.filter(e=>e.value?.type==='ui').at(-1)?.value.ui);
async function sameFormula(a,b){assert.equal(await a.locator('.formulaStage').first().textContent(),await b.locator('.formulaStage').first().textContent());}
function noLegacy(requests){assert.ok(!requests.some(url=>/firebase|script\.google|interactive-lesson-runtime/i.test(url)));}
test('offline downloaded algebra guide retains real local random practice modes',async()=>{
 const browser=await launch();try{
  const page=await browser.newPage({viewport:{width:1200,height:1000}}),requests=[],errors=[];page.on('pageerror',e=>errors.push(String(e)));
  await page.route('http**/*',r=>{requests.push(r.request().url());return r.abort()});await page.goto(pathToFileURL(join(root,pagePath)).href);
  await station(page,'Гараж скобок').click();await page.locator('#nextDemo').click();await page.locator('[data-mode="self"]').click();await page.locator('#optionGrid .option').first().waitFor();
  assert.equal(await page.locator('#optionGrid .option').count(),4);assert.match(await page.locator('.practiceTop .counter').textContent(),/1 из 15/);assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});
test('TAS shared deterministic seeded algebra task, feedback ordinal, anchored ink and private restore',async()=>{
 const browser=await launch();try{
  const {page,teacher,student,errors,requests}=await fixture(browser,'shared');assert.equal(await teacher.locator('#collabLaunch').isVisible(),false);
  await station(teacher,'Гараж скобок').click();await student.locator('#stationTitle').filter({hasText:'Гараж скобок'}).waitFor();await saved(teacher);
  await teacher.locator('[data-mode="self"]').click();await student.locator('#optionGrid .option').first().waitFor();await saved(teacher);await sameFormula(teacher,student);assert.deepEqual(await options(teacher),await options(student));
  const ui=await lastUi(page);assert.equal(ui.count,15);const item=generator.generate(ui.stationId,ui.seed,15)[0];const ix=item.options.indexOf(item.correct);assert.ok(ix>=0);
  await student.locator('#optionGrid .option').nth((ix+1)%4).click();await teacher.locator('#feedback.bad').waitFor();await saved(student);
  await student.locator('#optionGrid .option').nth(ix).click();await teacher.locator('#feedback.good').waitFor();await saved(student);assert.deepEqual((await lastUi(page)).choice,{scope:'practice',option:ix});
  assert.ok(await page.evaluate(()=>window.events.every(e=>!e.value?.ui||!Object.hasOwn(e.value.ui,'practiceItems')&&(!e.value.ui.choice||Object.keys(e.value.ui.choice).length===2))));
  await teacher.locator('[data-board-tool="pencil"]').click();const area=teacher.locator('#mainLesson');await area.scrollIntoViewIfNeeded();const box=await area.boundingBox();const y=Math.max(300,box.y+180);await page.mouse.move(box.x+320,y);await page.mouse.down();await page.mouse.move(box.x+410,y+50,{steps:10});await student.locator('#sharedBoardSvg path[data-stroke-id]').first().waitFor({state:'attached'});await page.mouse.up();await saved(teacher);
  await student.getByRole('button',{name:'Свой экран'}).click();await student.locator('#mapView:not(.hidden)').waitFor();assert.equal(await student.locator('#sharedBoardSvg path').count(),0);
  await station(student,'Весы Мистера Крабса').click();await student.locator('[data-mode="self"]').click();await student.locator('#optionGrid .option').first().waitFor();await saved(student);const own=await options(student),ownFormula=await student.locator('.formulaStage').first().textContent();
  assert.match(await teacher.locator('#stationTitle').textContent(),/Гараж скобок/);
  await page.evaluate(()=>window.reopenStudent());await saved(student);await student.getByRole('button',{name:'Свой экран'}).click();await student.locator('#stationTitle').filter({hasText:'Весы Мистера Крабса'}).waitFor();assert.deepEqual(await options(student),own);assert.equal(await student.locator('.formulaStage').first().textContent(),ownFormula);
  await student.getByRole('button',{name:'Общий экран'}).click();await student.locator('#feedback.good').waitFor();assert.deepEqual(await options(student),await options(teacher));assert.equal(await student.locator('#sharedBoardSvg path').count(),1);
  assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});
test('guided transfer seeds, xray local feedback and no learner writes to shared scene',async()=>{
 const browser=await launch();try{
  const {page,teacher,student,errors,requests}=await fixture(browser,'teacher-led');
  await station(teacher,'Паром через знак').click();await teacher.locator('[data-mode="guided"]').click();await student.locator('#dragTerm').waitFor();await saved(teacher);
  assert.equal(await teacher.locator('#leftDrop').textContent(),await student.locator('#leftDrop').textContent());assert.equal(await teacher.locator('#rightDrop').textContent(),await student.locator('#rightDrop').textContent());
  assert.equal(await student.locator('#stationView').getAttribute('inert'),'');await teacher.locator('#dragTerm').click();await teacher.locator('#rightDrop').click();await student.locator('#rightDrop #dragTerm').waitFor();await saved(teacher);
  await teacher.locator('#homeBtn').click();await station(teacher,'Рентген сложной формулы').click();await teacher.locator('[data-mode="guided"]').click();await student.locator('#transformOptions .option').first().waitFor();await saved(teacher);
  await teacher.locator('#transformOptions').getByRole('button',{name:generator.firstXray,exact:true}).click();await student.locator('#transformFeedback.good').waitFor();await saved(teacher);
  await page.waitForFunction(()=>window.events.some(e=>e.value?.ui?.stationId==='xray'&&e.value.ui.demoStep===1&&e.value.ui.choice===null));
  await student.locator('.practiceTop .counter').filter({hasText:'шаг 2/2'}).waitFor();await teacher.locator('.practiceTop .counter').filter({hasText:'шаг 2/2'}).waitFor();
  assert.equal(await page.evaluate(()=>window.events.filter(e=>e.value?.ui?.stationId==='xray'&&e.value.ui.demoStep===1&&e.value.ui.choice===null).length),1);
  await student.getByRole('button',{name:'Свой экран'}).click();await station(student,'Гараж скобок').click();await saved(student);
  assert.ok(await page.evaluate(()=>window.events.filter(e=>e.role==='student').every(e=>e.stream==='student/1')));assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await browser.close()}
});
const fakeFirebase=String.raw`
const ROOT='sharedGuides/ege9-algebra-bikini-bottom-guide-v2/currentSession';
let tree={sharedGuides:{'ege9-algebra-bikini-bottom-guide-v2':{currentSession:{meta:{schemaVersion:2},state:{version:1,schemaVersion:2,boardEpoch:0,strokes:{},guide:{students:{}},ui:{version:1,screen:'map',stationId:'',mode:'show',demoStep:0,xrayIndex:0,bossIndex:0,bossStep:0,firstMoveIndex:0,firstMoveStep:0,practiceIndex:0,practiceItems:[],choice:null,transferSolved:false}},members:{host:{role:'teacher',name:'Synthetic teacher',online:true}},messages:{}}}}};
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
  await page.locator('#collabLaunch').click();await page.locator('#roleStudent').click();await page.locator('#studentCode').fill('SYNTHETIC-CODE');await page.locator('#studentForm button[type=submit]').click();
  await page.locator('#collabWho').filter({hasText:'Synthetic learner'}).waitFor();await station(page,'Гараж скобок').click();await page.locator('#nextDemo').click();
  await page.waitForFunction(()=>window.__legacyWrites?.some(p=>p.endsWith('/state/ui/demoStep')));
  const writes=await page.evaluate(()=>window.__legacyWrites);assert.ok(writes.every(p=>p.startsWith('sharedGuides/ege9-algebra-bikini-bottom-guide-v2/currentSession/')));
  assert.deepEqual(auth,['SYNTHETIC-CODE']);assert.ok(!requests.some(u=>u.includes('tas-lesson-channel.mjs')||u.includes('submitTest')));assert.deepEqual(errors,[]);
 }finally{await browser.close()}
});
