import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {dirname,join} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const parent='https://arthur200014-testing-hosting-8c4e.twc1.net',github='https://arthur200014.github.io';
const wireHtml=`<!doctype html><meta charset="utf-8"><style>body{display:flex;gap:12px;margin:6px}iframe{width:calc(50vw - 20px);height:1050px;border:0}</style><script type=module>
import {createSandboxedInteractiveFrame} from '/interactive-lesson-broker.mjs';
const m='ege9-spongebob-guide-current-v1',mode=new URLSearchParams(location.search).get('mode')||'shared';
const session={id:'aabbccdd-1111-2222-3333-444455556666',materialId:m,materialVersion:1,mode,participantCount:8};
const roster=Array.from({length:8},(_,i)=>({membershipId:'aabbccdd-1111-2222-3333-'+String(i+1).padStart(12,'0'),slot:i+1}));
const streams=new Map(),clients=[],frames=[];
const subscriber=(stream,role,slot)=>stream==='personal'?'student/'+slot:stream;
window.events=[];window.subscriptions=[];
function client(role,slot){
 const subs=new Map(),c={subscribe(stream,fn){const resolved=subscriber(stream,role,slot);window.subscriptions.push({role,slot,stream});subs.set(resolved,fn);for(const e of streams.get(resolved)||[])fn(e);return()=>subs.delete(resolved)},
 async send(stream,kind,target,value){const resolved=subscriber(stream,role,slot),list=streams.get(resolved)||[],event={revision:list.length+1,kind,target,value};list.push(event);streams.set(resolved,list);window.events.push({role,slot,stream:resolved,kind,target,value});for(const other of clients)other.subs.get(resolved)?.(event);return{revision:event.revision}},leave(){subs.clear()}};
 clients.push({subs,c});return c;
}
function add(role,slot){const h=createSandboxedInteractiveFrame({session:{...session,participantSlot:slot},client:client(role,slot),role,teacherRoster:role==='teacher'?roster:null});h.frame.dataset.role=role;document.body.append(h.frame);h.frame.addEventListener('load',()=>setTimeout(()=>h.status({state:'ready',pending:0}),75),{once:true});return h}
frames.push(add('teacher',0),add('student',8));window.reopen=()=>{frames[1].close();frames[1]=add('student',8)};window.block=()=>frames[1].status({state:'blocked'});
</script>`;
async function fixture(browser,mode){
 const page=await browser.newPage({viewport:{width:1900,height:1150},reducedMotion:'reduce'}),errors=[],requests=[];page.setDefaultTimeout(7500);page.on('pageerror',e=>errors.push(String(e)));
 // Never decode/play embedded existing media in the synthetic browser.
 // A second response policy blocks media even if a future regression removes the product guard.
 await page.addInitScript(()=>{HTMLMediaElement.prototype.play=function(){throw Error('Media playback forbidden by test')};});
 await page.route('**/*',async r=>{
  const u=new URL(r.request().url());requests.push(u.href);
  if(u.origin===parent&&u.pathname==='/')return r.fulfill({contentType:'text/html;charset=utf-8',body:wireHtml});
  if(u.origin===parent&&u.pathname==='/interactive-lesson-broker.mjs')return r.fulfill({contentType:'text/javascript',body:await readFile(join(root,'platform/interactive-lesson-broker.mjs'),'utf8')});
  if(u.origin===github&&u.pathname==='/testing-hosting/EGA/9/gaid.html')return r.fulfill({contentType:'text/html;charset=utf-8',headers:{'Content-Security-Policy':"media-src 'none'"},body:await readFile(join(root,'EGA/9/gaid.html'),'utf8')});
  if(u.origin===github&&u.pathname.startsWith('/testing-hosting/shared/interactive/v1/')&&['sponge-guide-tas-adapter.mjs','sponge-guide-tas-page.mjs','anchored-guide-tas-adapter.mjs','bounded-guide-tas-adapter.mjs','tas-lesson-channel.mjs','tas-ink-adapter.mjs'].includes(u.pathname.split('/').at(-1)))return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(root,'shared/interactive/v1',u.pathname.split('/').at(-1)),'utf8')});
  if(u.hostname==='fonts.googleapis.com'||u.hostname==='fonts.gstatic.com')return r.fulfill({contentType:'text/css',body:''});
  return r.abort();
 });
 await page.goto(parent+'/?mode='+mode);
 const teacher=page.frameLocator('iframe[data-role="teacher"]'),student=page.frameLocator('iframe[data-role="student"]');
 await saved(teacher);await saved(student);return {page,teacher,student,errors,requests};
}
const launch=()=>chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--no-sandbox','--mute-audio']});
const saved=f=>f.getByText('TAS · Сохранено',{exact:true}).waitFor();
const marks=(f,anchor)=>f.locator('#globalBoard .board-stroke[data-anchor-id="'+anchor+'"][d^="M"]');
async function draw(page,f,anchor){
 await f.locator('[data-board-tool="pencil"]').click();const area=f.locator('#'+anchor);
 await area.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 const point=await area.evaluate(el=>new Promise((resolve,reject)=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
  const box=el.getBoundingClientRect(),ink=document.querySelector('#globalBoard');
  for(const fy of [.35,.45,.55,.65])for(const fx of [.35,.45,.55,.65]){const x=box.left+box.width*fx,y=box.top+box.height*fy;
   if(x+35<box.right&&y+15<box.bottom&&document.elementFromPoint(x,y)===ink&&document.elementFromPoint(x+35,y+15)===ink)return resolve({dx:x-box.left,dy:y-box.top});
  }reject(Error('No visible ink hit-target'));
 }))));
 const box=await area.boundingBox(),x=box.x+point.dx,y=box.y+point.dy;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+35,y+15,{steps:8});await page.mouse.up();
 await marks(f,anchor).last().waitFor({state:'attached'});await saved(f);
}
function noLegacy(requests){assert.ok(!requests.some(url=>/firebase|script\.google|interactive-lesson-runtime|\.mp3(?:$|\?)/i.test(url)));}
test('board-only TAS actual 8-seat teacher and learner8, local navigation, shared/private anchor ink, replay/undo/clear',async()=>{
 const b=await launch();try{
  const {page,teacher,student,errors,requests}=await fixture(b,'shared');
  assert.equal(await teacher.locator('audio').count(),0);assert.equal(await student.locator('audio').count(),0);
  assert.ok(await teacher.locator('#musicBtn').isHidden());assert.ok(await student.locator('#collabLauncher').isHidden());
  assert.equal(await teacher.locator('[data-board-anchor]').count(),28);
  assert.equal(await teacher.locator('.practice-shared-pad').count(),8);
  assert.equal(await teacher.locator('.practice-condition').count(),32);
  assert.equal(await student.locator('#sessionName').textContent(),'TAS · Ученик 8');
  assert.deepEqual(await page.evaluate(()=>window.subscriptions.filter(x=>x.role==='teacher').map(x=>x.stream)),['shared']);
  await page.locator('iframe[data-role="student"]').evaluate(el=>el.style.width='390px');
  await teacher.locator('nav a[href="#korni"]').click();await teacher.locator('#practice-korni').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  await draw(page,teacher,'pad-korni');await marks(student,'pad-korni').waitFor({state:'attached'});
  assert.ok(await student.locator('#pad-korni').evaluate(el=>{const box=el.getBoundingClientRect(),path=document.querySelector('[data-anchor-id="pad-korni"]');const [x,y]=path.getAttribute('d').slice(1).trim().split(/\s+/).slice(0,2).map(Number);return x>=box.left+scrollX-1&&x<=box.right+scrollX+1&&y>=box.top+scrollY-1&&y<=box.bottom+scrollY+1}));
  assert.equal(await student.locator('body').evaluate(()=>scrollY),0);
  await draw(page,student,'pad-stepen');await marks(teacher,'pad-stepen').waitFor({state:'attached'});
  const wire=await page.evaluate(()=>window.events.filter(e=>e.kind==='ink'));assert.ok(wire.some(e=>e.slot===8&&e.target.startsWith('sponge-guide:stroke:8:')));
  await student.locator('#boardUndo').click();await marks(teacher,'pad-stepen').waitFor({state:'detached'});
  await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);assert.equal(await marks(student,'pad-korni').count(),0);
  await draw(page,student,'pad-log');assert.equal(await marks(teacher,'pad-log').count(),0);
  await page.evaluate(()=>window.reopen());await saved(student);await student.getByRole('button',{name:'Свой экран'}).click();await marks(student,'pad-log').waitFor({state:'attached'});
  await student.locator('#boardClear').click();await student.locator('#boardClear').click();await marks(student,'pad-log').waitFor({state:'detached'});
  assert.equal(await marks(teacher,'pad-korni').count(),1);
  await teacher.locator('#boardClear').click();await teacher.locator('#boardClear').click();await marks(teacher,'pad-korni').waitFor({state:'detached'});
  assert.ok((await page.evaluate(()=>window.events)).every(e=>e.kind==='ink'||e.target==='sponge-guide:action'||e.target==='sponge-guide:cursor'));
  assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await b.close()}
});
test('teacher-led pupil eight reads shared, may privately draw, revoke closes frame',async()=>{
 const b=await launch();try{const {page,teacher,student,errors,requests}=await fixture(b,'teacher-led');
  assert.ok(await student.locator('#boardToolbar').isHidden());await draw(page,teacher,'algo');await marks(student,'algo').waitFor({state:'attached'});
  await student.getByRole('button',{name:'Свой экран'}).click();await draw(page,student,'pad-drobi');await marks(student,'pad-drobi').waitFor({state:'attached'});assert.equal(await marks(teacher,'pad-drobi').count(),0);
  await page.evaluate(()=>window.block());await page.locator('iframe[data-role="student"]').waitFor({state:'detached'});assert.deepEqual(errors,[]);noLegacy(requests);
 }finally{await b.close()}
});
