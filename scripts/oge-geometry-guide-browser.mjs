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

const deps = process.argv[2], port = 19086;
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
  }) + ';')
  // This runner preserves the old A/B room fixtures. The separate joint-mode
  // runner uses the real new-room default and asserts both-way replication.
  .replace(',collab:1,pageRev:0','');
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
async function visit(n,hasTouch=false,query='',{keepTheory=false,observeAudio=false}={}) {
  const context = await browser.newContext({hasTouch,serviceWorkers:'block',viewport:{width:1440,height:900}});
  context.setDefaultTimeout(12500);
  const url = origin + '/testing-hosting/OGA/' + n + '/gaid.html' + query;
  await context.addInitScript(port=>{window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};},port);
  if(observeAudio)await context.addInitScript(()=>{
    const calls=window.ogeSoundCalls={contexts:0,notes:0};
    const param=()=>({value:0,setValueAtTime(){},setTargetAtTime(){},exponentialRampToValueAtTime(){}});
    window.AudioContext=class{
      constructor(){calls.contexts++;this.state='suspended';this.currentTime=0;this.destination={};}
      createGain(){return {gain:param(),connect(){return this;},disconnect(){}};}
      createOscillator(){return {frequency:param(),connect(){return this;},disconnect(){},start(){calls.notes++;},stop(){}};}
      async resume(){this.state='running';}
      async close(){this.state='closed';}
    };
  });
  await context.route('**/*',async r=>{
    const u = new URL(r.request().url()), name = u.pathname.slice('/testing-hosting/'.length);
    const js = body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
    if (u.origin===base) return r.continue();
    if (u.href===url) return r.fulfill({contentType:'text/html',body:unpackGuideFixture(await readFile(name,'utf8'))});
    if (u.href.startsWith(origin+'/testing-hosting/')) {
      if (name===dir+'platform-api.js') return js(api);
      if (name===dir+'oge-geometry-guide.js') return js(runtime);
      if (/^shared\/interactive\/v1\/oge-quest-media\/(?:madagascar|lighthouse|glider|grid|tiles)\.webp$/.test(name))
        return r.fulfill({contentType:'image/webp',body:await readFile(name)});
      if (/^shared\/interactive\/v1\/oge-reference-pages\/(?:algebra|geometry)\.svg$/.test(name))
        return r.fulfill({contentType:'image/svg+xml',body:await readFile(name)});
      if (['oge-geometry-guide','oge-formula-match','oge-fuel-race','oge-quest','oge-geometry-lab','oge-theory','oge-reference'].some(file=>name===dir+file+'.css')) return r.fulfill({contentType:'text/css',body:await readFile(name)});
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
  page.on('websocket', ws=>{ if (!ws.url().startsWith('ws://127.0.0.1:'+port+'/')) blocked.push('websocket'); });
  await page.goto(url);
  await page.locator('#ogeStatement').filter({hasText:/\S/}).waitFor();
  if(!keepTheory&&!new URLSearchParams(query).has('quest')){
    const theory=page.locator('dialog.oge-activity[data-kind="theory"][open]');
    await theory.locator('[data-theory="skip"]').click();
    await theory.waitFor({state:'hidden'});
  }
  for(const id of ['boardToolbar','sessionPanel','lessonModal']) assert.equal(await page.locator('#'+id).count(),1,id);
  return page;
}
async function theoryFirst(n){
  const p=await visit(n,true,'',{keepTheory:true});
  try{
    await p.setViewportSize(n%2?{width:320,height:568}:{width:526,height:320});
    await p.emulateMedia({reducedMotion:'reduce'});
    const dlg=p.locator('dialog.oge-activity[data-kind="theory"][open]');
    const stage=dlg.locator('.oge-theory');
    await stage.waitFor();
    assert.equal(await stage.getAttribute('data-theory-page'),'1');
    assert.ok(await dlg.locator('svg').first().isVisible(),'first theory diagram is absent');
    assert.ok(await stage.evaluate(el=>{
      const bounds=el.closest('dialog').getBoundingClientRect();
      const controls=[...el.querySelectorAll('button,select')].filter(v=>v.getClientRects().length);
      return el.scrollWidth<=bounds.width+1&&controls.length>2&&controls.every(v=>{
        const r=v.getBoundingClientRect();return r.left>=bounds.left-1&&r.right<=bounds.right+1&&r.top>=bounds.top-1&&r.bottom<=bounds.bottom+1;
      });
    }),'theory controls are clipped');
    const makeNext=dlg.locator('[data-theory="next"]');
    await makeNext.press('Enter');
    await dlg.locator('.oge-theory[data-theory-page="2"]').waitFor();
    await dlg.locator('[data-theory="prev"]').press('Enter');
    await dlg.locator('.oge-theory[data-theory-page="1"]').waitFor();
    await dlg.locator('[data-theory="skip"]').tap();
    await dlg.waitFor({state:'hidden'});
    await p.locator('#ogeTheory:focus').waitFor();
    await p.reload();
    await p.locator('#ogeStatement').filter({hasText:/\S/}).waitFor();
    const seen=await p.evaluate(()=>{
      const {appId}=JSON.parse(document.querySelector('#ogeData').textContent);
      return localStorage.getItem(appId+':slideshow-v2:theory-intro-v1');
    });
    assert.equal(seen,'true');
    assert.equal(await dlg.count(),0,'theory reopened after explicit transition to tasks');
    await p.locator('#ogeTheory').press('Enter');
    await dlg.waitFor();
    await p.keyboard.press('Escape');
    await dlg.waitFor({state:'hidden'});
    await p.locator('#ogeTheory:focus').waitFor();
  }finally{await p.context().close();}
}
async function referencePanel(n,width,height){
  const p=await visit(n,true,'',{keepTheory:true});
  try{
    await p.setViewportSize({width,height});
    await p.emulateMedia({reducedMotion:'reduce'});
    const reference=p.locator('dialog.oge-reference[open]');
    const theory=p.locator('dialog.oge-activity[data-kind="theory"][open]');
    await theory.locator('[data-theory=next]').tap();
    const current=theory.locator('.oge-theory[data-theory-page="2"]');
    await current.locator('[data-theory=reference]').tap();
    const pages=reference.locator('[data-reference=page]'),image=reference.locator('img.or-ref-page');
    const page=(i,zoom)=>reference.locator('[data-reference-page="'+i+'"][data-reference-zoom="'+zoom+'"]');
    await pages.and(p.locator(':focus')).waitFor();
    await page(1,100).waitFor();
    const sheet=await image.evaluate(async el=>{await el.decode();return [new URL(el.src).pathname,el.naturalWidth,el.naturalHeight,el.offsetWidth];});
    assert.ok(sheet[0].endsWith('/algebra.svg')&&sheet[1]>sheet[2]&&sheet[3]>50,'missing original algebra spread');
    assert.equal(await reference.locator('math, table').count(),0,'materials must not recreate formulas');
    await reference.locator('[data-reference=zoom-in]').press('Enter');
    await page(1,125).waitFor();
    assert.ok(await image.evaluate(el=>el.offsetWidth)>sheet[3]*1.1,'zoom did not enlarge original page');
    await pages.selectOption('2');
    await page(2,125).waitFor();
    assert.ok(await image.evaluate(async el=>{await el.decode();return new URL(el.src).pathname.endsWith('/geometry.svg');}));
    await reference.locator('[data-reference=zoom-reset]').press('Enter');
    await page(2,100).waitFor();
    assert.ok(await reference.evaluate(dialog=>{
      const r=dialog.getBoundingClientRect(),scroll=dialog.querySelector('.or-ref-viewport');
      return r.right<=innerWidth+.5&&r.bottom<=innerHeight+.5&&scroll.clientWidth>50&&scroll.clientHeight>45;
    }),'reference exceeds the viewport');
    await p.keyboard.press('Escape');
    await reference.waitFor({state:'hidden'});
    await current.locator('[data-theory=reference]:focus').waitFor();
    await theory.locator('[data-theory=skip]').tap();
    await theory.waitFor({state:'hidden'});
    const input=p.locator('#ogeInput'), slide=await p.locator('#ogeSlideCount').textContent();
    if(n===19)await p.locator('[data-oge-choice="1"]').tap();
    else await input.fill('17');
    const draft=await input.inputValue();
    await p.locator('#ogeReference').tap();
    await reference.locator('[data-reference=close]').tap();
    await reference.waitFor({state:'hidden'});
    await p.locator('#ogeReference:focus').waitFor();
    assert.equal(await input.inputValue(),draft);
    assert.equal(await p.locator('#ogeSlideCount').textContent(),slide);
  }finally{await p.context().close();}
}
async function worksheetSounds(){
  const p=await visit(18,true,'',{keepTheory:true,observeAudio:true});
  try{
    await p.setViewportSize({width:320,height:568});
    const theory=p.locator('dialog.oge-activity[data-kind="theory"][open]');
    await theory.waitFor();
    const sound=p.locator('#ogeSheetSound'),input=p.locator('#ogeInput');
    const count=()=>p.evaluate(()=>({...window.ogeSoundCalls}));
    assert.equal(await sound.getAttribute('aria-pressed'),'true');
    assert.deepEqual(await count(),{contexts:0,notes:0},'theory autoplayed before a gesture');
    await theory.locator('[data-theory="skip"]').evaluate(el=>el.click());
    await theory.waitFor({state:'hidden'});
    assert.deepEqual(await count(),{contexts:0,notes:0},'synthetic click unlocked audio');
    await input.fill('999999');await input.press('Enter');
    await p.waitForFunction(()=>window.ogeSoundCalls.notes===2);
    assert.deepEqual(await count(),{contexts:1,notes:2});
    await sound.tap();
    assert.equal(await sound.getAttribute('aria-pressed'),'false');
    await input.press('Enter');
    assert.deepEqual(await count(),{contexts:1,notes:2});
    for(const [launch,mode] of [['#ogeQuest','quest'],['#ogeDrive','race']]){
      await p.locator(launch).tap();
      const dlg=p.locator('dialog.oge-activity[data-kind="'+mode+'"][open]');
      const control=key=>dlg.locator('[data-'+mode+'="'+key+'"]');
      await control('sound').waitFor();
      assert.equal(await control('sound').getAttribute('aria-pressed'),'false','saved mute was ignored');
      assert.equal(await control('music').getAttribute('aria-pressed'),'false');
      await control('close').tap();await dlg.waitFor({state:'hidden'});
    }
    await p.reload();
    await input.waitFor();
    assert.equal(await sound.getAttribute('aria-pressed'),'false');
    await input.fill('999999');await input.press('Enter');
    assert.deepEqual(await count(),{contexts:0,notes:0},'muted reload unlocked audio');
    await sound.tap();
    assert.equal(await sound.getAttribute('aria-pressed'),'true');
    await p.waitForFunction(()=>window.ogeSoundCalls.notes===2);
    assert.deepEqual(await count(),{contexts:1,notes:2});
  }finally{await p.context().close();}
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
async function acrossWorksheet(t,a,b,n) {
  const page='#ogePageInk';
  const s=await t.locator('#ogeStatement').boundingBox(), f=await t.locator('#ogeInk').boundingBox(), d=await t.locator('#ogePadInk').boundingBox();
  const x=d.x+d.width*.6, y=d.y+d.height*.44;
  await click(t,'[data-board-tool=pen]');
  await t.mouse.move(s.x+s.width*.38,s.y+s.height*.54);
  await t.mouse.down();
  try{
    await t.mouse.move(f.x+f.width*.56,f.y+f.height*.45,{steps:10});
    await t.mouse.move(x,y,{steps:12});
    await Promise.all([t,a,b].map(p=>ink(p,1,page)));
    const line=await t.locator(page+' path').boundingBox();
    assert.ok(line.y<s.y+s.height && line.x+line.width>=x-2,'stroke clipped at the figure boundary');
  }finally{await t.mouse.up();}
  await click(t,'[data-oge-seat=B]');
  assert.equal(await t.locator('[data-oge-seat=B]').getAttribute('aria-pressed'),'true');
  await click(t,'[data-oge-seat=A]');
  await ink(t,1,page);
  if(n===18)await download(a,1);
  await click(t,'[data-board-tool=eraser]');
  await t.mouse.click(x,y);
  await Promise.all([t,a,b].map(p=>ink(p,0,page)));
  await click(t,'[data-board-tool=cursor]');
  await click(a,'[data-board-tool=pen]');
  await a.mouse.click(s.x+s.width*.4,s.y+s.height*.49);
  await Promise.all([a,t].map(p=>ink(p,1,page)));
  assert.deepEqual(await paths(b,page),[],'classmate got private statement ink');
  await click(a,'#boardUndo');
  await Promise.all([a,t].map(p=>ink(p,0,page)));
  await click(a,'[data-board-tool=cursor]');
}
async function emulatorRules(write){
  const res=await fetch(base+'/.settings/rules.json?ns='+ns,{
    method:'PUT',body:JSON.stringify({rules:{'.read':true,'.write':write}}),
    headers:{Authorization:'Bearer owner','Content-Type':'application/json'},signal:AbortSignal.timeout(6000)
  });
  assert.equal(res.status,200,'could not set local emulator rules');
}
async function worksheetErase(t,a,b,other){
  const layer='#ogePageInk', zones=[layer,'#ogeInk','#ogePadInk'];
  const count=(p,num)=>Promise.all(zones.map(z=>ink(p,num,z)));
  const lay=async(p)=>{await draw(p,'#ogeStatement',.26);await draw(p,'#ogeInk',.32);await draw(p,'#ogePadInk',.57);};
  const openClear=async p=>{
    await click(p,'#boardClear');
    assert.equal(await p.locator('#ogeDialog[open]').count(),0,'clear opens no confirmation');
  };
  const pick=slot=>click(t,'[data-oge-seat='+slot+']');
  async function eraseStroke(p,z,fraction){
    const r=await p.locator(z).boundingBox();
    await click(p,'[data-board-tool=eraser]');
    await p.mouse.click(r.x+r.width*.5,r.y+r.height*fraction);
    await click(p,'[data-board-tool=cursor]');
  }
  await pick('A');await click(t,'#ogeNext');await Promise.all([t,a,b].map(p=>source(p,other)));
  await draw(a,'#ogePadInk',.45);await ink(t,1);const adjacent=await paths(a);
  await click(t,'#ogePrev');await ink(a,2);
  // Start with a blank current slide (the existing exercise leaves one shared pad stroke).
  await openClear(t);await count(t,0);
  await pick('B');await openClear(t);await count(t,0);await pick('A');
  await Promise.all([lay(a),lay(b)]);await count(a,1);await count(b,1);await count(t,1);
  const aBefore=await paths(a,layer), bBefore=await paths(b,layer);
  await draw(t,'#ogeStatement',.72);await ink(a,2,layer);await ink(b,2,layer);
  await eraseStroke(a,'#ogeStatement',.78);await ink(a,2,layer);
  await eraseStroke(t,'#ogeStatement',.32);await ink(a,1,layer);await ink(t,1,layer);await ink(b,2,layer);
  assert.ok(!(await paths(a,layer)).includes(aBefore[0]));assert.ok((await paths(b,layer)).includes(bBefore[0]));
  const answer=a.locator('#ogeInput'),progress=a.locator('#ogeProgressBar');
  const approved=(await a.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent).tasks[0].answers[0]));
  await answer.fill(approved);await click(a,'#ogeCheck');assert.equal(await progress.evaluate(el=>el.value),1);
  await draw(a,'#ogeStatement',.27);
  for(const z of zones)await ink(a,z===layer?2:1,z);
  await openClear(a);await ink(a,1,layer);await ink(a,0,'#ogeInk');await ink(a,0,'#ogePadInk');
  assert.equal(await answer.inputValue(),approved);
  assert.equal(await progress.evaluate(el=>el.value),1);
  await lay(a);await ink(a,2,layer);await ink(t,2,layer);
  // Deny tombstones for exactly the selected pupil's three current marks in
  // this isolated emulator. The teacher's shared mark can still be removed.
  const {appId}=await t.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent));
  const [{epoch,id:page},{A:member}]=await Promise.all([db(appId,'/meta'),db(appId,'/seats')]);
  const subtree='/slidePupilInk/'+member+'/'+epoch;
  const pupilMarks=async()=>Object.values(await db(appId,subtree)||{}).filter(r=>r.surface.startsWith(page+'__')&&!r.deleted);
  await until(async()=>{const list=await pupilMarks();return list.length===3&&list.every(r=>r.done);},'three durable pupil marks');
  const before=await pupilMarks();
  const tests=before.map(({id})=>['sharedGuides',appId,'slideSessionV2','slidePupilInk',member,epoch,id,'deleted']
    .reduce((expr,key)=>expr+'.child('+JSON.stringify(key)+')','newData')+'.val() != true');
  await emulatorRules(tests.join(' && '));
  try{
    await openClear(t);
    await t.locator('#ogeResult').filter({hasText:'Часть пометок не удалось удалить.'}).waitFor();
    await count(a,1);await count(t,1);await count(b,1);
    assert.deepEqual(await pupilMarks(),before,'denied marks changed in the emulator');
  }finally{await emulatorRules(true);}
  await openClear(t);
  await count(t,0);await count(a,0);await count(b,1);
  await pick('B');await count(t,1);await openClear(t);await count(t,0);await count(b,0);
  assert.equal(await answer.inputValue(),approved);
  assert.equal(await progress.evaluate(el=>el.value),1);
  await click(t,'#ogeNext');await Promise.all([t,a,b].map(p=>source(p,other)));
  await ink(a,1);assert.deepEqual(await paths(a),adjacent,'clear changed an adjacent slide');
  await click(a,'#boardUndo');await ink(a,0); // Restore the adjacent slide for the existing PDF scenario.
  console.log('OGE 18: eraser A/B, one-tap clear in 3 zones (teacher and pupil), denied write, answers and adjacent slide passed');
}
async function pickRebuild(t,a,b){
  await click(t,'[data-oge-seat=A]');
  await draw(t,'#ogePadInk',.21);await draw(a,'#ogePadInk',.47);await draw(b,'#ogePadInk',.65);
  await ink(t,2);await click(t,'[data-oge-seat=B]');await ink(t,2);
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
async function download(p,pages,teacher=false,all=false) {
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
}
async function lesson(n) {
  const t=await visit(n),a=await visit(n),b=await visit(n);
  const {appId,tasks}=await t.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent));
  const other=tasks.find(x=>x.prototypeId!==tasks[0].prototypeId);
  try{
    await host(t);await student(a,1);await student(b,2);
    await t.locator('#ogeRoster').filter({hasText:'3 онлайн'}).waitFor();
    assert.equal((await db(appId,'/meta')).id,tasks[0].id);
    const seats=await db(appId,'/seats');
    assert.ok(seats.A && seats.B && seats.A!==seats.B);
    await acrossWorksheet(t,a,b,n);
    await draw(t,'#ogePadInk',.21,()=>Promise.all([ink(a,1),ink(b,1)]));
    await draw(a,'#ogePadInk',.47);
    await ink(t,2);
    const left=await paths(t);
    await draw(b,'#ogePadInk',.65);
    await ink(b,2);
    await click(t,'[data-oge-seat=B]');
    await ink(t,2);
    const right=await paths(t);
    assert.equal(right.filter(id=>left.includes(id)).length,1,'teacher alone is shared');
    assert.deepEqual(await paths(a),left);
    assert.deepEqual(await paths(b),right);
    if(n===18){
      for(const [page,id] of [[t,'#ogeDrive'],[a,'#ogeFormulas'],[b,'#ogeQuest']]){
        await click(page,id);
        await page.locator('.oge-activity[open]').waitFor();
        await page.keyboard.press('Control+z');
        await page.keyboard.press('Escape');
        await page.locator('.oge-activity').waitFor({state:'hidden'});
      }
      assert.equal((await db(appId,'/meta')).id,tasks[0].id);
      assert.deepEqual(await paths(t),right);
      assert.deepEqual(await paths(a),left);
      assert.deepEqual(await paths(b),right);
    }
    await click(t,'#ogeNext');
    await Promise.all([t,a,b].map(p=>source(p,other)));
    await Promise.all([t,a,b].map(p=>ink(p,0)));
    await click(t,'#ogePrev');
    await Promise.all([t,a,b].map(p=>ink(p,2)));
    assert.deepEqual(await paths(a),left);
    assert.deepEqual(await paths(b),right);
    await download(a,1);
    await download(t,2,true);
    await download(t,tasks.length,true,true);
    assert.equal((await db(appId,'/meta')).id,tasks[0].id,'export changed the lesson slide');
    if(n===18){
      // Reassign seat A without exposing the previous pupil's annotations.
      await worksheetErase(t,a,b,other);
      await click(t,'#ogePrev');await Promise.all([t,a,b].map(p=>source(p,tasks[0])));
      await pickRebuild(t,a,b);
      await click(a,'#ogeRoom');
      await a.getByRole('button',{name:'Выйти из урока',exact:true}).click();
      await until(async()=>!(await db(appId,'/seats')).A,'A released');
      await click(t,'[data-oge-seat=A]');
      await ink(t,1);
      await t.locator('#ogeRoster').filter({hasText:'2 онлайн'}).waitFor();
      await download(t,2,true); // Teacher retains former A's notes in this lesson.
      const replacement=await visit(n);
      try{
        await student(replacement,3,'A');
        await ink(replacement,1);
        assert.notEqual((await db(appId,'/seats')).A,seats.A);
        await ink(t,1);
      }finally{await replacement.context().close();}
      await click(t,'[data-oge-seat=B]');
      await ink(t,2);
    }
    await click(b,'#boardUndo');
    await ink(t,1);
    if(n!==18)await ink(a,2);

    console.log('OGE '+n+': shared teacher ink, separate A/B, live navigation and PDFs passed');
  }catch(e){
    for(const p of [t,a,b]) console.error(await p.evaluate(()=>['#ogeRoom','#lessonMessage','#ogeResult','#ogeRoster'].map(id=>document.querySelector(id)?.textContent)));
    throw e;
  }finally{await Promise.all([t,a,b].map(p=>p.context().close()));}
}
async function matchPairs(p) {
  await p.locator('#ogeFormulas').tap();
  const game=p.locator('.fm-game');
  await game.waitFor();
  const keys=side=>game.locator('.fm-card[data-side="'+side+'"]').evaluateAll(els=>els.map(el=>el.dataset.pair));
  const left=await keys('left'),right=await keys('right');
  assert.equal(left.length,4);
  assert.equal(new Set(left).size,4);
  assert.deepEqual([...right].sort(),[...left].sort());
  assert.ok(await game.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'clipped formula matching board');
  assert.doesNotMatch(await game.locator('.fm-card').allTextContents().then(c=>c.join(' ')),/\$|\\[A-Za-z]+|\*\*/);
  const card=(side,key)=>game.locator('.fm-card[data-side="'+side+'"][data-pair="'+key+'"]');
  await p.keyboard.press('Control+z');
  const anchor=card('left',left[0]), wrong=card('right',left[1]), good=card('right',left[0]);
  await anchor.tap();
  await wrong.tap();
  assert.equal(await game.getAttribute('data-state'),'wrong');
  assert.equal(await game.getAttribute('data-count'),'0');
  assert.equal(await anchor.getAttribute('aria-pressed'),'true');
  assert.equal(await game.locator('.fm-wrong:focus').count(),1);
  assert.equal(await game.locator('.fm-wrong[aria-pressed="true"]').count(),0);
  assert.equal(await game.locator('.fm-status').textContent(),'Не совпало. Ищи другую справа.');
  for(let i=0;i<4&&!(await good.evaluate(el=>el.matches(':focus')));i++)await p.keyboard.press('ArrowDown');
  assert.ok(await good.evaluate(el=>el.matches(':focus')));
  for(const [i,key] of left.entries()){
    if(i===0){
      await p.keyboard.press('Space'); // No need to select the original again.
    }else if(i===1){
      await card('left',key).dragTo(card('right',key));
    }else{
      await card('left',key).tap();
      await card('right',key).tap();
    }
    assert.equal(await game.getAttribute('data-count'),String(i+1));
  }
  assert.equal(await game.getAttribute('data-state'),'complete');
  await game.locator('.fm-next').tap();
  assert.equal(await game.getAttribute('data-count'),'0');
  await formulaCancel(p,game,card,left);
  await p.keyboard.press('Escape');
  await p.locator('.oge-activity').waitFor({state:'hidden'});
  await click(p,'#ogeFormulas');
  await click(p,'.oge-activity-close');
  await p.locator('#ogeFormulas:focus').waitFor();
}
async function formulaCancel(p,game,card,keys){
  const anchor=card('right',keys[0]), drag=card('left',keys[1]);
  await anchor.press('Enter');
  await card('left',keys[2]).press('Space');
  assert.equal(await game.locator('.fm-status').textContent(),'Не совпало. Ищи другую слева.');
  const rect=await drag.boundingBox();
  await drag.evaluate(el=>el.addEventListener('pointerdown',e=>el.dataset.testPointer=e.pointerId,{once:true}));
  const x=rect.x+rect.width/2,y=rect.y+rect.height/2;
  await p.mouse.move(x,y);await p.mouse.down();
  try{
    await p.mouse.move(x+18,y,{steps:2});
    await game.locator('.fm-lines [data-link="preview"]').waitFor({state:'attached'});
    await drag.dispatchEvent('pointercancel',{pointerId:Number(await drag.getAttribute('data-test-pointer'))});
  }finally{await p.mouse.up();}
  assert.equal(await game.locator('.fm-drag, .fm-hover, .fm-lines [data-link="preview"]').count(),0);
  assert.equal(await anchor.getAttribute('aria-pressed'),'true');
  assert.equal(await game.getAttribute('data-count'),'0');
  await anchor.tap();
  assert.equal(await game.getAttribute('data-state'),'ready');
  assert.equal(await game.locator('[aria-pressed="true"], .fm-wrong').count(),0);
}
async function fuelRace(p,n,tasks){
  // One complete route runs in real time. For the other guides advance the
  // browser clock, including every animation frame, not the game's state.
  const realTime=n===15;
  if(!realTime) await p.clock.install();
  await click(p,'#ogeDrive');
  const race=p.locator('.oge-activity [data-race-state]');
  const state=(value,timeout=20000)=>p.locator('.oge-activity [data-race-state="'+value+'"]').waitFor({timeout});
  const field=name=>race.locator('[data-race="'+name+'"]');
  const station=()=>race.getAttribute('data-race-station');
  const distance=()=>race.getAttribute('data-race-distance').then(Number);
  let driveMs=0;
  async function drive(leg){
    await state('driving');
    const start=Date.now();
    if(!realTime)await p.clock.runFor(30000);
    else if(leg===1){
      // Check the signs and the actual penalty on the speedometer, not
      // just the final number of obstacle zones.
      await race.locator('.ogr-nav').filter({hasText:/Брод.*40/}).waitFor();
      await p.waitForFunction(()=>{
        const el=document.querySelector('[data-race-result="slow"]');
        return el && Number(el.querySelector('.ogr-dash b').textContent)<40;
      });
      await race.locator('.ogr-nav').filter({hasText:/Грязь.*50/}).waitFor();
      await p.locator('[data-race-result="clean"]').waitFor();
    }
    await state(leg===4?'finished':'question',45000);
    driveMs+=Date.now()-start;
    assert.equal(await distance(),[280,600,960,1280][leg-1]);
    // Continuous gas loses speed in the ford and clears the following mud.
    assert.equal(await race.getAttribute('data-race-crossed'),String(leg*2));
    assert.equal(await race.getAttribute('data-race-clean'),String(leg));
  }
  const prompt=race.getByRole('dialog',{name:'Выйти из заезда?'});
  const confirmExit=async()=>{
    await prompt.waitFor();
    assert.ok(await field('stay').evaluate(el=>el===document.activeElement));
    assert.equal(await race.locator('[data-held]').count(),0);
    for(const name of ['stay','leave']){
      const box=await field(name).boundingBox(),view=p.viewportSize();
      assert.ok(box && box.width>=44 && box.height>=44 && box.x>=0 && box.y>=0 &&
        box.x+box.width<=view.width && box.y+box.height<=view.height,'inaccessible exit action: '+name);
    }
  };
  await state('ready');
  for(const name of ['music','sound']){
    const control=field(name);
    assert.equal(await control.getAttribute('aria-pressed'),String(name==='sound'));
    assert.ok(await control.evaluate(el=>{
      const {x,y,width,height}=el.getBoundingClientRect();
      return width>=44 && height>=44 && el.contains(document.elementFromPoint(x+22,y+22));
    }),'inaccessible race audio: '+name);
  }
  await field('sound').tap();
  assert.equal(await field('sound').getAttribute('aria-pressed'),'false');
  await field('sound').tap();
  await field('music').press('Enter');
  assert.equal(await field('sound').getAttribute('aria-pressed'),'true');
  assert.equal(await field('music').getAttribute('aria-pressed'),'true');
  await field('music').press('Space');
  assert.equal(await field('music').getAttribute('aria-pressed'),'false');
  assert.equal(await field('sound').getAttribute('aria-pressed'),'true');
  await field('music').tap();
  await p.keyboard.press('p');
  await state('paused');
  await p.keyboard.press('Escape');
  await confirmExit();
  await p.keyboard.press('Escape');
  await prompt.waitFor({state:'hidden'});
  await state('paused');
  await p.keyboard.press('p');
  await state('ready');
  assert.ok(await race.locator('.ogr-intro').isVisible());
  await p.keyboard.press('Meta+z');
  // A real held touch, not a synthetic click. Release only after the station
  // has stopped the vehicle. The remaining legs use the keyboard.
  const touch=await p.context().newCDPSession(p);
  const r=await field('gas').boundingBox();
  assert.ok(r && r.width>=44 && r.height>=44,'touch pedal is too small');
  await touch.send('Input.dispatchTouchEvent',{type:'touchStart',touchPoints:[{x:r.x+r.width/2,y:r.y+r.height/2}]});
  try{await drive(1);}
  finally{await touch.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});await touch.detach();}
  assert.notEqual(await field('answer').getAttribute('aria-invalid'),'true','releasing gas submitted the question');
  const seen=new Set();
  for(let i=0;i<3;i++){
    const current=race.locator('[data-bank-id]');
    const id=await current.getAttribute('data-bank-id'),task=tasks.find(t=>t.id===id);
    assert.ok(task && !seen.has(id),'each fill-up requires a distinct bank task: '+id);
    seen.add(id);
    assert.ok((await current.textContent()).includes(task.sourceId),'missing bank reference');
    if(n===19)assert.equal(await current.locator('li').count(),3);
    else assert.ok(await current.locator('svg').isVisible(),'missing race diagram');
    assert.doesNotMatch(await current.textContent(),/\$|\\[A-Za-z]+|\*\*/);
    const stopped=await distance();
    assert.ok(stopped>0);
    const answer=field('answer'),correct=task.answers[0];
    const feedback=race.locator('.ogr-ticket form [role="status"]');
    if(i===0){
      await answer.press('Enter');
      assert.equal(await feedback.textContent(),'Сначала введи ответ.');
      await answer.fill(n===19?'1,3':'3:2');
      await answer.press('Enter');
      assert.equal(await feedback.textContent(),n===19?'Цифры 1–3 подряд, без запятых и повторов.':'Введи число или дробь через «/».');
      assert.ok(await answer.evaluate(el=>el===document.activeElement && el.selectionStart===0 && el.selectionEnd===el.value.length));
      assert.equal(await answer.getAttribute('aria-invalid'),'true');
      assert.equal(await race.getAttribute('data-race-state'),'question');
      assert.equal(await station(),'0');
      assert.equal(await race.locator('meter').evaluate(el=>el.value),0,'malformed answer refilled the car');
      assert.equal(await distance(),stopped,'malformed answer moved the car');
    }
    await answer.fill(correct==='1'?'2':'1');
    await field('check').click();
    assert.match(await feedback.textContent(),/^Пока неверно\./);
    await p.keyboard.press('ArrowRight');
    assert.equal(await race.getAttribute('data-race-state'),'question');
    assert.equal(await station(),String(i));
    assert.equal(await race.locator('meter').evaluate(el=>el.value),0,'wrong answer refilled the car');
    assert.equal(await answer.getAttribute('aria-invalid'),'true');
    assert.equal(await distance(),stopped,'wrong answer moved the car');
    if(i===1){
      const draft=await answer.inputValue();
      await answer.press('Escape');
      await confirmExit();
      await p.keyboard.press('Escape');
      await prompt.waitFor({state:'hidden'});
      assert.ok(await answer.evaluate(el=>el===document.activeElement));
      await field('close').click();
      await confirmExit();
      await field('stay').click();
      await state('question');
      assert.equal(await current.getAttribute('data-bank-id'),id);
      assert.equal(await answer.inputValue(),draft);
      assert.equal(await answer.getAttribute('aria-invalid'),'true');
      for(const name of ['music','sound'])assert.equal(await field(name).getAttribute('aria-pressed'),'true');
      assert.equal(await distance(),stopped);
      assert.equal(await station(),'1');
    }
    await answer.fill(correct.replace('.',','));
    await answer.press('Enter');
    await p.locator('[data-race-station="'+(i+1)+'"]').waitFor();
    assert.ok(await race.locator('meter').evaluate(el=>el.value>0),'correct answer did not refill the car');
    if(i===0){
      await p.keyboard.press('p');
      await state('paused');
      await field('resume').click();
      await state('driving');
    }
    await p.keyboard.down('ArrowRight');
    try{
      await p.waitForFunction(d=>Number(document.querySelector('[data-race-distance]')?.dataset.raceDistance)>d,stopped);
      if(i===0){
        await p.keyboard.press('Escape');
        await confirmExit();
        const frozen=()=>race.evaluate(el=>[el.dataset.raceDistance,el.querySelector('meter').value,el.querySelector('.ogr-dash b').textContent]);
        const snapshot=await frozen();
        await p.keyboard.press('p');
        await sleep(180);
        assert.deepEqual(await frozen(),snapshot);
        await p.keyboard.up('ArrowRight');
        await field('stay').click();
        await state('driving');
        await p.keyboard.down('ArrowRight');
      }
      await drive(i+2);
    } finally {await p.keyboard.up('ArrowRight');}
  }
  assert.equal(await station(),'3');
  if(realTime)assert.ok(driveMs>=60000,'full throttle should require at least a minute, excluding questions');
  console.log('OGE '+n+': 1280 m, 8 obstacles, 3 refuels; '+(realTime?Math.round(driveMs/1000)+' s driving':'virtual clock'));
  await p.keyboard.press('Escape');
  await p.locator('#ogeDrive:focus').waitFor();
  await click(p,'#ogeDrive');
  await state('ready');
  assert.equal(await station(),'0');
  for(const name of ['music','sound'])assert.equal(await field(name).getAttribute('aria-pressed'),String(name==='sound'));
  await field('close').click();
  await p.locator('#ogeDrive:focus').waitFor();
  await click(p,'#ogeDrive');
  await state('ready');
  await p.keyboard.press('ArrowRight');
  await state('driving');
  await field('close').click();
  await confirmExit();
  await field('leave').click();
  await p.locator('#ogeDrive:focus').waitFor();
  assert.equal(await p.locator('dialog[open]').count(),0);
}
async function quest(p,n,tasks){
  const dialog=p.locator('dialog.oge-activity[open]');
  const host=dialog.locator('[data-quest-state]');
  const field=name=>host.locator('[data-quest="'+name+'"]');
  const state=name=>dialog.locator('[data-quest-state="'+name+'"]').waitFor();
  const count=async expected=>assert.equal(await host.getAttribute('data-quest-solved'),String(expected));
  const answers=field('answer'), seen=new Map();
  const claimHints=n===19?(await import('../shared/interactive/v1/oge-quest-claims.js')).questClaimHints:null;
  const choice=(kind,i)=>field('claim-'+kind).and(host.locator('[data-claim="'+i+'"]'));
  async function noSpoilers(){
    assert.equal(await field('claim-explain').count(),0);
    assert.equal(await host.locator('.gq-explain').count(),0);
  }
  async function openClaimPicker(){
    await field('hint').tap();
    assert.equal(await field('hint').getAttribute('aria-expanded'),'true');
    assert.equal(await field('claim-hint').count(),3);
    assert.ok(await choice('hint',1).evaluate(el=>el===document.activeElement));
    assert.equal(await host.locator('.gq-claim-copy').textContent(),'');
    await noSpoilers();
  }
  async function checkClaimReview(t){
    const lines=t.explain.trim().split(/\r?\n(?=[ \t]*\d+[.)][ \t]+)/);
    const tabs=field('claim-explain'), active=host.getByRole('tabpanel');
    assert.equal(await tabs.count(),3);
    async function selected(i){
      assert.equal(await active.count(),1,'only one post-answer explanation may be visible');
      const tab=choice('explain',i);
      assert.equal(await tab.getAttribute('aria-selected'),'true');
      assert.equal(await tab.getAttribute('aria-controls'),await active.getAttribute('id'));
      assert.ok(await tab.evaluate(el=>el===document.activeElement && el.tabIndex===0));
      const actual=(await active.textContent()).trim();
      const expected=lines[i-1].trim().split('$')[0].trim();
      assert.ok(actual.startsWith(expected),t.id+' explanation '+i+': '+actual.slice(0,100));
      assert.doesNotMatch(actual,/\$|\\[a-zA-Z]+|\*\*/);
    }
    await selected(1);
    await choice('explain',1).press('ArrowRight'); await selected(2);
    await choice('explain',2).press('End'); await selected(3);
    await choice('explain',3).press('Home'); await selected(1);
    await choice('explain',1).press('ArrowLeft'); await selected(3);
    await choice('explain',2).tap(); await selected(2);
    await checkLayout();
  }
  const snapshot=()=>p.evaluate(()=>{
    const root=JSON.parse(document.querySelector('#ogeData').textContent).appId+':slideshow-v2';
    return ['solved','drafts','page'].map(key=>localStorage.getItem(root+':'+key));
  });
  const before=await snapshot();
  async function checkLayout(){
    const issues=await host.evaluate(el=>{
      const failures=[], modal=el.closest('dialog');
      if(!modal.matches(':modal')||!modal.contains(document.activeElement))failures.push('focus outside modal');
      for(const node of [modal,el,...el.querySelectorAll('[data-bank-id]')]){
        if(node.scrollWidth>node.clientWidth+1)failures.push(node.className+' overflow '+node.scrollWidth+'/'+node.clientWidth);
      }
      return failures;
    });
    assert.deepEqual(issues,[],n+' '+p.viewportSize().width+' quest: '+issues.join('; '));
  }
  async function solve(t,movePawn=false){
    await answers.fill(t.answers[0].replace('.',','));
    await answers.press('Enter');
    await state('cleared');
    if(n===19)await checkClaimReview(t);
    else assert.ok((await host.locator('.gq-explain').textContent()).trim(),'missing explanation');
    if(movePawn)await host.locator('.gq-path .gq-mascot').dragTo(host.locator('.gq-flag'));
    else await field('next').tap();
  }
  const soundState=async(enabled)=>{
    assert.equal(await field('music').getAttribute('aria-pressed'),'false','music must be opt-in');
    assert.equal(await field('sound').getAttribute('aria-pressed'),String(enabled));
  };
  await p.locator('#ogeQuest').tap();
  await state('intro');
  await soundState(true);
  await checkLayout();
  await field('music').tap();
  assert.equal(await field('music').getAttribute('aria-pressed'),'true');
  await field('music').tap();
  await field('sound').tap();
  await soundState(false);
  await p.keyboard.press('Control+z');
  await field('start').tap();
  let skipped;
  for(let i=0;i<3;i++){
    await state('question');
    if(i===1)await p.setViewportSize({width:526,height:320});
    if(i===2)await p.setViewportSize({width:1440,height:900});
    const card=host.locator('[data-bank-id]');
    const id=await card.getAttribute('data-bank-id');
    const t=tasks.find(t=>t.id===id);
    assert.ok(t&&!seen.has(id),'expected distinct bank card in quest: '+id);
    seen.set(id,{id,sourceId:t.sourceId,statement:await card.locator('.ogr-question-text').textContent()});
    assert.doesNotMatch(await card.textContent(),/\$|\\[a-zA-Z]+|\*\*/);
    if(n===19){
      assert.equal(await card.locator('li').count(),3);
      await noSpoilers();
      assert.equal(await field('zoom').count(),0,'claim tasks lack drawings');
    }else{
      const svg=card.locator('.ogr-question-diagram > svg');
      assert.ok(await svg.isVisible(),'missing quest diagram '+id);
      if(i<2){
        const draft='5,5', trigger=field('zoom');
        const original=await svg.elementHandle();
        const view=host.locator('dialog.gq-zoom[open]');
        await answers.fill(draft);
        if(i===0)await trigger.press('Enter');
        else await trigger.tap();
        await view.waitFor();
        assert.ok(await view.evaluate(el=>el.matches(':modal')));
        assert.ok(await original.evaluate(el=>el.closest('dialog')?.matches('.gq-zoom[open]')),'zoom must reuse the original drawing');
        assert.equal(await view.locator('svg').count(),1);
        assert.equal(await card.locator('svg').count(),0);
        await field('zoom-close').and(p.locator(':focus')).waitFor();
        if(i===0)await p.keyboard.press('Escape');
        else await field('zoom-close').tap();
        await view.waitFor({state:'detached'});
        await trigger.and(p.locator(':focus')).waitFor();
        assert.ok(await original.evaluate(el=>el.parentElement.matches('.ogr-question-diagram')));
        assert.equal(await card.getAttribute('data-bank-id'),id);
        assert.equal(await answers.inputValue(),draft);
        await original.dispose();
      }
    }
    await checkLayout();
    if(i===1){
      skipped=t;
      if(n===19){
        await openClaimPicker();
        const cues=claimHints(t.statement), cue=host.locator('.gq-claim-copy');
        assert.ok(cues&&cues.length===3,t.id+' should have three written cues');
        for(const i of [1,2]){
          await choice('hint',i).press('Enter');
          const text=(await cue.textContent()).trim();
          const expected=cues[i-1].split('$')[0].trim();
          assert.ok(text.startsWith(expected),t.id+' displays the wrong cue for claim '+i);
          assert.doesNotMatch(text,/\$|\\[a-zA-Z]+|\*\*/);
          assert.deepEqual(await field('claim-hint').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('aria-pressed'))),
            [1,2,3].map(j=>String(i===j)));
          await noSpoilers();
          await checkLayout();
        }
        await field('hint').tap();
        assert.equal(await cue.isVisible(),false);
      }
      await answers.fill('4');
      await field('skip').tap();
      await count(1);
      continue;
    }
    if(i===0){
      if(n===19){
        // Looking at the three choice buttons does not reveal help and must
        // not turn a later unaided solve into an assisted one.
        await openClaimPicker();
        await checkLayout();
        await field('hint').tap();
        assert.equal(await choice('hint',1).isVisible(),false);
        assert.equal(await field('hint').getAttribute('aria-expanded'),'false');
      }else{
        await field('hint').tap();
        assert.equal(await field('hint').getAttribute('aria-expanded'),'true');
        assert.ok(await host.locator('.gq-hint').isVisible());
        assert.ok((await host.locator('.gq-hint p').textContent()).trim());
        await field('hint').tap();
      }
      await answers.fill(t.answers.includes('1')?'2':'1');
      await field('check').tap();
      await state('question');
      await count(0);
      assert.equal(await answers.getAttribute('aria-invalid'),'true');
      assert.equal(await card.getAttribute('data-bank-id'),id);
    }
    if(n===19)await noSpoilers();
    await solve(t,i===2);
  }
  await state('finished');
  await count(2);
  const outcomes=()=>host.locator('.gq-review li').evaluateAll(nodes=>nodes.map(el=>el.dataset.result));
  assert.deepEqual(await outcomes(),[n===19?'solved':'assisted','skipped','solved']);
  assert.equal(await field('postcard').count(),0);
  await questDebrief(p,n,seen.values().next().value,2);
  await field('retry').click();
  await state('question');
  assert.equal(await host.locator('[data-bank-id]').getAttribute('data-bank-id'),skipped.id);
  assert.equal(await answers.inputValue(),'4','skipped draft was lost');
  if(n===19)await p.setViewportSize({width:526,height:320});
  await solve(skipped);
  await state('finished');
  await count(3);
  assert.deepEqual(await outcomes(),n===19?['solved','assisted','solved']:['assisted','solved','solved']);
  await questDebrief(p,n,seen.get(skipped.id),3);
  const photo={15:'madagascar',16:'lighthouse',17:'glider',18:'grid',19:'tiles'}[n];
  await field('postcard').tap();
  await state('postcard');
  const image=host.locator('.gq-photo img');
  await image.evaluate(el=>el.decode());
  assert.equal(await image.evaluate(el=>new URL(el.src).pathname.split('/').pop()),photo+'.webp');
  assert.ok(await image.evaluate(el=>el.naturalWidth>0&&el.alt.trim().length>0));
  await field('back').tap();
  await state('finished');
  await count(3);
  await field('replay').click();
  await state('question');
  await count(0);
  await field('music').click();
  await p.keyboard.press('Escape');
  await p.locator('#ogeQuest:focus').waitFor();
  await click(p,'#ogeQuest');
  await state('intro');
  await soundState(false);
  await field('sound').tap();
  await soundState(true);
  await field('close').click();
  await p.locator('#ogeQuest:focus').waitFor();
  assert.deepEqual(await snapshot(),before,'quest wrote worksheet answers or position');
  await p.setViewportSize({width:320,height:568});
}
async function questDebrief(p,n,task,solved){
  const original=p.viewportSize();
  await p.setViewportSize(solved===2?{width:526,height:320}:{width:320,height:568});
  const host=p.locator('dialog.oge-activity[open] [data-quest-state="finished"]');
  const rows=host.locator('.gq-review li'), pane=host.locator('dialog.gq-debrief[open]');
  const field=name=>host.locator('[data-quest="'+name+'"]');
  assert.equal(await field('review').count(),solved);
  assert.equal(await host.locator('[data-result="skipped"] button').count(),0);
  const trigger=rows.nth(solved===2?0:1).locator('button');
  const summary=await rows.allTextContents();
  const label=await trigger.locator('span').first().textContent();
  const detail='OGE '+n+' '+solved+'/3 debrief '+task.id+' «'+label+'»';
  const [sourceId,title]=label.split(' · ');
  assert.equal(sourceId,task.sourceId,detail+' source');
  assert.ok(title?.trim(),detail+' missing title');
  await trigger.press('Enter');
  await pane.waitFor();
  assert.equal(await pane.locator('[data-bank-id]').getAttribute('data-bank-id'),task.id,detail+' card');
  assert.equal(await pane.locator('.ogr-question-text').textContent(),task.statement,detail+' statement');
  assert.equal(await pane.locator('.gq-explain').count(),0);
  if(n!==19){
    await field('zoom').tap();
    await host.locator('dialog.gq-zoom[open] svg').waitFor();
    await p.keyboard.press('Escape');
    await field('zoom').and(p.locator(':focus')).waitFor();
  }
  await field('reveal').tap();
  assert.equal(await field('reveal').getAttribute('aria-expanded'),'true');
  if(n===19){
    const tabs=field('claim-explain');
    await tabs.first().press('End');
    assert.equal(await tabs.nth(2).getAttribute('aria-selected'),'true');
  }
  assert.ok((await pane.locator('.gq-explain:visible').textContent()).trim());
  assert.ok(await pane.evaluate(el=>[el,el.querySelector('.gq-debrief-content')].every(node=>
    node.scrollWidth<=node.clientWidth+1)&&el.scrollHeight<=el.clientHeight+1&&
    [...el.querySelectorAll('button')].every(b=>b.getBoundingClientRect().height>=44)));
  if(solved===2)await p.keyboard.press('Escape');
  else await field('review-back').tap();
  await trigger.and(p.locator(':focus')).waitFor();
  assert.deepEqual(await rows.allTextContents(),summary);
  assert.equal(await host.getAttribute('data-quest-solved'),String(solved));
  await p.setViewportSize(original);
}
const nextStates=(p,kind)=>{
  const dialog=p.locator('dialog.oge-activity[data-kind="'+kind+'"][open]');
  const host=dialog.locator('[data-'+kind+'-state]');
  return {
    dialog,host,
    action:name=>host.locator('[data-'+kind+'="'+name+'"]'),
    state:name=>dialog.locator('[data-'+kind+'-state="'+name+'"]').waitFor(),
  };
};
const nextQuestIDs=async p=>{
  const q=nextStates(p,'quest'), order=[];
  await q.action('start').click();
  for(let i=0;i<3;i++){
    await q.state('question');
    order.push(await q.host.locator('[data-bank-id]').getAttribute('data-bank-id'));
    await q.action('skip').click();
    assert.equal(await q.host.getAttribute('data-quest-solved'),'0');
  }
  await q.state('finished');
  assert.equal(new Set(order).size,3);
  return order;
};
async function nextStorage(p) {
  return p.evaluate(()=>{
    const app=JSON.parse(document.querySelector('#ogeData').textContent).appId;
    return Object.entries(localStorage).filter(([key])=>key.startsWith(app+':slideshow-v2')&&/:(?:solved|drafts|page|ink)(?::|$)/.test(key)).sort(([a],[b])=>a.localeCompare(b));
  });
}
async function sharedRoute({live=true}={}){
  const testIds=['OGE-15.1','OGE-15.2','OGE-15.3'];
  const routeNotice='[id$="-route-unavailable"]';
  const makeQuery=ids=>'?'+new URLSearchParams({quest:ids.join(',')});
  const source=await visit(15,true,makeQuery(testIds)+'&from=old-placeholder');
  const ss=nextStates(source,'quest');
  const clipboard=async ok=>source.evaluate(success=>{
    window.testClipboard='';
    Object.defineProperty(navigator,'clipboard',{value:{
      writeText(value){
        if(!success)return Promise.reject(new Error('Synthetic denial'));
        window.testClipboard=value;
        return Promise.resolve();
      }
    },configurable:true});
  },ok);
  try{
    await clipboard(true);
    if(live)await host(source);
    await source.setViewportSize({width:320,height:568});
    const before=await nextStorage(source);
    assert.equal(await ss.dialog.count(),0,'the link opened a modal automatically');
    assert.equal(await source.locator('#ogeQuest').getAttribute('data-route'),'linked');
    await click(source,'#ogeQuest');
    await ss.state('intro');
    assert.equal(await ss.host.locator(routeNotice).count(),0);
    await ss.action('share').press('Enter');
    await ss.host.getByRole('status').filter({hasText:'Ссылка скопирована.'}).waitFor();
    await source.waitForFunction(()=>window.testClipboard.length>0);
    const copied=await source.evaluate(()=>window.testClipboard);
    await ss.state('intro');
    assert.equal(new URL(copied).origin,origin);
    assert.equal(new URL(copied).pathname,'/testing-hosting/OGA/15/gaid.html');
    assert.deepEqual([...new URL(copied).searchParams.entries()],[['quest',testIds.join(',')]]);
    assert.equal(new URL(copied).hash,'');
    await clipboard(false);
    await ss.action('share').press('Enter');
    const fallback=ss.action('route-link');
    await fallback.waitFor();
    assert.equal(await fallback.inputValue(),copied);
    assert.ok(await fallback.evaluate(el=>el.readOnly && document.activeElement===el && el.selectionStart===0 && el.selectionEnd===el.value.length));
    await ss.action('share-back').press('Enter');
    await ss.action('share').and(source.locator(':focus')).waitFor();
    await ss.action('start').tap();
    await ss.state('question');
    await ss.action('answer').fill('59');
    await ss.action('answer').press('Enter');
    await ss.state('cleared');
    assert.equal(await ss.host.getAttribute('data-quest-solved'),'1');
    assert.deepEqual(await nextStorage(source),before);
    const follower=await visit(15,true,new URL(copied).search);
    try{
      const fs=nextStates(follower,'quest');
      await follower.setViewportSize({width:526,height:320});
      assert.equal(await fs.dialog.count(),0,'recipient modal auto-opened');
      assert.equal(await follower.locator('#ogeQuest').getAttribute('data-route'),'linked');
      assert.match(await follower.locator('#ogeRoom').textContent(),/Совместный урок/);
      const old=await nextStorage(follower);
      await click(follower,'#ogeQuest');
      await fs.state('intro');
      assert.deepEqual(await nextQuestIDs(follower),testIds);
      assert.equal(await ss.host.getAttribute('data-quest-solved'),'1');
      assert.deepEqual(await nextStorage(follower),old);
      await follower.keyboard.press('Escape');
      await follower.locator('#ogeQuest:focus').waitFor();
    } finally {await follower.context().close();}
  }finally{await source.context().close();}
  for (const [i,bad] of [[testIds[0],testIds[0],testIds[2]],['OGE-16.1',testIds[1],testIds[2]],[testIds[0],'OGE-15.unknown',testIds[2]],testIds.slice(0,2),[testIds[0],'OGE-15.999.999',testIds[2]],[]].entries()){
    const p=await visit(15,true,makeQuery(bad));
    try{
      const q=nextStates(p,'quest'),launch=p.locator('#ogeQuest');
      const [width,height]=i%2?[526,320]:[320,568];
      await p.setViewportSize({width,height});
      const prior=await nextStorage(p);
      assert.equal(await q.dialog.count(),0);
      assert.equal(await p.locator('#ogeQuest').getAttribute('data-route'),null,'an invalid route was accepted');
      await launch.press('Enter');
      await q.state('intro');
      const notice=q.host.locator(routeNotice);
      assert.equal(await notice.textContent(),'Маршрут по ссылке не найден. Попросите новую ссылку или начните новый маршрут.');
      assert.ok(await notice.evaluate(el=>{
        const range=document.createRange();range.selectNodeContents(el);
        const scroll=el.closest('.gq-body').getBoundingClientRect();
        const boxes=[...range.getClientRects()];
        return boxes.length>0&&boxes.every(r=>r.left>=0 && r.right<=innerWidth &&
          r.top>=Math.max(0,scroll.top) && r.bottom<=Math.min(innerHeight,scroll.bottom));
      }),'unavailable-route explanation is clipped');
      const start=q.action('start');
      assert.equal(await start.getAttribute('aria-describedby'),await notice.getAttribute('id'));
      assert.ok(await start.evaluate(el=>document.activeElement===el));
      assert.equal(await q.host.locator('[data-bank-id]').count(),0,'invalid route started a fallback automatically');
      const actual=await nextQuestIDs(p), data=await p.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent).tasks.map(t=>t.id));
      assert.notDeepEqual(actual,bad);
      assert.ok(actual.every(id=>data.includes(id)));
      assert.deepEqual(await nextStorage(p),prior);
      await p.keyboard.press('Escape');
      await launch.and(p.locator(':focus')).waitFor();
    } finally {await p.context().close();}
  }
}
async function previewRoute(p,tasks,ids,escape=false){
  const q=nextStates(p,'quest');
  const trigger=q.action('preview'), back=q.action('preview-back');
  const snapshot=()=>q.host.evaluate(el=>[
    location.href,el.dataset.questMode,el.dataset.questIndex,el.dataset.questSolved,
    ...[...el.querySelectorAll('[aria-pressed],[aria-checked]')].map(b=>b.ariaPressed??b.ariaChecked)
  ]);
  const before=await snapshot();
  const accessible=el=>{
    const r=el.getBoundingClientRect();
    return r.width>=44&&r.height>=44&&r.left>=0&&r.right<=innerWidth&&r.top>=0&&r.bottom<=innerHeight;
  };
  assert.ok(await trigger.evaluate(accessible),'route preview inaccessible');
  await trigger.press('Enter');
  const pane=q.host.locator('dialog.gq-preview[open]');
  await back.and(p.locator(':focus')).waitFor();
  assert.ok(await back.evaluate(accessible));
  assert.ok(await pane.evaluate(el=>el.matches(':modal')&&[el,el.querySelector('ol')].every(node=>
    node.scrollWidth<=node.clientWidth+1&&node.scrollHeight<=node.clientHeight+1)));
  assert.equal(await pane.locator('input,button,[data-bank-id],.gq-explain').count(),1);
  assert.deepEqual(await pane.locator('ol li').evaluateAll(rows=>rows.map(row=>[...row.children].map(c=>c.textContent))),ids.map(id=>{
    const t=tasks.find(card=>card.id===id);
    return [t.sourceId,t.prototypeLabel];
  }));
  if(escape)await p.keyboard.press('Escape');
  else await back.tap();
  await trigger.and(p.locator(':focus')).waitFor();
  await q.state('intro');
  assert.equal(await pane.count(),0);
  assert.deepEqual(await snapshot(),before,'route preview changed quest state');
}
async function themedRoute(){
  const exam=16;
  const source=await visit(exam,true);
  const q=nextStates(source,'quest');
  const mode=(route,name)=>route.action('mode').and(route.host.locator('[data-mode="'+name+'"]'));
  const ids=url=>new URL(url).searchParams.get('quest')?.split(',')||[];
  const copied=async()=>{
    await source.evaluate(()=>{window.topicClipboard='';});
    await q.action('share').press('Enter');
    await source.waitForFunction(()=>window.topicClipboard);
    const url=await source.evaluate(()=>window.topicClipboard);
    assert.deepEqual([...new URL(url).searchParams.keys()],['quest']);
    assert.equal(new Set(ids(url)).size,3);
    return url;
  };
  try{
    const tasks=await source.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent).tasks);
    const category=id=>tasks.find(t=>t.id===id)?.prototypeId;
    const groups=Map.groupBy(tasks,t=>t.prototypeId);
    const enough=[...groups].find(([,cards])=>new Set(cards.map(t=>t.id)).size>=3)?.[0];
    assert.ok(enough,'no №16 worksheet with three source tasks');
    await source.selectOption('#ogeIndex',enough);
    await source.setViewportSize({width:320,height:568});
    const saved=await nextStorage(source);
    await source.evaluate(()=>{
      Object.defineProperty(navigator,'clipboard',{value:{writeText(value){
        window.topicClipboard=value;
        return Promise.resolve();
      }},configurable:true});
    });
    await source.locator('#ogeQuest').tap();
    await q.state('intro');
    assert.equal(await q.host.locator('[id$="-route-unavailable"]').count(),0);
    assert.equal(await q.host.getAttribute('data-quest-mode'),'mixed');
    assert.equal(await mode(q,'mixed').getAttribute('aria-checked'),'true');
    assert.equal(await mode(q,'topic').getAttribute('aria-checked'),'false');
    const mixed=await copied();
    assert.equal(new Set(ids(mixed).map(category)).size,3);
    await previewRoute(source,tasks,ids(mixed),true);
    assert.equal(await copied(),mixed,'copying alone must not replace selected cards');
    await q.action('music').tap();
    await mode(q,'topic').tap();
    assert.equal(await q.host.getAttribute('data-quest-mode'),'topic');
    assert.equal(await mode(q,'topic').getAttribute('aria-checked'),'true');
    assert.equal(await mode(q,'mixed').getAttribute('aria-checked'),'false');
    for (const key of ['music','sound'])assert.equal(await q.action(key).getAttribute('aria-pressed'),'true','changing modes disabled '+key);
    const topic=await copied(), order=ids(topic);
    assert.deepEqual(order.map(category),Array(3).fill(enough));
    await mode(q,'topic').press('Home');
    await mode(q,'mixed').and(source.locator(':focus')).waitFor();
    assert.equal(await copied(),mixed);
    await mode(q,'mixed').press('End');
    await mode(q,'topic').and(source.locator(':focus')).waitFor();
    assert.equal(await copied(),topic,'returning to the topic changed its selected cards');
    await source.setViewportSize({width:526,height:320});
    await previewRoute(source,tasks,order);
    assert.equal(await copied(),topic,'rotating the screen changed the route');
    const fit=await q.host.evaluate(el=>{
      const dialog=el.closest('dialog');
      return el.scrollWidth<=el.clientWidth+1&&dialog.scrollWidth<=dialog.clientWidth+1;
    });
    assert.ok(fit,'theme choice overflows the modal at 526×320');

    await q.action('start').tap();
    await q.state('question');
    assert.equal(await q.host.locator('[data-bank-id]').getAttribute('data-bank-id'),order[0]);
    await q.action('answer').fill(tasks.find(t=>t.id===order[0]).answers[0].replace('.',','));
    await q.action('answer').press('Enter');
    await q.state('cleared');
    const shown=[order[0]];
    await q.action('next').tap();
    for (let i=1;i<3;i++){
      await q.state('question');
      shown.push(await q.host.locator('[data-bank-id]').getAttribute('data-bank-id'));
      await q.action('skip').tap();
    }
    await q.state('finished');
    assert.deepEqual(shown,order,'share URL differs from the cards actually shown');
    assert.equal(await q.host.getAttribute('data-quest-solved'),'1');
    assert.deepEqual(await nextStorage(source),saved,'the quest wrote source progress');

    const recipient=await visit(exam,true,new URL(topic).search);
    try{
      await recipient.setViewportSize({width:320,height:568});
      const before=await nextStorage(recipient);
      const linked=nextStates(recipient,'quest');
      assert.equal(await linked.dialog.count(),0,'shared route opened without consent');
      await recipient.locator('#ogeQuest').tap();
      await linked.state('intro');
      assert.equal(await linked.host.getAttribute('data-quest-mode'),'linked');
      assert.equal(await linked.action('mode').count(),0);
      await previewRoute(recipient,tasks,order,true);
      assert.deepEqual(await nextQuestIDs(recipient),order);
      assert.equal(await q.host.getAttribute('data-quest-solved'),'1');
      assert.deepEqual(await nextStorage(recipient),before,'the quest wrote recipient progress');
      await linked.action('replay').press('Enter');
      await linked.state('question');
      assert.equal(await linked.host.getAttribute('data-quest-mode'),'mixed');
      assert.equal(await linked.host.getAttribute('data-quest-solved'),'0');
    } finally {await recipient.context().close();}

    await q.action('replay').press('Enter');
    await q.state('question');
    assert.equal(await q.host.getAttribute('data-quest-mode'),'topic');
    assert.equal(await q.host.getAttribute('data-quest-solved'),'0');
    assert.equal(category(await q.host.locator('[data-bank-id]').getAttribute('data-bank-id')),enough);
    assert.deepEqual(await nextStorage(source),saved);
    await source.keyboard.press('Escape');
    await source.locator('#ogeQuest:focus').waitFor();
    const insufficient=[...groups].find(([,cards])=>new Set(cards.map(t=>t.id)).size<3)?.[0];
    // The route helper still has a synthetic two-card unit test if the live
    // bank is eventually expanded enough to offer themes for every sheet.
    if(!insufficient)return;
    await source.selectOption('#ogeIndex',insufficient);
    const short=await nextStorage(source);
    await source.locator('#ogeQuest').tap();
    await q.state('intro');
    assert.ok(!await mode(q,'topic').count()||await mode(q,'topic').isDisabled(),'topic route requires at least three source tasks');
    const fallback=await copied();
    assert.equal(new Set(ids(fallback).map(category)).size,3);
    assert.deepEqual(await nextQuestIDs(source),ids(fallback));
    assert.deepEqual(await nextStorage(source),short);
  }finally{await source.context().close();}
}

