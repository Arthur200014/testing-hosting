import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';

// Standalone Chromium boundary regression for the unchanged, approved legacy
// iframe bridge. Both valid origins are intercepted with synthetic documents.
// This does not claim generic authored HTML isolation or real classroom transport.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const host='http://127.0.0.1:18081', childOrigin='https://arthur200014.github.io';
const childPath='/testing-hosting/EGA/14/stereo-mini.html';
const channelPath='/testing-hosting/shared/interactive/v1/tas-lesson-channel.mjs';
const broker=await readFile(new URL('../interactive-lesson-broker.mjs',import.meta.url),'utf8');
const channel=await readFile(new URL('../../shared/interactive/v1/tas-lesson-channel.mjs',import.meta.url),'utf8');
const sample={id:'00009001-0000-4000-8000-000000009001',materialId:'ege-task14-stereo-mini-v1',materialVersion:1,mode:'teacher-led',participantCount:1,participantSlot:1};
const parentHtml=`<!doctype html><meta charset="utf-8"><title>TAS legacy bridge regression</title><main></main>
<script type="module">
import {createSandboxedInteractiveFrame,interactiveLessonUrl} from '/legacy-fixture/broker.mjs';
const session=${JSON.stringify(sample)};
const received=[],subscribed=[];let left=0,closed=0;window.summary=()=>({left,closed,received,subscribed});
const client={
 subscribe(stream, listener, options){subscribed.push({stream,options});return ()=>{};},
 send(stream,kind,target,value){received.push({stream,kind,target,value});return Promise.resolve({revision:1});},
 leave(){left++;}
};
window.openFrame=()=>{const owner=createSandboxedInteractiveFrame({session,client,role:'student',onClose(){closed++;}});document.querySelector('main').append(owner.frame);};
window.catalogCheck=()=>{let rejectsUnsupported=false;try{interactiveLessonUrl('studio-document',1);}catch{rejectsUnsupported=true;}return {rejectsUnsupported,source:interactiveLessonUrl(session.materialId,1)};};
</script>`;
const childHtml=`<!doctype html><meta charset="utf-8"><title>Approved legacy lesson bridge fixture</title>
<p id="status">Opening</p><output id="access"></output><output id="ack"></output>
<button type="button">Сохранить своё действие</button><a href="?second=1">Вторая страница</a>
<script type="module">
import {acceptTasLessonChannel} from '${channelPath}';
const adapter=await acceptTasLessonChannel();
document.querySelector('#status').textContent=origin==='null'?'Opaque sandbox ready':'Unexpected child origin';
document.querySelector('#access').textContent=JSON.stringify({session:adapter.session,role:adapter.role,capabilities:adapter.capabilities,referrer:document.referrer});
document.querySelector('button').addEventListener('click',async()=>{
 const receipt=await adapter.send('personal','object','test-point',{x:3,y:4});
 document.querySelector('#ack').textContent='Confirmed '+receipt.revision;
});
</script>`;
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,
  args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const c=await browser.newContext(), p=await c.newPage();
 p.setDefaultTimeout(7500);const requests=[],errors=[];p.on('pageerror',e=>errors.push(String(e)));
 await c.route('**/*',async r=>{
  const request=r.request(),u=new URL(request.url());requests.push({origin:u.origin,path:u.pathname,query:u.search,headers:request.headers()});
  if(u.origin===host&&u.pathname==='/legacy-fixture')return r.fulfill({contentType:'text/html',body:parentHtml});
  if(u.origin===host&&u.pathname==='/legacy-fixture/broker.mjs')return r.fulfill({contentType:'application/javascript',body:broker});
  if(u.origin===childOrigin&&u.pathname===childPath)return r.fulfill({contentType:'text/html',body:u.searchParams.has('second')?'<!doctype html><title>Next approved fixture document</title>':childHtml});
  if(u.origin===childOrigin&&u.pathname===channelPath)return r.fulfill({contentType:'application/javascript',headers:{'access-control-allow-origin':'*'},body:channel});
  return r.abort('blockedbyclient');
 });
 await p.goto(host+'/legacy-fixture');await p.waitForFunction(()=>typeof window.openFrame==='function');
 assert.deepEqual(await p.evaluate(()=>window.catalogCheck()),{rejectsUnsupported:true,source:childOrigin+childPath});
 await p.evaluate(()=>window.openFrame());
 const el=p.locator('iframe'), frame=p.frameLocator('iframe');
 await frame.getByText('Opaque sandbox ready',{exact:true}).waitFor();
 assert.equal(await el.getAttribute('sandbox'),'allow-scripts');
 assert.equal(await el.getAttribute('referrerpolicy'),'no-referrer');
 assert.equal(await el.getAttribute('src'),childOrigin+childPath+'?tas=1');
 const access=JSON.parse(await frame.locator('#access').textContent());
 assert.deepEqual(access,{session:sample,role:'student',capabilities:{streams:['shared','personal'],writable:{personal:['answer','progress','object','ink','camera','page']},pdf:false,readOnly:false},referrer:''});
 const childRequests=requests.filter(r=>r.origin===childOrigin);
 assert(childRequests.every(r=>!r.headers.authorization&&!r.headers.cookie&&!r.headers.referer?.startsWith(host)),
  'child does not receive cabinet credentials or a parent referrer');
 assert(childRequests.filter(r=>r.path===childPath).every(r=>!r.headers.referer),'initial frame omits the parent referrer');
 await frame.getByRole('button',{name:'Сохранить своё действие',exact:true}).click();
 await frame.getByText('Confirmed 1',{exact:true}).waitFor();
 assert.deepEqual((await p.evaluate(()=>window.summary())).received,[{stream:'personal',kind:'object',target:'test-point',value:{x:3,y:4}}]);
 await frame.getByRole('link',{name:'Вторая страница',exact:true}).click();
 await el.waitFor({state:'detached'});
 const summary=await p.evaluate(()=>window.summary());assert.equal(summary.left,1);assert.equal(summary.closed,1);
 assert.deepEqual(errors,[]);
 console.log('PASS approved legacy sandbox: exact catalog source, opaque iframe, one restricted MessagePort, no credentials/referrer, personal data-only action, channel revoked on child navigation. Intercepted synthetic origins, no network/DB.');
 await c.close();
}finally{await browser?.close();}
