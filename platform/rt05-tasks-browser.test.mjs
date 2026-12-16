import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

const origin='https://arthur200014.github.io',root='/testing-hosting/',url=origin+root+'EGA/17/tasks.html';
const cabinet='http://127.0.0.1:18081';
const asset=name=>readFile(new URL('../'+name,import.meta.url));
const parent=`<!doctype html><meta charset="utf-8"><script type="module">
import {createSandboxedInteractiveFrame} from '/interactive-lesson-broker.mjs';
window.mount=(role,mode,projection,replay)=>{
 const session={id:'11111111-1111-4111-8111-111111111111',materialId:'ege-task17-planimetry-tasks-v1',materialVersion:1,
  mode,participantCount:1,participantSlot:role==='teacher'?0:1};
 const subscribers=new Map();
 window.events=[];
 const client={leave(){},subscribe(key,fn){subscribers.set(key,fn);if(key==='shared')replay.forEach(fn);return ()=>subscribers.delete(key);},
  async send(stream,kind,target,value){
   if(kind==='page' && window.pausePage)await new Promise(resolve=>{window.finishPage=resolve;});
   const event={revision:events.length+1,kind,target,value};
   events.push(event);subscribers.get(stream)?.(event);return event;
  }};
 const inspection=projection?{membershipId:'22222222-2222-4222-8222-222222222222',slot:1}:null;
 const widget=createSandboxedInteractiveFrame({session,role,client,inspection,onPdf:async()=>{}});
 window.emit=event=>subscribers.get('shared')(event);
 widget.frame.style.cssText='width:100%;height:820px;border:0';
 widget.frame.addEventListener('load',()=>widget.status({state:'ready',pending:0}));
 document.body.append(widget.frame);
};
</script><body></body>`;

// Fixture cabinet and external images only. The published page, actual broker,
// sandbox, channel, adapter, export and browser UI all run from this checkout.
async function fixture(browser,role,mode,projection=false,replay=[]){
 const c=await browser.newContext({viewport:{width:1440,height:900}});
 const errors=[],requests=[];
 await c.route('**/*',async r=>{
  const u=new URL(r.request().url()),rel=u.pathname.slice(root.length);
  const local=(type,body)=>r.fulfill({contentType:type,headers:{'Access-Control-Allow-Origin':'*'},body});
  if(u.origin===cabinet&&u.pathname==='/')return local('text/html',parent);
  if(u.origin===cabinet&&u.pathname==='/interactive-lesson-broker.mjs')return local('text/javascript',await asset('platform/interactive-lesson-broker.mjs'));
  if(u.origin===origin&&u.pathname.startsWith(root)&&/^(?:EGA\/17|shared\/interactive\/v1)\/[a-zA-Z0-9_-]+\.(?:html|mjs|js|json|css)$/.test(rel)){
   const mime={html:'text/html',css:'text/css',json:'application/json'};
   return local(mime[rel.split('.').at(-1)]||'text/javascript',await asset(rel));
  }
  if(role==='teacher'&&u.protocol==='https:'&&/^(?:www\.)?mathm\.ru$/.test(u.hostname)&&r.request().resourceType()==='image'){
   requests.push(u.pathname);
   return local('image/svg+xml','<svg xmlns="http://www.w3.org/2000/svg" width="600" height="120"><circle cx="60" cy="60" r="55"/></svg>');
  }
  errors.push('Unexpected request: '+u.origin+u.pathname);return r.abort();
 });
 if(!role)await c.addInitScript(({key,value})=>localStorage.setItem(key,value),{key:oldKey,value:oldInk});
 const p=await c.newPage();p.setDefaultTimeout(10000);
 p.on('pageerror',e=>errors.push(e.message));
 p.on('popup',()=>errors.push('Unexpected popup'));
 await p.goto(role?cabinet:url);
 if(role)await p.evaluate(args=>window.mount(...args),[role,mode,projection,replay]);
 const f=role?p.frameLocator('iframe'):p;
 await f.locator('#workspace').waitFor();
 await f.locator('#condition .intro').waitFor();
 if(role)await f.locator('#lesson-status').filter({hasNotText:/Подключение/}).waitFor();
 return {c,p,f,requests,errors};
}

