// Run from the repository root with the pinned emulator/SDK directory as argv[2].
// Browser requests are intercepted; no classroom, external profile or result is used.
import { strict as assert } from 'node:assert';
import { spawn } from 'node:child_process';
import { createHash, randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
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
const sizes = [[320,568],[390,844],[844,390],[1440,900]];
let browser, emulator;
async function visit(n) {
  const context = await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:900}});
  context.setDefaultTimeout(12500);
  const url = origin + '/testing-hosting/OGA/' + n + '/gaid.html';
  await context.addInitScript(port=>{window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};},port);
  await context.route('**/*',async r=>{
    const u = new URL(r.request().url()), name = u.pathname.slice('/testing-hosting/'.length);
    const js = body=>r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
    if (u.origin===base) return r.continue();
    if (u.href===url) return r.fulfill({contentType:'text/html',body:await readFile(name)});
    if (u.href.startsWith(origin+'/testing-hosting/')) {
      if (name===dir+'platform-api.js') return js(api);
      if (name===dir+'oge-geometry-guide.js') return js(runtime);
      if (name===dir+'oge-geometry-guide.css') return r.fulfill({contentType:'text/css',body:await readFile(name)});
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
  for(const id of ['boardToolbar','sessionPanel','lessonModal']) assert.equal(await page.locator('#'+id).count(),1,id);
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
async function solo(n){
  const p=await visit(n);
  try{
    const bank=JSON.parse(await readFile('EGA/config/oge-bank-v1/bank/task'+n+'.json','utf8'));
    const byId=new Map(bank.map(t=>[t.id,t]));
    const tasks=await p.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent).tasks.map(({id,sourceId,prototypeId,answers,puzzle,hint,explain,statement})=>({id,sourceId,prototypeId,answers,puzzle,hint,explain,statement})));
    const prototypes=[...new Set(tasks.map(t=>t.prototypeId))];
    assert.deepEqual(prototypes,bank.filter(t=>t.isPrototype).map(t=>t.id));
    assert.equal(new Set(tasks.map(t=>t.id)).size,tasks.length,'duplicate ID');
    for(const t of tasks){
      const item=byId.get(t.id);
      assert.equal(item?.sourceId,t.sourceId,t.id);
      assert.equal(item.prototypeId,t.prototypeId,t.id);
      assert.deepEqual(item.acceptedAnswers,t.answers,t.id);
      assert.ok(t.explain && t.hint && t.puzzle.choices[t.puzzle.correct],t.id);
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
      const failures=await p.evaluate(()=>{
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
        for(const q of ['#ogeRoom','#ogeInput','#ogeCheck','#ogeNext','#ogePrev','#ogeHelp','#ogePuzzle','#ogePdf','#ogeVariant','#ogePad']){
          const el=$(q),r=el.getBoundingClientRect();
          const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          check(r.bottom<=innerHeight+1 && r.left>=-1 && r.right<=innerWidth+1 && r.top>=-1 && el.contains(hit),q,
            'hidden control '+[r.left,r.right,r.top,r.bottom,innerWidth,innerHeight].map(Math.round).join('/')+
            ' hit='+(hit?.id||hit?.className||hit?.localName||'none')+' app='+$('#ogeApp').clientWidth);

        }
        return failures.slice(0,12);
      });
      assert.deepEqual(failures,[],n+' '+width+' '+failures.join(', '));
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
    const wrong=n===19?(first.answers.includes('1')?'2':'1'):'-999';
    await input.fill(wrong);await click(p,'#ogeCheck');
    if(n===19)assert.equal(await p.locator('[data-oge-choice="'+wrong+'"]').getAttribute('aria-pressed'),'true');
    assert.equal(await bar(),0);
    assert.equal(await p.locator('#ogeResult').getAttribute('data-result'),'bad');
    assert.equal(await p.locator('#ogeFeedback').getAttribute('data-result'),'bad');
    assert.notEqual(await p.locator('#ogeFeedback').evaluate(el=>getComputedStyle(el).animationName),'none');
    await p.emulateMedia({reducedMotion:'reduce'});
    if(n===19){await input.fill('');for(const v of first.answers[0])await click(p,'[data-oge-choice="'+v+'"]');}
    else await input.fill(first.answers[0].replace('.',','));
    await click(p,'#ogeCheck');
    assert.equal(await p.locator('#ogeResult').getAttribute('data-result'),'good');
    assert.equal(await p.locator('#ogeFeedback').evaluate(el=>getComputedStyle(el).animationName),'none');
    assert.equal(await bar(),1);
    await click(p,'#ogeCheck');
    assert.equal(await bar(),1);
    await click(p,'#ogePuzzle');
    const pieces=p.locator('.oge-options button'),good=first.puzzle.correct;
    await pieces.nth((good+1)%first.puzzle.choices.length).click();
    assert.equal(await p.locator('.oge-formula').getAttribute('data-answer'),'bad');
    await pieces.nth(good).dragTo(p.locator('.oge-formula'));
    assert.equal(await p.locator('.oge-formula').getAttribute('data-answer'),'good');
    if(n===16)assert.deepEqual(await p.locator('.oge-formula mfrac').first().evaluate(f=>Array.from(f.children,x=>x.textContent)),['1','2'],'single-digit TeX arguments');
    await p.keyboard.press('Escape');
    await click(p,'#ogeHelp');
    await p.getByRole('button',{name:'Показать решение',exact:true}).click();
    assert.equal(await p.locator('#ogeDialogBody p').count(),2);
    await click(p,'#ogeDialogClose');
    const layer=n===19?'#ogePadInk':'#ogeInk';
    await draw(p,layer);await ink(p,1,layer);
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
    console.log('OGE '+n+': '+tasks.length+' bank tasks, '+prototypes.length+' prototypes, responsive slides, puzzles, ink and progress passed');
  } finally {await p.context().close();}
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
  assert.deepEqual(verified,[15,16,17,18,19].flatMap(n=>n===18?['PUPIL1','PUPIL2','PUPIL3']:['PUPIL1','PUPIL2']));
} finally {
  await browser?.close();
  emulator?.kill();
}
