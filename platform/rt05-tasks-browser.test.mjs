import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtemp,readFile,rmdir,unlink,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {chromium} from 'playwright';

const html=await readFile(new URL('../EGA/17/tasks.html',import.meta.url),'utf8');
const bank=JSON.parse(html.match(/<script\b[^>]*\bid=["']task-bank["'][^>]*>([\s\S]*?)<\/script>/i)?.[1]??'null');
const chapter=n=>bank.filter(t=>t.chapter===n);
const noSource=/MathM|1017-\d+|аналог\s*(?:ЕГЭ|20\d\d)|реальн[а-яё]*\s*ЕГЭ|задач[а-яё]*\s*№\s*\d+/i;
const strokes='#ink path,#ink polyline';
const srcHash='6f821ed2e70713ba1b0e421f93c497df4e87b2bd560a51125595397437d70bab';
const ids=s=>s.map(Number).sort((a,b)=>a-b);

test('one self-contained document with the 66 curated prototypes in teaching order',()=>{
 assert.doesNotMatch(html,/board-pilot|twc1\.net|\btas\b|\bтас\b|\bacceptTasLessonChannel\b|tasks\.json|tasks-lesson\.js|solutions\.js|RTCPeerConnection|Окно для ученика/i);
 assert.doesNotMatch(html,/<script\b[^>]*\ssrc\s*=|<link\b[^>]*stylesheet|@import\s/i);
 assert.match(html,/interactive-lesson-runtime\.js/);
 assert.match(html,/\bcreateInteractiveLessonRuntime\s*\(/);
 assert.ok(Array.isArray(bank),'bank must be inside the HTML');
 assert.deepEqual([1,2,3,4].map(n=>chapter(n).length),[16,9,21,20]);
 // Golden check against the curated workbook, not a second copy of the bank.
 const ordered=bank.map(t=>[t.id,t.chapter,t.intro,t.a,t.b]);
 assert.equal(createHash('sha256').update(JSON.stringify(ordered)).digest('hex'),srcHash);
 assert.equal(new Set(bank.map(t=>t.id)).size,66);
 assert.deepEqual(ids(bank.flatMap(t=>[t.id,...t.aliases])),Array.from({length:83},(_,i)=>i+1).filter(id=>id!==58&&id!==19));
 assert.equal(bank.find(t=>t.aliases.includes('14')).id,'13');
 for(const n of [1,2,3,4]){
  let last=0;
  const keys=new Set();
  for(const t of chapter(n)){
   assert.ok(Number.isInteger(t.difficulty)&&t.difficulty>=1&&t.difficulty<=5&&t.difficulty>=last);
   last=t.difficulty;
   assert.ok(!t.src&&t.prototype.trim()&&t.intro.trim()&&t.a.trim()&&t.b.trim());
   const key=t.prototype.trim().toLowerCase();
   assert.ok(!keys.has(key),key);keys.add(key);
   assert.doesNotMatch([t.intro,t.a,t.b].join(' '),noSource);
  }
 }
});

async function ready(page){
 page.setDefaultTimeout(7500);
 await page.locator('#workspace').waitFor();
 await page.locator('#condition .intro').waitFor();
}

async function draw(p){
 await p.locator('#pen').click();
 const board=p.locator('#ink');await board.scrollIntoViewIfNeeded();
 const {x,y,width,height}=await board.boundingBox();
 await p.mouse.move(x+width/3,y+height/3);await p.mouse.down();
 await p.mouse.move(x+width/2,y+height/2,{steps:5});await p.mouse.up();
 await p.locator(strokes).first().waitFor({state:'attached'});
}
async function layout(page,task){
 const data=await page.evaluate(()=>{
  const e=s=>document.querySelector(s),box=s=>e(s).getBoundingClientRect();
  const prompt=box('#condition'),dock=box('#joint-tools'),paper=box('.writing');
  const buttons=['#cursor','#pen','#eraser','#color','#thickness','#undo','#clear'].map(box);
  return {task:e('#task').value,chapter:e('#chapter').value,text:document.body.innerText,
   parts:['.intro','.part-a','.part-b'].map(q=>e('#condition '+q).textContent.trim()),
   images:e('#condition').matches('img')||!!e('#condition').querySelector('img,canvas,svg image'),
   labels:[...document.querySelectorAll('#condition b')].every(b=>b.getBoundingClientRect().height<=parseFloat(getComputedStyle(b).lineHeight)+2),
   borderless:['.sheet','.writing','#ink','#joint-tools'].every(q=>parseFloat(getComputedStyle(e(q)).borderTopWidth)===0),
   font:parseFloat(getComputedStyle(e('#condition .intro')).fontSize),
   vertical:dock.height>dock.width&&dock.right<=paper.left+1&&buttons.every(b=>b.height>0&&b.width>0&&
      b.left>=dock.left-1&&b.right<=dock.right+1&&Math.abs((b.left+b.right-dock.left-dock.right)/2)<5),
   fits:prompt.bottom<=paper.top+1&&paper.height>100&&paper.left>0&&paper.right<innerWidth&&
      document.documentElement.scrollWidth<=innerWidth+1&&e('#condition').scrollWidth<=e('#condition').clientWidth+2,
   solution:!!e('#solution')?.getClientRects().length};
 });
 assert.equal(data.task,task.id);assert.equal(+data.chapter,task.chapter);
 assert.deepEqual(data.parts,[task.intro,task.a,task.b]);
 assert.equal(data.images,false);assert.equal(data.solution,false);assert.doesNotMatch(data.text,noSource);
 assert.ok(data.parts.every(s=>s.length>4)&&data.font>=14&&data.vertical&&data.fits&&data.labels&&data.borderless,JSON.stringify(data));
}

// No web server or neighbouring files. Exercise the exact download, renamed,
// using ordinary browser file-origin rules with the network disconnected.
async function offline(c,local){
 const errors=[];
 c.on('request',req=>{
  const u=new URL(req.url());
  if(!(u.protocol==='file:'&&u.pathname===new URL(local).pathname&&req.resourceType()==='document')&&u.protocol!=='blob:')errors.push('Unexpected request: '+u.href);
 });
 c.on('page',p=>{
  p.on('pageerror',e=>errors.push(e.message));
  p.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  p.on('websocket',s=>errors.push('Unexpected socket: '+s.url()));
 });
 let p=await c.newPage();
 await p.goto(local);await ready(p);
 assert.equal(await p.locator('#download-html').isVisible(),false);
 assert.equal(await p.locator('iframe,script[src],link[rel="stylesheet"]').count(),0);
 assert.ok(await p.evaluate(()=>!navigator.onLine));
 assert.equal(await p.locator(strokes).count(),0);
 await draw(p);
 await p.locator('#next').click();assert.equal(await p.locator(strokes).count(),0);
 await p.locator('#prev').click();assert.equal(await p.locator(strokes).count(),1);
 await p.close();p=await c.newPage();
 await p.goto(local);await ready(p);await p.locator(strokes).first().waitFor({state:'attached'});
 await p.locator('#undo').click();assert.equal(await p.locator(strokes).count(),0);
 await p.reload();await ready(p);assert.equal(await p.locator(strokes).count(),0);
 for(const [i,t] of bank.entries()){
  if(i)await p.locator('#next').evaluate(e=>e.click());
  await layout(p,t);
  assert.equal(+await p.locator('#page').inputValue(),i+1);
 }
 assert.equal(await p.locator('#next').isDisabled(),true);
 for(const [width,height] of [[320,568],[390,844]]){
  await p.setViewportSize({width,height});
  const long=bank.reduce((a,t)=>(t.intro+t.a+t.b).length>(a.intro+a.a+a.b).length?t:a);
  await p.locator('#chapter').selectOption(String(long.chapter));
  await p.locator('#task').selectOption(long.id);
  await layout(p,long);
  await p.locator('#chapter').selectOption('2');
  await layout(p,chapter(2)[0]);
  await p.locator('#task').selectOption('78');
  await layout(p,bank.find(t=>t.id==='78'));
  await p.locator('#zoom').click();
  assert.equal(await p.locator('#detail img').count(),0);
  assert.doesNotMatch(await p.locator('#detail').innerText(),noSource);
  await p.keyboard.press('Escape');
 }
 const pending=p.waitForEvent('download',{timeout:45000});await p.locator('#pdf').click();
 const pdf=(await readFile(await (await pending).path())).toString('latin1');
 assert.ok(pdf.startsWith('%PDF-')&&pdf.trimEnd().endsWith('%%EOF'));
 assert.equal(pdf.match(/\/Type\s*\/Page\b/g)?.length,chapter(2).length);
 assert.equal(c.pages().length,1);assert.deepEqual(errors,[]);
}

test('hosted HTML downloads unchanged and opens offline: prompts, navigation, ink, mobile, PDF',{timeout:120000},async t=>{
 const b=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined});
 t.after(()=>b.close());
 const dir=await mkdtemp(join(tmpdir(),'tasks17-'));
 const path=join(dir,'Задачник 17 (1).html');
 t.after(async()=>{await unlink(path).catch(e=>{if(e.code!=='ENOENT')throw e;});await rmdir(dir);});
 const c=await b.newContext({acceptDownloads:true,viewport:{width:1440,height:900}});
 const errors=[];
 // Browser-managed HTML downloads do not reliably use Playwright routes.
 // Serve only the one file on ephemeral loopback, not the repository tree.
 const route='/testing-hosting/EGA/17/tasks.html';
 const server=createServer((req,res)=>{
  if(req.url.split('?')[0]===route){
   res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
   res.end(html);return;
  }
  if(req.url!=='/favicon.ico')errors.push('Unexpected resource: '+req.url);
  res.writeHead(204);res.end();
 });
 await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
 t.after(()=>server.close());
 const url='http://127.0.0.1:'+server.address().port+route;
 await c.route('**/*',r=>{
  const u=new URL(r.request().url());u.search='';
  if(u.href===url)return r.continue();
  errors.push('Unexpected request: '+u.href);return r.abort();
 });
 const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
 const old=url+'?task=14&tas=1&role=teacher';
 await p.goto(old);await ready(p);
 await layout(p,bank.find(t=>t.id==='13'));
 assert.equal(p.url(),old);
 assert.equal(await p.locator('#pen').isEnabled(),true);
 const link=p.locator('#download-html[download]');
 const destination=new URL(await link.evaluate(a=>a.href));
 assert.equal(destination.origin+destination.pathname,url);
 assert.deepEqual([...destination.searchParams.keys()].filter(k=>k!=='download'),[]);
 assert.equal(destination.hash,'');
 const download=p.waitForEvent('download');await link.click();
 const d=await download;
 assert.match(d.suggestedFilename(),/\.html$/i);
 await d.saveAs(path);
 assert.equal(await readFile(path,'utf8'),html,'downloaded HTML must be the original file, with no live state');
 assert.equal(c.pages().length,1);assert.deepEqual(errors,[]);await c.close();
 const local=await b.newContext({offline:true,acceptDownloads:true,viewport:{width:1440,height:900}});
 await offline(local,pathToFileURL(path).href);
 await local.close();
});

// Same pinned SDK, disposable Firebase emulator and synthetic GAS contract as
// the formula browser smoke. No network target from the actual deployment is
// used and checks here are not a claim about production Firebase access rules.
const assets=process.env.RT05_FIREBASE_ASSETS||process.env.RUNNER_TEMP;
const hashes={
 'firebase-database-emulator-v4.11.2.jar':'b70d99344caf17c98b6f910fa8f6edf32a7c016cb1035e8915f70d38901eb97f',
 'firebase-app.js':'2fddac0600772c36b848b6b9651e52d00eb8f0a3656b5c24246cd8380b0e452a',
 'firebase-database.js':'3901ffc5c5e73d984da3b38c6246cfb2adb5fcd6377dc4b62c0b60ed997198d6'
};
const names={PUPIL1:'Тест Первый',PUPIL2:'Тест Второй',PUPIL3:'Тест Третий',PUPIL4:'Тест Четвёртый'};
const room='sharedInteractives/ege-task17-planimetry-workbook-v1/currentSession';
async function until(query,label,timeout=14000){
 const stop=Date.now()+timeout;
 do{if(await query())return;await sleep(100);}while(Date.now()<stop);
 throw new Error('Timed out: '+label);
}
async function isolatedFirebase(t){
 assert.ok(assets,'Set RT05_FIREBASE_ASSETS to the existing RT-05 pinned SDK / emulator directory');
 const js={};
 await Promise.all(Object.entries(hashes).map(async([name,hash])=>{
  const bits=await readFile(join(assets,name));
  assert.equal(createHash('sha256').update(bits).digest('hex'),hash,name);
  if(name.endsWith('.js'))js[name]=bits;
 }));
 const port=Number(process.env.RT05_TASKS_EMULATOR_PORT||19018);
 const base='http://127.0.0.1:'+port,ns='demo-tasks17-'+randomUUID().slice(0,12);
 const errors=[],fixtureHits=[],solutions=[],validated=[],posts=[],trace=[];
 const readDb=async(path='')=>{
  const r=await fetch(base+'/'+path+'.json?ns='+ns,{signal:AbortSignal.timeout(2000)});
  assert.equal(r.status,200);return r.json();
 };
 let emulatorLogs='';
 const emulator=spawn('java',['-jar',join(assets,'firebase-database-emulator-v4.11.2.jar'),'--host','127.0.0.1','--port',String(port)],
  {stdio:['ignore','pipe','pipe']});
 emulator.on('error',e=>errors.push('emulator: '+e.message));
 for(const stream of [emulator.stdout,emulator.stderr])stream.on('data',d=>{emulatorLogs=(emulatorLogs+d).slice(-4096);});
 t.after(()=>{emulator.kill();});
 await until(async()=>{
  assert.equal(emulator.exitCode,null,emulatorLogs);
  try{return await readDb()===null;}catch{return false;}
 },'emulator empty isolated namespace',20000);

 const isolateDb=body=>body.replace(/https:\/\/[a-z\d.-]+\.(?:firebasedatabase\.app|firebaseio\.com)\/?/gi,'https://'+ns+'.firebaseio.com');
 const asset=path=>readFile(new URL('../'+path,import.meta.url),'utf8');
 const origin=base,root=origin+'/testing-hosting/',url=root+'EGA/17/tasks.html',gas=origin+'/validate';
 const teacherCode='SYNTHETIC-'+randomUUID(), teacherHash=createHash('sha256').update(teacherCode).digest('hex');
 const api=(await asset('shared/interactive/v1/platform-api.js'))
  .replace(/teacherCodeHash:\s*'[a-f\d]{64}'/, "teacherCodeHash: '"+teacherHash+"'")
  .replace(/url:\s*'https:\/\/script\.google\.com\/[^']+'/, "url: '"+gas+"'");
 assert.ok(api.includes(teacherHash)&&api.includes(gas),'missing legacy teacher/JSONP contracts');
 const browser=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
  args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 t.after(()=>browser.close());
 async function visit(name){
  const c=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:940},reducedMotion:'reduce'});
  await c.addInitScript(port=>{window.__INTERACTIVE_RTDB_EMULATOR__={host:'127.0.0.1',port};},port);
  let page;
  await c.route(/^https?:/,async r=>{
   const request=r.request(),u=new URL(request.url()),filename=u.pathname.split('/').at(-1);
   const mime=(contentType,body)=>r.fulfill({contentType,headers:{'Access-Control-Allow-Origin':'*'},body});
   const jsBody=body=>mime('text/javascript',body);
   if(u.href===url)return mime('text/html; charset=utf-8',isolateDb(html));
   if(u.href.startsWith(root)&&/^shared\/interactive\/v1\/[a-z\d-]+\.m?js$/.test(u.href.slice(root.length))){
    fixtureHits.push({name,filename});
    return jsBody(filename==='platform-api.js'?api:isolateDb(await asset(u.href.slice(root.length))));
   }
   if(u.origin==='https://www.gstatic.com'&&u.pathname.startsWith('/firebasejs/12.18.0/')&&Object.hasOwn(js,filename))return jsBody(js[filename]);
   if(u.origin+u.pathname===gas){
    if(request.method()==='POST'){posts.push(name);return r.fulfill({json:{ok:false,error:'Synthetic lesson must not create results.'}});}
    const code=u.searchParams.get('code'),cb=u.searchParams.get('callback');
    if(u.searchParams.get('action')==='validateStudent'&&/^[\w]+$/.test(cb||'')){
     if(code==='INVALID')return jsBody(cb+'({"ok":false,"error":"Код не найден"});');
     if(Object.hasOwn(names,code)){
      validated.push({name,code});
      return jsBody(cb+'('+JSON.stringify({ok:true,student:{studentId:'id-'+code,studentName:names[code]}})+');');
     }
    }
   }
   if(u.origin==='https://www.mathm.ru'&&u.pathname.startsWith('/zad/ege/zad17/')&&request.resourceType()==='image'){
    solutions.push({name,path:u.pathname});
    return mime('image/svg+xml','<svg xmlns="http://www.w3.org/2000/svg" width="600" height="120"><circle cx="60" cy="60" r="55"/></svg>');
   }
   if(u.origin===base&&/^\/\.(?:lp|ws)$/.test(u.pathname)){trace.push('RTDB '+u.pathname);return r.continue();}
   errors.push(name+' unexpectedly requested '+u.origin+u.pathname);return r.abort();
  });
  page=await c.newPage();
  page.on('pageerror',err=>errors.push(name+': '+err.message));
  page.on('console',m=>{if(['warning','error'].includes(m.type()))trace.push(name+' '+m.text());});
  page.on('requestfailed',r=>trace.push(name+' failed '+new URL(r.url()).origin+new URL(r.url()).pathname+' '+r.failure()?.errorText));
  page.on('popup',()=>errors.push(name+': unexpected popup'));
  page.on('websocket',s=>{trace.push(name+' websocket '+new URL(s.url()).origin);s.on('socketerror',e=>trace.push(name+' socket '+e));if(!s.url().startsWith('ws://127.0.0.1:'+port+'/'))errors.push(name+': unexpected websocket '+new URL(s.url()).origin);});
  await page.goto(url);await ready(page);page.setDefaultTimeout(20000);
  return page;
 }
 return {visit,teacherCode,errors,fixtureHits,solutions,validated,posts,trace,emulatorLog:()=>emulatorLogs,
  db:path=>readDb(room+(path?'/'+path:'')),allRooms:()=>readDb('sharedInteractives')};
}
async function matchInk(first,second,index){
 const a=first.locator(strokes).nth(index),b=second.locator(strokes).nth(index);
 await b.waitFor({state:'attached'});
 const final=await a.getAttribute('d');
 await second.waitForFunction(({index,final})=>document.querySelectorAll('#ink path,#ink polyline')[index]?.getAttribute('d')===final,{index,final});
 for(const key of ['stroke','stroke-width','stroke-linecap','stroke-linejoin']){
  assert.equal(await b.getAttribute(key),await a.getAttribute(key),key);
 }
}
async function pointerDown(p){
 await p.locator('#pen').click();
 const board=p.locator('#ink');await board.scrollIntoViewIfNeeded();
 const {x,y,width,height}=await board.boundingBox();
 await p.mouse.move(x+width/3,y+height/3);await p.mouse.down();
 await p.mouse.move(x+width*.42,y+height*.48,{steps:5});
 return async()=>{await p.mouse.move(x+width/2,y+height*.6,{steps:6});await p.mouse.up();};
}

