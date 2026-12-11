import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';
const origin='https://arthur200014.github.io',root='/testing-hosting/',path=root+'EGA/17/picture.html',url=origin+path;
const html=await readFile(new URL('../EGA/17/picture.html',import.meta.url),'utf8');

test('picture legacy Firebase joint room completes a wrong-then-correct round and submits exactly one GAS result', {timeout:90000}, async()=>{
 const browser=await chromium.launch({headless:true});
 const posts=[],firebaseImports=[],errors=[];
 const code='SYNTHETIC-PICTURE-ONLY',student='synthetic-picture-id';
 let h=2166136261;for(const ch of code){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}const player='p_'+(h>>>0).toString(36);
 const card=JSON.parse(html.match(/const cards=(\[.*?\]);\n/)[1])[0];
 const id='22222222-2222-4222-8222-222222222222',round='33333333-3333-4333-8333-333333333333';
 const state={sessionId:id,roundId:round,status:'playing',gamePhase:'playing',limit:1,chapter:'all',mode:'all',revision:1,
  players:{[player]:{slot:1,name:'Synthetic student',verified:true,joinedAt:Date.now()}},order:[player],turn:player,
  pool:[card.id],card:card.id,cardOptions:{[card.id]:[card.a,...card.wrong]},options:[card.a,...card.wrong],selected:null,nonce:1,shelf:0,
  done:{},mistakes:{},attempted:{},first:{},stats:{[player]:{attempts:0,first:0,completed:0,answered:0}},
  board:{},reveals:{},boardMeta:{},roundResults:{},view:'kitchen',page:1,startedAt:Date.now()-10000,finishedAt:0};
 const dbModule=`
 const stateRoot='sharedInteractives/ege-task17-geometry-freehand-v2/currentSession';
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
  await c.addInitScript(({code,student})=>{if(window===window.top){localStorage.setItem('egeStudentCode',code);localStorage.setItem('egeStudentName','Synthetic student');localStorage.setItem('egeStudentId',student);}},{code,student});
  await c.route('**/*',async r=>{
   const u=new URL(r.request().url());
   if(u.origin===origin&&u.pathname===path)return r.fulfill({contentType:'text/html',body:html});
   if(u.origin===origin&&u.pathname===root+'EGA/17/picture-consequences.js')return r.fulfill({contentType:'text/javascript',body:await readFile(new URL('../EGA/17/picture-consequences.js',import.meta.url),'utf8')});
   if(u.origin===origin&&u.pathname.startsWith(root+'shared/interactive/v1/')&&/^[a-z0-9-]+\.(?:js|mjs)$/.test(u.pathname.split('/').pop())){
    return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(new URL('../shared/interactive/v1/'+u.pathname.split('/').pop(),import.meta.url),'utf8')});
   }
   if(u.hostname==='www.gstatic.com'&&u.pathname.endsWith('/firebase-app.js')){firebaseImports.push('app');return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:'export const initializeApp=()=>({});'});}
   if(u.hostname==='www.gstatic.com'&&u.pathname.endsWith('/firebase-database.js')){firebaseImports.push('database');return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:dbModule});}
   if(/script\.google(?:usercontent)?\.com/.test(u.hostname)){
    if(r.request().method()==='POST')posts.push(JSON.parse(r.request().postData()));
    return r.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:'{"ok":true}'});
   }
   return r.abort();
  });
  const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(url);
  await p.locator('#shared-launch').click();await p.locator('#j-student').click();await p.locator('#j-join').click();
  await p.locator('#fq.open').waitFor();
  await p.locator('#k-options .k-option').nth(1).click();await p.locator('#k-feedback.bad').waitFor();
  await p.locator('#k-continue').click();await p.locator('#k-feedback').waitFor({state:'hidden'});
  await p.locator('#k-options .k-option').first().click();await p.locator('#k-feedback:not(.bad)').waitFor();
  await p.locator('#k-continue').click();
  await p.waitForFunction(()=>JSON.parse(localStorage.getItem('ege-task17-geometry-freehand-v2:saved')||'{}')['33333333-3333-4333-8333-333333333333-'+
    (()=>{let h=2166136261;for(const ch of 'SYNTHETIC-PICTURE-ONLY'){h^=ch.charCodeAt(0);h=Math.imul(h,16777619);}return'p_'+(h>>>0).toString(36)})()]===true);
  assert.deepEqual(firebaseImports.sort(),['app','database']);assert.equal(posts.length,1);
  assert.equal(posts[0].studentId,student);assert.equal(posts[0].testId,'EGE-17-CONSTRUCTION-CONSEQUENCES');
  assert.equal(posts[0].attemptCount,2);assert.equal(posts[0].answeredCount,1);assert.equal(posts[0].correctCount,0);assert.equal(posts[0].percent,0);
  await p.evaluate(()=>window.dispatchEvent(new Event('online')));await p.waitForFunction(()=>JSON.parse(localStorage.getItem('ege-task17-geometry-freehand-v2:pendingTestResults')||'[]').length===0);
  assert.equal(posts.length,1);assert.deepEqual(errors,[]);await c.close();
 }finally{await browser.close();}
});


test('both actual pages share the old queue, retry identical result and never load legacy in TAS', {timeout:90000}, async()=>{
 const browser=await chromium.launch({headless:true});
 try{
  for(const [name,app] of [['formula','ege-task17-planimetry-kitchen-v1'],['picture','ege-task17-geometry-freehand-v2']]){
   const c=await browser.newContext({viewport:{width:1500,height:950}}),requests=[],errors=[],legacyRequests=[],loaded=[];
   const pagePath=root+'EGA/17/'+name+'.html',pageUrl=origin+pagePath,key=app+':pendingTestResults',saved=app+':saved';
   const event={action:'submitTest',eventId:'pending-'+name,studentId:'synthetic',score:2},already={...event,eventId:'saved-'+name};
   const body=await readFile(new URL('../EGA/17/'+name+'.html',import.meta.url),'utf8');
   assert.match(body,/legacy-lesson-runtime\.mjs/);
   assert.doesNotMatch(body,/script\.google\.com\/macros\/s\//);
   await c.addInitScript(({pageUrl,key,saved,event,already})=>{
    if(window===window.top&&location.href===pageUrl&&localStorage.getItem(key)===null){
     localStorage.setItem(key,JSON.stringify([event,already]));localStorage.setItem(saved,JSON.stringify({[already.eventId]:true}));
    }
   },{pageUrl,key,saved,event,already});
   let mode='legacy';
   await c.route('**/*',async r=>{
    const u=new URL(r.request().url());
    if(u.origin===origin&&u.pathname===pagePath)return r.fulfill({contentType:'text/html',body});
    if(u.origin===origin&&u.pathname===root+'EGA/17/picture-consequences.js')return r.fulfill({contentType:'text/javascript',body:await readFile(new URL('../EGA/17/picture-consequences.js',import.meta.url),'utf8')});
    if(u.origin===origin&&u.pathname.startsWith(root+'shared/interactive/v1/')&&/^[a-z0-9-]+\.(?:js|mjs)$/.test(u.pathname.split('/').pop())){
     loaded.push({mode,name:u.pathname.split('/').pop()});
     return r.fulfill({contentType:'text/javascript',headers:{'Access-Control-Allow-Origin':'*'},body:await readFile(new URL('../shared/interactive/v1/'+u.pathname.split('/').pop(),import.meta.url),'utf8')});
    }
    if(/script\.google(?:usercontent)?\.com/.test(u.hostname)||/firebase|gstatic\.com\/firebase/.test(u.href)){
     legacyRequests.push({mode,method:r.request().method()});
     if(r.request().method()==='POST')requests.push(JSON.parse(r.request().postData()));
     return r.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify({ok:requests.length>1})});
    }
    return r.abort();
   });
   const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));await p.goto(pageUrl);
   await p.waitForFunction(({key,event})=>{const q=JSON.parse(localStorage.getItem(key)||'[]');return q.length===1&&q[0].eventId===event.eventId;},{key,event});
   assert.deepEqual(requests,[event]);
   // Wait for the actual retry state rather than a fixed sleep; repeated
   // online notifications must coalesce into at most one successful send.
   await p.waitForFunction(({key})=>{if(JSON.parse(localStorage.getItem(key)||'[]').length===0)return true;window.dispatchEvent(new Event('online'));return false;},{key});
   assert.deepEqual(requests,[event,event]);assert.equal(await p.evaluate(({saved,event})=>JSON.parse(localStorage.getItem(saved))[event.eventId],{saved,event}),true);
   await p.reload();await p.locator('#formula-launch').waitFor({state:'visible'});
   assert.equal(await p.evaluate(key=>JSON.parse(localStorage.getItem(key)).length,key),0);assert.equal(requests.length,2);
   await p.close();mode='tas';
   const invalid=await c.newPage();invalid.on('pageerror',e=>errors.push(e.message));await invalid.goto(pageUrl+'?tas=1');
   await invalid.locator('[data-tas-status]').filter({hasText:'TAS parent required'}).waitFor();
   assert.equal(await invalid.locator('body').evaluate(b=>b.inert),true);
   assert.equal(legacyRequests.filter(r=>r.mode==='tas').length,0);
   assert.equal(loaded.filter(r=>r.mode==='tas'&&r.name==='legacy-lesson-runtime.mjs').length,0);
   assert.ok(loaded.some(r=>r.mode==='legacy'&&r.name==='lesson-services.mjs'));assert.deepEqual(errors,[]);
   await c.close();
  }
 }finally{await browser.close();}
});
