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
window.mount=(role,mode)=>{
 const session={id:'11111111-1111-4111-8111-111111111111',materialId:'ege-task17-planimetry-tasks-v1',materialVersion:1,
  mode,participantCount:1,participantSlot:role==='teacher'?0:1};
 const subscribers=new Map();
 window.events=[];
 const client={leave(){},subscribe(key,fn){subscribers.set(key,fn);return ()=>subscribers.delete(key);},
  async send(stream,kind,target,value){
   const event={revision:events.length+1,kind,target,value};
   events.push(event);subscribers.get(stream)?.(event);return event;
  }};
 const widget=createSandboxedInteractiveFrame({session,role,client,onPdf:async()=>{}});
 widget.frame.style.cssText='width:100%;height:820px;border:0';
 widget.frame.addEventListener('load',()=>widget.status({state:'ready',pending:0}));
 document.body.append(widget.frame);
};
</script><body></body>`;

// Fixture cabinet and external images only. The published page, actual broker,
// sandbox, channel, adapter, export and browser UI all run from this checkout.
async function fixture(browser,role,mode){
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
 const p=await c.newPage();
 p.on('pageerror',e=>errors.push(e.message));
 p.on('popup',()=>errors.push('Unexpected popup'));
 await p.goto(role?cabinet:url);
 if(role)await p.evaluate(([role,mode])=>window.mount(role,mode),[role,mode]);
 const f=role?p.frameLocator('iframe'):p;
 await f.locator('#workspace').waitFor();
 return {c,p,f,requests,errors};
}

test('tasks: original 157 sheets, space to write, complete chapter PDF and role-gated solutions',{timeout:120000},async()=>{
 const b=await chromium.launch({executablePath:process.env.GUIDE_CHROMIUM||undefined,
  args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
 try{
  const {c,p,errors}=await fixture(b);
  const ids=[],images=[],chapters=new Map(),prototypes=new Set();
  for(let i=0;i<157;i++){
   if(i)await p.locator('#next').click();
   const row=await p.evaluate(async()=>{
    const field=q=>document.querySelector(q);
    const img=field('.statement img');await img.decode();
    const ink=field('#ink').getBoundingClientRect();
    return {id:field('#task').value,chapter:field('#chapter').value,prototype:field('#prototype').value,src:img.src,
     fits:img.getBoundingClientRect().bottom<=ink.top+1&&ink.height>.55*field('.sheet').getBoundingClientRect().height,
     solution:!!field('#solution')?.getClientRects().length};
   });
   assert.ok(row.fits,row.id);assert.equal(row.solution,false);
   ids.push(row.id);images.push(row.id+':'+sha(Buffer.from(row.src.split(',')[1],'base64')));
   chapters.set(row.chapter,(chapters.get(row.chapter)||0)+1);prototypes.add(row.prototype);
  }
  assert.equal(new Set(ids).size,157);
  assert.equal(prototypes.size,65);
  assert.deepEqual([...chapters.values()],[54,8,18,6,6,43,4,18]);
  // Ordered "id:sha256(original WebP)" records, newline-separated.
  assert.equal(sha(images.join('\n')),'0aa4af699014ee0943171918ba5a2df5ba4ef8e0cf1ae032bd008b2f67dad845');
  await p.setViewportSize({width:390,height:844});
  await p.locator('#chapter').selectOption('7');
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  const pending=p.waitForEvent('download');await p.locator('#pdf').click();
  const pdf=(await readFile(await (await pending).path())).toString('latin1');
  assert.ok(pdf.startsWith('%PDF-')&&pdf.trimEnd().endsWith('%%EOF'));
  assert.equal(pdf.match(/\/Type\s*\/Page\b/g)?.length,4);
  assert.deepEqual(errors,[]);await c.close();

  for(const [role,mode] of [['student','personal'],['student','shared'],['teacher','shared']]){
   const x=await fixture(b,role,mode);
   assert.equal(x.requests.length,0);
   if(role==='teacher'){
    const before=await x.f.locator('#task').inputValue();
    await x.f.locator('#solution').click();
    await x.f.locator('dialog[open]').waitFor();
    await x.p.keyboard.press('Escape');
    await x.f.locator('dialog[open]').waitFor({state:'hidden'});
    assert.equal(await x.f.locator('#task').inputValue(),before);
    assert.deepEqual(await x.p.evaluate(()=>window.events),[],'no solution state may be broadcast');
    await x.f.locator('#prototype').selectOption('8');
    await x.f.locator('#solution').click();
    const modal=x.f.locator('#solution-overlay[open]');
    await modal.locator('img[src$="/55a.jpg"]').evaluate(img=>img.decode());
    await modal.locator('[data-part="b"]').click();
    await modal.locator('img[src$="/55b.jpg"]').evaluate(img=>img.decode());
    assert.deepEqual(x.requests,['/zad/ege/zad17/resh/55a.jpg','/zad/ege/zad17/resh/55b.jpg']);
    assert.deepEqual(await x.p.evaluate(()=>window.events.map(e=>e.kind)),['page']);
    await modal.locator('.answer-close').click();
    assert.equal(await x.f.locator('#task').inputValue(),'8.1');
    assert.equal(x.c.pages().length,1);
   }else{
    assert.equal(await x.f.locator('#solution').isVisible(),false);
    assert.equal(await x.f.locator('dialog[open]').count(),0);
   }
   assert.deepEqual(x.errors,[]);await x.c.close();
  }
 }finally{await b.close();}
});
