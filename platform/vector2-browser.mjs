import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,join} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const pagePath='EGA/2/prototip.html',material='ege-task02-vector-worksheets-v1';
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
  if(url.origin===github&&url.pathname.startsWith('/testing-hosting/shared/interactive/v1/')&&['vector2-tas-adapter.mjs','vector2-tas-page.mjs','anchored-guide-tas-adapter.mjs','bounded-guide-tas-adapter.mjs','tas-lesson-channel.mjs','tas-ink-adapter.mjs'].includes(url.pathname.split('/').at(-1)))return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(root,'shared/interactive/v1',url.pathname.split('/').at(-1)),'utf8')});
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
const sheet=(frame,p,s)=>frame.locator('.worksheet.active[data-prototype="'+p+'"][data-sheet="'+s+'"]');
async function select(frame,p,s){await frame.locator('[data-open-prototype="'+p+'"]').click();await frame.locator('[data-prototype-view="'+p+'"] [data-sheet-target="'+s+'"]').click();await sheet(frame,p,s).waitFor();}
async function draw(page,frame,anchor){await frame.locator('[data-board-tool="pen"]').click();const area=frame.locator('#'+anchor);await area.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));const coord=await area.evaluate(el=>new Promise((res,rej)=>requestAnimationFrame(()=>requestAnimationFrame(()=>{const box=el.getBoundingClientRect(),ink=document.querySelector('#globalBoard');for(const fy of [.35,.45,.55,.65])for(const fx of [.35,.45,.55,.65]){const x=box.left+box.width*fx,y=box.top+box.height*fy;if(x+45<box.right&&y+15<box.bottom&&document.elementFromPoint(x,y)===ink&&document.elementFromPoint(x+45,y+15)===ink)return res({dx:x-box.left,dy:y-box.top});}rej(Error('No visible task ink hit-target'));}))));const box=await area.boundingBox(),x=box.x+coord.dx,y=box.y+coord.dy;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+45,y+15,{steps:6});await page.mouse.up();await frame.locator('#globalBoard .board-stroke[d^="M"]').first().waitFor({state:'attached'});await saved(frame);}
test('exact standalone ten vector sheets sixty tasks, original local print handler and capture controls',async()=>{const browser=await launch();try{const page=await browser.newPage({viewport:{width:1200,height:1000},reducedMotion:'reduce'}),requests=[],errors=[];page.on('pageerror',e=>errors.push(String(e)));await page.route('http**/*',r=>{requests.push(r.request().url());return r.abort()});await page.goto(pathToFileURL(join(root,pagePath)).href);assert.equal(await page.locator('.worksheet').count(),10);assert.equal(await page.locator('.task').count(),60);for(let p=0;p<5;p++)for(let s=0;s<2;s++){await select(page,p,s);assert.equal(await sheet(page,p,s).locator('.task').count(),6);}await page.evaluate(()=>{window.__printed=0;window.print=()=>window.__printed++});await page.locator('.print-btn').click();assert.equal(await page.evaluate(()=>window.__printed),1);assert.ok(await page.locator('[data-prototype-view="4"] [data-fullscreen]').isEnabled());assert.deepEqual(errors,[]);noLegacy(requests);}finally{await browser.close()}});
test('TAS view sync and task-local ink across desktop/mobile reflow, private screen replay and ownership',async()=>{const browser=await launch();try{const {page,teacher,student,errors,requests}=await fixture(browser,'shared');await page.locator('iframe[data-role="student"]').evaluate(el=>el.style.width='390px');await select(teacher,4,1);await saved(teacher);await sheet(student,4,1).waitFor();assert.equal(await sheet(teacher,4,1).locator('.task').count(),6);const columns=frame=>sheet(frame,4,1).locator('.task-grid').evaluate(el=>getComputedStyle(el).gridTemplateColumns.split(' ').length);assert.equal(await columns(teacher),2);assert.equal(await columns(student),1);assert.ok(await student.locator('.print-btn').isDisabled());assert.ok(await student.locator('[data-prototype-view="4"] [data-fullscreen]').isDisabled());await draw(page,teacher,'p4-s1-t5');await student.locator('#globalBoard .board-stroke[d^="M"]').first().waitFor({state:'attached'});const contained=await student.locator('#p4-s1-t5').evaluate(el=>{const box=el.getBoundingClientRect(),path=document.querySelector('#globalBoard .board-stroke[d^="M"]');const [x,y]=path.getAttribute('d').slice(1).trim().split(/\s+/).slice(0,2).map(Number);return x>=box.left+scrollX-1&&x<=box.right+scrollX+1&&y>=box.top+scrollY-1&&y<=box.bottom+scrollY+1});assert.ok(contained,'same task after responsive reflow');await teacher.locator('#boardPull').click();await saved(teacher);const focus=await page.evaluate(()=>window.events.filter(e=>e.value?.type==='focus').at(-1)?.value);assert.ok(focus?.anchor.startsWith('p4-s1'));await student.locator('#'+focus.anchor).evaluate(el=>new Promise((res,rej)=>{const end=Date.now()+6500;function check(){const a=el.getBoundingClientRect();if(a.top<innerHeight&&a.bottom>0)return res();if(Date.now()>end)return rej(Error('Teacher focus'));requestAnimationFrame(check)}check()}));await select(teacher,0,0);await saved(teacher);await sheet(student,0,0).waitFor();await student.locator('#globalBoard .board-stroke[d^="M"]').first().waitFor({state:'detached'});await select(teacher,4,1);await saved(teacher);await sheet(student,4,1).waitFor();await student.locator('#globalBoard .board-stroke[d^="M"]').first().waitFor({state:'attached'});await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);await sheet(student,0,0).waitFor();await select(student,2,1);await saved(student);assert.ok(await sheet(teacher,4,1).isVisible());await draw(page,student,'p2-s1-t3');assert.equal(await teacher.locator('#globalBoard .board-stroke[d^="M"]').count(),1);await page.evaluate(()=>window.reopenStudent());await saved(student);await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);await sheet(student,2,1).waitFor();await student.locator('#globalBoard .board-stroke[d^="M"]').first().waitFor({state:'attached'});await student.locator('#boardUndo').click();await saved(student);await student.locator('#globalBoard .board-stroke[d^="M"]').first().waitFor({state:'detached'});const wire=await page.evaluate(()=>window.events);assert.ok(wire.some(e=>e.stream==='shared'&&e.kind==='ink'&&e.value.anchor==='p4-s1-t5'));assert.ok(wire.some(e=>e.stream==='student/1'&&e.kind==='ink'&&e.value.anchor==='p2-s1-t3'));assert.ok(wire.some(e=>e.value?.type==='view'&&e.value.prototypeIndex===4&&e.value.sheet===1));assert.ok(wire.every(e=>!Object.hasOwn(e.value,'prototype')&&!Object.hasOwn(e.value,'answer')&&!Object.hasOwn(e.value,'score')));assert.deepEqual(errors,[]);noLegacy(requests);}finally{await browser.close()}});
test('teacher-led pupil shared selection disabled, teacher navigation and revocation',async()=>{const browser=await launch();try{const {page,teacher,student,errors,requests}=await fixture(browser,'teacher-led');assert.ok(await student.locator('[data-open-prototype="1"]').isDisabled());assert.ok(await student.locator('[data-prototype-view="0"] [data-sheet-target="1"]').isDisabled());await select(teacher,3,1);await saved(teacher);await sheet(student,3,1).waitFor();await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);await select(student,1,1);await saved(student);assert.ok(await sheet(teacher,3,1).isVisible());await page.evaluate(()=>window.block());await page.locator('iframe[data-role="student"]').waitFor({state:'detached'});assert.deepEqual(errors,[]);noLegacy(requests);}finally{await browser.close()}});
