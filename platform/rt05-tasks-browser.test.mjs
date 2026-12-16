import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {mkdtemp,readFile,rmdir,unlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {chromium} from 'playwright';

const html=await readFile(new URL('../EGA/17/tasks.html',import.meta.url),'utf8');
const bank=JSON.parse(html.match(/<script\b[^>]*\bid=["']task-bank["'][^>]*>([\s\S]*?)<\/script>/i)?.[1]??'null');
const chapter=n=>bank.filter(t=>t.chapter===n);
const noSource=/MathM|1017-\d+|аналог\s*(?:ЕГЭ|20\d\d)|реальн[а-яё]*\s*ЕГЭ|задач[а-яё]*\s*№\s*\d+/i;
const strokes='#ink path,#ink polyline';
const srcHash='6f821ed2e70713ba1b0e421f93c497df4e87b2bd560a51125595397437d70bab';
const ids=s=>s.map(Number).sort((a,b)=>a-b);

test('one self-contained document with the 66 curated prototypes in teaching order',()=>{
 assert.doesNotMatch(html,/board-pilot|twc1\.net|\btas\b|\bтас\b|\bacceptTasLessonChannel\b|tasks\.json|tasks-lesson\.js|solutions\.js|shared\/interactive\//i);
 assert.doesNotMatch(html,/<script\b[^>]*\ssrc\s*=|<link\b[^>]*stylesheet|\bimport\s*(?:\(|\{|\*|["'])|@import\s/i);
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

// A second local window, not a remote account. Only the optional solution
// image is simulated; do not contact third-party sites from CI.
test('local student view: page and fresh ink mirror; private notes and solutions stay on the host',{timeout:45000},async t=>{
 const b=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined});
 t.after(()=>b.close());
 const c=await b.newContext({viewport:{width:1440,height:900}});
 const requests=[],errors=[];
 c.on('page',p=>{
  p.on('pageerror',e=>errors.push(e.message));
  p.on('websocket',s=>errors.push(s.url()));
 });
 await c.route(/^https?:/,r=>{
  const req=r.request(),u=new URL(req.url());
  if(req.resourceType()==='image'&&u.origin==='https://www.mathm.ru'&&u.pathname.startsWith('/zad/ege/zad17/')){
   requests.push(u.pathname);
   return r.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="600" height="120"><circle cx="60" cy="60" r="55"/></svg>'});
  }
  errors.push('Unexpected request: '+u.href);return r.abort();
 });
 const p=await c.newPage();
 await p.goto(new URL('../EGA/17/tasks.html',import.meta.url).href);await ready(p);
 const solution=p.locator('#solution');
 const ink=page=>page.locator(strokes);
 assert.equal(await solution.isVisible(),false);
 await draw(p);
 const personal=await ink(p).first().getAttribute('d');
 async function start(){
  await p.locator('#jointLesson').click();
  assert.equal(await p.locator('#lessonModal a,#lessonModal form').count(),0);
  const popup=c.waitForEvent('page',{timeout:7500});
  await p.locator('#lessonStart').click();
  const child=await popup;await ready(child);await solution.waitFor();
  assert.equal(child.url(),'about:blank');
  assert.equal(await child.evaluate(()=>window.opener===null),true);
  assert.equal(await ink(p).count(),0);assert.equal(await ink(child).count(),0);
  assert.equal(await child.locator('#condition').textContent(),await p.locator('#condition').textContent());
  return child;
 }
 const g=await start();
 assert.deepEqual(requests,[]);
 await draw(p);await ink(g).first().waitFor({state:'attached'});
 for(const key of ['d','stroke','stroke-width'])assert.equal(await ink(g).first().getAttribute(key),await ink(p).first().getAttribute(key));
 await p.locator('#grid').click();assert.equal(await g.locator('.writing.gridded').count(),0);
 await p.locator('#grid').click();assert.equal(await g.locator('.writing.gridded').count(),1);
 await p.locator('#undo').click();assert.equal(await ink(g).count(),0);
 await draw(p);
 const modal=p.locator('#solution-overlay[open]');
 for(const [id,parts] of [['25',['resh/25a.jpg','resh/25b.jpg']],['83',['otv/83.jpg']]]){
  if(id==='83'){
   await p.locator('#next').click();
   await g.locator('#condition .intro').filter({hasText:bank[1].intro}).waitFor();
   assert.equal(await ink(g).count(),0);
  }
  await solution.click();
  for(const [i,suffix] of parts.entries()){
   if(i)await modal.locator('[data-part="b"]').click();
   await modal.locator('img[src$="/'+suffix+'"]').evaluate(img=>img.decode());
   assert.equal(requests.at(-1),'/zad/ege/zad17/'+suffix);
   assert.equal(await g.locator('img,dialog,script,#solution,#jointLesson').count(),0);
   assert.doesNotMatch(await g.locator('body').innerText(),/Решение|Доказательство|MathM/i);
  }
  await p.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
 }
 await p.locator('#prev').click();await ink(g).first().waitFor({state:'attached'});
 await p.locator('#jointLesson').click();
 const closed=g.waitForEvent('close');await p.locator('#lessonStop').click();await closed;
 await solution.waitFor({state:'hidden'});
 assert.equal(await ink(p).count(),1);assert.equal(await ink(p).first().getAttribute('d'),personal);
 const second=await start();await second.close();await solution.waitFor({state:'hidden'});
 assert.equal(await ink(p).count(),1);
 // A blocked popup must not switch notebooks or enable the solution.
 await p.evaluate(()=>{window.open=()=>null;});
 await p.locator('#jointLesson').click();await p.locator('#lessonStart').click();
 await p.locator('#lessonError').waitFor();
 assert.equal(await solution.isVisible(),false);assert.equal(await ink(p).count(),1);
 assert.equal(c.pages().length,1);assert.deepEqual(errors,[]);
 await c.close();
});
