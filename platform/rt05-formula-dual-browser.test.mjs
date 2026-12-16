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
const launch=()=>chromium.launch({headless:true,executablePath:process.env.GUIDE_CHROMIUM||undefined,
 args:['--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1']});
// The common facade imports these ESM bindings even if a legacy outbox
// is the only resource requested. Solo mode must never open an RTDB room.
const sdkApp='export const initializeApp=()=>({});';
const sdkHelpers=`
 export const connectDatabaseEmulator=()=>{},serverTimestamp=()=>Date.now(),push=()=>({key:'fixture'});
 export const update=async(p,v)=>set(p,{...(await get(p)).val(),...v}),remove=async p=>set(p,null);`;
const offlineSDK=sdkHelpers+`
 const unexpected=()=>{throw Error('Unexpected room access in standalone outbox');};
 export const getDatabase=()=>({}),ref=unexpected,get=unexpected,set=unexpected,onValue=unexpected,
  onDisconnect=unexpected,runTransaction=unexpected,onChildAdded=unexpected,onChildChanged=unexpected,onChildRemoved=unexpected;`;
const sdkResponse=body=>({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
const html=await readFile(new URL('../EGA/17/formula.html',import.meta.url),'utf8');

test('same formula URL: standalone outbox only; authenticated TAS channel personal save and replay; no fallback', {timeout:90000}, async()=>{
 const browser=await launch();
 const legacyCalls=[],tasCalls=[],errors=[];
 try{
  const c=await browser.newContext({viewport:{width:1500,height:950}});
  let mode='legacy';
  await c.addInitScript(({url})=>{if(window===window.top&&location.href===url)localStorage.setItem('ege-task17-planimetry-kitchen-v1:pendingTestResults',JSON.stringify([{action:'submitTest',testId:'EGE-17-KITCHEN-FORMULAS',eventId:'synthetic-legacy-only',studentId:'synthetic'}]));},{url});
  await c.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.origin===parent)return r.fulfill({contentType:'text/html',body:parentHtml});
   if(u.origin===origin&&u.pathname===path)return r.fulfill({contentType:'text/html',body:html});
   if(u.origin===origin&&u.pathname.startsWith(root+'shared/interactive/v1/')&&/^[a-z0-9-]+\.(?:js|mjs)$/.test(u.pathname.split('/').pop())){
    const body=await readFile(new URL('../shared/interactive/v1/'+u.pathname.split('/').pop(),import.meta.url),'utf8');
    return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body});
   }
   if(mode==='legacy'&&u.hostname==='www.gstatic.com'){
    if(u.pathname.endsWith('/firebase-app.js'))return r.fulfill(sdkResponse(sdkApp));
    if(u.pathname.endsWith('/firebase-database.js'))return r.fulfill(sdkResponse(offlineSDK));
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
  // A worksheet that used to show the full worked answer must now leave
  // the student actual room to prove the result without seeing that proof.
  const converted=await p.locator('#deck > .slide').evaluateAll(slides=>
   slides.findIndex(s=>s.dataset.pageKey==='26')+1);
  assert.ok(converted>0,'keep old worksheet identity for saved ink');
  await p.locator('#page').fill(String(converted));await p.locator('#page').press('Enter');
  const exercise=p.locator('.slide.active[data-kind="practice"][data-page-key="26"]');
  await exercise.waitFor();
  assert.match(await exercise.innerText(),/докаж/i);
  assert.ok(await exercise.locator('svg').count()>0,'the exercise still has its diagram');
  assert.equal(await p.locator('#deck .proof-steps.static,#teacher-proof-button,#teacher-proof-dialog').count(),0);
  assert.doesNotMatch(html,/const teacherProofs\b/);
  // Every proof sheet is ready for two learners, with two distinct tasks,
  // two prepared figures and a separate empty writing field for each task.
  const pairs=await p.locator('#deck > .slide[data-kind="practice"]').evaluateAll(slides=>
   slides.flatMap(s=>{
    const rows=[...s.querySelectorAll('.pair-row')];
    const valid=rows.length===2 && rows.every(r=>r.querySelector('.pair-condition p')?.textContent.trim()
      &&r.querySelectorAll('.pair-figure svg').length===1
      &&r.querySelector('.pair-figure svg :is(line,path,polygon,ellipse,polyline,circle)')
      &&r.querySelectorAll('.pair-writing .gridpaper').length===1)
      &&rows[0].querySelector('.pair-condition p').textContent.trim()!==rows[1].querySelector('.pair-condition p').textContent.trim();
    return valid?[]:[s.dataset.pageKey];
   }));
  assert.deepEqual(pairs,[],'practice sheets without two distinct drawn exercises');
  const columns=async selector=>p.locator(selector).evaluateAll(rows=>rows.map(e=>{
   const style=getComputedStyle(e);
   return [style.gridTemplateColumns,style.columnGap];
  }));
  const switchSheet=async n=>{await p.locator('#page').fill(String(n));await p.locator('#page').press('Enter');};
  await switchSheet(2);
  const [theoryColumns]=await columns('.slide.active .theory-layout');
  for(const key of ['26','706','801']){
   const n=await p.locator('#deck > .slide').evaluateAll((slides,key)=>1+slides.findIndex(s=>s.dataset.pageKey===key),key);
   assert.ok(n>0,'keep old and new practice sheet identities');
   await switchSheet(n);
   assert.deepEqual(await columns('.slide.active .pair-row'),[theoryColumns,theoryColumns]);
  }
  await p.locator('#formula-launch').click();await p.locator('#k-options button').first().waitFor({state:'visible'});
  assert.equal(await p.locator('#k-options button').count(),4);await p.close();
  mode='tas';
  const page=await c.newPage();page.on('pageerror',e=>errors.push(e.message));
  await page.goto(parent);const frame=page.frameLocator('iframe');
  await frame.locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
  await frame.locator('#next').click();assert.equal(await frame.locator('#page').inputValue(),'2');
  await frame.locator('#formula-launch').click();
  const checkDock=async()=>{
   const read=()=>frame.locator('body').evaluate(body=>{
    const bar=body.querySelector('#joint-tools').getBoundingClientRect(),shell=body.querySelector('#fq .k-shell').getBoundingClientRect();
    const controls=[...body.querySelectorAll('#k-options button,#k-continue,#fq-close')].filter(e=>e.getBoundingClientRect().width>0);
    return {dock:bar.width>0&&bar.top>=shell.bottom,clear:controls.every(e=>{
     const r=e.getBoundingClientRect();return r.right<=bar.left||r.left>=bar.right||r.bottom<=bar.top||r.top>=bar.bottom;
    })};
   });
   // Resize events are delivered to the child asynchronously. Require the
   // final settled geometry, not the previous viewport's last layout.
   const deadline=Date.now()+3000;let result=await read();
   while((!result.dock||!result.clear)&&Date.now()<deadline){
    await new Promise(resolve=>setTimeout(resolve,30));result=await read();
   }
   assert.deepEqual(result,{dock:true,clear:true});
  };
  await checkDock();
  await page.locator('iframe').evaluate(f=>{f.style.width='1100px';f.style.height='800px';});await checkDock();
  await page.locator('iframe').evaluate(f=>{f.style.width='390px';f.style.height='680px';});await checkDock();
  await page.locator('iframe').evaluate(f=>{f.style.width='1400px';f.style.height='850px';});await checkDock();
  await frame.locator('#fq-close').click();await frame.locator('#formula-launch').click();await checkDock();
  await frame.locator('#k-options button').first().click();
  await page.waitForFunction(()=>window.events.some(x=>x.target==='planimetry:game'&&x.value.selected!==null));
  const recorded=await page.evaluate(()=>window.events);assert.ok(recorded.some(x=>x.target==='planimetry:navigation'&&x.value==='sheet:2'));
  assert.ok(recorded.every(x=>['planimetry:game','planimetry:navigation'].includes(x.target)));
  await frame.locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
  await page.evaluate(()=>mount());await frame.locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
  assert.equal(await frame.locator('#page').inputValue(),'2');assert.equal(await frame.locator('#k-options button:disabled').count(),4);
  // The published v1 protocol stored the old ordinal, not the DOM key:
  // Menelaus was sheet 38 (data-page-key 86). Reordering the workbook
  // must not move existing navigation, ink, or self-checks to another topic.
  await page.evaluate(()=>{
   const scope='11111111-1111-4111-8111-111111111111';
   const id='55555555-5555-4555-8555-555555555555';
   window.events=[
    {revision:1,kind:'page',target:'planimetry:navigation',value:'sheet:38'},
    {revision:2,kind:'ink',target:'stroke:'+id,value:{id,scope,rev:1,surface:'p38',author:'legacy-student',color:'#b23521',width:4,at:1,done:true,count:2,meta:{kind:'page',page:38},'points/0':[250,350],'points/1':[450,550]}},
    {revision:3,kind:'object',target:'planimetry:selfcheck:free_38_1',value:{open:true}}
   ];mount();
  });
  await frame.locator('[data-tas-status]').filter({hasText:'Сохранено'}).waitFor();
  await frame.locator('.slide.active[data-page-key="86"]').waitFor();
  await frame.locator('#joint-ink path[stroke="#b23521"]').waitFor();
  assert.ok(await frame.locator('.slide.active .key-text').isVisible());
  const reorderedPosition=Number(await frame.locator('#page').inputValue());
  assert.notEqual(reorderedPosition,38,'exercise must really have moved');
  await frame.locator('#next').click();
  await frame.locator('#joint-ink path[stroke="#b23521"]').waitFor({state:"detached"});
  await frame.locator('#prev').click();
  await frame.locator('.slide.active[data-page-key="86"]').waitFor();
  await frame.locator('#joint-ink path[stroke="#b23521"]').waitFor();
  await page.waitForFunction(()=>window.events.length>=5&&window.events.at(-1).value==='sheet:38');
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


test('legacy Firebase joint room completes a wrong-then-correct round and submits exactly one GAS result', {timeout:90000}, async()=>{
 const browser=await launch();
 const posts=[],firebaseImports=[],errors=[];
 const verification=Promise.withResolvers();
 let requests=0;
 const code='SYNTHETIC-FORMULA-ONLY',student='synthetic-formula-id';
 let h=2166136261;for(const ch of code){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}const player='p_'+(h>>>0).toString(36);
 const card=JSON.parse(html.match(/const cards=(\[.*?\]);\n/)[1])[0];
 const id='22222222-2222-4222-8222-222222222222',round='33333333-3333-4333-8333-333333333333';
 const state={sessionId:id,roundId:round,status:'playing',gamePhase:'playing',limit:1,chapter:'all',mode:'all',revision:1,
  players:{[player]:{slot:1,name:'Synthetic student',verified:true,joinedAt:Date.now()}},order:[player],turn:player,
  pool:[card.id],card:card.id,cardOptions:{[card.id]:[card.a,...card.wrong]},options:[card.a,...card.wrong],selected:null,nonce:1,shelf:0,
  done:{},mistakes:{},attempted:{},first:{},stats:{[player]:{attempts:0,first:0,completed:0,answered:0}},
  board:{},reveals:{},boardMeta:{},roundResults:{},view:'kitchen',page:1,startedAt:Date.now()-10000,finishedAt:0};
 const dbModule=sdkHelpers+`
 const stateRoot='sharedInteractives/ege-task17-planimetry-kitchen-v1/currentSession';
 const data=new Map([[stateRoot+'/state',${JSON.stringify(state)}],[stateRoot+'/members',{}],['.info/connected',true]]);
 const subs=new Map(),copy=v=>v==null?v:JSON.parse(JSON.stringify(v));
 const snap=(p,v)=>({key:p.split('/').pop(),exists:()=>v!=null,val:()=>copy(v)});
 export const getDatabase=()=>({}),ref=(_db,path)=>path;
 export async function get(p){return snap(p,data.get(p));}
 export async function set(p,v){data.set(p,copy(v));if(p.startsWith(stateRoot+'/members/')){const key=p.split('/').pop(),m=data.get(stateRoot+'/members');if(v==null)delete m[key];else m[key]=v;emit(stateRoot+'/members');}emit(p);}
 function emit(p){for(const f of subs.get(p)||[])queueMicrotask(()=>f(snap(p,data.get(p))));}
 export async function runTransaction(p,update){const v=update(copy(data.get(p)));if(v===undefined)return {committed:false,snapshot:snap(p,data.get(p))};await set(p,v);return {committed:true,snapshot:snap(p,v)};}
 export function onValue(p,fn){if(!subs.has(p))subs.set(p,new Set());subs.get(p).add(fn);queueMicrotask(()=>fn(snap(p,data.get(p))));return()=>subs.get(p)?.delete(fn);}
 export const onChildAdded=()=>()=>{},onChildChanged=()=>()=>{},onChildRemoved=()=>()=>{},onDisconnect=()=>({remove:async()=>{},cancel:async()=>{}});
 `;
 try{
  const c=await browser.newContext({viewport:{width:1500,height:950}});
  await c.addInitScript(({code})=>{if(window===window.top){localStorage.setItem('egeStudentCode',code);localStorage.setItem('egeStudentName','Synthetic student');localStorage.setItem('egeStudentId','stale-id');}},{code});
  await c.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.origin===origin&&u.pathname===path)return r.fulfill({contentType:'text/html',body:html});
   if(u.origin===origin&&u.pathname.startsWith(root+'shared/interactive/v1/')&&/^[a-z0-9-]+\.(?:js|mjs)$/.test(u.pathname.split('/').pop())){
    return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(new URL('../shared/interactive/v1/'+u.pathname.split('/').pop(),import.meta.url),'utf8')});
   }
   if(u.hostname==='www.gstatic.com'&&u.pathname.endsWith('/firebase-app.js')){firebaseImports.push('app');return r.fulfill(sdkResponse(sdkApp));}
   if(u.hostname==='www.gstatic.com'&&u.pathname.endsWith('/firebase-database.js')){firebaseImports.push('database');return r.fulfill(sdkResponse(dbModule));}
   if(/script\.google(?:usercontent)?\.com/.test(u.hostname)){
    if(r.request().method()==='GET'){
     const callback=u.searchParams.get('callback');
     assert.equal(u.searchParams.get('action'),'validateStudent');assert.equal(u.searchParams.get('code'),code);
     assert.match(callback,/^[A-Za-z_]\w*$/);
     requests++;
     await verification.promise;
     return r.fulfill(sdkResponse(callback+'('+JSON.stringify({ok:true,student:{studentId:student,studentName:'Synthetic student'}})+');'));
    }
    if(r.request().method()==='POST')posts.push(JSON.parse(r.request().postData()));
    return r.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:'{"ok":true}'});
   }
   return r.abort();
  });
  const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(url);
  await p.locator('#shared-launch').click();
  const actions=p.locator('#lessonActions');
  await actions.getByRole('button',{name:'Войти как ученик'}).click();
  await actions.getByRole('button',{name:'Подключиться как Synthetic student'}).click();
  await p.locator('#fq.open').waitFor();
  await p.locator('#k-options .k-option').nth(1).click();await p.locator('#k-feedback.bad').waitFor();
  await p.locator('#k-continue').click();await p.locator('#k-feedback').waitFor({state:'hidden'});
  await p.locator('#k-options .k-option').first().click();await p.locator('#k-feedback:not(.bad)').waitFor();
  await p.locator('#k-continue').click();
  await p.locator('#k-question').filter({hasText:'Суп готов'}).waitFor();
  // Neither cached identity nor a previous occupant's verified:true in
  // Firebase authorizes a result until the validation response returns.
  assert.equal(requests,1);assert.deepEqual(posts,[]);
  assert.deepEqual(await p.evaluate(()=>JSON.parse(localStorage.getItem('ege-task17-planimetry-kitchen-v1:pendingTestResults')||'[]')),[]);
  verification.resolve();
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('ege-task17-planimetry-kitchen-v1:saved')||'{}')['33333333-3333-4333-8333-333333333333-'+
    (()=>{let h=2166136261;for(const ch of 'SYNTHETIC-FORMULA-ONLY'){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}return'p_'+(h>>>0).toString(36)})()]===true);
  assert.deepEqual(firebaseImports.sort(),['app','database']);assert.equal(posts.length,1);
  assert.equal(posts[0].studentId,student);assert.equal(posts[0].testId,'EGE-17-KITCHEN-FORMULAS');
  assert.equal(posts[0].attemptCount,2);assert.equal(posts[0].answeredCount,1);assert.equal(posts[0].correctCount,0);assert.equal(posts[0].percent,0);
  await p.evaluate(()=>window.dispatchEvent(new Event('online')));await p.waitForFunction(()=>JSON.parse(localStorage.getItem('ege-task17-planimetry-kitchen-v1:pendingTestResults')||'[]').length===0);
  assert.equal(posts.length,1);assert.deepEqual(errors,[]);await c.close();
 }finally{await browser.close();}
});
