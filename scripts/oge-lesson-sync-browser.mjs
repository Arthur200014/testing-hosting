// Run from the repository root with the pinned emulator/SDK directory as argv[2].
// Browser requests are intercepted; no classroom, external profile or result is used.
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { unpackGuideFixture } from './oge-guide-source-fixture.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const deps = process.argv[2], port = Number(process.env.EMULATOR_PORT)||19386;
const origin = 'http://127.0.0.1:8786', base = 'http://127.0.0.1:' + port;
const ns = 'demo-oge-' + randomUUID().slice(0,8);
const teacherCode = 'SYNTHETIC-' + randomUUID();
const hash = createHash('sha256').update(teacherCode).digest('hex');
const dir = 'shared/interactive/v1/';
const api = (await readFile(dir+'platform-api.js','utf8'))
  .replace(/teacherCodeHash: '[a-f0-9]+'/,"teacherCodeHash: '" + hash + "'")
  .replace(/url: 'https:\/\/script\.google\.com\/[^']+'/, "url: '" + origin + "/validate'");
assert.ok(api.includes(hash) && api.includes(origin + '/validate'));
const runtime = (await readFile(dir+'oge-geometry-guide.js','utf8'))
  .replace(/const firebaseConfig=\{[^;]*\};/, 'const firebaseConfig=' + JSON.stringify({
    projectId:ns, apiKey:'demo', appId:'demo', databaseURL:'https://' + ns + '.firebaseio.com'
  }) + ';');