async function geometryLab(n){
  const samples={
    15:{initial:['50','70'],after:['45','45'],correct:['60','90']},
    16:{initial:['96','50'],after:['120','75'],correct:['48','60']},
    17:{initial:['12','5'],after:['14','6'],correct:['8,5','10']},
    18:{initial:['4','3'],after:['5','4'],correct:['25','41']},
    19:{initial:['5','5'],after:['4','4']}
  }[n];
  const p=await visit(n,true);
  const q=nextStates(p,'quest'), l=nextStates(p,'lab');
  const copyRoute=async()=>{
    await p.evaluate(()=>{window.labLink='';});
    await q.action('share').press('Enter');
    await p.waitForFunction(()=>window.labLink);
    return p.evaluate(()=>window.labLink);
  };
  const get=async()=>Promise.all(['first','second'].map(key=>l.action(key).inputValue()));
  const currentSvg=()=>l.host.locator('svg[role=img]').first();
  const checkFit=async()=>{
    const issues=await l.host.evaluate(el=>{
      const issues=[],dialog=el.closest('dialog');
      const back=el.querySelector('[data-lab=close]').getBoundingClientRect();
      if(back.width<44||back.height<44||back.top<0||back.bottom>innerHeight)issues.push('inaccessible back button');
      for (const node of [el,dialog]) if(node.scrollWidth>node.clientWidth+1) issues.push('horizontal overflow '+node.className);
      if(!dialog.matches(':modal')||!dialog.contains(document.activeElement))issues.push('missing native modal/focus');
      for(const field of el.querySelectorAll('input:not([hidden]),button:not([hidden])')){
        const r=field.getBoundingClientRect();
        if(r.width<1||r.height<1)continue;
        if(r.left<0 || r.right>innerWidth+1)issues.push('horizontal clipping '+field.dataset.lab);
      }
      return issues;
    });
    assert.deepEqual(issues,[],n+' '+p.viewportSize().width+' Lab');
  };
  try{
    await p.setViewportSize({width:320,height:568});
    const before=await nextStorage(p);
    await p.evaluate(()=>Object.defineProperty(navigator,'clipboard',{value:{
      async writeText(link){window.labLink=link;}
    },configurable:true}));
    await p.locator('#ogeQuest').tap();
    await q.state('intro');
    const topic=q.action('mode').and(p.locator('[data-mode=topic]:enabled'));
    if(n%2===0&&await topic.count())await topic.tap();
    const mode=await q.host.getAttribute('data-quest-mode'), link=await copyRoute();
    const trigger=await q.action('lab').elementHandle();
    const returned=async()=>{
      await q.action('lab').and(p.locator(':focus')).waitFor();
      assert.equal(await l.dialog.count(),0);
      assert.ok(await trigger.evaluate(el=>el===document.activeElement),'lost the original intro');
      assert.equal(await q.host.getAttribute('data-quest-mode'),mode);
      assert.doesNotMatch(await q.host.locator('.gq-share-status').innerText(),/Не удалось/);
      assert.equal(await copyRoute(),link,'lab changed the chosen route');
    };
    if(n===15){
      await p.route(/\/oge-geometry-lab\.js(?:\?.*)?$/,r=>r.abort(),{times:1});
      await q.action('lab').tap();
      await q.host.getByText('Не удалось открыть лабораторию',{exact:false}).waitFor();
      assert.equal(await l.dialog.count(),0);
      for(const key of ['start','lab','preview','share'])assert.ok(await q.action(key).isEnabled());
    }
    await q.action('lab').tap();
    await l.state('explore');await checkFit();
    assert.equal(await l.action('close').innerText(),'К квесту');
    assert.ok(await l.action('first').evaluate(el=>el===document.activeElement));
    assert.deepEqual(await get(),samples.initial);
    const svg=currentSvg();
    assert.ok(await svg.isVisible());
    const draw=await svg.innerHTML();
    await l.action('second').press('ArrowRight');
    assert.notEqual(await l.action('second').inputValue(),samples.initial[1]);
    assert.notEqual(await svg.innerHTML(),draw,'slider did not redraw the geometry');
    await l.action('second').press('ArrowLeft');
    assert.deepEqual(await get(),samples.initial);
    if(n===19)assert.equal(await l.action('answer').count(),0);
    else await l.action('answer').fill('1');
    await l.action('check').tap();
    await l.state('wrong');
    assert.ok((await l.host.locator('.gl-feedback').textContent()).trim().length>0);
    if(n===19)await l.action('first').press('ArrowRight');
    else {
      assert.equal(await l.action('answer').getAttribute('aria-invalid'),'true');
      await l.action('answer').fill(samples.correct[0]);
    }
    await l.action(n===19?'check':'answer').press('Enter');
    await l.state('solved');await checkFit();
    assert.ok(await l.action('next').evaluate(el=>el===document.activeElement));
    assert.match(await l.host.locator('.gl-feedback').textContent(),/Верно/);
    if(n===16){
      await l.action('second').press('ArrowRight');
      await l.state('solved');
      assert.match(await l.host.locator('.gl-feedback').textContent(),/48°/);
    }
    await p.setViewportSize({width:526,height:320});
    await l.action('next').press('Enter');
    await l.state('explore');await checkFit();
    assert.deepEqual(await get(),samples.after);
    if(n===19)await l.action('second').press('ArrowRight');
    else await l.action('answer').fill(samples.correct[1]);
    await l.action('check').tap();
    await l.state('solved');await checkFit();
    await l.action('close').tap();
    await returned();
    await p.setViewportSize({width:1440,height:900});
    await q.action('lab').press('Enter');
    await l.state('explore');await checkFit();
    await p.keyboard.press('Escape');
    await returned();
    assert.deepEqual(await nextQuestIDs(p),new URL(link).searchParams.get('quest').split(','));
    await p.keyboard.press('Escape');
    await p.locator('#ogeQuest:focus').waitFor();
    assert.equal(await l.dialog.count(),0);
    assert.deepEqual(await nextStorage(p),before,'lab wrote worksheet data');
  } finally {await p.context().close();}
}