const oldKey='ege-task17-planimetry-tasks-v1:ink:solo';
const oldScope='ege-task17-planimetry-tasks-v1-solo';
const oldStroke={surface:'p1',author:'solo',points:[[20,10],[55,60]],color:'#123456',width:4,
 count:2,rev:1,done:true,at:1,meta:{kind:'page',page:1}};
const oldInk=JSON.stringify({scope:oldScope,records:[{...oldStroke,id:'old',scope:oldScope}]});
const strokes='#ink path,#ink polyline';
async function draw(p,f){
 await f.locator('#pen').click();
 const board=f.locator('#ink');await board.scrollIntoViewIfNeeded();
 const {x,y,width,height}=await board.boundingBox();
 await p.mouse.move(x+width/3,y+height/3);await p.mouse.down();
 await p.mouse.move(x+width/2,y+height/2,{steps:5});await p.mouse.up();
 await f.locator(strokes).first().waitFor({state:'attached'});
}

// Fixed order of the previous workbook: old wire sheet -> original exercise.
// A merged prototype redirects the page, never the ink on a different problem.
const original=[83,82,80,81,72,71,55,48,53,6,8,25,2,4,9,33,1,28,31,5,19,11,23,
 78,77,69,70,65,63,24,54,29,22,76,73,67,68,66,64,59,56,57,36,37,40,35,38,46,52,47,
 51,10,3,27,20,14,39,30,12,16,15,79,75,74,60,61,62,34,43,44,41,42,45,49,50,7,17,26,13,32,18,21];
const noSource=/MathM|1017-\d+|аналог\s*(?:ЕГЭ|20\d\d)|реальн[а-яё]*\s*ЕГЭ|задач[а-яё]*\s*№\s*\d+/i;
const wire=t=>'sheet:'+t.wirePage;
const event=(revision,value)=>({revision,kind:'page',target:'planimetry:navigation',value});
function historic(revision,wirePage,oldSurface=false){
 const {points,...stroke}=oldStroke;
 return {revision,kind:'ink',target:'stroke:aaaaaaaa-aaaa-4aaa-8aaa-'+String(revision).padStart(12,'0'),
  value:{...stroke,author:'teacher',surface:'p'+(oldSurface?1:200+original[wirePage-1]),meta:{kind:'page',page:wirePage},
   'points/0':points[0],'points/1':points[1]}};
}

const bank=JSON.parse(await asset('EGA/17/tasks.json'));
const chapter=n=>bank.filter(t=>t.chapter===n);
const ownership=new Map(bank.flatMap(t=>[t.wirePage,...t.wireAliases].map(n=>[n,t])));
test('task bank: distinct prototypes ordered by difficulty; all previous exercises accounted for',()=>{
 const keys=new Set();
 assert.deepEqual([1,2,3,4].map(n=>chapter(n).length),[16,9,21,20]);
 // 15 aliases including the cross-chapter pair 14 -> 13; #19 has only a
 // fallback sheet for old sessions because its source statement is incomplete.
 const ids=bank.flatMap(t=>[t.id,...t.aliases]).map(Number);
 assert.deepEqual(ids.sort((a,b)=>a-b),original.filter(id=>id!==19).sort((a,b)=>a-b));
 assert.equal(ownership.get(original.indexOf(14)+1).id,'13');
 assert.deepEqual(bank,[1,2,3,4].flatMap(chapter));
 const pages=bank.flatMap(t=>[t.wirePage,...t.wireAliases]).sort((a,b)=>a-b);
 assert.deepEqual(pages,original.map((_,i)=>i+1));
 for(const n of [1,2,3,4]){
  let last=0;
  assert.ok(chapter(n).length);
  for(const t of chapter(n)){
   assert.equal(original[t.wirePage-1],t.mathm);assert.equal(String(t.mathm),t.id);
   assert.ok(Number.isInteger(t.difficulty)&&t.difficulty>=1&&t.difficulty<=5&&t.difficulty>=last);
   last=t.difficulty;
   assert.ok(!t.src&&t.prototype.trim()&&t.intro.trim()&&t.a.trim()&&t.b.trim());
   const key=n+':'+t.prototype.trim().toLowerCase();
   assert.ok(!keys.has(key),key);keys.add(key);
   for(const a of t.aliases){
    assert.ok(t.wireAliases.includes(original.indexOf(+a)+1));
    assert.ok(!bank.some(r=>r.id===a));
   }
   for(const w of t.wireAliases)assert.ok(original[w-1]===19||t.aliases.includes(String(original[w-1])));
   assert.doesNotMatch([t.intro,t.a,t.b].join(' '),noSource);
  }
 }
});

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
 assert.equal(data.images,false);assert.equal(data.solution,false);assert.doesNotMatch(data.text,noSource);
 assert.ok(data.parts.every(s=>s.length>4)&&data.font>=14&&data.vertical&&data.fits&&data.labels&&data.borderless,JSON.stringify(data));
}

