import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const origin='https://arthur200014.github.io',root='/testing-hosting/',path=root+'EGA/17/formula.html',url=origin+path;
const parent='http://127.0.0.1:18081';
const parentHtml=`<!doctype html><meta charset="utf-8"><script>
window.events=[];window.mount=(readOnly=false)=>{
 document.querySelector('iframe')?.remove();const f=document.createElement('iframe');f.sandbox='allow-scripts';f.style.cssText='width:1400px;height:850px;border:0';f.src='${url}?tas=1';
 f.onload=()=>{const c=new MessageChannel(),p=c.port1;
 f.contentWindow.postMessage({type:'tas:interactive-channel',protocolVersion:1},'*',[c.port2]);
 p.onmessage=({data})=>{if(data.type!=='send')return;const event={revision:window.events.length+1,kind:data.kind,target:data.target,value:data.value};window.events.push(event);p.postMessage({type:'event',stream:'personal',event});p.postMessage({type:'result',id:data.id,ok:true,revision:event.revision});};
 p.postMessage({type:'init',protocolVersion:1,session:{id:'11111111-1111-4111-8111-111111111111',materialId:'ege-task17-planimetry-kitchen-v1',materialVersion:1,mode:'personal',participantCount:1,participantSlot:1},role:'student',capabilities:{streams:['personal'],writable:readOnly?{}:{personal:['object','page','ink','answer','progress']},readOnly,pdf:false}});
 for(const event of window.events)p.postMessage({type:'event',stream:'personal',event});p.postMessage({type:'status',state:'ready',pending:0});
 };document.body.append(f);
};window.addEventListener('DOMContentLoaded',()=>mount());
</script>`;
const html=await readFile(new URL('../EGA/17/formula.html',import.meta.url),'utf8');

test('same formula URL: standalone outbox only; authenticated TAS channel personal save and replay; no fallback', {timeout:90000}, async()=>{
 const browser=await chromium.launch({headless:true});
 const legacyCalls=[],tasCalls=[],errors=[];
 try{
  const c=await browser.newContext({viewport:{width:1500,height:950}});
  let mode='legacy';
  await c.addInitScript(({url})=>{if(window===window.top&&location.href===url)localStorage.setItem('ege-task17-planimetry-kitchen-v1:pendingTestResults',JSON.stringify([{action:'submitTest',eventId:'synthetic-legacy-only',studentId:'synthetic'}]));},{url});
  await c.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.origin===parent)return r.fulfill({contentType:'text/html',body:parentHtml});
   if(u.origin===origin&&u.pathname===path)return r.fulfill({contentType:'text/html',body:html});
   if(u.origin===origin&&u.pathname.startsWith(root+'shared/interactive/v1/')&&/^[a-z0-9-]+\.(?:js|mjs)$/.test(u.pathname.split('/').pop())){
    const body=await readFile(new URL('../shared/interactive/v1/'+u.pathname.split('/').pop(),import.meta.url),'utf8');
    return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
   }
   if(/firebase|gstatic\.com\/firebase|script\.google\.com|script\.googleusercontent\.com/.test(u.href)){
    const list=mode==='legacy'?legacyCalls:tasCalls;list.push({method:r.request().method(),body:r.request().postData()});
    return r.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:'{"ok":true}'});
   }
   return r.abort();
  });
  const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));
  await p.goto(url);await p.waitForFunction(()=>JSON.parse(localStorage.getItem('ege-task17-planimetry-kitchen-v1:pendingTestResults')||'[]').length===0);
  assert.equal(legacyCalls.filter(x=>x.body?.includes('synthetic-legacy-only')).length,1);
  await p.locator('#formula-launch').click();await p.locator('#k-options button').first().waitFor({state:'visible'});
  assert.equal(await p.locator('#k-options button').count(),4);await p.close();
  mode='tas';
  const page=await c.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(parent);const frame=page.frameLocator('iframe');
  await frame.locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
  await frame.locator('#next').click();assert.equal(await frame.locator('#page').inputValue(),'2');
  await frame.locator('#formula-launch').click();await frame.locator('#k-options button').first().click();
  await page.waitForFunction(()=>window.events.some(x=>x.target==='planimetry:game'&&x.value.selected!==null));
  const recorded=await page.evaluate(()=>window.events);assert.ok(recorded.some(x=>x.target==='planimetry:navigation'&&x.value==='sheet:2'));
  assert.ok(recorded.every(x=>['planimetry:game','planimetry:navigation'].includes(x.target)));
  await frame.locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
  await page.evaluate(()=>mount());await frame.locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
  assert.equal(await frame.locator('#page').inputValue(),'2');assert.equal(await frame.locator('#k-options button:disabled').count(),4);
  await page.evaluate(()=>mount(true));await frame.locator('[data-tas-status]').filter({hasText:'Только просмотр'}).waitFor();
  assert.equal(await frame.locator('body').evaluate(b=>b.inert),true);
  assert.deepEqual(tasCalls,[]);
  await page.close();
  const invalid=await c.newPage();invalid.on('pageerror',e=>errors.push(e.message));await invalid.goto(url+'?tas=1');
  await invalid.locator('[data-tas-status]').filter({hasText:'TAS parent required'}).waitFor();
  assert.equal(await invalid.locator('body').evaluate(b=>b.inert),true);assert.deepEqual(tasCalls,[]);assert.deepEqual(errors,[]);
  await c.close();
 }finally{await browser.close();}
});