async function solo(n){
  const p=await visit(n,true);
  try{
    const bank=JSON.parse(await readFile('EGA/config/oge-bank-v1/bank/task'+n+'.json','utf8'));
    const byId=new Map(bank.map(t=>[t.id,t]));
    const tasks=await p.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent).tasks.map(({id,sourceId,prototypeId,answers,hint,explain,statement})=>({id,sourceId,prototypeId,answers,hint,explain,statement})));
    const prototypes=[...new Set(tasks.map(t=>t.prototypeId))];
    assert.deepEqual(prototypes,bank.filter(t=>t.isPrototype).map(t=>t.id));
    assert.equal(new Set(tasks.map(t=>t.id)).size,tasks.length,'duplicate ID');
    for(const t of tasks){
      const item=byId.get(t.id);
      assert.equal(item?.sourceId,t.sourceId,t.id);
      assert.equal(item.prototypeId,t.prototypeId,t.id);
      assert.deepEqual(item.acceptedAnswers,t.answers,t.id);
      assert.ok(t.explain && t.hint,t.id);
    }
    const first=tasks[0], alternative=tasks[1], other=tasks.find(t=>t.prototypeId!==first.prototypeId);
    assert.equal(first.prototypeId,alternative.prototypeId);
    assert.notEqual(first.sourceId,alternative.sourceId);
    for(const [width,height] of sizes){
      await p.setViewportSize({width,height});
      // Check the final viewport frame, not the former desktop layout before
      // the browser has dispatched resize and recalculated dynamic viewport units.
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      // Check the longest text per family; all tasks also go through the actual slide renderer below.
      const worksheetLayout=()=>p.evaluate(()=>{
        const $=s=>document.querySelector(s), tasks=JSON.parse($('#ogeData').textContent).tasks;
        const groups=Map.groupBy(tasks,t=>t.prototypeId),failures=[];
        const check=(ok,id,reason)=>{if(!ok) failures.push(id+' '+reason);};
        const select=key=>{$('#ogeIndex').value=key;$('#ogeIndex').dispatchEvent(new Event('change'));};
        for(const [key,cards] of groups){
          select(key);
          const longest=cards.reduce((a,b)=>a.statement.length>=b.statement.length?a:b);
          for(const [i,t] of cards.entries()){
            if(i)$('#ogeVariant').click();
            check($('#ogeSource').textContent.endsWith('· '+t.sourceId),t.id,'variant');
            const fig=$('#ogeFigure svg');
            if(document.body.dataset.exam!=='19'){
              check(fig?.viewBox?.baseVal.width>0 && fig.querySelector('line,path,polygon,polyline,circle,rect,ellipse') && !fig.querySelector('image'),t.id,'diagram');
            }else check(document.querySelectorAll('.oge-claims li').length===3,t.id,'statements');
            if(t.statement.includes('$'))check($('#ogeStatement math'),t.id,'formula');
            check(!/\$|\\[A-Za-z]+|\*\*/.test($('#ogeStatement').textContent),t.id,'raw markup');
            if(t!==longest)continue;
            const doc=document.documentElement;
            check(doc.scrollHeight<=innerHeight+1 && doc.scrollWidth<=innerWidth+1,t.id,
              'scroll '+doc.scrollWidth+'×'+doc.scrollHeight+' in '+innerWidth+'×'+innerHeight+
              ', app='+Math.round($('#ogeApp').getBoundingClientRect().height));
            const statement=$('#ogeStatement'),footer=$('.oge-footer').getBoundingClientRect();
            const checkText=()=>check(statement.scrollWidth<=statement.clientWidth+1 && statement.getBoundingClientRect().bottom<=footer.top+1,t.id,'text clipped');
            checkText();
            if(fig){
              const d=fig.getBoundingClientRect(),ink=$('#ogeInk').getBoundingClientRect();
              check(d.width>=45 && d.height>=45 && Math.abs(ink.width-d.width)<2 && Math.abs(ink.height-d.height)<2,t.id,'drawing area');
            }else for(const b of document.querySelectorAll('.oge-claim-tabs button'))if(b.offsetWidth){b.click();checkText();}
          }
        }
        select(tasks[0].prototypeId);
        for(const q of ['#ogeRoom','#ogeInput','#ogeCheck','#ogeNext','#ogePrev','#ogeHelp','#ogeDrive','#ogeFormulas','#ogePdf','#ogeVariant','#ogePad','#ogeQuest','#ogeTheory','#ogeSheetSound','#ogeSurprise','#ogeReference']){
          const el=$(q),r=el.getBoundingClientRect();
          const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          check(r.bottom<=innerHeight+1 && r.left>=-1 && r.right<=innerWidth+1 && r.top>=-1 && el.contains(hit),q,
            'hidden control '+[r.left,r.right,r.top,r.bottom,innerWidth,innerHeight].map(Math.round).join('/')+
            ' hit='+(hit?.id||hit?.className||hit?.localName||'none')+' app='+$('#ogeApp').clientWidth);

        }
        return failures.slice(0,12);
      });
      const failures=await worksheetLayout();
      assert.deepEqual(failures,[],n+' '+width+' '+failures.join(', '));
      if(n===19&&width===320){
        await p.evaluate(()=>document.body.style.setProperty('--font-body','"DejaVu Sans", sans-serif'));
        try{
          const fallback=await worksheetLayout();
          assert.deepEqual(fallback,[],'№19 with wide fallback font: '+fallback.join(', '));
        }finally{await p.evaluate(()=>document.body.style.removeProperty('--font-body'));}
      }
      if(width===320){
        if(n===19){await click(p,'.oge-claim-tabs button:last-child');assert.equal(await p.inputValue('#ogeInput'),'');}
        await click(p,'#ogePad');
        await draw(p);await ink(p,1);
        await click(p,'#boardUndo');await ink(p,0);
        await click(p,'#ogePad');
        await click(p,'#ogeRoom');
        await action(p,'Войти как ученик');
        await p.locator('#studentCode:focus').waitFor();
        await p.keyboard.press('Escape');
        await p.locator('#lessonModal').waitFor({state:'hidden'});
      }
    }
    const bar=()=>p.locator('#ogeProgressBar').evaluate(el=>el.value);
    const input=p.locator('#ogeInput');
    const feedback=()=>p.locator('#ogeFeedback').evaluate(el=>{
      const {animationName,backgroundImage,boxShadow,transform}=getComputedStyle(el);
      return {outcome:el.dataset.result,animationName,backgroundImage,boxShadow,transform};
    });
    const assertAnimated=async outcome=>{
      const fx=await feedback();
      assert.equal(fx.outcome,outcome);
      assert.equal(fx.animationName,'oge-response');
      assert.match(fx.backgroundImage,/^radial-gradient\(/);
    };
    const assertReduced=async outcome=>{
      const fx=await feedback(),status=p.locator('#ogeResult');
      assert.equal(fx.outcome,outcome);
      assert.equal(fx.animationName,'none');
      assert.equal(fx.backgroundImage,'none','reduced motion must not tint the entire worksheet');
      assert.equal(fx.transform,'none');
      assert.match(fx.boxShadow,/0px 0px 0px 4px inset/);
      assert.equal(await status.getAttribute('aria-live'),'polite');
      assert.ok(await status.isVisible());
    };
    const wrong=n===19?(first.answers.includes('1')?'2':'1'):'-999';
    await input.fill(wrong);await click(p,'#ogeCheck');
    if(n===19)assert.equal(await p.locator('[data-oge-choice="'+wrong+'"]').getAttribute('aria-pressed'),'true');
    assert.equal(await bar(),0);
    assert.equal(await p.locator('#ogeResult').getAttribute('data-result'),'bad');
    await assertAnimated('bad');
    await p.emulateMedia({reducedMotion:'reduce'});
    await input.press('Enter');
    await assertReduced('bad');
    assert.match(await p.locator('#ogeResult').textContent(),/^Пока неверно\./);
    if(n===19){await input.fill('');for(const v of first.answers[0])await click(p,'[data-oge-choice="'+v+'"]');}
    else await input.fill(first.answers[0].replace('.',','));
    await click(p,'#ogeCheck');
    assert.equal(await p.locator('#ogeResult').getAttribute('data-result'),'good');
    await assertReduced('good');
    assert.equal(await bar(),1);
    await p.emulateMedia({reducedMotion:'no-preference'});
    await click(p,'#ogeCheck');
    await assertAnimated('good');
    assert.equal(await bar(),1);
    await p.emulateMedia({reducedMotion:'reduce'});
    await click(p,'#ogeHelp');
    await p.getByRole('button',{name:'Показать решение',exact:true}).click();
    assert.equal(await p.locator('#ogeDialogBody p').count(),2);
    await click(p,'#ogeDialogClose');
    const layer=n===19?'#ogePadInk':'#ogeInk';
    if(n===16){
      await p.selectOption('#ogeIndex','OGE-16.11');
      await click(p,'#ogeHelp');
      await p.getByRole('button',{name:'Показать решение',exact:true}).click();
      assert.deepEqual(await p.locator('#ogeDialogBody mfrac').first().evaluate(f=>Array.from(f.children,x=>x.textContent)),['1','2'],'single-digit TeX arguments');
      await p.keyboard.press('Escape');
      await p.selectOption('#ogeIndex',first.prototypeId);
    }
    await draw(p,layer);await ink(p,1,layer);
    const before=await paths(p,layer),draft=await input.inputValue();
    await p.setViewportSize({width:320,height:568});
    await quest(p,n,tasks);
    await matchPairs(p);
    if(n%2)await p.emulateMedia({reducedMotion:'no-preference'});
    await fuelRace(p,n,tasks);
    assert.deepEqual(await paths(p,layer),before,'activity changed worksheet ink');
    assert.equal(await bar(),1,'training changed progress');
    assert.equal(await input.inputValue(),draft,'training changed draft');
    await source(p,first);
    await p.setViewportSize({width:1440,height:900});
    await click(p,'#ogeVariant');await source(p,alternative);
    assert.equal(await input.inputValue(),'');
    await ink(p,0,layer);
    await input.fill(alternative.answers[0]);await click(p,'#ogeCheck');
    assert.equal(await bar(),1,'variants double-counted');
    await click(p,'#ogeNext');await source(p,other);
    await click(p,'#ogePrev');await source(p,first);
    await ink(p,1,layer);
    await p.reload();
    await source(p,first);await ink(p,1,layer);
    assert.equal(await bar(),1);
    assert.equal(await input.inputValue(),first.answers[0].replace('.',','));
    console.log('OGE '+n+': '+tasks.length+' bank tasks, '+prototypes.length+' prototypes, responsive slides, quest, formula pairs, race, ink and progress passed');
  } finally {await p.context().close();}
}
async function questSurprise(){
  const p=await visit(15,true,'?quest=OGE-15.7,OGE-15.9,OGE-15.7.1');
  try{
    await p.setViewportSize({width:320,height:568});
    await p.emulateMedia({reducedMotion:'no-preference'});
    const q=nextStates(p,'quest'),t=q.action;
    const panel=p.locator('.oge-surprise-settings[open]');
    const toggle=panel.getByRole('checkbox');
    const roll=probability=>p.evaluate(probability=>{
      window.ogeOwlRolls=0;
      Math.random=()=>{window.ogeOwlRolls++;return probability;};
    },probability);
    const submit=raw=>t('answer').fill(raw).then(()=>t('check').evaluate(el=>{
      el.click();
      const host=el.closest('[data-quest-state]') ?? document.querySelector('[data-quest-state]');
      return {drawn:!!host.querySelector('.oge-surprise-owl'),solved:Number(host.dataset.questSolved),
        focused:document.activeElement?.dataset.quest,rolls:window.ogeOwlRolls};
    }));
    await p.locator('#ogeQuest').tap();await q.state('intro');
    // Reject any unprompted request for the owl before the user's opt-in.
    const owlDownloads=[];
    p.on('request',r=>{if(r.url().endsWith('/oge-surprise-photo.js'))owlDownloads.push(r.url());});
    await t('start').tap();await q.state('question');
    const taskId=await q.host.locator('[data-bank-id]').getAttribute('data-bank-id');
    const answer=await p.locator('#ogeData').evaluate((d,id)=>JSON.parse(d.textContent).tasks.find(t=>t.id===id).answers[0],taskId);
    await roll(.19);
    assert.deepEqual(await submit('999999'),{drawn:false,solved:0,focused:'answer',rolls:0});
    await t('surprises').tap();await panel.waitFor();assert.equal(await toggle.isChecked(),false);
    assert.deepEqual(owlDownloads,[],'owl fetched before opt-in');
    assert.equal(await panel.locator('a[href^="https://creativecommons.org/licenses/by/4.0/"]').count(),1);
    const fetched=p.waitForResponse(r=>r.url().endsWith('/oge-surprise-photo.js'));
    await toggle.check();
    const response=await fetched;
    assert.equal(response.status(),200);
    await response.finished();
    await panel.getByRole('button',{name:'Готово'}).tap();await panel.waitFor({state:'detached'});
    await t('surprises').and(p.locator(':focus')).waitFor();
    await roll(.20);
    assert.deepEqual(await submit('999999'),{drawn:false,solved:0,focused:'answer',rolls:1});
    await roll(.19);
    assert.deepEqual(await submit(''),{drawn:false,solved:0,focused:'answer',rolls:0});
    assert.deepEqual(await submit('999999'),{drawn:true,solved:0,focused:'answer',rolls:1});
    const photo=q.host.locator('.oge-surprise-owl');
    assert.ok(await photo.evaluate(el=>{
      const r=el.getBoundingClientRect(),img=el.querySelector('img');
      return r.width>=innerWidth-1&&r.height>=innerHeight-1&&getComputedStyle(img).objectFit==='cover'&&
        getComputedStyle(img).animationName==='oge-surprise-grow'&&getComputedStyle(el).pointerEvents==='none';
    }),'surprise does not expand to the full viewport');
    await photo.waitFor({state:'detached',timeout:1500});
    assert.deepEqual(await submit('999999'),{drawn:false,solved:0,focused:'answer',rolls:1},'cooldown bypassed');
    await roll(.19);await submit(answer);
    await q.state('cleared');
    assert.equal(await q.host.getAttribute('data-quest-solved'),'1');
    assert.equal(await p.evaluate(()=>window.ogeOwlRolls),0,'correct answer rolled a surprise');
    await t('next').and(p.locator(':focus')).waitFor();
    await p.keyboard.press('Escape');
    await p.locator('#ogeQuest').and(p.locator(':focus')).waitFor();
    console.log('OGE 15: quest surprise opt-in, probability, focus and scoring passed');
  }finally{await p.context().close();}
}
async function worksheetSurprise(){
  const p=await visit(18,true,'',{observeAudio:true});
  try{
    await p.setViewportSize({width:526,height:320});
    const input=p.locator('#ogeInput'),trigger=p.locator('#ogeSurprise');
    await p.locator('#ogeSheetSound').tap();
    const silent=await p.evaluate(()=>({...window.ogeSoundCalls}));
    const photo=p.locator('.oge-surprise-owl');
    const requests=[];p.on('request',r=>{if(r.url().includes('oge-surprise-photo.js'))requests.push(r.url());});
    await p.evaluate(()=>{Math.random=()=>.08;});
    await input.fill('999999');await input.press('Enter');
    assert.equal(await photo.count(),0);assert.deepEqual(requests,[]);
    await trigger.tap();
    const settings=p.getByRole('dialog',{name:'Сюрпризы'});
    const fetched=p.waitForResponse(r=>r.url().includes('oge-surprise-photo.js'));
    await settings.getByRole('checkbox').check();await fetched;
    await settings.getByRole('button',{name:'Готово'}).click();
    await input.press('Enter');await photo.waitFor();
    assert.ok(await input.evaluate(el=>document.activeElement===el));
    assert.deepEqual(await p.evaluate(()=>window.ogeSoundCalls),silent,'muted surprise played a sound');
    await p.keyboard.press('Escape');await photo.waitFor({state:'detached'});
    await p.emulateMedia({reducedMotion:'reduce'});
    await input.press('Enter');
    assert.equal(await photo.count(),0,'reduced-motion surprise became visible');
    await input.press('Enter');assert.equal(await photo.count(),0,'surprise repeated during cooldown');
  }finally{await p.context().close();}
}
async function mathPunctuation(){
  const route=['OGE-15.7','OGE-15.9','OGE-15.7.1'];
  const p=await visit(15,true,'?quest='+route.join(','));
  try{
    await p.setViewportSize({width:320,height:568});
    const host=p.locator('[data-quest-state]'), q=name=>host.locator('[data-quest="'+name+'"]');
    const pair=(scope,formula,tail)=>scope.evaluate((el,{formula,tail})=>{
      const m=[...el.querySelectorAll('math')].find(x=>x.textContent===formula);
      if(!m?.parentNode.matches('.oge-math-punct')||m.namespaceURI!=='http://www.w3.org/1998/Math/MathML')return false;
      const comma=m.nextSibling, after=m.parentNode.nextSibling;
      if(comma?.textContent!==','||!after?.textContent.startsWith(tail))return false;
      const r=new Range();r.selectNodeContents(comma);
      return r.getBoundingClientRect().left>=m.getBoundingClientRect().right-1 &&
        el.scrollWidth<=el.clientWidth+1;
    },{formula,tail});
    await p.selectOption('#ogeIndex',route[0]);
    await source(p,{sourceId:'15.7'});
    assert.ok(await pair(p.locator('#ogeStatement'),'B',' если'),'inline MathML and trailing space on lesson sheet');
    await p.locator('#ogeQuest').tap();await q('start').tap();
    assert.ok(await pair(host.locator('.ogr-question-text'),'B',' если'),'comma moved away from its formula in quest');
    await q('answer').fill('105');await q('answer').press('Enter');await q('next').tap();
    await q('answer').fill('33');await q('answer').press('Enter');await q('next').tap();await q('skip').tap();
    await q('review').nth(1).tap();await q('reveal').tap();
    assert.ok(await pair(host.locator('.gq-debrief .gq-explain'),'ABC',' опирающийся'),'comma moved away from its formula in review');
  }finally{await p.context().close();}
}
async function worksheetAnswerFocus(n,width,height){
  const p=await visit(n,true);
  try{
    await p.setViewportSize({width,height});
    const input=p.locator('#ogeInput'), toolbar=p.locator('#boardToolbar'), hitCheck=p.locator('#ogeCheck');
    const pen=p.locator('[data-board-tool="pen"]');
    if(n===16){
      await p.selectOption('#ogeIndex','OGE-16.33');
      await click(p,'#ogeVariant');await click(p,'#ogeVariant');
      await source(p,{sourceId:'16.33.2'});
    }else if(n===19)await click(p,'#ogePad');
    const layer=n===19?'#ogePadInk':'#ogeInk';
    await draw(p,layer);await ink(p,1,layer);await pen.tap();
    const strokes=await paths(p,layer);
    const barBox=()=>toolbar.evaluate(e=>e.getBoundingClientRect().toJSON());
    const box=await barBox();
    const draft=n===19?'21':'0';
    await input.tap();await input.fill(draft);
    for(const short of [430,345,295]){
      await p.setViewportSize({width,height:short});
      await toolbar.waitFor({state:'hidden'});
      assert.equal(await input.inputValue(),draft);
      assert.equal(await pen.getAttribute('aria-pressed'),'true');
      // Programmatic focus also skips the invisible drawing controls.
      await toolbar.locator('#boardCollapse').evaluate(el=>el.focus());
      const failures=await input.evaluate(el=>{
        const r=el.getBoundingClientRect(), c=document.querySelector('#ogeCheck');
        const b=c.getBoundingClientRect(), y=r.top+r.height/2;
        const textX=r.left+el.clientLeft+parseFloat(getComputedStyle(el).paddingLeft)+3;
        return [
          ['focus',document.activeElement===el],
          ['input text',document.elementFromPoint(textX,y)===el],
          ['input centre',document.elementFromPoint(r.left+r.width/2,y)===el],
          ['check button',c.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2))]
        ].filter(([,ok])=>!ok).map(([name])=>name);
      });
      assert.deepEqual(failures,[],n+' '+width+'×'+short+' focused worksheet controls');
    }
    await p.setViewportSize({width,height});
    await input.press('Tab');await hitCheck.and(p.locator(':focus')).waitFor();
    await toolbar.waitFor();
    assert.deepEqual(await barBox(),box,'answer focus shifted the drawing toolbar');
    assert.deepEqual(await paths(p,layer),strokes);
    assert.equal(await input.inputValue(),draft);
    assert.equal(await pen.getAttribute('aria-pressed'),'true');
    await p.setViewportSize({width:1440,height:900});
    await input.focus();await toolbar.waitFor();
  }finally{await p.context().close();}
}
async function questImportRecovery(failed,width=320){
  const optional=failed==='oge-quest-claims.js', n=optional?19:17;
  const ids=['1','1.1','1.2'].map(id=>'OGE-'+n+'.'+id);
  const p=await visit(n,true,'?quest='+ids.join(','));
  try{
    const fetches=[];
    let injected=false;
    await p.route(/\/oge-quest(?:-art|-claims)?\.js(?:\?.*)?$/,async r=>{
      const url=new URL(r.request().url()), name=url.pathname.split('/').pop();
      fetches.push(name+url.search);
      if(name===failed&&!injected){injected=true;return r.abort('timedout');}
      return r.fallback();
    });
    await p.setViewportSize({width,height:width===526?320:568});
    await p.reload();
    const result=p.locator('#ogeResult'), notice=p.locator('#ogeQuestError'), launch=p.locator('#ogeQuest');
    const input=p.locator('#ogeInput'), dialog=p.locator('dialog.oge-activity[data-kind="quest"][open]');
    const field=name=>dialog.locator('[data-quest="'+name+'"]');
    const error='Квест не открылся. Повторите.';
    const entry='oge-quest.js', art='oge-quest-art.js';
    const initial=entry+'?v=polish-1', retried=initial+'&retry=1';
    if(width===526)await p.addStyleTag({content:
      '.oge-guide #ogeQuestError:not(:empty){font-family:monospace;font-size:15px;letter-spacing:.08em}'});
    if(failed===art){await draw(p,'#ogeInk');await ink(p,1,'#ogeInk');}
    await input.fill(optional?'2':'0');
    const snapshot=()=>p.evaluate(()=>[location.href,{...localStorage},{...sessionStorage},
      document.querySelector('#ogeSource').textContent,document.querySelector('#ogeInput').value,
      document.querySelector('#ogeProgressBar').value,
      [...document.querySelectorAll('#ogeInk path,#ogePadInk path')].map(e=>e.getAttribute('d'))]);
    const prior=await snapshot();
    assert.deepEqual(fetches,[],'quest resources requested before opening');
    await launch.press('Enter');
    let worksheetNotice='';
    if(failed&&!optional){
      await notice.filter({hasText:error}).waitFor();
      await p.locator('#ogeQuest:not([aria-busy]):focus').waitFor();
      assert.equal(await dialog.count(),0);
      assert.equal(await notice.getAttribute('role'),'status');
      assert.equal(await notice.getAttribute('aria-live'),'polite');
      assert.equal(await result.textContent(),'');
      const covered=await notice.evaluate(async el=>{
        const range=new Range();
        const node=el.firstChild, board=document.querySelector('#boardToolbar');
        const styleBefore=board.style.cssText, pointerBefore=el.style.pointerEvents;
        const box=el.getBoundingClientRect(), misses=[];
        if(getComputedStyle(el).pointerEvents!=='none')misses.push('notice takes pointer events');
        try{
          // Put the movable board over the notice to verify actual paint order, not font widths.
          range.selectNodeContents(el);
          const text=range.getBoundingClientRect();
          Object.assign(board.style,{left:text.left+'px',top:text.top+'px',transform:'none'});
          const overlay=board.getBoundingClientRect();
          if(Math.min(overlay.right,text.right)<=Math.max(overlay.left,text.left)||
             Math.min(overlay.bottom,text.bottom)<=Math.max(overlay.top,text.top))misses.push('no toolbar overlap in test');
          el.style.pointerEvents='auto';
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          for(let i=0;i<node.length;i++){
            if(/\s/.test(node.data[i]))continue;
            range.setStart(node,i);range.setEnd(node,i+1);
            const r=range.getBoundingClientRect(), x=r.left+r.width/2,y=r.top+r.height/2;
            if(r.width<=0||r.height<=0||r.left<box.left||r.right>box.right||
               r.top<box.top||r.bottom>box.bottom||r.left<0||r.right>innerWidth||
               r.top<0||r.bottom>innerHeight||!el.contains(document.elementFromPoint(x,y)))misses.push(i);
          }
        }finally{board.style.cssText=styleBefore;el.style.pointerEvents=pointerBefore;}
        return misses;
      });
      assert.deepEqual(covered,[],'retry notice text is clipped or under the drawing toolbar');
      assert.deepEqual(fetches,failed===entry?[initial]:[initial,art]);
      const before=fetches.slice();
      await sleep(250); // The network is now available; still wait for the user to retry.
      assert.deepEqual(fetches,before);
      assert.deepEqual(await snapshot(),prior);
      if(failed===art){
        // A worksheet result entered between attempts must not be erased.
        await input.press('Enter');
        assert.equal(await result.getAttribute('data-result'),'bad');
        worksheetNotice=await result.textContent();
        assert.equal(await notice.textContent(),'');
        assert.ok(await result.evaluate(el=>el.parentElement.matches('.oge-footer')));
      }
      if(failed===art)await launch.tap();
      else await launch.press('Enter');
    }
    await field('start').waitFor();
    assert.equal(await notice.textContent(),'');
    await field('preview').tap();
    assert.equal(await dialog.locator('.gq-preview[open] ol li').count(),3);
    await p.keyboard.press('Escape');
    await field('start').tap();
    assert.equal(await dialog.locator('[data-quest-state="question"] [data-bank-id]').getAttribute('data-bank-id'),ids[0]);
    if(optional){
      await field('hint').tap();
      assert.equal(await field('claim-hint').count(),0);
      await dialog.locator('.gq-hint').filter({hasText:'Проверяй утверждения по одному'}).waitFor();
    }
    await p.keyboard.press('Escape');
    await launch.and(p.locator(':focus')).waitFor();
    assert.equal(await result.textContent(),worksheetNotice);
    assert.deepEqual(await snapshot(),prior);
    const want=failed===entry?[initial,retried,art+'?retry=1']
      : failed===art?[initial,art,retried,art+'?retry=1']
      : optional?[initial,art,failed]:[initial,art];
    assert.equal(injected,!!failed);
    assert.deepEqual([...fetches].sort(),want.sort());
    await launch.press('Enter');await field('start').waitFor();
    await p.keyboard.press('Escape');
    await launch.and(p.locator(':focus')).waitFor();
    assert.deepEqual([...fetches].sort(),want,'warm reopen should reuse the recovered module');
    assert.deepEqual(await snapshot(),prior);
  }finally{await p.context().close();}
}
try{
  emulator=spawn('java',['-jar',join(deps,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],{stdio:'ignore'});
  await until(async()=>{assert.equal(emulator.exitCode,null);try{return await db('init')===null;}catch{return false;}},'starting local RTDB');
  browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM || undefined,args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
  for(const n of [15,16,17,18,19]){
    await solo(n);
    await lesson(n);
    assert.deepEqual(errors,[]);
    assert.deepEqual(blocked,[]);
  }
  await sharedRoute();
  for(const n of [15,16,17,18,19])await theoryFirst(n);
  await worksheetSounds();
  await themedRoute();
  await questSurprise();
  await worksheetSurprise();
  for(const n of [15,16,17,18,19]) {await referencePanel(n,320,568);await referencePanel(n,526,320);}
  console.log('OGE reference: 10 local theory/worksheet scenarios passed');
  await mathPunctuation();
  await worksheetAnswerFocus(16,320,568);
  await worksheetAnswerFocus(19,390,844);
  await questImportRecovery('oge-quest.js');
  await questImportRecovery('oge-quest-art.js',526);
  await questImportRecovery('oge-quest-claims.js');
  console.log('OGE 16: mixed, thematic, linked and insufficient-source routes passed');
  for(const n of [15,16,17,18,19]) {
    await geometryLab(n);
    console.log('OGE '+n+': laboratory pointer/keyboard, diagram, validation and progression passed');
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(blocked,[]);
  assert.deepEqual(verified,[15,16,17,18,19].flatMap(n=>n===18?['PUPIL1','PUPIL2','PUPIL3']:['PUPIL1','PUPIL2']));
} finally {
  await browser?.close();
  emulator?.kill();
}
