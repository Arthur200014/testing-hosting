import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname,join} from 'node:path';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const root=dirname(dirname(fileURLToPath(import.meta.url)));
const pagePath='EGA/12/gaid.html',material='ege-task12-derivatives-guide-v1';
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
  if(url.origin===github&&url.pathname.startsWith('/testing-hosting/shared/interactive/v1/')&&['derivative12-tas-adapter.mjs','derivative12-tas-page.mjs','anchored-guide-tas-adapter.mjs','bounded-guide-tas-adapter.mjs','tas-lesson-channel.mjs','tas-ink-adapter.mjs'].includes(url.pathname.split('/').at(-1)))return route.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(join(root,'shared/interactive/v1',url.pathname.split('/').at(-1)),'utf8')});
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
const step=(frame,n)=>frame.locator('#proto'+n);const card=(frame,n)=>frame.locator('#deck .flip').nth(n);
const settled=(frame,n,v)=>step(frame,n).evaluate((el,w)=>new Promise((res,rej)=>{const end=Date.now()+6500;function check(){if(+el.dataset.step===w)return res();if(Date.now()>end)return rej(Error('Step'));requestAnimationFrame(check)}check()}),v);
async function drawPublic(page,frame,anchor){await frame.locator('[data-board-tool="pen"]').click();const area=frame.locator('#'+anchor);await area.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));const coord=await area.evaluate(el=>new Promise((res,rej)=>requestAnimationFrame(()=>requestAnimationFrame(()=>{const box=el.getBoundingClientRect(),ink=document.querySelector('#globalBoard');for(const fy of [.4,.5,.6])for(const fx of [.4,.5,.6]){const x=innerWidth*fx,y=innerHeight*fy;if(x>=box.left&&x+55<=box.right&&y>=box.top&&y+20<=box.bottom&&document.elementFromPoint(x,y)===ink&&document.elementFromPoint(x+55,y+20)===ink)return res({dx:x-box.left,dy:y-box.top});}rej(Error('No public ink hit-target'));}))));const box=await area.boundingBox(),x=box.x+coord.dx,y=box.y+coord.dy;await page.mouse.move(x,y);await page.mouse.down();await page.mouse.move(x+55,y+20,{steps:6});await page.mouse.up();await frame.locator('#globalBoard .board-stroke').first().waitFor({state:'attached'});await saved(frame);}
test('original downloaded offline guide seven prototypes, sixteen cards and private local notebook',async()=>{const browser=await launch();try{const page=await browser.newPage({viewport:{width:1200,height:1000},reducedMotion:'reduce'}),requests=[],errors=[];page.on('pageerror',e=>errors.push(String(e)));await page.route('http**/*',r=>{requests.push(r.request().url());return r.abort()});await page.goto(pathToFileURL(join(root,pagePath)).href);assert.equal(await page.locator('.proto-card').count(),7);assert.equal(await page.locator('#deck .flip').count(),16);for(let n=1;n<=7;n++){for(let j=1;j<=4;j++){await step(page,n).locator('.animate-proto').click();assert.equal(await step(page,n).getAttribute('data-step'),String(j%4));}}await card(page,15).click();assert.ok((await card(page,15).getAttribute('class')).includes('open'));await page.locator('#notesBtn').click();await page.locator('#notepad').fill('offline private');assert.equal(await page.locator('#notepad').inputValue(),'offline private');assert.ok(!requests.some(r=>r.includes('tas-lesson-channel.mjs')));assert.deepEqual(errors,[]);}finally{await browser.close()}});
test('TAS finite public mechanics, teacher focus, private notebook text+canvas never sent, separate public ink and personal restore',async()=>{const browser=await launch();try{const {page,teacher,student,errors,requests}=await fixture(browser,'shared');await step(teacher,7).locator('.animate-proto').click();await saved(teacher);await settled(student,7,1);await card(teacher,15).click();await saved(teacher);await card(student,15).evaluate(el=>new Promise((res,rej)=>{const end=Date.now()+6500;function check(){if(el.classList.contains('open'))return res();if(Date.now()>end)return rej(Error('Flip'));requestAnimationFrame(check)}check()}));await teacher.locator('[data-go="p3"]').click();await saved(teacher);await student.locator('#p3').evaluate(el=>new Promise((res,rej)=>{const end=Date.now()+6500;function check(){const b=el.getBoundingClientRect();if(b.top<innerHeight&&b.bottom>0)return res();if(Date.now()>end)return rej(Error('Focus'));requestAnimationFrame(check)}check()}));const before=await page.evaluate(()=>window.events.filter(e=>!e.target.endsWith(':cursor')).length);await student.locator('#notesBtn').click();await student.locator('#notepad').fill('PRIVATE_NOTE_SYNTHETIC_12');await student.locator('#notes [data-tab="draw"]').filter({hasText:'Рис'}).click();const pad=student.locator('#pad');await pad.waitFor({state:'visible'});const box=await pad.boundingBox();await page.mouse.move(box.x+25,box.y+25);await page.mouse.down();await page.mouse.move(box.x+80,box.y+45,{steps:8});await page.mouse.up();assert.ok(await pad.evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some((v,i)=>i%4===3&&v>0)));assert.equal(await teacher.locator('#notepad').inputValue(),'');assert.equal(await page.evaluate(()=>window.events.filter(e=>!e.target.endsWith(':cursor')).length),before);await student.locator('#nClose').click();await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);assert.equal(await step(student,7).getAttribute('data-step'),'0');await step(student,3).locator('.animate-proto').click();await saved(student);await drawPublic(page,student,'proto3');assert.equal(await teacher.locator('#globalBoard .board-stroke').count(),0);const withPen=await page.evaluate(()=>window.events.filter(e=>!e.target.endsWith(':cursor')).length);await student.locator('#notesBtn').click();const localPad=student.locator('#pad');await localPad.waitFor({state:'visible'});await localPad.evaluate(c=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));const oldPixels=await localPad.evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.reduce((n,v,i)=>n+(i%4===3&&v>0),0));const pb=await localPad.boundingBox();await page.mouse.move(pb.x+25,pb.y+80);await page.mouse.down();await page.mouse.move(pb.x+95,pb.y+100,{steps:8});await page.mouse.up();assert.ok(await localPad.evaluate((c,n)=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.reduce((a,v,i)=>a+(i%4===3&&v>0),0)>n,oldPixels));assert.equal(await page.evaluate(()=>window.events.filter(e=>!e.target.endsWith(':cursor')).length),withPen);await student.locator('#nClose').click();assert.equal(await student.locator('#notepad').inputValue(),'PRIVATE_NOTE_SYNTHETIC_12');await page.evaluate(()=>window.reopenStudent());await saved(student);await student.getByRole('button',{name:'Свой экран'}).click();await saved(student);await settled(student,3,1);await student.locator('#globalBoard .board-stroke').first().waitFor({state:'attached'});await student.locator('#boardUndo').click();await saved(student);await student.locator('#globalBoard .board-stroke').first().waitFor({state:'detached'});const wire=await page.evaluate(()=>window.events);assert.ok(wire.some(e=>e.stream==='student/1'&&e.kind==='ink'));assert.ok(!JSON.stringify(wire).includes('PRIVATE_NOTE_SYNTHETIC_12'));assert.ok(wire.every(e=>!Object.hasOwn(e.value,'text')&&!Object.hasOwn(e.value,'canvas')));assert.deepEqual(errors,[]);noLegacy(requests);}finally{await browser.close()}});
test('teacher-led private notebook remains usable; shared mutation denied and revoke closes frame',async()=>{const browser=await launch();try{const {page,teacher,student,errors,requests}=await fixture(browser,'teacher-led');assert.ok(await step(student,1).locator('.animate-proto').isDisabled());assert.ok(await card(student,0).isDisabled());await teacher.locator('#proto1 .animate-proto').click();await saved(teacher);await settled(student,1,1);await student.locator('#notesBtn').click();assert.ok(await student.locator('#notepad').isEnabled());await student.locator('#notepad').fill('local only');assert.equal(await teacher.locator('#notepad').inputValue(),'');await page.evaluate(()=>window.block());await page.locator('iframe[data-role="student"]').waitFor({state:'detached'});assert.deepEqual(errors,[]);noLegacy(requests);}finally{await browser.close()}});