test('formula runtime: instant teacher start, four late pupils, sync, teacher solutions and restore',{timeout:140000},async t=>{
 const x=await isolatedFirebase(t);
 const loginAction=(p,name)=>p.locator('#lessonActions').getByRole('button',{name,exact:true}).click();
 const pen=p=>p.locator(strokes);
 const mark=async(p,id)=>p.waitForFunction(id=>document.querySelector('#task').value===id,id);
 const host=await x.visit('teacher');
 const a=await x.visit('PUPIL1');
 const b=await x.visit('PUPIL2');
 assert.deepEqual(x.fixtureHits,[],'solo must not attempt the optional shared import');
 for(const p of [host,a,b])assert.equal(await p.locator('#solution').isVisible(),false);
 await draw(host);
 const initialInk=await pen(host).first().getAttribute('d');
 await host.locator('#next').click();
 assert.equal(await host.locator('#task').inputValue(),bank[1].id);
 async function loginTeacher(p,checkWrong=false){
  await p.locator('#jointLesson').click();
  await loginAction(p,'Войти как учитель');
  if(checkWrong){
   await p.locator('#teacherCode').fill('WRONG');
   await loginAction(p,'Войти');
   await p.locator('#lessonMessage').filter({hasText:/Неверный код/}).waitFor();
   assert.equal(await x.db(),null,'a wrong teacher code must not create a room');
  }
  await p.locator('#teacherCode').fill(x.teacherCode);
  await loginAction(p,'Войти');
 }
 async function loginStudent(p,code,{start=true}={}){
  if(start){
   await p.locator('#jointLesson').click();
   await loginAction(p,'Войти как ученик');
  }
  assert.equal(await p.locator('#studentCode').getAttribute('type'),'password');
  await p.locator('#studentCode').fill(code);
  await loginAction(p,'Подключиться');
 }
 await loginTeacher(host,true);
 await host.locator('#solution').waitFor();
 assert.equal(await host.locator('#workbookLesson[open],#lessonStart,#lessonOne,#lessonTwo').count(),0);
 await host.locator('#sessionCount').filter({hasText:'Учеников: 0'}).waitFor();
 const firstState=await x.db('state');
 assert.equal(firstState.status,'live');
 assert.equal(firstState.page,bank[1].id);
 assert.equal(firstState.limit,undefined);
 assert.equal(firstState.players,undefined);
 assert.equal(await host.locator('#next').isEnabled(),true,'teacher can manage the lesson before pupils connect');
 await host.locator('#prev').click();await mark(host,bank[0].id);
 await until(async()=> (await x.db('state'))?.page===bank[0].id,'teacher can advance alone');
 await host.locator('#next').click();await mark(host,bank[1].id);
 await loginStudent(a,'INVALID');
 await a.locator('#lessonMessage').filter({hasText:/Код не найден|Код ученика не подтверждён/i}).waitFor();
 await Promise.all([loginStudent(a,'PUPIL1',{start:false}),loginStudent(b,'PUPIL2')]);
 await host.locator('#sessionCount').filter({hasText:'Учеников: 2'}).waitFor();
 for(const p of [a,b]){
  await mark(p,bank[1].id);
  await p.locator('#lesson-status').filter({hasText:'Ученик · совместный урок'}).waitFor();
  assert.equal(await p.locator('#solution').isVisible(),false);
  assert.equal(await p.locator('#next').isDisabled(),true);
  assert.equal(await p.locator('dialog[open]').count(),0,'pupil opens the board without a second dialog');
 }
 assert.equal(await pen(host).count(),0);
 assert.equal(await pen(a).count(),0);assert.equal(await pen(b).count(),0);
 assert.deepEqual(x.solutions,[]);
 assert.deepEqual(x.validated.map(r=>r.code).sort(),['PUPIL1','PUPIL2']);
 const state=await x.db();
 assert.ok(state,'no workbook session written to the isolated namespace');
 assert.doesNotMatch(JSON.stringify(state),/SYNTHETIC-|PUPIL1|PUPIL2|Тест Первый|Тест Второй/,'access codes written into shared state');
 assert.ok(x.fixtureHits.some(r=>r.filename==='interactive-lesson-runtime.js'));
 assert.ok(x.fixtureHits.some(r=>r.filename==='realtime-lifecycle.js'));
 assert.ok(x.fixtureHits.some(r=>r.filename==='platform-api.js'));
 assert.ok(!(await x.allRooms())?.['ege-task17-planimetry-kitchen-v1'],'the workbook overwrote the formula room');

 assert.equal(bank[1].id,'83');
 await host.locator('#solution').click();
 const localModal=host.locator('#solution-overlay[open]');
 await localModal.getByRole('heading',{name:'а) Доказательство'}).waitFor();
 assert.equal(await localModal.locator('svg[role="img"]').count(),1);
 assert.match(await localModal.locator('.answer-written').innerText(),/AN = 2KM/);
 await localModal.locator('[data-part="b"]').click();
 assert.match(await localModal.locator('.answer-result').innerText(),/6,5/);
 assert.equal(await localModal.locator('svg[role="img"]').count(),1);
 assert.deepEqual(x.solutions,[],'the written solution must not request the external answer image');
 for(const p of [a,b])assert.equal(await p.locator('dialog[open],#solution:visible').count(),0);
 await host.keyboard.press('Escape');
 await host.locator('#prev').click();await mark(a,bank[0].id);await mark(b,bank[0].id);
 assert.equal(await pen(host).count(),0,'private pencil marks leaked into the room');
 await host.locator('#solution').click();
 const modal=host.locator('#solution-overlay[open]');
 for(const [i,suffix] of ['resh/25a.jpg','resh/25b.jpg'].entries()){
  if(i)await modal.locator('[data-part="b"]').click();
  await modal.locator('img[src$="/'+suffix+'"]').evaluate(img=>img.decode());
  assert.deepEqual(x.solutions.at(-1),{name:'teacher',path:'/zad/ege/zad17/'+suffix});
  for(const p of [a,b])assert.equal(await p.locator('dialog[open],#solution:visible').count(),0);
 }
 await host.keyboard.press('Escape');
 await host.locator('#color').fill('#ff00ff');
 await host.locator('#thickness').fill('8');
 const release=await pointerDown(host);
 for(const p of [a,b])await pen(p).first().waitFor({state:'attached'});
 await release();
 for(const p of [a,b])await matchInk(host,p,0);
 const sharedInk=await pen(host).first().getAttribute('d');
 await draw(a);
 for(const p of [host,b])await matchInk(a,p,1);
 await a.locator('#undo').click();
 for(const p of [host,b])await pen(p).nth(1).waitFor({state:'detached'});
 assert.equal(await pen(host).first().getAttribute('d'),sharedInk);
 await host.locator('#chapter').selectOption('2');
 for(const p of [a,b]){await mark(p,chapter(2)[0].id);assert.equal(await pen(p).count(),0);}
 await host.locator('#chapter').selectOption('1');
 for(const p of [a,b]){await mark(p,bank[0].id);await matchInk(host,p,0);}

 // A restored teacher tab must attach to the same current session and ink.
 await host.reload();await ready(host);await loginTeacher(host);
 await host.locator('#solution').waitFor();await matchInk(a,host,0);await mark(host,bank[0].id);
 assert.equal(await pen(host).count(),1);
 assert.notEqual(await pen(host).first().getAttribute('d'),initialInk);
 // A pupil reload requires the personal code again, but the same tab reuses
 // its random author identity and restores the current page and drawing.
 const before=await x.db('state');
 await a.reload();await ready(a);
 await loginStudent(a,'PUPIL1');
 await a.locator('#lesson-status').filter({hasText:'Ученик · совместный урок'}).waitFor();
 await mark(a,bank[0].id);await matchInk(host,a,0);
 assert.equal(await pen(a).count(),1);
 const resumed=await x.db('state');
 assert.equal(resumed.sessionId,before.sessionId);
 assert.deepEqual(resumed,before,'student reload must not write room state');
 const late=await x.visit('PUPIL3');
 const fourth=await x.visit('PUPIL4');
 await Promise.all([loginStudent(late,'PUPIL3'),loginStudent(fourth,'PUPIL4')]);
 await host.locator('#sessionCount').filter({hasText:'Учеников: 4'}).waitFor();
 for(const p of [late,fourth]){
  await p.locator('#lesson-status').filter({hasText:'Ученик · совместный урок'}).waitFor();
  await mark(p,bank[0].id);await matchInk(host,p,0);
  assert.equal(await p.locator('#solution').isVisible(),false);
 }
 assert.deepEqual(await x.db('state'),before,'new pupils must not rewrite a live lesson, its page or capacity');
 await draw(fourth);
 for(const p of [host,a,b,late])await matchInk(fourth,p,1);
 await fourth.locator('#jointLesson').click();
 await fourth.locator('#lessonLeave').click();
 await host.locator('#sessionCount').filter({hasText:'Учеников: 3'}).waitFor();
 await host.locator('#jointLesson').click();
 await host.locator('#lessonEnd').click();
 await until(async()=>await x.db('state')===null,'lesson close committed to Firebase').catch(async e=>{
  t.diagnostic(JSON.stringify({stateStatus:(await x.db('state'))?.status, currentRoom:(await x.db('state'))?.sessionId===before.sessionId,
   notice:await host.locator('#lesson-status').textContent(), modal:await host.locator('#workbookLessonStatus').textContent(),
   modalOpen:await host.locator('#workbookLesson[open]').count(), trace:x.trace, errors:x.errors}));
  throw e;
 });
 for(const p of [host,a,b,late,fourth]){
  await p.locator('#solution').waitFor({state:'hidden'});
  await p.locator('#next:enabled').waitFor();
 }
 assert.deepEqual(x.posts,[],'geometry worksheet tried to submit grades');
 assert.deepEqual(x.errors,[]);
});