assert.ok(runtime.includes(ns) && !runtime.includes('.firebasedatabase.app'));
const blocked = [], errors = [], verified = [];
const db = async (id, path='') => {
  const request = await fetch(base + '/sharedGuides/' + id + '/slideSessionV2' + path + '.json?ns=' + ns, {signal:AbortSignal.timeout(3000)});
  assert.equal(request.status,200);
  return request.json();
};
async function until(query,label) {
  for(let i=0;i<100;i++){ if(await query()) return; await sleep(100); }
  throw Error('Timed out: '+label);
}
const sizes = [[320,568],[390,844],[526,320],[844,390],[1440,900]];
let browser, emulator;
async function visit(n,hasTouch=false,query='',opts={}) {
  const context = await browser.newContext({hasTouch,serviceWorkers:'block',viewport:{width:1440,height:900}});
  context.setDefaultTimeout(12500);
  const url = origin + '/testing-hosting/OGA/' + n + '/gaid.html' + query;
  await context.addInitScript(port=>{window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};},port);
  if(opts.viewport) await context.setViewportSize?.(opts.viewport);
  if(opts.history)await context.addInitScript(data=>{
    if(!localStorage.getItem('prepared')){Object.entries(data).forEach(([k,v])=>localStorage.setItem(k,v));localStorage.setItem('prepared','1');}
  },opts.history);
  await context.addInitScript(()=>{
    const counts=window.soundCounts={contexts:0,closed:0,tones:0,frequencies:[]};
    const contexts=window.audioContexts=[];
    const Audio=window.AudioContext;
    window.AudioContext=class extends Audio {
      constructor(...args){super(...args);counts.contexts++;contexts.push(this);}
      createOscillator(){
        const node=super.createOscillator(),start=node.start.bind(node);
        const snapshot=[];
        for(const method of ['setValueAtTime','linearRampToValueAtTime','exponentialRampToValueAtTime']){
          const original=node.frequency[method].bind(node.frequency);
          node.frequency[method]=(value,time)=>{snapshot.push(value);return original(value,time);};
        }
        node.start=(...args)=>{counts.tones++;counts.frequencies.push(snapshot[0]??node.frequency.value);return start(...args);};
        return node;
      }
      close(){counts.closed++;return super.close();}
    }
  });
  await context.route('**/*',async r=>{
    const u = new URL(r.request().url()), name = u.pathname.slice('/testing-hosting/'.length);
    const js = body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
    if (u.origin===base) return r.continue();
    if (u.href===url) return r.fulfill({contentType:'text/html',body:unpackGuideFixture(await readFile(name,'utf8'))});
    if (u.href.startsWith(origin+'/testing-hosting/')) {
      if(opts.failedHelp&&name===dir+'oge-reference.js'&&!u.searchParams.has('retry'))return r.fulfill({status:503,contentType:'text/javascript',body:''});
      if(opts.failTheory&&name===dir+'oge-theory.js'&&!u.searchParams.has('retry'))return r.fulfill({status:503,contentType:'text/javascript',body:''});
      if (name===dir+'platform-api.js') return js(api);
      if (name===dir+'oge-geometry-guide.js') return js(runtime);
      if (/^shared\/interactive\/v1\/oge-quest-media\/(?:madagascar|lighthouse|glider|grid|tiles)\.webp$/.test(name))
        return r.fulfill({contentType:'image/webp',body:await readFile(name)});
      if (/^shared\/interactive\/v1\/oge-reference-pages\/(?:algebra|geometry)\.svg$/.test(name))
        return r.fulfill({contentType:'image/svg+xml',body:await readFile(name)});
      if (['oge-geometry-guide','oge-formula-match','oge-fuel-race','oge-quest','oge-geometry-lab','oge-theory','oge-reference','oge-lesson-scene','oge-scene'].some(file=>name===dir+file+'.css')) return r.fulfill({contentType:'text/css',body:await readFile(name)});
      if (/^shared\/interactive\/v1\/[a-z0-9-]+\.js$/.test(name)) return js(await readFile(name));
    }
    if (u.origin===origin && u.pathname==='/validate' && r.request().method()==='GET') {
      const callback=u.searchParams.get('callback'), code=u.searchParams.get('code');
      if (/^\w+$/.test(callback) && /^PUPIL[123]$/.test(code) && u.searchParams.get('action')==='validateStudent') {
        verified.push(code);
        return js(callback+'('+JSON.stringify({ok:true,student:{studentId:'id-'+code,studentName:'Тест '+code}})+');');
      }
    }
    if (/^https:\/\/www\.gstatic\.com\/firebasejs\/12\.18\.0\/firebase-(app|database)\.js$/.test(u.href))
      return js(await readFile(join(deps, u.pathname.split('/').pop())));
    blocked.push(u.hostname);
    console.warn('Unexpected request:',u.hostname,u.pathname.slice(0,60));
    return r.abort();
  });
  const page=await context.newPage();
  page.on('pageerror', e=>{ errors.push(e.name);console.error(n,e.name,e.message.slice(0,110)); });
  page.roomWrites=[];page.roomListens=[];
  page.on('websocket', ws=>{
    if (!ws.url().startsWith('ws://127.0.0.1:'+port+'/')){blocked.push('websocket');return;}
    ws.on('framesent',({payload})=>{
      try{
        const m=JSON.parse(payload);
        if(m.d?.a==='q')page.roomListens.push(m.d.b.p);
        if(['p','m'].includes(m.d?.a))page.roomWrites.push({path:m.d.b.p,data:m.d.b.d,from:Date.now()});
      }catch{}
    });
  });
  if(opts.viewport) await page.setViewportSize(opts.viewport);
  if(opts.reduced)await page.emulateMedia({reducedMotion:'reduce'});
  page.on('console',m=>{if(m.type()==='error')console.log(m.text().slice(0,180));});await page.goto(url);
  await page.locator('#ogeStatement').filter({hasText:/\S/}).waitFor();
  for(const id of ['boardToolbar','sessionPanel','lessonModal']) assert.equal(await page.locator('#'+id).count(),1,id);
  if(opts.skip){
    const theory=page.locator('dialog.oge-activity[data-kind=theory][open]');
    await theory.locator('[data-theory=skip]').click();
    await theory.waitFor({state:'hidden'});
  }
  return page;
}
const action=(p,name)=>p.locator('#lessonActions').getByRole('button',{name,exact:true}).click();
const click=(p,s)=>p.locator(s).click();
const source=(p,t)=>p.waitForFunction(id=>document.querySelector('#ogeSource').textContent.endsWith('· '+id),t.sourceId);
const paths=(p,id='#ogePadInk')=>p.locator(id+' path[data-ink-id]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-ink-id')).sort());
const ink=(p,count,id="#ogePadInk")=>until(async()=> (await paths(p,id)).length===count,'expected '+count+' strokes on '+id);
async function draw(p,id='#ogePadInk',fraction=.47,live){
  await click(p,'[data-board-tool=pen]');
  const r=await p.locator(id).boundingBox();
  assert.ok(r && r.width>45 && r.height>45,'drawing area collapsed: '+id);
  await p.mouse.move(r.x+r.width*.28,r.y+r.height*fraction);
  await p.mouse.down();
  try {
    await p.mouse.move(r.x+r.width*.69,r.y+r.height*(fraction+.1),{steps:7});
    if(live) await live();
  } finally {await p.mouse.up();}
  await click(p,'[data-board-tool=cursor]');
}
async function host(p,restore=false) {
  await click(p,'#ogeRoom');
  await action(p,'Войти как учитель');
  await p.locator('#teacherCode').fill(teacherCode);
  await action(p,'Войти');
  await action(p,restore?'Продолжить занятие':'Начать новое занятие');
  await p.locator('#ogeRoom').filter({hasText:'Учитель'}).waitFor();
}
async function student(p,k,seat=k===1?'A':'B') {
  await click(p,'#ogeRoom');
  await action(p,'Войти как ученик');
  await p.locator('#studentCode').fill('PUPIL'+k);
  await action(p,'Подключиться');
  await p.locator('#ogeRoom').filter({hasText:'Урок · '+seat}).waitFor();
  for(const id of ['#ogeIndex','#ogePrev','#ogeNext','#ogeVariant']) assert.ok(await p.locator(id).isDisabled(),id+' for a student');
}
async function download(p,pages,teacher=false,all=false,fileName='test.pdf') {
  await click(p,'#ogePdf');
  const controls=p.locator('#ogeDialogBody');
  assert.equal(await controls.locator('button').count(),teacher?2:1);
  const target=controls.getByRole('button',{name:all?'Все чистые листы':'Листы с записями',exact:true});
  const [file]=await Promise.all([p.waitForEvent('download',{timeout:all?240000:20000}),target.click()]);
  const raw=await readFile(await file.path());
  assert.ok(file.suggestedFilename().endsWith('.pdf'));
  assert.ok(raw.length>pages*10000,'empty PDF');
  assert.match(raw.subarray(0,200).toString('latin1'),/^%PDF-1\.4/);
  assert.ok(raw.subarray(0,200).includes('/Count '+pages+' '),'unexpected PDF page count, wanted '+pages);
  assert.ok(raw.subarray(-32).includes('%%EOF'));
  await file.delete();
}const go=(p,id,f=.5,g=.5)=>p.locator(id).boundingBox().then(b=>{assert.ok(b&&b.width>20&&b.height>10,'bad '+id+': '+JSON.stringify(b));return [b.x+b.width*f,b.y+b.height*g]});
async function setPen(p,col='#fd01da'){
  await click(p,'[data-board-tool=pen]');
  await p.locator('#boardColor').fill(col);
  await p.locator('#boardWidth').evaluate(node=>{node.value='10';node.dispatchEvent(new Event('input',{bubbles:true}));});
}
async function stroke(p,points,live){
 await p.mouse.move(...points[0]);await p.mouse.down();
 try{
   for(const xy of points.slice(1))await p.mouse.move(...xy,{steps:10});
   if(live)await live();
 }finally{await p.mouse.up();}
}
const horizontal=async (p,selector,frac=.45,live)=>stroke(p,await Promise.all([go(p,selector,.11,frac),go(p,selector,.8,frac)]),live);
const firstSet=process.argv[3]||'full', n=Number(process.argv[4])||18;
const checks=(pages,fn)=>Promise.all(pages.map(fn));
const checkAll=(pages,sel)=>checks(pages,p=>p.locator(sel).waitFor({state:'visible',timeout:9000}));
const modal=(p,kind)=>p.locator('dialog.oge-activity[data-kind="'+kind+'"][open]');
const lessonClose=(p,kind)=>modal(p,kind).waitFor({state:'hidden',timeout:9000});
const theoryPage=(p,i)=>modal(p,'theory').locator('.oge-theory[data-theory-page="'+i+'"]').waitFor({timeout:9000});
const theoryBtn=(p,k)=>modal(p,'theory').locator('[data-theory="'+k+'"]');
const reference=p=>p.locator('dialog.oge-reference[open]');
const refTab=(p,k)=>reference(p).locator('[data-reference="'+k+'"]');
const spread=(p,page,zoom)=>reference(p).locator('[data-reference-page="'+page+'"][data-reference-zoom="'+zoom+'"]').waitFor({timeout:9000});
const countVisible=(p,num)=>p.waitForFunction(cnt=>[...document.querySelectorAll('.oge-main path[data-ink-id]')].filter(e=>e.getClientRects().length).length===cnt,num);
const qtd=p=>p.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent));
const advance=page=>page.locator('#ogeNext').click();
const collect=(p,id)=>p.locator(id).locator('path[data-ink-id]').evaluateAll(list=>list.map(e=>e.getAttribute('stroke')));
async function joinPupil(p, k, seat=k===1?'A':'B'){
 await click(p,'#ogeRoom');await action(p,'Войти как ученик');
 await p.locator('#studentCode').fill('PUPIL'+k);await action(p,'Подключиться');
 await p.locator('#ogeRoom').filter({hasText:'Урок · '+seat}).waitFor();
}
const writeCount=()=>Array.from([...sessions]).map(p=>p.roomWrites.filter(w=>/\/scene(?:\/|$)/.test(w.path)).length);
const sessions=new Set();
async function checkedVisit(...args) {
 const p=await visit(...args);
 sessions.add(p);
 return p;
}
async function liveEmulator(){
 const server=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'ignore'});
 try{await until(async()=>{assert.equal(server.exitCode,null);try{return await db('init')===null;}catch{return false;}},'starting local RTDB');}
 catch(e){server.kill();throw e;}
 return server;
}
async function setup(exam,includeB=true){
 const p=()=>checkedVisit(exam,false,'',{skip:true});
 const t=await p(), a=await p(), b=includeB?await p():null;
 await host(t);await joinPupil(a,1);if(b)await joinPupil(b,2);
 return {t,a,b,p,appId:(await qtd(t)).appId,all:b?[t,a,b]:[t,a]};
}
const visibleMaterials=async p=>{
 const btn=p.getByRole('button',{name:'Материалы',exact:true});
 await btn.waitFor();
 const measurement=await btn.evaluate(e=>{
   const t=e.getBoundingClientRect(),h=document.elementFromPoint(t.x+t.width/2,t.y+t.height/2);
   const name=[...e.querySelectorAll('span')].find(el=>el.textContent.trim()==='Материалы');
   const label=name?getComputedStyle(name).display:null;
   return {w:t.width,H:t.height,x:t.x,y:t.y,right:t.right,bottom:t.bottom,hit:h?.id||h?.className||h?.nodeName,contained:e.contains(h),label,text:e.innerText,screen:[innerWidth,innerHeight],pass:t.width>=44&&t.height>=44&&t.x>=0&&t.right<=innerWidth+.5&&t.y>=0&&t.bottom<=innerHeight+.5&&e.contains(h)&&
     (name?!!name.getClientRects().length:e.innerText.includes('Материалы'))};
 });
 if(!measurement.pass){console.log('materials bounds',measurement)}
 assert.equal(measurement.pass,true,'label Материалы is invisible, clipped or untappable');
 return btn;
};
async function baseline(exam){
 const {t,a,b,all}=await setup(exam);
 try{
  const {tasks}=await qtd(t),next=tasks.find(x=>x.prototypeId!==tasks[0].prototypeId);
  assert.equal(await a.locator('#ogeNext').isDisabled(),true);
  await advance(t);await checks(all,p=>source(p,next));
  await click(t,'#ogeTheory');await theoryPage(t,1);
  assert.equal(await modal(a,'theory').count(),0);
  assert.equal(await modal(b,'theory').count(),0);
  await t.keyboard.press('Escape');
  await click(a,'#ogeReference');await reference(a).waitFor();
  assert.equal(await reference(t).count(),0);
  await a.keyboard.press('Escape');
  await click(a,'#ogeFormulas');await modal(a,'formulas').waitFor();
  assert.equal(await modal(t,'formulas').count(),0);
  await a.keyboard.press('Escape');
  await setPen(a,'#0000ff');
  await horizontal(a,'#ogePadInk',.35);
  await countVisible(t,1);assert.deepEqual(await collect(b,'#ogePadInk'),[]);
  console.log('BASELINE', exam, 'teacher navigation and teacher sees A work; A cannot navigate; theory/reference/formulas open local only; pupil B does not see pupil A');
 }finally{await checks(all,p=>p.context().close());}
}
async function legacyRoom(exam){
 const t=await checkedVisit(exam,false,'',{skip:true}),a=await checkedVisit(exam,false,'',{skip:true}),b=await checkedVisit(exam,false,'',{skip:true});
 const {appId,tasks}=await qtd(t),epoch=randomUUID(),owner=randomUUID();
 const url=base+'/sharedGuides/'+appId+'/slideSessionV2.json?ns='+ns;
 const made=await fetch(url,{method:'PUT',body:JSON.stringify({meta:{active:true,epoch,owner,id:tasks[0].id},seats:{epoch}}),headers:{'Content-Type':'application/json','Authorization':'Bearer owner'},signal:AbortSignal.timeout(6000)});
 assert.ok(made.ok);
 await host(t,true);await joinPupil(a,1);await joinPupil(b,2);
 assert.equal(await a.locator('#ogeNext').isDisabled(),true);
 const {A}=await db(appId,'/seats');
 await setPen(a,'#0000ff');await horizontal(a,'#ogePadInk',.35);
 await countVisible(t,1);assert.deepEqual(await collect(b,'#ogePadInk'),[]);
 assert.ok(!b.roomListens.some(path=>path.includes('/slidePupilInk/'+A)),'old B subscribed to old A');
 await click(t,'#ogeTheory');await theoryPage(t,1);await sleep(250);
 assert.equal(await modal(a,'theory').count(),0);
 assert.equal(await modal(b,'theory').count(),0);
 assert.equal(await db(appId,'/epochs/'+epoch+'/scene'),null);
 console.log('LEGACY',exam,'old room remains teacher navigation, isolated ink including network privacy, old local-only modes');
}
async function menus(exam) {
 const {t,a,p}=await setup(exam,false);
 const wrong=await checkedVisit(exam===19?18:19,false,'',{skip:true});
 await host(wrong);
 const {appId,tasks}=await qtd(t), {appId:otherApp}=await qtd(wrong);
 const first=tasks[0],next=tasks.find(x=>x.prototypeId!==first.prototypeId),firstAlt=tasks[1];
 const plan=[t,a], scene=async()=>db(appId,'/epochs/'+(await db(appId,'/meta')).epoch+'/scene'), assertNoRecursion=async(label,actor,fn)=>{
   const at=writeCount(), i=[...sessions].indexOf(actor),rev=(await scene())?.rev||0;
   await fn();await sleep(250);
   assert.equal((await scene())?.rev,rev+1,label+' should advance exactly one scene revision');
   const after=writeCount();
   assert.ok(after[i]>at[i],label+' did not publish scene: '+JSON.stringify(await scene()));
   assert.deepEqual(after.map((v,j)=>j===i?0:v-at[j]),at.map(()=>0),label+' echoed by follower');
 };
 await source(a,first);assert.ok(!await a.locator('#ogeNext').isDisabled(),'pupil navigation is disabled');
 await advance(a);await checks(plan,p=>source(p,next));
 await click(t,'#ogePrev');await checks(plan,p=>source(p,first));
 await click(a,'#ogeVariant');await checks(plan,p=>source(p,firstAlt)); 
 await a.setViewportSize({width:320,height:568});await t.setViewportSize({width:526,height:320});
 await visibleMaterials(a);await visibleMaterials(t);
 await assertNoRecursion('open theory',a,async()=>{await a.locator('#ogeTheory').press('Enter');await checks(plan,p=>theoryPage(p,1));});
 await assertNoRecursion('next theory',t,async()=>{await theoryBtn(t,'next').press('Enter');await checks(plan,p=>theoryPage(p,2));});
 await assertNoRecursion('open nested materials',a,async()=>{await theoryBtn(a,'reference').press('Enter');await checks(plan,p=>spread(p,1,100));});
 await assertNoRecursion('select original spread',t,async()=>{await refTab(t,'page').selectOption('2');await checks(plan,p=>spread(p,2,100));});
 await assertNoRecursion('zoom original from pupil',a,async()=>{await refTab(a,'zoom-in').press('Enter');await checks(plan,p=>spread(p,2,125));});
 await checks(plan,p=>reference(p).locator('img.or-ref-page').evaluate(async img=>{
  await img.decode();if(!new URL(img.src).pathname.endsWith('/geometry.svg'))throw Error('wrong original');
 }));
 const b=await p();await joinPupil(b,2);plan.push(b);
 await checks(plan,p=>spread(p,2,125));
 assert.equal(await b.locator('.oge-theory').getAttribute('data-theory-page'),'2','late join lost theory backing modal');
 assert.equal(await wrong.locator('dialog[open]').count(),0);
 assert.equal(await db(otherApp,'/epochs/'+(await db(otherApp,'/meta')).epoch+'/scene'),null);
 await assertNoRecursion('close nested materials',b,async()=>{
  await b.keyboard.press('Escape');
  await checks(plan,p=>reference(p).waitFor({state:'hidden',timeout:9000}));
  await checks(plan,p=>theoryPage(p,2));
 });
 await assertNoRecursion('close theory',t,async()=>{await t.keyboard.press('Escape');await checks(plan,p=>lessonClose(p,'theory'));});
 await checks(plan,p=>source(p,firstAlt));
 await t.setViewportSize({width:1440,height:900});await a.setViewportSize({width:1440,height:900});
 const button=await visibleMaterials(b);
 await assertNoRecursion('open standalone materials',b,async()=>{await button.press('Enter');await checks(plan,p=>spread(p,1,100));});
 await assertNoRecursion('close standalone materials',a,async()=>{
  await refTab(a,'close').press('Space');await checks(plan,p=>reference(p).waitFor({state:'hidden',timeout:9000}));
 });
 const beforeOpen=writeCount();
 await click(b,'#ogePdf');await b.locator('#ogeDialog[open]').waitFor();
 await sleep(250);assert.deepEqual(writeCount(),beforeOpen);
 assert.equal(await a.locator('#ogeDialog[open]').count(),0);assert.equal(await t.locator('#ogeDialog[open]').count(),0);
 await b.keyboard.press('Escape');
 await b.locator('#ogeSheetSound[aria-pressed=true]').waitFor();
 await click(b,'#ogeSheetSound');await b.locator('#ogeSheetSound[aria-pressed=false]').waitFor();
 assert.equal(await a.locator('#ogeSheetSound').getAttribute('aria-pressed'),'true');
 assert.equal(await t.locator('#ogeSheetSound').getAttribute('aria-pressed'),'true');
 await click(b,'#ogeSurprise');await b.locator('dialog.oge-surprise-settings[open]').waitFor();
 await b.getByRole('checkbox').check();
 await b.keyboard.press('Escape');
 assert.equal(await a.locator('dialog.oge-surprise-settings[open]').count(),0);
 assert.equal(await t.locator('dialog.oge-surprise-settings[open]').count(),0);
 assert.deepEqual(writeCount(),beforeOpen);
 console.log('MENUS',exam,'T+A+B both direction, nested, late join, other-guide isolation, no echo, local PDF and local audio/surprises; scene writes',writeCount());
 return {t,a,b,all:plan,appId,p,scene};
}
const shownTask=async(p,items)=>{
 const src=await p.locator('#ogeSource').textContent();
 const task=items.find(t=>src.endsWith('· '+t.sourceId));assert.ok(task,src);return task;
};
async function turnAwayBack(all,b,a,t){
 const {tasks}=await qtd(t), on=await shownTask(t,tasks), group=tasks.filter(x=>x.prototypeId===on.prototypeId);
 const next=tasks.find(x=>x.prototypeId!==on.prototypeId);
 await advance(b);await checks(all,p=>source(p,next));
 await click(a,'#ogePrev');await checks(all,p=>source(p,group[0]));
 for(const v of group.slice(1,group.findIndex(x=>x.id===on.id)+1)){
  await click(a,'#ogeVariant');await checks(all,p=>source(p,v));
 }
}
async function sheet(exam,{t,a,b,all}){
 const old=t.locator('#ogeProgressBar'), start=await old.evaluate(el=>el.value);
 await a.setViewportSize({width:320,height:568});await b.setViewportSize({width:526,height:320});
 if(exam===19){
  const cell=p=>p.locator('.oge-claim-tabs button').nth(1);
  await cell(a).click();
  await checks([a,b],p=>cell(p).and(p.locator('[aria-pressed=true]')).waitFor());
 }
 await click(b,'#ogePad');await checks(all,p=>p.locator('body[data-focus=ink]').waitFor());
 await click(a,'#ogePad');await checks(all,p=>p.locator('body[data-focus=work]').waitFor());
 await click(a,'#ogeHelp');await checkAll(all,'#ogeDialog[open]');
 await b.getByRole('button',{name:'Показать решение'}).click();
 await checks(all,async p=>{
   await p.getByRole('button',{name:'Показать решение'}).waitFor({state:'hidden',timeout:8500});
   assert.equal(await p.locator('#ogeDialog[open]').count(),1);
 });
 await t.keyboard.press('Escape');
 await checks(all,p=>p.locator('#ogeDialog[open]').waitFor({state:'hidden',timeout:8500}));
 assert.equal(await old.evaluate(el=>el.value),start);
 await a.setViewportSize({width:1440,height:900});await b.setViewportSize({width:1440,height:900});
 await worksheetInput(exam,{t,a,b,all},{testAdjacent:true});
 console.log('SHEET',exam,'pane and help two directions without progress change');
}
const answerField=p=>p.locator('#ogeInput');
const waitInput=(p,value)=>p.waitForFunction(value=>document.querySelector('#ogeInput')?.value===value,value,{timeout:8500});
async function worksheetInput(exam,{t,a,b,all},{testAdjacent=false}={}){
 const before=await checks(all,p=>p.evaluate(()=>window.soundCounts.frequencies.length));
 const progressBefore=await checks(all,p=>p.locator('#ogeProgressBar').evaluate(el=>el.value));
 const field=answerField(a);
 await field.fill('');
 await field.pressSequentially('37,5');
 await checks([t,b],p=>waitInput(p,'37,5')); // live native fields, no Check and no blur
 assert.equal(await field.evaluate(e=>document.activeElement===e),true,'focus lost while publishing draft');
 await answerField(t).fill('18,');
 await checks([a,b],p=>waitInput(p,'18,')); // unfinished numeric entry must not be normalized
 await answerField(b).fill('6');
 await checks([t,a],p=>waitInput(p,'6')); // B can publish too, not just teacher + seat A
 await field.fill('');
 await checks([t,b],p=>waitInput(p,''));
 assert.deepEqual(await checks(all,p=>p.evaluate(()=>window.soundCounts.frequencies.length)),before,'typing or clearing alone played a grading cue');
 assert.deepEqual(await checks(all,p=>p.locator('#ogeProgressBar').evaluate(el=>el.value)),progressBefore,'typing changed grading progress');
 if(testAdjacent){
   const {tasks}=await qtd(t), on=await shownTask(t,tasks), next=tasks.find(x=>x.prototypeId!==on.prototypeId);
   if(!next)return;
   await field.fill('57');
   await checks([t,b],p=>waitInput(p,'57'));
   await advance(t);
   await checks(all,p=>source(p,next));
   for(const p of all)assert.notEqual(await answerField(p).inputValue(),'57','draft leaked onto an adjacent task');
 }
 console.log('WORKSHEET FIELD',exam,'teacher/A/B input before grading, partial decimal/clear and no audio on edits');
}
async function worksheetFeedback(exam){
 const {t,a,p,all}=await setup(exam,false);
 const sound=page=>page.locator('#ogeSheetSound');
 const count=async page=>page.evaluate(()=>window.soundCounts.frequencies.length);
 const clipped=async(page,from)=>page.evaluate(from=>window.soundCounts.frequencies.slice(from),from);
 const waitPattern=async(page,from,pattern)=>page.waitForFunction(({from,pattern})=>{
   const f=window.soundCounts.frequencies.slice(from);
   return f.length>=pattern.length&&pattern.every((hz,i)=>Math.abs(f[f.length-pattern.length+i]-hz)<2);
 },{from,pattern},{timeout:8500});
 try{
  await sleep(500);
  const task=await shownTask(t,(await qtd(t)).tasks);
  const oldWrong=exam===19?(task.answers.includes('1')?'2':'1'):'-998';
  await answerField(t).fill(oldWrong);
  const beforeOld=await count(t);
  await click(t,'#ogeCheck');
  await waitPattern(t,beforeOld,[370,294]);
  const b=await p();all.push(b);
  await joinPupil(b,2);
  await sleep(350);
  assert.deepEqual((await clipped(b,0)).filter(hz=>hz===370||hz===294),[],'freshly joined pupil heard an earlier wrong cue');
  await worksheetInput(exam,{t,a,b,all});
  await checks(all,async page=>assert.equal(await sound(page).getAttribute('aria-pressed'),'true','worksheet audio must be on by default'));
  const wrong=exam===19?(task.answers.includes('1')?'2':'1'):'-999';
  await answerField(a).fill(wrong);
  await checks([t,b],p=>waitInput(p,wrong));
  const beforeWrong=await checks(all,count);
  await click(a,'#ogeCheck');
  await checks(all,p=>waitPattern(p,beforeWrong[all.indexOf(p)],[370,294]));
  await sleep(250);
  assert.deepEqual(await checks(all,p=>clipped(p,beforeWrong[all.indexOf(p)])),all.map(()=>[370,294]),'exactly one distinct wrong cue per client');
  const beforeMute=await count(b);
  await sound(b).click();
  assert.equal(await sound(b).getAttribute('aria-pressed'),'false');
  assert.equal(await sound(t).getAttribute('aria-pressed'),'true','one pupil muted teacher audio');
  await answerField(t).fill(task.answers[0]);
  await checks([a,b],p=>waitInput(p,task.answers[0]));
  const beforeCorrect=await checks(all,count);
  await click(t,'#ogeCheck');
  await checks([t,a],p=>waitPattern(p,beforeCorrect[all.indexOf(p)],[520,660,784]));
  await sleep(400);
  assert.deepEqual(await clipped(t,beforeCorrect[0]),[520,660,784],'teacher hears exactly one good cue');
  assert.deepEqual(await clipped(a,beforeCorrect[1]),[520,660,784],'pupil hears exactly one good cue');
  assert.equal(await count(b),beforeMute,'muted pupil heard peer answer');
  const mutedBrowser=await b.context().newPage();
  try{
   await mutedBrowser.goto(b.url(),{waitUntil:'domcontentloaded'});
   await mutedBrowser.locator('#ogeSheetSound').waitFor();
   assert.equal(await mutedBrowser.locator('#ogeSheetSound').getAttribute('aria-pressed'),'false','mute did not survive a fresh document');
  }finally{await mutedBrowser.close();}
  console.log('WORKSHEET FEEDBACK',exam,'distinct wrong/correct cues on live peers, default on, mute persisted locally, no echo');
 }finally{await checks(all,p=>p.context().close());}
}
async function notes(exam,{t,a,b,all}){
 const distinguish=['#a97028','#0000ff','#00fa00'];
 for(let i=0;i<all.length;i++){
  const p=all[i];
  await setPen(p,distinguish[i]);
  await horizontal(p,'#ogePadInk',[.22,.43,.69][i],()=>checks(all,x=>countVisible(x,i+1)));
  await click(p,'[data-board-tool=cursor]');
 }
 for(const p of all)assert.deepEqual((await collect(p,'#ogePadInk')).sort(),distinguish.slice().sort());
 await click(a,'#boardUndo');
 await checks(all,p=>countVisible(p,2));
 for(const p of all)assert.deepEqual((await collect(p,'#ogePadInk')).sort(),[distinguish[0],distinguish[2]].sort());
 await turnAwayBack(all,b,a,t);
 await checks(all,p=>countVisible(p,2));
 console.log('INK',exam,'A/B/T peer strokes within one room before pointer-up; undo from student mirrored; navigation scoped to current page');
}
async function games(exam,{t,a,b,all,scene}){
 const fm=(p,side,key)=>modal(p,'formulas').locator('.fm-card[data-side="'+side+'"][data-pair="'+key+'"]');
 await click(b,'#ogeFormulas');
 await checkAll(all,'dialog.oge-activity[open] .fm-game');
 const order=p=>p.locator('.fm-card').evaluateAll(v=>v.map(el=>[el.dataset.side,el.dataset.pair]));
 const hash=await order(b);
 assert.deepEqual(await order(t),hash);assert.deepEqual(await order(a),hash);
 const target=hash.find(([side])=>side==='left')[1];
 await fm(t,'left',target).click();
 await checks(all,p=>fm(p,'left',target).and(p.locator('[aria-pressed=true]')).waitFor());
 await fm(a,'right',target).click();
 await checkAll(all,'.fm-game[data-count="1"]');
 await b.keyboard.press('Escape');await checks(all,p=>lessonClose(p,'formulas'));
 const q=(p,k)=>modal(p,'quest').locator('[data-quest="'+k+'"]');
 await click(t,'#ogeQuest');await checkAll(all,'.gq[data-quest-state]');
 await q(b,'lab').press('Enter');await checkAll(all,'.geo-lab[data-lab-state]');
 const slider=(p,k)=>p.locator('.geo-lab [data-lab="'+k+'"]');
 await slider(t,'first').press('ArrowRight');
 const x=await slider(t,'first').inputValue();
 await checks(all,p=>p.waitForFunction(({x})=>document.querySelector('.geo-lab [data-lab="first"]')?.value===x,{x}));
 await slider(a,'first').press('ArrowLeft');
 const y=await slider(a,'first').inputValue();
 assert.notEqual(x,y);
 await checks(all,p=>p.waitForFunction(({y})=>document.querySelector('.geo-lab [data-lab="first"]')?.value===y,{y}));
 await a.keyboard.press('Escape');
 await checks(all,p=>p.locator('.geo-lab').waitFor({state:'hidden',timeout:8500}));
 await q(a,'start').press('Enter');await checkAll(all,'.gq[data-quest-state=question]');
 const bankId=async p=>await modal(p,'quest').locator('[data-bank-id]').first().getAttribute('data-bank-id');
 const card=await bankId(a);assert.deepEqual(await checks(all,bankId),[card,card,card]);
 const answer=(await qtd(t)).tasks.find(x=>x.id===card).answers[0],wrong=answer==='1'?'2':'1';
 await q(b,'answer').fill(wrong);await q(b,'answer').press('Enter');
 await checks(all,p=>q(p,'answer').and(p.locator('[aria-invalid=true]')).waitFor());
 await q(t,'answer').fill(answer);await q(t,'answer').press('Enter');
 await checkAll(all,'.gq[data-quest-state=cleared][data-quest-solved="1"]');
 await q(a,'next').press('Enter');await checkAll(all,'.gq[data-quest-state=question][data-quest-index="1"]');
 await a.keyboard.press('Escape');await checks(all,p=>lessonClose(p,'quest'));
 await click(b,'#ogeDrive');await checkAll(all,'.ogr[data-race-state=ready]');
 const race=(p,k)=>modal(p,'race').locator('[data-race="'+k+'"]');
 await t.bringToFront();
 await race(t,'gas').focus();await t.keyboard.down('ArrowRight');
 try{
  await t.waitForFunction(()=>Number(document.querySelector('[data-race-distance]')?.dataset.raceDistance)>8);
  await checkAll(all,'.ogr[data-race-state=driving]');
  await checks(all,p=>p.waitForFunction(()=>Number(document.querySelector('[data-race-distance]')?.dataset.raceDistance)>5));
 }finally{await t.keyboard.up('ArrowRight');}
 try{
  await race(a,'pause').press('Enter');
  await checkAll(all,'.ogr[data-race-state=paused]');
 }catch(e){
  console.log('RACE DEBUG', JSON.stringify({
   scene: await scene(),
   all:await checks(all,p=>p.locator('.ogr').evaluate(el=>({data:{...el.dataset},hidden:document.hidden,active:document.activeElement?.outerHTML.slice(0,200)}))),
   traces:all.map(p=>p.roomWrites.filter(w=>/\/scene$/.test(w.path)).slice(-8).map(w=>[w.data.rev,w.data.kind,w.data.driver, w.data.state?.mode,w.data.state?.car?.x]))
  }));
  throw e;
 }
 const dist=async p=>Number(await p.locator('[data-race-distance]').getAttribute('data-race-distance'));
 const halted=await dist(a);assert.ok(halted>5);
 assert.ok(Math.max(...await checks(all,dist))-Math.min(...await checks(all,dist))<=1,'race distance not replicated');
 await sleep(250);assert.equal(await dist(a),halted);
 await b.keyboard.press('Escape');
 const exit=b.getByRole('dialog',{name:'Выйти из заезда?'});
 await exit.waitFor();
 assert.equal(await t.getByRole('dialog',{name:'Выйти из заезда?'}).count(),0);
 await race(b,'leave').click();await checks(all,p=>lessonClose(p,'race'));
 console.log('GAMES',exam,'formulas pair split across T/A, lab sliders, quest same bank + wrong/right/next from others, race distance/remote pause; confirm local and exit shared');
}
async function raceCheck(exam,{t,a,b,all,scene}){
 const race=(p,k)=>modal(p,'race').locator('[data-race="'+k+'"]');
 await click(t,'#ogeDrive');await checkAll(all,'.ogr[data-race-state=ready]');
 await b.bringToFront();
 await race(b,'gas').focus();await b.keyboard.down('ArrowRight');
 try{
  await checkAll(all,'.ogr[data-race-state=driving]');
  await checks(all,p=>p.locator('.ogr[data-race-state=question]').waitFor({timeout:42000}));
 }finally{await b.keyboard.up('ArrowRight');}
 const bank=async p=>await modal(p,'race').locator('[data-bank-id]').getAttribute('data-bank-id');
 const card=await bank(a),cards=(await qtd(t)).tasks,answer=cards.find(x=>x.id===card).answers[0],wrong=answer==='1'?'2':'1';
 assert.deepEqual(await checks(all,bank),[card,card,card]);
 const meters=()=>checks(all,p=>p.locator('.ogr meter').evaluate(el=>el.value));
 assert.deepEqual(await meters(),[0,0,0]);
 await race(a,'answer').fill(wrong);await race(a,'answer').press('Enter');
 await checks(all,p=>p.locator('.ogr-ticket form [role=status]').filter({hasText:'Пока неверно.'}).waitFor());
 assert.deepEqual(await meters(),[0,0,0]);
 await race(t,'answer').fill(answer);await race(t,'answer').press('Enter');
 await checkAll(all,'.ogr[data-race-state=driving][data-race-station="1"]');
 await checks(all,p=>p.waitForFunction(()=>document.querySelector('.ogr meter').value===100));
 const e=await scene(),s=e.stateJson?JSON.parse(e.stateJson):e.state;
 assert.equal(s.station,1);assert.equal(s.mode,'driving');
 assert.ok(!('answer' in s)&&!('draft' in s),'raw race answers should not be broadcast');
 console.log('RACE REFUEL',exam,card,'B drives, A sends wrong zero fuel, teacher correct all 100%');
}
async function epochs(exam,{t,a,b,appId}){
 const before=(await db(appId,'/meta')).epoch;
 await click(t,'#ogeRoom');
 await t.getByRole('button',{name:'Начать новый урок',exact:true}).click();
 await action(t,'Начать новое занятие');
 await until(async()=>!!(await db(appId,'/meta'))?.epoch&&(await db(appId,'/meta')).epoch!==before,'room epoch swapped');
 await t.locator('#ogeRoom').filter({hasText:'Учитель'}).waitFor();
 await click(t,'#ogeTheory');await theoryPage(t,1);
 await sleep(350);
 for(const p of [a,b])assert.equal(await modal(p,'theory').count(),0,'previous epoch received current activity');
 console.log('EPOCH',exam,'two prior members do not see new room activity');
}
const theoryCanvas='#ogeTheoryInk';
const noteTool=(p,key)=>modal(p,'theory').locator('[data-theory-ink="'+key+'"]');
async function ensureTheoryPen(p){
 const tools=noteTool(p,'tools');
 await tools.waitFor({state:'visible'});
 if(await tools.getAttribute('aria-expanded')==='false')await tools.click();
 await noteTool(p,'pen').click();
}
async function soloTheoryInk(exam){
 const p=await checkedVisit(exam,true,'',{skip:true,viewport:{width:320,height:568}});
 try{
  await click(p,'#ogeTheory');await theoryPage(p,1);await ensureTheoryPen(p);
  for(const [w,h] of [[320,568],[526,320],[390,844]]){
   await p.setViewportSize({width:w,height:h});
   for(const action of ['close','reference','next'])assert.ok(await theoryBtn(p,action).evaluate(el=>{
    const r=el.getBoundingClientRect();
    return r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
   }),'covered theory control '+action+' on '+w+'×'+h);
  }
  await horizontal(p,theoryCanvas,.24);await ink(p,1,theoryCanvas);const first=await paths(p,theoryCanvas);
  await theoryBtn(p,'next').click();await theoryPage(p,2);await ink(p,0,theoryCanvas);
  await horizontal(p,theoryCanvas,.56);await ink(p,1,theoryCanvas);
  await theoryBtn(p,'prev').click();await theoryPage(p,1);await ink(p,1,theoryCanvas);
  assert.deepEqual(await paths(p,theoryCanvas),first);
  await noteTool(p,'clear').click();await ink(p,0,theoryCanvas);
  assert.equal(await p.locator('#ogeDialog[open]').count(),0,'this clear must not request confirmation');
  await theoryBtn(p,'next').click();await theoryPage(p,2);await ink(p,1,theoryCanvas);
  await theoryBtn(p,'reference').click();await reference(p).waitFor();
  await p.keyboard.press('Escape');await reference(p).waitFor({state:'hidden'});
  await ink(p,1,theoryCanvas);
  await theoryBtn(p,'close').click();await lessonClose(p,'theory');
  await p.reload();await click(p,'#ogeTheory');await theoryPage(p,1);await ink(p,0,theoryCanvas);
  await theoryBtn(p,'next').click();await theoryPage(p,2);await ink(p,1,theoryCanvas);
  await ensureTheoryPen(p);await noteTool(p,'undo').click();await ink(p,0,theoryCanvas);
  console.log('THEORY SOLO',exam,'mobile controls; page-isolated ink; clear; reference; reload and undo');
 }finally{await p.context().close();}
}
async function syncedTheoryInk(exam,includePdf=false){
 const {t,a,b,appId}=await setup(exam);
 const all=[t,a,b],onPage=i=>checks(all,p=>theoryPage(p,i)),total=n=>checks(all,p=>ink(p,n,theoryCanvas));
 try{
  await draw(a,'#ogePadInk',.45);await checks(all,p=>ink(p,1));
  const original=await paths(t);
  await click(t,'#ogeTheory');await onPage(1);
  await ensureTheoryPen(t);await horizontal(t,theoryCanvas,.18,()=>total(1));
  await ensureTheoryPen(a);await horizontal(a,theoryCanvas,.34,()=>total(2));
  await ensureTheoryPen(b);await horizontal(b,theoryCanvas,.59,()=>total(3));
  const initial=await paths(t,theoryCanvas);
  await theoryBtn(a,'next').click();await onPage(2);await total(0);
  await horizontal(b,theoryCanvas,.42,()=>total(1));
  await theoryBtn(t,'prev').click();await onPage(1);await total(3);
  assert.deepEqual(await paths(b,theoryCanvas),initial);
  await noteTool(a,'clear').click();await total(2);await noteTool(t,'clear').click();await total(1);
  await noteTool(b,'eraser').click();
  await b.mouse.click(...await go(b,theoryCanvas,.47,.59));await total(0);
  await theoryBtn(b,'next').click();await onPage(2);await total(1);
  await theoryBtn(t,'close').click();await checks(all,p=>lessonClose(p,'theory'));
  // The shared worksheet and its PDF are unrelated to the theory surfaces.
  assert.deepEqual(await paths(t),original);
  if(includePdf)await download(a,1,false,false,'theory-scope-worksheet.pdf');
  await click(a,'#ogeTheory');await onPage(1);await total(0);
  await theoryBtn(a,'next').click();await onPage(2);await total(1);
  const {epoch}=await db(appId,'/meta');
  const raw=await db(appId,'/slideCollaborativeInk');
  assert.ok(Object.values(raw).flatMap(byEpoch=>Object.values(byEpoch[epoch]||{}))
   .some(record=>record.surface.startsWith('theory__'+exam+'__2__')&&!record.deleted));
  await theoryBtn(a,'close').click();await checks(all,p=>lessonClose(p,'theory'));
  console.log('THEORY SYNC',exam,'teacher/A/B live before pen-up, role clear+eraser, page isolation, worksheet unchanged');
 }finally{await checks(all,p=>p.context().close());}
}
async function celebrationOnly(exam){
 const {t,a,b,all}=await setup(exam);
 try{
  await sleep(500);
  await checks(all,p=>p.evaluate(()=>{
   window.testSalutes=0;
   new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)
    if(n.nodeType===1&&n.matches('[data-oge-celebration]'))window.testSalutes++;}).observe(document.body,{childList:true,subtree:true});
  }));
  const task=(await qtd(t)).tasks[0];
  const submit=async(p,value)=>{await p.locator('#ogeInput').fill(value);await click(p,'#ogeCheck');};
  const expectCount=n=>checks(all,p=>p.waitForFunction(n=>window.testSalutes===n,n,{timeout:3500}));
  await submit(t,'-999');await sleep(300);
  assert.deepEqual(await checks(all,p=>p.evaluate(()=>window.testSalutes)),[0,0,0]);
  await a.emulateMedia({reducedMotion:'reduce'});await submit(a,task.answers[0]);
  await expectCount(1);
  assert.equal(await a.locator('[data-oge-celebration]').getAttribute('data-oge-celebration'),'still');
  await sleep(1400);await submit(t,task.answers[0]);await expectCount(2);
  await sleep(1300);
  assert.deepEqual(await checks(all,p=>p.evaluate(()=>window.testSalutes)),[2,2,2]);
  const scope=await qtd(t), meta=await db(scope.appId,'/meta'), saved=await db(scope.appId,'/epochs/'+meta.epoch+'/celebration');
  assert.deepEqual(Object.keys(saved).sort(),['at','client','epoch','id','member','page','scene','turn']);
  await draw(a,'#ogeStatement',.46);await ink(t,1,'#ogePageInk');await ink(b,1,'#ogePageInk');
  await click(a,'#boardClear');assert.equal(await a.locator('#ogeDialog[open]').count(),0);
  await checks(all,p=>ink(p,0,'#ogePageInk'));assert.equal(await a.locator('#ogeInput').inputValue(),task.answers[0]);
  console.log('CELEBRATION',exam,'2 peer+local correct, zero wrong, still, no input stored, immediate mirrored clear');
 }finally{await checks(all,p=>p.context().close());}
}
try{
 emulator=await liveEmulator();browser=await chromium.launch({...(process.env.OGE_CHROMIUM_PATH?{executablePath:process.env.OGE_CHROMIUM_PATH}:{}),args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 if(firstSet==='worksheetFeedback')await worksheetFeedback(n);
 else if(firstSet==='celebrationOnly')await celebrationOnly(n);
 else if(firstSet==='theoryInk'){await soloTheoryInk(n);await syncedTheoryInk(n,n===18);}
 else if(firstSet==='baseline')await baseline(n);
 else if(firstSet==='legacy')await legacyRoom(n);
 else if(firstSet==='gamesDirect'||firstSet==='raceCheck'){
   const ctx=await setup(n);
   const {appId}=await qtd(ctx.t);
   ctx.scene=async()=>db(appId,'/epochs/'+(await db(appId,'/meta')).epoch+'/scene');
   await (firstSet==='raceCheck'?raceCheck:games)(n,ctx);
 }
 else{
  const ctx=await menus(n);
  if(firstSet==='full'||firstSet==='sheet')await sheet(n,ctx);
  if(firstSet==='full'||firstSet==='ink')await notes(n,ctx);
  if(firstSet==='full'||firstSet==='games')await games(n,ctx);
  if(firstSet==='full'||firstSet==='epoch')await epochs(n,ctx);
  if(firstSet==='full'){await soloTheoryInk(n);await syncedTheoryInk(n,n===18);}
 }
 assert.deepEqual(errors,[]);assert.deepEqual(blocked,[]);
}finally {await browser?.close();emulator?.kill();}
