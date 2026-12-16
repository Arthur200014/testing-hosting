// Chromium acceptance for five downloaded guides. Run from repository root:
// node scripts/oge-portable-file-browser.mjs [repository or standalone directory] [15 16 17 18 19]
// ENGINE=webkit locally uses explicit HTTP(S) blocking; no network server is needed.
import {strict as assert} from 'node:assert';
import {mkdtemp, copyFile, mkdir, readdir, readFile, writeFile, rm, stat} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
import {setTimeout as quiet} from 'node:timers/promises';
const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const sourceDir=resolve(process.argv[2]||'.');
const modes=new Set((process.env.COVER||'worksheet,theory,reference,games,pdf,owl,layout').split(','));
const numbers=process.argv.slice(3).map(Number);
const expected={15:251,16:113,17:317,18:52,19:148};
const engine=process.env.ENGINE==='webkit'?webkit:chromium;
const temp=await mkdtemp(join(tmpdir(),'ogefile-qa-'));
const paths=[];
async function artifact(n){
 const canonical=join(sourceDir,'OGA',String(n),'gaid.html');
 const direct=join(sourceDir,'OGE-'+n+'.html');
 const input=await stat(canonical).then(s=>s.isFile()?canonical:direct,d=>d.code==='ENOENT'?direct:Promise.reject(d));
 const folder=join(temp,'только №'+n);await mkdir(folder,{recursive:true});
 const file=join(folder,'ОГЭ №'+n+' - геометрия.html');
 await copyFile(input,file);
 assert.equal((await readdir(folder)).length,1);
 return {file,url:pathToFileURL(file).href,folder,n};
}
const controls=(p,s)=>p.locator(s);
const opened=(p,kind)=>p.locator('dialog.oge-activity[data-kind="'+kind+'"][open]');
const close=(p,kind)=>opened(p,kind).waitFor({state:'hidden',timeout:8500});
const theory=(p,key)=>opened(p,'theory').locator('[data-theory="'+key+'"]');
const theoryAt=(p,n)=>opened(p,'theory').locator('.oge-theory[data-theory-page="'+n+'"]');
const reference=p=>p.locator('dialog.oge-reference[open]');
const ref=(p,key)=>reference(p).locator('[data-reference="'+key+'"]');
const refs=(p,page,zoom)=>reference(p).locator('[data-reference-page="'+page+'"][data-reference-zoom="'+zoom+'"]');
const inkTheory=p=>p.locator('#ogeTheoryInk path[data-ink-id]');
const inkPad=p=>p.locator('#ogePadInk path[data-ink-id]');
const set=new Set();
let browser;
async function waitCount(p,selector,n){
 await p.waitForFunction(({selector,n})=>document.querySelectorAll(selector).length===n,{selector,n},{timeout:6500});
}
async function waitVisible(p,selector){
 await p.locator(selector).waitFor({state:'visible',timeout:8500});
}
const attempt=(p,msg)=>p.locator('#ogeInput').fill(msg).then(()=>p.locator('#ogeInput').press('Enter'));
async function drag(p,sel,a,b){
 const pos=await p.locator(sel).boundingBox();
 assert.ok(pos?.width>40&&pos.height>30,'drawing surface absent: '+sel);
 await p.mouse.move(pos.x+a[0]*pos.width,pos.y+a[1]*pos.height);
 await p.mouse.down();
 try{await p.mouse.move(pos.x+b[0]*pos.width,pos.y+b[1]*pos.height,{steps:10});}
 finally{await p.mouse.up();}
}
async function mount(item,mode='offline'){
 // WPE's Playwright offline emulation disables even a plain file: document.
 // In WebKit block all HTTP/HTTPS requests with the route (no server started).
 const ctx=await browser.newContext({offline:engine===chromium,serviceWorkers:'block',viewport:{width:1440,height:900},acceptDownloads:true});
 const p=await ctx.newPage(), forbidden=[], errors=[], webSockets=[];
 p.on('request',req=>{
  const u=req.url();
  if(/^https?:\/\//i.test(u)||u.startsWith('file:')&&u.split('#')[0].split('?')[0]!==item.url)forbidden.push([req.method(),u]);
 });
 await ctx.route(/^https?:/i,r=>r.abort('internetdisconnected'));
 p.on('console',msg=>{if(msg.type()==='error')errors.push('console: '+msg.text().slice(0,175));});
 p.on('pageerror',e=>errors.push('pageerror: '+String(e).slice(0,175)));
 p.on('websocket',ws=>webSockets.push(ws.url()));
 await p.goto(item.url);
 assert.equal(await p.evaluate(()=>location.protocol),'file:');
 if(engine===chromium)assert.equal(await p.evaluate(()=>navigator.onLine),false,'browser network is not offline');
 await p.locator('#ogeStatement').filter({hasText:/\S/}).waitFor();
 return {p,ctx,forbidden,errors,webSockets};
}
async function inspectLayout(p,n){
 for(const [w,h] of [[320,568],[526,320],[390,844],[1440,900]]){
  await p.setViewportSize({width:w,height:h});
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const hide=await p.evaluate(()=>{
   const fail=[], ids=['#ogeReference','#ogeSheetSound','#ogeTheory','#ogeCheck','#ogeRoom','#ogeDrive','#ogeFormulas','#ogeQuest','#ogePdf'];
   for(const id of ids){
    const e=document.querySelector(id), r=e?.getBoundingClientRect();
    if(!r||r.width<43||r.height<43||r.x<0||r.right>innerWidth+1||r.y<0||r.bottom>innerHeight+1||!e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)))fail.push([id,r&&[r.x,r.y,r.width,r.height].map(Math.round)]);
   }
   if(document.documentElement.scrollWidth>innerWidth+1||document.documentElement.scrollHeight>innerHeight+1)fail.push(['root scrolling']);
   return fail;
  });
  assert.deepEqual(hide,[],n+' '+w+'×'+h+' blocked control');
 }
}
async function theoryAndReference(p,n){
 await theoryAt(p,1).waitFor();
 if(modes.has('theory')){
  await theory(p,'next').click();await theoryAt(p,2).waitFor();
  await opened(p,'theory').locator('[data-theory-ink=tools]').click();
  await drag(p,'#ogeTheoryInk',[.13,.25],[.52,.47]);
  await waitCount(p,'#ogeTheoryInk path[data-ink-id]',1);
  const mark=await inkTheory(p).first().getAttribute('data-ink-id');
  await theory(p,'prev').click();await theoryAt(p,1).waitFor();
  await waitCount(p,'#ogeTheoryInk path[data-ink-id]',0);
  await theory(p,'next').click();await theoryAt(p,2).waitFor();
  await waitCount(p,'#ogeTheoryInk path[data-ink-id]',1);
  assert.equal(await inkTheory(p).first().getAttribute('data-ink-id'),mark);
  await opened(p,'theory').locator('[data-theory-ink=undo]').click();
  await waitCount(p,'#ogeTheoryInk path[data-ink-id]',0);
 }
 if(modes.has('reference')){
  const from=modes.has('theory')?2:1;
  await p.setViewportSize({width:526,height:320});
  await theory(p,'reference').press('Enter');
  await refs(p,1,100).waitFor();
  const im=reference(p).locator('img.or-ref-page');
  const dim=await im.evaluate(async img=>{await img.decode();return [img.offsetWidth,img.naturalWidth,img.naturalHeight,img.currentSrc.split(':')[0]];});
  assert.ok(dim[0]>50&&dim[1]>dim[2]&&['data','blob'].includes(dim[3]),JSON.stringify(dim));
  assert.equal(await reference(p).locator('math, table').count(),0);
  await ref(p,'zoom-in').press('Enter');await refs(p,1,125).waitFor();
  assert.ok(await im.evaluate(img=>img.offsetWidth)>dim[0]*1.08,'reference zoom not changing original image width');
  await ref(p,'page').selectOption('2');
  await refs(p,2,125).waitFor();
  assert.ok(await im.evaluate(async img=>{await img.decode();return !!img.naturalWidth;}));
  await ref(p,'zoom-reset').click();await refs(p,2,100).waitFor();
  await p.keyboard.press('Escape');
  await reference(p).waitFor({state:'hidden'});await theoryAt(p,from).waitFor();
 }
 await theory(p,'skip').click();await close(p,'theory');
 await p.setViewportSize({width:1440,height:900});
 console.log('intro/theory/reference',n);
}
async function solveAndInk(p,n,task,other){
 assert.ok(await p.locator('#ogeSource').textContent().then(s=>s.endsWith(task.sourceId)));
 const diagrams=p.locator('#ogeFigure svg');
 if(n!==19){
  assert.ok(await diagrams.evaluate(v=>v.viewBox.baseVal.width>0&&!!v.querySelector('path,line,rect,circle,polygon,ellipse,polyline')));
 }else assert.equal(await p.locator('.oge-claims li').count(),3);
 const current=await p.locator('#ogeSlideCount').textContent();await p.locator('#ogeNext').click();
 await p.waitForFunction(t=>document.querySelector('#ogeSource').textContent.endsWith(t),other.sourceId);
 assert.notEqual(await p.locator('#ogeSlideCount').textContent(),current);
 await p.locator('#ogePrev').click();
 await p.waitForFunction(t=>document.querySelector('#ogeSource').textContent.endsWith(t),task.sourceId);
 const bad=task.answers.includes('1')?'2':'1';
 await attempt(p,bad);await p.locator('#ogeResult[data-result=bad]').waitFor();
 await attempt(p,task.answers[0]);await p.locator('#ogeResult[data-result=good]').waitFor();
 assert.equal(await p.locator('#ogeProgressBar').evaluate(e=>e.value),1);
 await p.locator('[data-board-tool=pen]').click();
 await drag(p,'#ogePadInk',[.25,.25],[.63,.67]);await waitCount(p,'#ogePadInk path[data-ink-id]',1);
 await p.locator('#boardUndo').click();await waitCount(p,'#ogePadInk path[data-ink-id]',0);
 await drag(p,'#ogePadInk',[.12,.22],[.72,.35]);await waitCount(p,'#ogePadInk path[data-ink-id]',1);
 const id=await inkPad(p).first().getAttribute('data-ink-id');
 const draft=await p.locator('#ogeInput').inputValue();
 await p.reload();await waitCount(p,'#ogePadInk path[data-ink-id]',1);
 assert.equal(await p.locator('#ogeInput').inputValue(),draft);
 assert.equal(await p.locator('#ogeProgressBar').evaluate(e=>e.value),1);
 assert.equal(await inkPad(p).first().getAttribute('data-ink-id'),id);
 await p.locator('[data-board-tool=cursor]').click();
 console.log('task+ink F5',n);
}
async function testPDF(p,item){
 let filename;
 await p.locator('#ogePdf').click();
 const expected=p.locator('#ogeDialog[open]').getByRole('button',{name:'Листы с записями',exact:true});await expected.waitFor();
 const [download]=await Promise.all([p.waitForEvent('download',{timeout:24000}),expected.click()]);
 filename=await download.path();assert.ok(filename);
 const raw=await readFile(filename);
 assert.ok(raw.length>10000&&raw.subarray(0,8).toString()==='%PDF-1.4'&&raw.subarray(-32).includes('%%EOF'),'invalid local PDF');
 assert.ok(raw.subarray(0,220).includes('/Count 1 '),'unexpected count');
 await writeFile(join(item.folder,'test-notes.pdf'),raw);
 console.log('PDF',item.n,raw.length,'bytes');
}
async function gameSmoke(p,n,tasks){
 const card=(side,pair)=>opened(p,'formulas').locator('.fm-card[data-side="'+side+'"][data-pair="'+pair+'"]');
 const q=k=>opened(p,'quest').locator('[data-quest="'+k+'"]');
 await p.locator('#ogeFormulas').click();await opened(p,'formulas').locator('.fm-game').waitFor();
 const pair=await p.locator('.fm-card[data-side=left]').first().getAttribute('data-pair');
 await card('left',pair).click();await card('right',pair).click();
 await p.locator('.fm-game[data-count="1"]').waitFor();await p.keyboard.press('Escape');await close(p,'formulas');
 await p.locator('#ogeQuest').click();await q('lab').waitFor();await q('lab').click();
 await waitVisible(p,'.geo-lab[data-lab-state]');
 const slider=p.locator('.geo-lab [data-lab=first]'),initial=await slider.inputValue();
 await slider.press('ArrowRight');assert.notEqual(await slider.inputValue(),initial);
 assert.ok(await p.locator('.geo-lab svg').count());
 await p.keyboard.press('Escape');await close(p,'lab');
 await q('start').press('Enter');
 await opened(p,'quest').locator('.gq[data-quest-state="question"]').waitFor();
 const active=await opened(p,'quest').locator('[data-bank-id]').first().getAttribute('data-bank-id');
 const key=tasks.find(t=>t.id===active);assert.ok(key);
 await q('answer').fill(key.answers[0]);await q('answer').press('Enter');
 await opened(p,'quest').locator('.gq[data-quest-state=cleared][data-quest-solved="1"]').waitFor();
 await p.keyboard.press('Escape');await close(p,'quest');
 await p.locator('#ogeDrive').click();
 const race=opened(p,'race').locator('[data-race-state]');
 await race.waitFor();assert.equal(await race.getAttribute('data-race-state'),'ready');
 await p.clock.install();
 await opened(p,'race').locator('[data-race=gas]').focus();
 await p.keyboard.down('ArrowRight');
 try{await p.clock.runFor(28000);await opened(p,'race').locator('[data-race-state=question]').waitFor({timeout:9500});}
 finally{await p.keyboard.up('ArrowRight');}
 assert.equal(await race.getAttribute('data-race-distance'),'280');
 assert.equal(await race.locator('meter').evaluate(e=>e.value),0);
 const activeRace=await race.locator('[data-bank-id]').getAttribute('data-bank-id');
 const answer=tasks.find(t=>t.id===activeRace).answers[0], raceInput=race.locator('[data-race=answer]');
 await raceInput.fill(answer);await raceInput.press('Enter');
 await opened(p,'race').locator('[data-race-state=driving][data-race-station="1"]').waitFor();
 assert.equal(await race.locator('meter').evaluate(e=>e.value),100);
 await p.keyboard.press('Escape');await race.locator('[data-race=leave]').click();await close(p,'race');await p.clock.resume();
 console.log('games',n,'formulas/lab/quest/rally 280m and refuel');
}
async function photoCheck(p,n,task){
 const sound=p.locator('#ogeSheetSound');
 if(await sound.getAttribute('aria-pressed')==='true')await sound.click();
 const answer=task.answers.includes('1')?'2':'1';
 await p.evaluate(()=>{Math.random=()=>.0199;});
 await attempt(p,answer);assert.equal(await p.locator('.oge-surprise-owl').count(),0);
 await p.locator('#ogeSurprise').click();
 const settings=p.getByRole('dialog',{name:'Сюрпризы'});
 await settings.getByRole('checkbox').check();
 await settings.getByRole('button',{name:'Готово'}).click();
 await quiet(500);
 await attempt(p,answer);
 const photo=p.locator('.oge-surprise-owl');await photo.waitFor({timeout:7000});
 const bounds=await photo.locator('img').evaluate(e=>[e.offsetWidth,e.offsetHeight,innerWidth,innerHeight,e.currentSrc.split(':')[0]]);
 assert.ok(bounds[0]>=bounds[2]-2&&bounds[1]>=bounds[3]-2&&['data','blob'].includes(bounds[4]));
 assert.equal(await sound.getAttribute('aria-pressed'),'false');
 await p.keyboard.press('Escape');await photo.waitFor({state:'detached'});
 console.log('owl',n,'embedded full-screen, local opt-in/mute');
}
async function roomOffline(item){
 const {p,ctx,forbidden,errors,webSockets}=await mount(item);
 try{
  await theory(p,'skip').click();await close(p,'theory');
  await p.locator('#ogeRoom').click();
  const status=p.locator('#ogeResult');
  // Portable guides may guard the dialog early or let a user try auth before
  // showing the clear offline error. Never use a real code or live connection.
  if(await p.getByRole('button',{name:'Войти как ученик',exact:true}).isVisible()){
   await p.getByRole('button',{name:'Войти как ученик',exact:true}).click();
   await p.locator('#studentCode').fill('OFFLINE-SYNTHETIC');
   await p.getByRole('button',{name:'Подключиться',exact:true}).click();
   await p.waitForFunction(()=>/интернет|связ|не удалось|не найден|недоступ|офлайн/i.test(document.querySelector('#lessonMessage')?.textContent||''));
   await p.keyboard.press('Escape');
  }else await status.waitFor({state:'visible',timeout:8500});
  assert.equal(await p.locator('body').getAttribute('data-role'),'solo');
  const first=(await p.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent).tasks[0]));
  await attempt(p,first.answers[0]);await p.locator('#ogeResult[data-result=good]').waitFor();
  assert.equal(await p.locator('#ogeProgressBar').evaluate(e=>e.value),1);
  assert.deepEqual(webSockets,[]);
  console.log('OFFLINE JOIN',item.n,'joining impossible offline, practice stays intact; explicit auth-blocked requests',forbidden.length,errors);
 }finally{await ctx.close();}
}
async function offline(item){
 const {p,ctx,forbidden,errors,webSockets}=await mount(item);
 try{
  const tasks=await p.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent).tasks.map(x=>({id:x.id,sourceId:x.sourceId,prototypeId:x.prototypeId,answers:x.answers})));
  const n=item.n;assert.equal(tasks.length,expected[n]);assert.equal(new Set(tasks.map(x=>x.id)).size,expected[n]);
  if(process.env.SOURCE_CHECK){
   const src=await readFile(join(process.env.SOURCE_CHECK,'OGA',String(n),'gaid.html'),'utf8');
   const original=JSON.parse(src.match(/<script[^>]+id="ogeData"[^>]*>([\s\S]*?)<\/script>/)[1]);
   const actual=await p.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent));
   assert.deepEqual(actual.tasks,original.tasks,'the exported original bank changed');
  }
  await theoryAndReference(p,n);
  if(modes.has('layout'))await inspectLayout(p,n);
  if(modes.has('worksheet'))await solveAndInk(p,n,tasks[0],tasks.find(x=>x.prototypeId!==tasks[0].prototypeId));
  if(modes.has('pdf'))await testPDF(p,item);
  if(modes.has('owl'))await photoCheck(p,n,tasks[0]);
  if(modes.has('games'))await gameSmoke(p,n,tasks);
  assert.deepEqual(webSockets,[],'online connection attempted');
  assert.deepEqual(forbidden,[],'a dependency asked the network/another local file');
  assert.deepEqual(errors,[],'browser errors');
  console.log('FILE PASS',engine.name(),item.n,tasks.length,item.file);
 }catch(e){console.error('failure debug',item.n,JSON.stringify({forbidden,errors,webSockets}));throw e;}
 finally{await ctx.close();}
}
try{
 browser=await engine.launch();
 for(const n of numbers.length?numbers:[15,16,17,18,19])await (modes.has('offlineRoom')?roomOffline:offline)(await artifact(n));
}finally{await browser?.close();if(process.env.KEEP_TEMP!=='1')await rm(temp,{recursive:true,force:true});}
