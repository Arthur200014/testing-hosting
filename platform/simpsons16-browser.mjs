import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,join} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const pagePath='EGA/16/gaid.html',material='ege16-simpsons-guide-v5-realbank';
const parent='https://arthur200014-testing-hosting-8c4e.twc1.net',github='https://arthur200014.github.io';
// The authorized local source's inert audio payload is deliberately omitted from the synthetic response. No media is loaded, decoded or played.
const safeDocument=async()=>(await readFile(join(root,pagePath),'utf8')).replace(/(<template id="simpsons16OriginalAudio">)[\s\S]*?(<\/template>)/,'$1$2');
async function disableAudio(page,standalone=false){await page.addInitScript(isStandalone=>{window.__mediaPlay=0;window.__audioCtor=0;const ctor=isStandalone?undefined:function(){window.__audioCtor++;throw Error('audio constructor forbidden')};Object.defineProperty(window,'AudioContext',{value:ctor});Object.defineProperty(window,'webkitAudioContext',{value:ctor});HTMLMediaElement.prototype.play=function(){window.__mediaPlay++;throw Error('audio not permitted in synthetic test')};},standalone);}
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
 page.on('pageerror',e=>errors.push(String(e)));await disableAudio(page);
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url());requests.push(url.href);
  if(url.origin===parent&&url.pathname==='/')return route.fulfill({contentType:'text/html;charset=utf-8',body:wireHtml});
  if(url.origin===parent&&url.pathname==='/interactive-lesson-broker.mjs')return route.fulfill({contentType:'text/javascript',body:await readFile(join(root,'platform/interactive-lesson-broker.mjs'),'utf8')});
  if(url.origin===github&&decodeURIComponent(url.pathname)==='/testing-hosting/'+pagePath)return route.fulfill({contentType:'text/html;charset=utf-8',headers:{'Content-Security-Policy':"media-src 'none'"},body:await safeDocument()});
  if(url.origin===github&&url.pathname.startsWith('/testing-hosting/shared/interactive/v1/')&&['simpsons16-tas-adapter.mjs','simpsons16-tas-page.mjs','anchored-guide-tas-adapter.mjs','bounded-guide-tas-adapter.mjs','tas-lesson-channel.mjs','tas-ink-adapter.mjs'].includes(url.pathname.split('/').at(-1)))return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(root,'shared/interactive/v1',url.pathname.split('/').at(-1)),'utf8')});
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
async function draw(page,frame,anchor){await frame.locator('[data-tas-board-tool="pen"]').click();const area=frame.locator('#'+anchor);await area.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));const coord=await area.evaluate(el=>new Promise((res,rej)=>requestAnimationFrame(()=>requestAnimationFrame(()=>{const box=el.getBoundingClientRect(),ink=document.querySelector('#globalBoard');for(const fy of [.35,.45,.55,.65])for(const fx of [.45,.55,.65]){const x=box.left+box.width*fx,y=box.top+box.height*fy;if(x+45<box.right&&y+15<box.bottom&&document.elementFromPoint(x,y)===ink&&document.elementFromPoint(x+45,y+15)===ink)return res({dx:x-box.left,dy:y-box.top});}rej(Error('No visible task ink hit-target'));}))));const box=await area.boundingBox(),x=box.x+coord.dx,y=box.y+coord.dy;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+45,y+15,{steps:6});await page.mouse.up();await frame.locator('#globalBoard .board-stroke[d^="M"]').first().waitFor({state:'attached'});await saved(frame);}
const events=page=>page.evaluate(()=>window.events.filter(e=>!e.target.endsWith(':cursor')));
async function number(frame,id,value){await frame.locator('#'+id).fill(String(value));await saved(frame);}
async function expectValue(frame,id,value){await frame.locator('#'+id).evaluate((el,v)=>new Promise((res,rej)=>{const end=Date.now()+6500;function check(){if(el.value===String(v))return res();if(Date.now()>end)return rej(Error(el.id+' value: '+el.value+' expected '+v));requestAnimationFrame(check)}check()}),value);}
async function choice(frame){const w=frame.locator('#dep3-practice .choice-widget').first(),correct=await w.locator('input').getAttribute('data-answer');const trigger=w.locator('.choice-trigger');await trigger.evaluate(el=>new Promise(r=>{el.scrollIntoView({block:'center',behavior:'instant'});requestAnimationFrame(()=>requestAnimationFrame(r));}));await trigger.click();await frame.locator('#choicePortal').getByRole('option',{name:correct,exact:true}).click();await frame.locator('#dep3-practice .check-practice').click();assert.equal(await w.locator('input').inputValue(),correct);}
async function audioInert(frame){assert.deepEqual(await frame.locator('body').evaluate(()=>({media:document.querySelectorAll('audio,video').length,play:window.__mediaPlay,ctor:window.__audioCtor})),{media:0,play:0,ctor:0});}
test('standalone calculator and practice preserved; authorized media omitted from synthetic DOM',async()=>{const browser=await launch();try{const page=await browser.newPage({viewport:{width:1200,height:1000},reducedMotion:'reduce'}),errors=[],requests=[];await disableAudio(page,true);page.on('pageerror',e=>errors.push(String(e)));await page.route('**/*',async r=>{const url=new URL(r.request().url());requests.push(url.href);if(url.origin===github&&url.pathname.endsWith('/EGA/16/gaid.html'))return r.fulfill({contentType:'text/html;charset=utf-8',headers:{'Content-Security-Policy':"media-src 'none'"},body:await safeDocument()});return r.abort()});await page.goto(github+'/testing-hosting/'+pagePath);assert.equal(await page.locator('.choice-widget').count(),104);await page.locator('#pBase').fill('800');await page.locator('#pRate').fill('12.5');await page.locator('#pMode').selectOption('dec');assert.match(await page.locator('#pOut').textContent(),/= 700/);await choice(page);await audioInert(page);assert.deepEqual(errors,[]);noLegacy(requests);}finally{await browser.close()}});
test('TAS shares bounded calculations and anchored ink, never local choice answer, audio, old transport; restores private state',async()=>{const browser=await launch();try{const {page,teacher,student,errors,requests}=await fixture(browser,'shared');await page.locator('iframe[data-role="student"]').evaluate(el=>el.style.width='390px');await number(teacher,'pBase',800.125);await number(teacher,'pRate',12.5);await teacher.locator('#pMode').selectOption('dec');await saved(teacher);await expectValue(student,'pMode','dec');assert.match(await student.locator('#pOut').textContent(),/= 700,109375/);await number(teacher,'a1',100);await number(teacher,'d',-10);await number(teacher,'n',4);await expectValue(student,'n',4);assert.match(await student.locator('#progOut').textContent(),/340/);await number(teacher,'sysA',2);await number(teacher,'sysB',2);await expectValue(student,'sysB',2);assert.match(await student.locator('#sysOut').textContent(),/не определяет единственную пару/);const count=(await events(page)).length;await teacher.locator('#n').fill('101000');assert.equal(await teacher.locator('#n').getAttribute('aria-invalid'),'true');await teacher.locator('#n').blur();await expectValue(teacher,'n',4);assert.equal((await events(page)).length,count);await choice(student);assert.equal(await teacher.locator('#dep3-practice .choice-widget').first().locator('input').inputValue(),'');assert.equal((await events(page)).length,count);await teacher.locator('#toc a[href="#skills"]').first().click();await saved(teacher);await draw(page,teacher,'skill-percent');await student.locator('#globalBoard .board-stroke[d^="M"]').first().waitFor({state:'attached'});await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);await number(student,'pBase',777);await draw(page,student,'skill-system');await expectValue(teacher,'pBase',800.125);await page.evaluate(()=>window.reopenStudent());await saved(student);await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);await expectValue(student,'pBase',777);await student.locator('#globalBoard .board-stroke[d^="M"]').first().waitFor({state:'attached'});await student.locator('#tasBoardUndo').click();await saved(student);await student.locator('#globalBoard .board-stroke[d^="M"]').first().waitFor({state:'detached'});const wire=await events(page);assert.ok(wire.some(e=>e.stream==='shared'&&e.kind==='ink'&&e.value.anchor==='skill-percent'));assert.ok(wire.some(e=>e.stream==='student/1'&&e.value?.type==='number'&&e.value.units===777000));assert.ok(wire.every(e=>!['answer','progress'].includes(e.kind)&&!['answer','text','score','identity'].some(k=>Object.hasOwn(e.value,k))));await audioInert(teacher);await audioInert(student);assert.deepEqual(errors,[]);noLegacy(requests);}finally{await browser.close()}});
test('guided learner cannot mutate shared calculations, can work privately and cannot restore revoked frame',async()=>{const browser=await launch();try{const {page,teacher,student,errors,requests}=await fixture(browser,'teacher-led');assert.ok(await student.locator('#pRate').isDisabled());await choice(student);await number(teacher,'pRate',25);await expectValue(student,'pRate',25);await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);assert.ok(await student.locator('#pRate').isEnabled());await number(student,'pRate',33);await expectValue(teacher,'pRate',25);await audioInert(teacher);await audioInert(student);await page.evaluate(()=>window.block());await page.locator('iframe[data-role="student"]').waitFor({state:'detached'});assert.deepEqual(errors,[]);noLegacy(requests);}finally{await browser.close()}});