test('tasks: native prompts, left tools, chapter PDF, ink restore and teacher-only solutions',{timeout:120000},async()=>{
 const b=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
  args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 try{
  const {c,p,errors}=await fixture(b);
  await p.locator('#jointLesson').click();
  const entry=p.locator('#lessonModal[open]');
  assert.deepEqual(await entry.locator('.lesson-actions a').evaluateAll(a=>a.map(e=>new URL(e.href).pathname)),
   ['/board-pilot/cabinet/teacher.html','/board-pilot/cabinet/student.html']);
  await p.keyboard.press('Escape');await entry.waitFor({state:'hidden'});
  assert.equal(await p.locator(strokes).count(),0,'old workbook strokes must not appear on current tasks');
  await draw(p,p);
  await p.locator('#next').click();assert.equal(await p.locator(strokes).count(),0);
  await p.locator('#prev').click();assert.equal(await p.locator(strokes).count(),1);
  assert.equal(await p.evaluate(k=>localStorage.getItem(k),oldKey),oldInk,'old workbook remains intact');
  await p.reload();await p.locator(strokes).first().waitFor({state:'attached'});
  await p.locator('#undo').click();assert.equal(await p.locator(strokes).count(),0);
  for(const [i,t] of bank.entries()){
   if(i)await p.locator('#next').click();
   await layout(p,t);
  }
  await p.setViewportSize({width:390,height:844});
  const long=bank.reduce((a,t)=>(t.intro+t.a+t.b).length>(a.intro+a.a+a.b).length?t:a);
  await p.locator('#chapter').selectOption(String(long.chapter));
  await p.locator('#task').selectOption(long.id);
  await layout(p,long);
  await p.locator('#chapter').selectOption('2');
  await layout(p,chapter(2)[0]);
  await p.locator('#zoom').click();
  assert.equal(await p.locator('#detail img').count(),0);
  assert.doesNotMatch(await p.locator('#detail').innerText(),noSource);
  await p.keyboard.press('Escape');
  const pending=p.waitForEvent('download',{timeout:45000});await p.locator('#pdf').click();
  const pdf=(await readFile(await (await pending).path())).toString('latin1');
  assert.ok(pdf.startsWith('%PDF-')&&pdf.trimEnd().endsWith('%%EOF'));
  assert.equal(pdf.match(/\/Type\s*\/Page\b/g)?.length,chapter(2).length);
  assert.deepEqual(errors,[]);await c.close();

  for(const [role,mode,inspection] of [['student','personal'],['student','shared'],['student','teacher-led'],
    ['teacher','shared',true],['teacher','shared']]){
   const x=await fixture(b,role,mode,inspection);
   assert.equal(x.requests.length,0);
   assert.equal(await x.f.locator('#jointLesson').isVisible(),false);
   assert.equal(await x.f.locator('#task').inputValue(),bank[0].id);
   if(role==='teacher'&&!inspection){
    await x.p.evaluate(e=>window.emit(e),historic(1,1,true));
    const full=chapter(1).find((t,i)=>i>=2&&t.solutions.length>1);
    const answer=chapter(1).find(t=>t.solutions.length===0);
    const modal=x.f.locator('#solution-overlay[open]');
    const pages=[];
    for(const t of [answer,full].filter(Boolean)){
     if(await x.f.locator('#task').inputValue()!==t.id){
      await x.f.locator('#task').selectOption(t.id);pages.push(wire(t));
     }
     await x.f.locator('#solution').click();
     const src=t===answer?['otv/'+t.id+'.jpg']:['resh/'+t.id+'a.jpg','resh/'+t.id+'b.jpg'];
     for(const [i,s] of src.entries()){
      if(i)await modal.locator('[data-part="b"]').click();
      await modal.locator('img[src$="/'+s+'"]').evaluate(img=>img.decode());
      assert.equal(x.requests.at(-1),'/zad/ege/zad17/'+s);
      assert.doesNotMatch(await modal.innerText(),noSource);
      assert.doesNotMatch(await modal.locator('h2').innerText(),/№|\d/);
     }
     await x.p.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
     assert.equal(await x.f.locator(strokes).count(),0);
    }
    assert.equal(x.c.pages().length,1);
    assert.deepEqual(await x.p.evaluate(()=>window.events.map(e=>e.value)),pages,'no dialog state broadcast');
    await x.p.evaluate(()=>{window.pausePage=true;});
    await x.f.locator('#task').selectOption(bank[0].id);
    await x.p.waitForFunction(()=>typeof window.finishPage==='function');
    assert.ok(await x.f.locator('#next').isDisabled(),'navigation locked until the owner confirms the sheet');
    assert.ok(await x.f.locator('#solution').isDisabled(),'a pending selection must not open a stale solution');
    await x.p.evaluate(()=>{window.pausePage=false;window.finishPage();});
    await x.f.locator('#next').click();
    await x.f.locator('#solution:enabled').waitFor();
    assert.equal(await x.f.locator('#task').inputValue(),bank[1].id);
    assert.deepEqual(await x.p.evaluate(()=>events.map(e=>e.value)),[...pages,wire(bank[0]),wire(bank[1])]);
    await draw(x.p,x.f);
    await x.p.waitForFunction(()=>events.some(e=>e.kind==='ink'&&e.value.done===true));
    const ink=await x.p.evaluate(()=>events.find(e=>e.kind==='ink').value);
    assert.equal(ink.surface,'p'+(200+bank[1].mathm));assert.equal(ink.meta.page,bank[1].wirePage);
   }else{
    assert.equal(await x.f.locator('#solution').isVisible(),false);
    assert.equal(await x.f.locator('dialog[open]').count(),0);
   }
   assert.deepEqual(x.errors,[]);await x.c.close();
  }
  // Existing sessions: preserve an explicit sheet:1 and high-numbered ink,
  // but do not project omitted variants' drawings onto the retained one.
  const late=bank.find(t=>t.wirePage>bank.length);
  const merged=bank.find(t=>t.aliases.includes('14'));
  const old=original.indexOf(14)+1;
  const replay=[event(1,'sheet:1'),historic(2,late.wirePage),historic(3,old)];
  const y=await fixture(b,'student','shared',false,replay);
  assert.equal(await y.f.locator('#task').inputValue(),ownership.get(1).id);
  await y.p.evaluate(e=>window.emit(e),event(4,'sheet:'+old));
  await y.f.locator('#task option:checked[value="'+merged.id+'"]').waitFor({state:'attached'});
  assert.equal(await y.f.locator(strokes).count(),Number(merged.id===late.id));
  await y.p.evaluate(e=>window.emit(e),event(5,wire(late)));
  await y.f.locator(strokes).first().waitFor({state:'attached'});
  assert.equal(await y.f.locator('#task').inputValue(),late.id);
  assert.equal(await y.f.locator(strokes).count(),1);
  assert.deepEqual(await y.p.evaluate(()=>window.events),[]);assert.deepEqual(y.errors,[]);
  await y.c.close();
 }finally{await b.close();}
});
