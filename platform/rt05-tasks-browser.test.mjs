import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

const origin='https://arthur200014.github.io',root='/testing-hosting/',url=origin+root+'EGA/17/tasks.html';
const cabinet='http://127.0.0.1:18081';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const asset=name=>readFile(new URL('../'+name,import.meta.url));
const parent=`<!doctype html><meta charset="utf-8"><script type="module">
import {createSandboxedInteractiveFrame} from '/interactive-lesson-broker.mjs';
window.mount=(role,mode,projection)=>{
 const session={id:'11111111-1111-4111-8111-111111111111',materialId:'ege-task17-planimetry-tasks-v1',materialVersion:1,
  mode,participantCount:1,participantSlot:role==='teacher'?0:1};
 const subscribers=new Map();
 window.events=[];
 const client={leave(){},subscribe(key,fn){subscribers.set(key,fn);return ()=>subscribers.delete(key);},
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
async function fixture(browser,role,mode,projection=false){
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
 const p=await c.newPage();
 p.on('pageerror',e=>errors.push(e.message));
 p.on('popup',()=>errors.push('Unexpected popup'));
 await p.goto(role?cabinet:url);
 if(role)await p.evaluate(args=>window.mount(...args),[role,mode,projection]);
 const f=role?p.frameLocator('iframe'):p;
 await f.locator('#workspace').waitFor();
 await f.locator('#condition').evaluate(img=>img.decode());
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

test('tasks: original 82 MathM conditions, clean chapter PDF, separate ink and role-gated solutions',{timeout:120000},async()=>{
 const b=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
  args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 try{
  const {c,p,errors}=await fixture(b);
  await p.locator('#jointLesson').click();
  const entry=p.locator('#lessonModal[open]');
  assert.deepEqual(await entry.locator('.lesson-actions a').evaluateAll(a=>a.map(e=>new URL(e.href).pathname)),
   ['/board-pilot/cabinet/teacher.html','/board-pilot/cabinet/student.html']);
  await p.keyboard.press('Escape');await entry.waitFor({state:'hidden'});
  assert.equal(await p.locator(strokes).count(),0,'old workbook strokes must not appear on MathM tasks');
  await draw(p,p);
  await p.locator('#next').click();assert.equal(await p.locator(strokes).count(),0);
  await p.locator('#prev').click();assert.equal(await p.locator(strokes).count(),1);
  assert.equal(await p.evaluate(k=>localStorage.getItem(k),oldKey),oldInk,'old workbook remains intact');
  await p.reload();await p.locator(strokes).first().waitFor({state:'attached'});
  await p.locator('#undo').click();assert.equal(await p.locator(strokes).count(),0);
  const ids=[],images=[],chapters=new Map();
  for(let i=0;i<82;i++){
   if(i)await p.locator('#next').click();
   const row=await p.evaluate(async()=>{
    const field=q=>document.querySelector(q);
    const img=field('#condition');await img.decode();
    const ink=field('#ink').getBoundingClientRect();
    return {id:field('#task').value,chapter:field('#chapter').value,src:img.src,alt:img.alt,
     fits:img.getBoundingClientRect().bottom<=ink.top+1&&ink.height>.55*field('.sheet').getBoundingClientRect().height,
     solution:!!field('#solution')?.getClientRects().length};
   });
   assert.ok(row.fits,row.id);assert.ok(row.alt.trim(),row.id);assert.equal(row.solution,false);
   assert.match(row.src,/^data:image\/png;base64,/);
   ids.push(row.id);images.push(row.chapter+':'+row.id+':'+sha(Buffer.from(row.src.split(',')[1],'base64')));
   chapters.set(row.chapter,(chapters.get(row.chapter)||0)+1);
  }
  assert.equal(new Set(ids).size,82);
  assert.deepEqual([...chapters.values()],[23,10,28,21]);
  // Ordered chapter:MathM-ID:sha256(original PNG), one line per record in planimetry_bank(7).html.
  assert.equal(sha(images.join('\n')),'2b161f53c304dc6a12822f8663c718dd4383816e8d60117d55fcf5bd90981bf0');
  await p.setViewportSize({width:390,height:844});
  await p.locator('#chapter').selectOption('2');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const pending=p.waitForEvent('download');await p.locator('#pdf').click();
  const pdf=(await readFile(await (await pending).path())).toString('latin1');
  assert.ok(pdf.startsWith('%PDF-')&&pdf.trimEnd().endsWith('%%EOF'));
  assert.equal(pdf.match(/\/Type\s*\/Page\b/g)?.length,10);
  assert.deepEqual(errors,[]);await c.close();

  for(const [role,mode,inspection] of [['student','personal'],['student','shared'],['student','teacher-led'],
    ['teacher','shared',true],['teacher','shared']]){
   const x=await fixture(b,role,mode,inspection);
   assert.equal(x.requests.length,0);
   assert.equal(await x.f.locator('#jointLesson').isVisible(),false);
   if(role==='teacher'&&!inspection){
    assert.equal(await x.f.locator('#task').inputValue(),'83');
    // The old workbook used p1 for a different question. Replaying a historical
    // stroke must not draw on the new first sheet, even in a resumed session.
    await x.p.evaluate(({points,...stroke})=>window.emit({
     revision:1,kind:'ink',target:'stroke:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
     value:{...stroke,author:'teacher','points/0':points[0],'points/1':points[1]}
    }),oldStroke);
    await x.f.locator('#solution').click();
    const modal=x.f.locator('#solution-overlay[open]');
    await modal.locator('img[src$="/otv/83.jpg"]').evaluate(img=>img.decode());
    await x.p.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
    assert.equal(await x.f.locator(strokes).count(),0);
    assert.deepEqual(await x.p.evaluate(()=>window.events),[],'no solution state may be broadcast');
    await x.f.locator('#task').selectOption('55');
    await x.f.locator('#solution').click();
    await modal.locator('img[src$="/55a.jpg"]').evaluate(img=>img.decode());
    await modal.locator('[data-part="b"]').click();
    await modal.locator('img[src$="/55b.jpg"]').evaluate(img=>img.decode());
    assert.deepEqual(x.requests,['/zad/ege/zad17/otv/83.jpg','/zad/ege/zad17/resh/55a.jpg','/zad/ege/zad17/resh/55b.jpg']);
    assert.deepEqual(await x.p.evaluate(()=>window.events.map(e=>e.kind)),['page']);
    await modal.locator('.answer-close').click();
    assert.equal(await x.f.locator('#task').inputValue(),'55');
    assert.equal(x.c.pages().length,1);
    // A native select changes immediately, before the lesson confirms the new
    // sheet. A rapid Next must not advance from the previous sheet (7 -> 8).
    await x.p.evaluate(()=>{window.pausePage=true;});
    await x.f.locator('#task').selectOption('83');
    await x.p.waitForFunction(()=>typeof window.finishPage==='function');
    assert.ok(await x.f.locator('#next').isDisabled(),'navigation locked until the owner confirms the sheet');
    assert.ok(await x.f.locator('#solution').isDisabled(),'a pending selection must not open a stale solution');
    await x.p.evaluate(()=>{window.pausePage=false;window.finishPage();});
    await x.f.locator('#next').click();
    await x.f.locator('#task-number').filter({hasText:/№\s*82$/}).waitFor();
    assert.deepEqual(await x.p.evaluate(()=>events.map(e=>e.value)),['sheet:7','sheet:1','sheet:2']);
    await draw(x.p,x.f);
    await x.p.waitForFunction(()=>events.some(e=>e.kind==='ink'&&e.value.done===true));
    assert.equal(await x.p.evaluate(()=>events.find(e=>e.kind==='ink').value.surface),'p282');
   }else{
    assert.equal(await x.f.locator('#solution').isVisible(),false);
    assert.equal(await x.f.locator('dialog[open]').count(),0);
   }
   assert.deepEqual(x.errors,[]);await x.c.close();
  }
 }finally{await b.close();}
});
