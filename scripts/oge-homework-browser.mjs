/**
 * Isolated browser acceptance for the OGE homework links.
 * No request to Google or any other provider leaves this test process.
 * Usage: node scripts/oge-homework-browser.mjs [--root=/path/to/repository] [--only=1,7,19]
 */
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {resolve,extname,sep} from 'node:path';

const require=createRequire(import.meta.url);
let chromium;
try { ({chromium}=require('playwright')); }
catch(error){
  const runtime='/opt/codex/runtimes/codex-primary-runtime/dependencies/node';
  if(!existsSync(runtime+'/node_modules/playwright/package.json'))throw error;
  ({chromium}=createRequire(runtime+'/index.js')('playwright'));
}
const argc=(name,fallback)=>process.argv.find(s=>s.startsWith('--'+name+'='))?.slice(name.length+3)||fallback;
const root=resolve(argc('root',process.env.OGE_HW_REPO||'.'));
const missing=[14,16,17,19];
const selected=argc('only','').split(',').filter(Boolean).map(Number);
assert.ok(selected.every(n=>missing.includes(n)),'--only must identify a newly added number');
const exams=selected.length?selected:missing;
const chooseDeep=new Set(argc('deep','14,16,17,19').split(',').map(Number));
const type={
 '.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.mjs':'text/javascript;charset=utf-8',
 '.json':'application/json;charset=utf-8','.css':'text/css;charset=utf-8','.svg':'image/svg+xml',
 '.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.jpeg':'image/jpeg'
};
const isTestOrigin=url=>url.origin===origin;
const server=createServer(async (req,res)=>{
  let path;
  try {path=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname);}
  catch{res.writeHead(400).end();return;}
  if(!['GET','HEAD'].includes(req.method)||
      !/^\/(?:OGA\/|shared\/interactive\/v1\/|EGA\/config\/oge-bank-v1\/)/.test(path)){
    res.writeHead(404).end();return;
  }
  const rel=path.slice(1), absolute=resolve(root,rel), ct=type[extname(path)];
  if(!absolute.startsWith(root+sep)||!ct||rel.split('/').some(s=>s==='..'||s.startsWith('.'))){
    res.writeHead(404).end();return;
  }
  try{
    const body=await readFile(absolute);
    res.writeHead(200,{'Content-Type':ct,'Cache-Control':'no-store','Content-Length':body.length});
    res.end(req.method==='HEAD'?undefined:body);
  }catch{res.writeHead(404).end();}
});
await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok);});
const origin='http://127.0.0.1:'+server.address().port;
const codes=new Map([
 ['SYNTH-OGE-PUPIL-A',{studentId:'STU-OGE-HW-A',id:'STU-OGE-HW-A',name:'Ученик А'}],
 ['SYNTH-OGE-PUPIL-B',{studentId:'STU-OGE-HW-B',id:'STU-OGE-HW-B',name:'Ученик Б'}],
]);
const [codeA,codeB]=[...codes.keys()];
const teacherCode='SYNTH-OGE-TEACHER-ONLY';
const invalidCode='SYNTH-OGE-UNKNOWN';
const launch=process.env.OGE_CHROMIUM_PATH?{executablePath:process.env.OGE_CHROMIUM_PATH}:{};

function stubGas(){
 const auth=[],authPackets=[],checks=[],posts=[],unexpected=[],confirmations=new Map();
 let mode='accept', responseGate;
 const cors={'access-control-allow-origin':'*'};
 return {
  auth,authPackets,checks,posts,unexpected,confirmations,
  set mode(value){mode=value;},
  delayReceipt(){let release; responseGate=new Promise(ok=>{release=ok}); return ()=>{responseGate=undefined;release();};},
  async route(r){
   const req=r.request(),url=new URL(req.url());
   if(isTestOrigin(url))return r.continue();
   // Only the simulated boundary below can answer any off-origin request.
   if(url.protocol!=='https:'||url.hostname!=='script.google.com'||!/^\/macros\/s\/[^/]+\/exec\/?$/.test(url.pathname)){
    unexpected.push('Off-origin '+url.hostname);return r.abort('blockedbyclient');
   }
   const method=req.method();
   if(method==='OPTIONS')return r.fulfill({status:204,headers:{...cors,'access-control-allow-headers':'content-type','access-control-allow-methods':'GET,POST,OPTIONS'}});
   let packet;
   try{packet=method==='POST'?req.postDataJSON():Object.fromEntries(url.searchParams);}
   catch{unexpected.push('Malformed request JSON');return r.abort('blockedbyclient');}
   const action=String(packet?.action??'');
   let reply;
   if(method==='GET'&&action==='validateStudent'){
    const code=String(packet.code??'').trim().toUpperCase();
    auth.push(code);authPackets.push(packet);
    if(mode==='auth-offline')return r.abort('failed');
    const student=codes.get(code);
    const programId=packet.programId==='OGE_MATH'?'OGE_MATH':'EGE_MATH';
    reply=student?{ok:true,programId,studentId:student.studentId,studentName:student.name}:
      code===teacherCode?{ok:true,programId,role:'teacher'}:{ok:false,error:'Тестовый код ученика не найден'};
   }else if(['GET','POST'].includes(method)&&action==='checkHomeworkSubmission'){
    checks.push(packet);
    const key=String(packet.assignmentId??packet.homeworkId??'')+':'+String(packet.studentId??packet.studentCode??'');
    const saved=confirmations.get(key);
    reply={ok:true,submitted:!!saved,assignmentId:packet.assignmentId,studentId:packet.studentId,
      programId:packet.programId==='OGE_MATH'?'OGE_MATH':'EGE_MATH',...saved};
   }else if(method==='POST'&&action==='submitHomework'){
    posts.push(packet);
    if(responseGate)await responseGate;
    if(mode==='drop')return r.abort('failed');
    if(mode==='html')return r.fulfill({status:200,contentType:'text/html',headers:cors,body:'<!doctype html><title>Login</title>'});
    if(mode==='deny')reply={ok:false,error:'Тестовая ошибка записи'};
    else if(mode==='unassigned')reply={ok:false,error:'Не найдено назначение этого ДЗ для ученика. Проверьте studentId и homeworkId.'};
    else if(mode==='ambiguous')reply={ok:true};
    else if(mode==='bad-assignment')reply={ok:true,saved:true,assignmentId:'SYNTH-OTHER',eventId:packet.eventId};
    else if(mode==='bad-event')reply={ok:true,saved:true,assignmentId:packet.assignmentId,eventId:'SYNTH-OTHER'};
    else if(mode==='bad-student')reply={ok:true,saved:true,assignmentId:packet.assignmentId,eventId:packet.eventId,studentId:codes.get(codeB).id};
    else if(mode==='no-event')reply={ok:true,saved:true,assignmentId:packet.assignmentId};
    else{
      const key=String(packet.assignmentId??packet.homeworkId??'')+':'+String(packet.studentId??packet.studentCode??'');
      const old=confirmations.get(key);
      reply=old?{ok:true,saved:true,duplicate:true,assignmentId:old.assignmentId,eventId:old.eventId}:
        {ok:true,saved:true,assignmentId:packet.assignmentId,eventId:packet.eventId};
      if(!old)confirmations.set(key,{assignmentId:packet.assignmentId,eventId:packet.eventId,scorePercent:packet.scorePercent});
      if(mode==='drop-after-save')return r.abort('failed');
      if(mode==='saved-without-event')reply={ok:true,saved:true,assignmentId:packet.assignmentId};
    }
   }else{
    unexpected.push(method+' '+action);return r.abort('blockedbyclient');
   }
   const callback=url.searchParams.get('callback');
   if(callback){
    assert.match(callback,/^[\w$]+$/);
    return r.fulfill({status:200,contentType:'text/javascript',headers:cors,body:`${callback}(${JSON.stringify(reply)});`});
   }
   return r.fulfill({status:200,contentType:'application/json',headers:cors,body:JSON.stringify(reply)});
  }
 };
}
const rememberKey='ogeHomeworkStudentCode';
const legacyRememberKey='egeStudentCode';
const readRemembered=(page,key=rememberKey)=>page.evaluate(name=>localStorage.getItem(name),key);
const assertNoSensitiveStorage=async page=>{
 const found=await page.evaluate(keys=>{
  const storageText=(s,except)=>Array.from({length:s.length},(_,i)=>s.key(i))
   .filter(k=>!except.includes(k)).map(k=>String(k)+' '+String(s.getItem(k))).join(' ');
  return /SYNTH-OGE-PUPIL-|SYNTH-OGE-TEACHER-ONLY|SYNTH-OGE-UNKNOWN/.test(storageText(localStorage,keys)+' '+storageText(sessionStorage,[]));
 },[rememberKey,legacyRememberKey]);
 assert.equal(found,false,'raw credentials appeared outside the intentional same-site login storage key');
};
const card=page=>page.locator('.homework-question[data-task-id]:visible');
const f=(page,id)=>page.locator('#'+id);
const visibleStatus=async (page,id,pattern)=>{
 await page.waitForFunction(([selector,source,flags])=>new RegExp(source,flags).test(document.querySelector(selector)?.textContent||''),
   ['#'+id,pattern.source,pattern.flags]);
};
const statusPositive=/результат записан в журнал|эта работа уже сдана/i;
const solutions=page=>page.locator('details[data-homework-solution]');
async function assertOneHomework(page){
 for(const selector of ['#homeworkParts a', '#homeworkGuide', 'a[href$="/homework.html"]', 'a[href$="../homework.html"]', '#checkButton', '#returnToAnswers']){
  assert.equal(await page.locator(selector+':visible').count(),0,'unexpected student control '+selector);
 }
 assert.equal(await page.getByText('Предварительный итог',{exact:false}).count(),0);
}
async function expectNoSolutions(page,phase){
 assert.equal(await solutions(page).count(),0,'worked solution rendered before write confirmation: '+phase);
 assert.equal(await page.locator('.homework-mark:visible').count(),0,'per-item solutions leaked before write confirmation: '+phase);
}
async function expectWorkedSolutions(page,ids,taskMap){
 const rows=solutions(page);
 await rows.first().waitFor();
 assert.equal(await rows.count(),ids.length,'expected one worked reason per task');
 for(let i=0;i<ids.length;i++){
  const row=rows.nth(i),id=ids[i],task=taskMap.get(id);
  assert.ok(task,'worked solution points to a non-source task');
  assert.equal(await row.evaluate(el=>el.closest('.homework-question[data-task-id]')?.getAttribute('data-task-id')),id,
   'worked solution attached to the wrong task');
  const summary=row.locator(':scope > summary');
  assert.equal((await summary.innerText()).trim(),'Разбор задания');
  if(!await row.evaluate(el=>el.open))await summary.click();
  const rule=row.locator('.homework-rule'),steps=row.locator('ol.homework-steps > li');
  await rule.waitFor();
  const ruleText=(await rule.innerText()).trim();
  const stepText=(await steps.allInnerTexts()).filter(x=>x.trim());
  assert.ok((ruleText.match(/[а-яё]{3,}/gi)||[]).length>=3,'missing or generic rule: '+id);
  assert.ok(stepText.length>=1&&stepText.join(' ').trim().length>=25,'no mathematical reasoning: '+id);
  assert.doesNotMatch(stepText.join(' ').trim(),/^Ответ:\s*[\d,.;+\-\s]+$/i,'bare answer is not a worked solution: '+id);
  if(task.solution?.steps)assert.equal(stepText.length,task.solution.steps.length,'known solution steps were omitted: '+id);
 }
}
async function awaitAuthenticated(page){
 await card(page).first().waitFor();
 await page.waitForFunction(()=>document.querySelector('#loginButton')?.disabled===false);
}
async function authenticate(page,code,{shouldSucceed=true}={}){
 await f(page,'studentCode').fill(code);
 await f(page,'loginButton').click();
 if(shouldSucceed){
  await awaitAuthenticated(page);
 }else{
  await page.locator('#loginStatus[data-tone=bad]').waitFor();
  assert.equal(await card(page).count(),0,'failed login opened homework');
 }
}
function filterAnswers(task){return (task.acceptedAnswers??task.answers??[task.answer]).map(String);}
async function inputFor(card,value,wantRight,task){
 const targets=card.locator('[data-answer]:visible');
 if(Array.isArray(task.matchLabels)&&task.matchLabels.length){
  const options=task.matchOptions.map(String).sort((a,b)=>b.length-a.length);
  const arity=task.matchLabels.length,accepted=filterAnswers(task);
  // A single option can have multiple digits (e.g. answer 31242 =
  // options 3, 12, 4, 2). Reconstruct actual option values, not glyphs.
  function split(key,left){
   if(left===0)return key===''?[]:null;
   for(const option of options){
    if(key.startsWith(option)){
     const suffix=split(key.slice(option.length),left-1);
     if(suffix)return [option,...suffix];
    }
   }
   return null;
  }
  let known=accepted.map(x=>split(x,arity)).find(Boolean);
  assert.ok(known,'source answer is not expressible using the visible match options');
  assert.equal(await targets.count(),arity);
  if(!wantRight){
   const possibilities=known.flatMap((_,i)=>options.map(v=>known.map((x,j)=>i===j?v:x)));
   known=possibilities.find(x=>!accepted.includes(x.join('')));
   assert.ok(known,'cannot choose an intentionally wrong matching answer');
  }
  for(const [index,choice] of known.entries())await targets.nth(index).selectOption(choice);
  return;
 }
 if(await targets.count()===1){
  const editable=targets.first();
  if(await editable.evaluate(el=>el.matches('select'))){
   const values=await editable.locator('option:not([disabled])').evaluateAll(nodes=>nodes.map(el=>el.value).filter(Boolean));
   const picked=wantRight?values.find(x=>filterAnswers(task).includes(x)):values.find(x=>!filterAnswers(task).includes(x));
   assert.ok(picked,'no selectable answer');
   await editable.selectOption(picked);return;
  }
  if(await editable.isEditable()){
   await editable.fill(value);return;
  }
 }
 const buttons=targets;
 const values=await buttons.evaluateAll(els=>els.map(e=>e.getAttribute('value')||e.getAttribute('data-answer')||e.getAttribute('data-value')||''));
 const index=values.findIndex(v=>wantRight?filterAnswers(task).includes(v):v&&!filterAnswers(task).includes(v));
 assert.ok(index>=0,'no accepted '+(wantRight?'right':'wrong')+' option exposed to QA');
 await buttons.nth(index).click();
}
const reports=[];
async function newFixture(browser,viewport){
 const context=await browser.newContext({viewport,serviceWorkers:'block'});
 const gas=stubGas();await context.route(/^https?:\/\//,r=>gas.route(r));
 const page=await context.newPage();page.setDefaultTimeout(12500);
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 return {context,gas,page,errors};
}
async function targetData(page,n,part){
 const response=await page.goto(origin+'/OGA/'+n+'/homework.html?form='+part,{waitUntil:'domcontentloaded'});
 assert.equal(response?.status(),200,'canonical homework HTML not found');
 const data=await f(page,'homeworkData').evaluate(el=>JSON.parse(el.textContent));
 assert.equal(Number(data.number),n);
 assert.equal(typeof data.title,'string');
 assert.ok(Array.isArray(data.forms)&&data.forms.length>0);
 assert.ok(Array.isArray(data.tasks)&&data.tasks.length>0);
 const tasks=new Map(data.tasks.map(t=>[t.id,t]));
 assert.equal(tasks.size,data.tasks.length);
 assert.equal(new Set(data.forms.map(form=>String(form.id))).size,data.forms.length);
 const published=JSON.parse(await readFile(resolve(root,'EGA/config/oge-bank-v1/bank/task'+String(n).padStart(2,'0')+'.json'),'utf8'));
 const original=new Map(published.map(t=>[t.id,t]));
 for(const form of data.forms){
  assert.ok(form.id&&form.title&&Array.isArray(form.taskIds)&&form.taskIds.length>0);
  assert.equal(new Set(form.taskIds).size,form.taskIds.length);
  for(const id of form.taskIds){
   const provided=tasks.get(id),source=original.get(id);
   assert.ok(provided&&source,'non-source or absent task id '+id);
   assert.equal(provided.contextId??null,source.contextId??null,'changed practical context');
   assert.deepEqual(filterAnswers(provided).sort(),filterAnswers(source).sort(),'changed source key '+id);
  }
 }
 return {data,tasks};
}
let catalogHrefs=new Set();
async function checkLinks(page){
 const response=await page.goto(origin+'/OGA/homework.html',{waitUntil:'domcontentloaded'});
 assert.equal(response?.status(),200,'canonical homework catalog not found');
 const links=await page.locator('a[href]').evaluateAll(nodes=>nodes.map(el=>el.href));
 catalogHrefs=new Set(links.map(url=>new URL(url)).filter(u=>isTestOrigin(u)).map(u=>u.pathname+u.search));
 const targets=new Set(links.map(url=>new URL(url)).filter(u=>isTestOrigin(u)).map(u=>u.pathname));
 const cards=page.locator('.homework-catalog > section');
 assert.deepEqual(await cards.evaluateAll(els=>els.map(el=>el.id)),
  ['homework-themed',...Array.from({length:14},(_,i)=>'homework-'+(i+6))],'catalog must be a single ordered index');
 assert.equal(await page.getByRole('heading',{name:/^(Старые формы|Новые формы)/}).count(),0);
 const legacyHrefs=new Set(await page.locator('.homework-catalog a[href]').evaluateAll(els=>els.map(el=>new URL(el.href).pathname).filter(path=>/dz\d*\.html$/.test(path))));
 const originalViewport=page.viewportSize();
 await page.setViewportSize({width:360,height:720});
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'homework catalog overflows on narrow phone');
 await page.getByRole('navigation',{name:'Перейти к номеру'}).getByRole('link',{name:'19',exact:true}).click();
 await page.waitForURL(/#homework-19$/);
 if(originalViewport)await page.setViewportSize(originalViewport);
 const newRoutes=[...targets].filter(x=>/^\/OGA\/\d+\/homework\.html$/.test(x)).map(x=>Number(x.split('/')[2])).sort((a,b)=>a-b);
 assert.deepEqual(newRoutes,missing,'catalog must add only the previously missing numbers');
 const authorForms=[...catalogHrefs].filter(x=>/^\/OGA\/\d+\/homework\.html\?form=\d+$/.test(x));
 assert.equal(authorForms.length,12,'catalog omitted or duplicated a new homework form');
 let total=0;
 for(const n of missing){
  const html=await (await fetch(origin+'/OGA/'+n+'/homework.html')).text();
  const raw=html.match(/<script\b[^>]+\bid=["']homeworkData["'][^>]*>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(raw,'catalog target missing data for №'+n);
  const data=JSON.parse(raw);
  total+=data.forms.reduce((k,form)=>k+form.taskIds.length,0);
 }
 assert.equal(total,100,'wrong total bank coverage across the 12 active numbered forms');
 assert.equal(legacyHrefs.size,20,'catalog should link each original work once');
 const old={
   6:['dz1','dz2'],7:['dz','dz_new_system_v4'],
   8:['dz1','dz1_new_system_v4','dz2','dz2_new_system_v4'],
   9:['dz1','dz2'],10:['dz'],11:['dz1','dz2'],12:['dz1','dz2'],
   13:['dz1','dz2','dz3'],15:['dz1','dz2','dz3'],18:['dz1','dz2'],
 };
 for(const [n,names] of Object.entries(old))for(const name of names){
  const path='/OGA/'+n+'/'+name+'.html';
  if(!name.includes('_new_system_v4'))assert.ok(legacyHrefs.has(path),'legacy catalog lost original href '+path);
  else assert.ok(!legacyHrefs.has(path),'legacy alias was listed as a separate homework '+path);
  const legacy=await fetch(origin+path);
  assert.equal(legacy.status,200,'removed legacy URL '+path);
  assert.match(await legacy.text(),/<html[\s>]/i,'not a legacy guide '+path);
 }
}
async function thematicHomework(browser){
 const {context,gas,page,errors}=await newFixture(browser,{width:320,height:680});
 const slugs=['routes','tyres','plots','paper','stoves','apartments','tariffs'];
 try{
  const catalog=await page.goto(origin+'/OGA/homework.html',{waitUntil:'domcontentloaded'});
  assert.equal(catalog.status(),200);
  assert.equal(await page.locator('.homework-previous-parts').count(),0,'retired numbered forms remain in the catalog');
  for(let n=1;n<=5;n++){
   const oldPath='/OGA/'+n+'/homework.html';
   assert.ok(!catalogHrefs.has(oldPath),'catalog still links a retired numbered homework');
   // Leaving the catalog first avoids resolving the next waiter on the previous redirect.
   await page.goto(origin+oldPath+'?form=1&code=QA-DO-NOT-FORWARD',{waitUntil:'commit'});
   await page.waitForURL(/\/OGA\/homework\.html#homework-themed$/,{waitUntil:'domcontentloaded'});
   assert.equal(await page.evaluate(()=>document.referrer),'','retired homework forwarded sensitive referrer');
   assert.equal(new URL(page.url()).search,'','retired homework forwarded old query');
   assert.equal(await page.locator('#homeworkData, #studentCode').count(),0,'retired URL can still open a graded form');
  }
  assert.equal(gas.auth.length,0,'retired homework checked identity');
  assert.equal(gas.posts.length,0,'retired homework tried to submit');
  const originals=new Map();
  for(let n=1;n<=5;n++){
   const ref=JSON.parse(await readFile(resolve(root,'EGA/config/oge-bank-v1/bank/task'+String(n).padStart(2,'0')+'.json'),'utf8'));
   for(const t of ref)originals.set(t.id,t);
  }
  for(const [index,slug] of slugs.entries()){
   const path='/OGA/homework-1-5.html?theme='+slug;
   assert.ok(catalogHrefs.has(path),'missing thematic assignment link '+slug);
   const open=()=>page.goto(origin+path,{waitUntil:'domcontentloaded'});
   assert.equal((await open()).status(),200);
   const data=await f(page,'homeworkData').evaluate(el=>JSON.parse(el.textContent));
   assert.deepEqual(data.forms.map(f=>f.slug),slugs);
   assert.equal(data.tasks.length,70);
   assert.equal(data.thematic,true);
   const picked=data.forms[index];
   const expected='HW-OGE01-PRACTICE-'+slug.toUpperCase()+'-MONTHLY';
   assert.equal(picked.id,expected);
   await assertOneHomework(page);
   if(index===0){
    const studentId=codes.get(codeA).id;
    const previous=Array(20).fill('');
    // Former route order was 1.2 / 1.5 / 2.1 / 2.3. Give skipped
    // contexts different answers to catch a positional-only restore.
    previous[0]=['4','3','2'];previous[1]='35';
    previous[5]=['2','3','4'];previous[15]=['7','4','2','5'];previous[16]='21';
    assert.equal(picked.previousTaskIds.length,20);
    await page.evaluate(({expected,studentId,previous})=>{
     const month=new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit'}).format(new Date());
     const key=JSON.stringify(['oge.homework.draft',expected,studentId,month]);
     sessionStorage.setItem(key,JSON.stringify({version:1,started:Date.now(),answers:previous}));
    },{expected,studentId,previous});
    await authenticate(page,codeA);
    assert.deepEqual(await card(page).nth(0).locator('select').evaluateAll(slots=>slots.map(x=>x.value)),['4','3','2']);
    assert.equal(await card(page).nth(1).locator('input').inputValue(),'35');
    assert.deepEqual(await card(page).nth(5).locator('select').evaluateAll(slots=>slots.map(x=>x.value)),['7','4','2','5']);
    assert.equal(await card(page).nth(6).locator('input').inputValue(),'21');
    const ref=f(page,'homeworkReference');
    const dialog=page.locator('dialog.oge-reference');
    await ref.click();
    await dialog.waitFor();
    await page.waitForFunction(()=>document.querySelector('.or-ref-page')?.naturalWidth>0);
    assert.ok(await dialog.evaluate(el=>el.getBoundingClientRect().right<=innerWidth),'reference exceeds mobile viewport');
    await dialog.locator('[data-reference=page]').selectOption('2');
    await page.waitForFunction(()=>document.querySelector('.or-ref-page')?.currentSrc.includes('geometry.svg'));
    await dialog.locator('[data-reference=zoom-in]').click();
    assert.equal(await dialog.locator('[data-reference=zoom-reset]').textContent(),'125%');
    await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert.equal(await ref.evaluate(el=>el===document.activeElement),true);
    assert.equal(await card(page).nth(6).locator('input').inputValue(),'21','reference lost draft');
   }else await awaitAuthenticated(page);
   assert.equal(await card(page).count(),10);
   assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'theme overflows mobile viewport '+slug);
   const cases=page.locator('.homework-case');
   assert.equal(await cases.count(),picked.taskIds.length/5);
   const seen=new Set(),tasks=new Map(data.tasks.map(t=>[t.id,t]));
   for(let c=0;c<picked.taskIds.length/5;c++){
    const section=cases.nth(c),actual=await section.locator('.homework-question').evaluateAll(els=>els.map(e=>[Number(e.dataset.examNumber),e.dataset.taskId]));
    const group=picked.taskIds.slice(c*5,c*5+5).map((id,i)=>[i+1,id]);
    assert.deepEqual(actual,group);
    const id=await section.getAttribute('data-practice-case');
    assert.ok(!seen.has(id),'duplicated case in a themed assignment');seen.add(id);
    assert.equal(await section.locator('.homework-context[open]').count(),1);
    assert.equal(await section.locator('.homework-context summary').textContent(),'Общее условие к заданиям №1–5');
    for(const [n,ident] of group){
     const t=tasks.get(ident),ref=originals.get(ident);
     assert.equal(t.examNumber,n);
     assert.equal(t.contextId,id);assert.equal(ref.contextId,id);
     assert.equal(ref.sourceIssue??null,null);assert.notEqual(ref.ungraded,true);
     assert.deepEqual(filterAnswers(t).sort(),filterAnswers(ref).sort());
     assert.ok(t.solution.rule&&t.solution.steps.length);
    }
   }
   assert.equal(gas.posts.length,0,'theme navigation/authentication must not write');
   await expectNoSolutions(page,'thematic work before submission');
   if(slug!=='tariffs')continue;
   // A completely blank assignment is not submitted. An incomplete
   // matching item may be left unfinished and earns zero for that task.
   const submit=f(page,'submitButton');
   await assertOneHomework(page);
   assert.ok(await submit.isVisible());
   if(await submit.isEnabled())await submit.click();
   assert.equal(gas.posts.length,0,'blank thematic form submitted');
   await card(page).nth(0).locator('select').first().selectOption('3');
   const correct=tasks.get(picked.taskIds[1]);
   await inputFor(card(page).nth(1),filterAnswers(correct)[0],true,correct);
   await expectNoSolutions(page,'filled thematic form');
   gas.mode='unassigned';
   await f(page,'submitButton').click();
   await visibleStatus(page,'resultStatus',/не назначен|назначение .*не найдено|не найдено назначение/i);
   assert.equal(gas.confirmations.size,0);
   await expectNoSolutions(page,'thematic unassigned');
   const event=gas.posts.at(-1).eventId;
   await page.reload({waitUntil:'domcontentloaded'});
   await awaitAuthenticated(page);
   assert.equal(gas.posts.length,1,'remembered thematic reload must not POST pending result');
   gas.mode='accept';
   await f(page,'submitButton').click();
   await visibleStatus(page,'resultStatus',statusPositive);
   assert.equal(gas.posts.length,2);
   const posted=gas.posts.at(-1);
   assert.equal(posted.eventId,event);
   assert.equal(posted.programId,'OGE_MATH');
   assert.equal(posted.assignmentId,expected);
   assert.equal(posted.taskNumber,1);
   assert.equal(posted.correctCount,1);
   assert.equal(posted.totalCount,10);
   assert.equal(posted.homeworkUrl,origin+path);
   assert.equal(await solutions(page).count(),10);
  }
  await page.goto(origin+'/OGA/homework-1-5.html?theme=invalid',{waitUntil:'domcontentloaded'});
  assert.equal(await f(page,'loginForm').count(),0,'invalid slug must not open another assignment');
  assert.deepEqual(errors,[]);
  assert.deepEqual(gas.unexpected,[]);
  console.log('PASS OGE thematic homework · seven themes, 70 source tasks, 14 complete cases, migrated draft, mobile reference, exactly scoped partial submission');
 }finally{await context.close();}
}
async function checkAllFormUrls(data,n){
 for(const [index,form] of data.forms.entries()){
  const path='/OGA/'+n+'/homework.html?form='+(index+1);
  assert.ok(catalogHrefs.has(path),'missing form link '+path);
  assert.match(form.id,new RegExp('^HW-OGE'+String(n).padStart(2,'0')+'-GUIDE-PART'+(index+1)+'-MONTHLY$'));
  const res=await fetch(origin+path);
  assert.equal(res.status,200,'broken canonical form URL '+path);
  const html=await res.text();
  assert.match(html,/<script\b[^>]+\bid=["']homeworkData["'][^>]*>/,'form has no embedded source data');
 }
}
function veryWrong(task,n){
 const options=new Set(filterAnswers(task).map(f=>String(f).trim().replace(',','.')));
 for (const bad of (n===19?['1','2','3','12','13','23']:['9999999','-9999998','9999997']))if(!options.has(bad))return bad;
 throw Error('Cannot choose a wrong answer');
}
async function browserNumber(browser,n,part=1){
 const wide=chooseDeep.has(n)&&n%2===1&&part===1;
 const {context,gas,page,errors}=await newFixture(browser,wide?{width:1280,height:840}:{width:390,height:700});
 const readPosts=()=>gas.posts.length;
 try{
  const {data,tasks}=await targetData(page,n,part);
  await checkAllFormUrls(data,n);
  const form=data.forms[part-1];assert.ok(form,'number '+n+' has no canonical form='+part);
  await assertOneHomework(page);
  await f(page,'loginForm').waitFor();
  await expectNoSolutions(page,'not verified');
  assert.equal(await card(page).count(),0,'work visible before code verification');
  assert.equal(gas.auth.length,0,'automatic authorization without a user action');
  if(n===14){
   await authenticate(page,invalidCode,{shouldSucceed:false});
   await authenticate(page,teacherCode,{shouldSucceed:false});
   assert.deepEqual(gas.auth,[invalidCode,teacherCode]);
   assert.equal(readPosts(),0);
  }
  await authenticate(page,codeA);
  const ids=await card(page).evaluateAll(els=>els.map(el=>el.dataset.taskId));
  assert.deepEqual(ids,form.taskIds,'browser opened wrong form identity');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'homework page overflows its viewport');
  const styles=await card(page).first().evaluate(el=>{
    const statement=el.querySelector('.homework-statement');
    const control=el.querySelector('input:not([type=radio]),select,label.homework-choice');
    return [parseFloat(getComputedStyle(statement).fontSize), control?.getBoundingClientRect().height];
  });
  assert.ok(styles[0]>=15,'question text shrank below 15px');
  assert.ok(styles[1]>=44,'answer control shrank below a 44px tap target');
  if(n===1&&part===4){
   assert.ok(ids.includes('OGE-1.8.2'),'fixture no longer exercises multi-digit matching options');
   const month=tasks.get('OGE-1.8.2');
   assert.ok(month.matchOptions.map(String).includes('12')&&filterAnswers(month).includes('31242'),
      'matching regression source card changed');
  }
  if(n<=5){
   const contextMaterial=page.locator('.homework-context:visible');
   assert.ok(await contextMaterial.count(),'practical homework missing shared condition');
   assert.ok((await contextMaterial.first().textContent()).trim().length>20,'empty practical condition');
  }
  assert.ok(gas.auth.includes(codeA));
  assert.ok(gas.checks.length>0,'monthly official submission status was not checked');
  assert.ok(gas.authPackets.every(x=>x.programId==='OGE_MATH'),'code validation missing explicit OGE_MATH program');
  assert.ok(gas.checks.every(x=>x.programId==='OGE_MATH'),'status check missing explicit OGE_MATH program');
  assert.equal(readPosts(),0);
  await assertNoSensitiveStorage(page);
  await expectNoSolutions(page,'verified but not submitted');
  if(!chooseDeep.has(n)){
   reports.push([n,'browser login + form '+form.id+'; '+data.forms.length+' structural links']);
   assert.deepEqual(errors,[]);
   assert.deepEqual(gas.unexpected,[]);
   return;
  }
  const submit=f(page,'submitButton');
  await submit.waitFor();
  await assertOneHomework(page);
  assert.equal(await submit.count(),1,'expected one final submission button');
  const last=f(page,'submitButton');
  assert.ok(await last.evaluate((btn,task)=>[...document.querySelectorAll(task)].every(e=>Boolean(e.compareDocumentPosition(btn)&Node.DOCUMENT_POSITION_FOLLOWING)),
    '.homework-question'),'submit did not follow all tasks');
  if(await submit.isEnabled()){
   await submit.click();
   assert.equal(readPosts(),0,'empty homework issued a write');
  }
  const pads=card(page);
  if(n===14){
   const firstTask=tasks.get(ids[0]);const sourceValue=filterAnswers(firstTask)[0];
   await inputFor(pads.first(),sourceValue,true,firstTask);
   const beforeReload=gas.auth.length;
   await page.reload({waitUntil:'domcontentloaded'});
   await awaitAuthenticated(page);
   assert.deepEqual(gas.auth.slice(beforeReload),[codeA],'draft reload did not revalidate the cached pupil');
   assert.equal(await pads.first().locator('[data-answer]').inputValue(),sourceValue,'draft did not survive reload');
  }
  const wantRight=i=>n===1||i%3!==1;
  let correctCount=0;
  for(let i=0;i<ids.length;i++){
   const task=tasks.get(ids[i]);
   if(n===14&&i===ids.length-1&&i>0)continue; // one deliberately blank item still counts in the total
   const right=wantRight(i);correctCount+=Number(right);
   await inputFor(pads.nth(i),right?filterAnswers(task)[0]:veryWrong(task,n),right,task);
  }
  await expectNoSolutions(page,'filled, not submitted');
  assert.doesNotMatch(await f(page,'resultStatus').textContent(),/Предварительный итог|из \d+|%/);
  assert.equal(readPosts(),0,'typing an answer automatically submitted');
  const before=readPosts();
  async function send(mode){
   gas.mode=mode;
   const pending=page.waitForRequest(req=>{
    try{return req.method()==='POST'&&req.postDataJSON()?.action==='submitHomework';}
    catch{return false;}
   });
   const release=gas.delayReceipt();
   try{
    await submit.click();
    await pending;
    await expectNoSolutions(page,'awaiting server receipt');
    assert.equal(await page.locator('.homework-result-score:visible').count(),0,'score leaked while awaiting a receipt');
   }finally{release();}
   if(mode==='accept'||mode==='saved-without-event'||mode==='drop-after-save')await visibleStatus(page,'resultStatus',statusPositive);
   else await page.locator('#resultStatus[data-tone=bad]').waitFor();
  }
  if(n===14){
   for(const [index,mode] of ['drop','html','deny','ambiguous','bad-assignment','bad-event','bad-student','no-event'].entries()){
    await send(mode);
    assert.equal(readPosts(),before+index+1,'unexpected POST count after '+mode);
    assert.equal(gas.confirmations.size,0,'negative fixture did not save');
    await expectNoSolutions(page,mode);
    assert.ok(await submit.isEnabled(),'retry unavailable after '+mode);
    assert.equal(await f(page,'returnToAnswers').isVisible(),false,'pending attempt can be edited');
    if(index===0){
     await page.reload({waitUntil:'domcontentloaded'});
     await awaitAuthenticated(page);
     assert.equal(readPosts(),1,'reload automatically retried before verified pupil chose to send');
     await f(page,'changeStudent').click();
     await authenticate(page,codeB);
     assert.doesNotMatch(await submit.textContent(),/повторить/i,'another pupil inherited the pending result');
     await expectNoSolutions(page,'another pupil before submission');
     await f(page,'changeStudent').click();
     await authenticate(page,codeA);
     await submit.waitFor();
     assert.equal(readPosts(),1,'reauthentication automatically retried prior pupil result');
    }
   }
  }
  if(n===19){
   // The demo identity is real-shaped, but this precise form has no active
   // assignment until the mock teacher assigns it for the second attempt.
   await send('unassigned');
   assert.equal(readPosts(),1);
   assert.equal(gas.confirmations.size,0,'unassigned submission created a result');
   await visibleStatus(page,'resultStatus',/не назначен|назначение .*не найдено|не найдено назначение/i);
   assert.equal(await page.locator('#resultStatus[data-tone=success]').count(),0);
   await expectNoSolutions(page,'unassigned response');
   assert.equal(await page.locator('.homework-result-score:visible').count(),0,'score leaked after denied POST');
  }
  if(n===17){
   await send('drop-after-save');
   assert.equal(gas.confirmations.size,1,'fixture did not model save before network loss');
   assert.equal(readPosts(),1);
   assert.equal(await submit.isVisible(),false,'a reconciled save is no longer retryable');
   await visibleStatus(page,'resultStatus',statusPositive);
   assert.equal(readPosts(),1,'bound positive status did not prevent duplicate POST after lost acknowledgment');
  }else{
   await send(n===16?'saved-without-event':'accept');
   await visibleStatus(page,'resultStatus',/результат записан в журнал/i);
  }
  const packet=gas.posts.at(-1),first=gas.posts[0];
  assert.equal(packet.action,'submitHomework');
  assert.equal(packet.studentId,codes.get(codeA).id,'submission attributed to a different or unverified student');
  if(packet.studentCode!=null)assert.equal(packet.studentCode,codeA);
  assert.equal(Number(packet.taskNumber),n);
  assert.equal(packet.programId,'OGE_MATH');
  assert.equal(packet.topicId,'oge-task-'+String(n).padStart(2,'0'));
  assert.ok(Number.isFinite(Number(packet.durationSeconds))&&Number(packet.durationSeconds)>=1);
  assert.equal(Number(packet.correctCount??packet.correct),correctCount);
  assert.equal(Number(packet.totalCount??packet.total),ids.length);
  assert.equal(Number(packet.scorePercent??packet.percent),Math.round(correctCount*100/ids.length));
  assert.match(String(packet.eventId),/^[\w-]{12,100}$/);
  assert.equal(packet.assignmentId,form.id,'wrong stable form assignment id');
  assert.equal(gas.confirmations.size,1);
  assert.deepEqual(gas.posts.map(x=>x.eventId),new Array(gas.posts.length).fill(first.eventId),'retry created a new event id');
  for(const x of gas.posts)assert.deepEqual(x,first,'retry modified the frozen submission payload');
  const count=readPosts();
  assert.ok(!await submit.isVisible()||!await submit.isEnabled(),'confirmed attempt can be submitted again');
  await expectWorkedSolutions(page,ids,tasks);
  assert.equal(readPosts(),count,'opening worked solutions wrote a second result');
  await assertNoSensitiveStorage(page);
  if(n===14){
   // Reload still must not create another write or reopen a confirmed submit.
   await page.reload({waitUntil:'domcontentloaded'});
   await awaitAuthenticated(page);
   await visibleStatus(page,'resultStatus',statusPositive);
   assert.equal(readPosts(),count,'reload initiated automatic write');
   assert.ok(!await submit.isVisible()||!await submit.isEnabled(),'confirmed attempt reopened after reload');
   if(data.forms.length>1){
    await page.goto(origin+'/OGA/'+n+'/homework.html?form=2',{waitUntil:'domcontentloaded'});
    await awaitAuthenticated(page);
    assert.deepEqual(await card(page).evaluateAll(els=>els.map(el=>el.dataset.taskId)),data.forms[1].taskIds,
      'deep link opened the wrong numbered form');
    await assertOneHomework(page);
    assert.ok(await submit.isVisible(),'submission on part 1 incorrectly locked part 2');
    assert.equal(readPosts(),count,'changing form triggered an automatic write');
   }
  }
  if(n===19&&await f(page,'changeStudent').isVisible()){
   await f(page,'changeStudent').click();
   await f(page,'loginForm').waitFor();
   assert.equal(await card(page).count(),0,'student switch retained old student homework');
   await authenticate(page,codeB);
   await expectNoSolutions(page,'switched to a different pupil');
   assert.equal(readPosts(),count,'changing pupil initiated a write');
   assert.match(await submit.textContent(),/^Отправить ответы$/,'changing pupil retained previous student submit state');
   if(await submit.isEnabled())await submit.click();
   assert.equal(readPosts(),count,'blank work after switching pupil caused a write');
   assert.ok(await submit.isVisible(),'new pupil is incorrectly locked by the old pupil’s submission');
   assert.ok(await card(page).locator('[data-answer]').evaluateAll(fields=>fields.every(field=>
     field.matches('[type=radio]')?!field.checked:!field.value)), 'changing pupil leaked previous answers');
  }
  assert.deepEqual(gas.unexpected,[]);
  assert.deepEqual(errors,[]);
  assert.ok(gas.authPackets.every(x=>x.programId==='OGE_MATH'),'retry auth switched program');
  assert.ok(gas.checks.every(x=>x.programId==='OGE_MATH'),'monthly check switched program');
  assert.equal(gas.confirmations.size,1,'unexpected extra accept');
  reports.push([n,'browser login, direct submission, permission, form '+part+': '+correctCount+'/'+ids.length+' confirmed; '+data.forms.length+' structural links']);
 }finally{await context.close();}
}
async function checkRememberedLogin(browser){
 const {context,gas,page,errors}=await newFixture(browser,{width:390,height:700});
 const href='/OGA/homework-1-5.html?theme=tyres';
 const open=()=>page.goto(origin+href,{waitUntil:'domcontentloaded'});
 try{
  // Exercise an actual legacy form, rather than only seeding the browser.
  await page.goto(origin+'/OGA/10/dz.html',{waitUntil:'domcontentloaded'});
  await f(page,'studentCode').fill(codeA);
  await f(page,'loginButton').click();
  await page.locator('#workScreen.on').waitFor();
  assert.equal(await readRemembered(page,legacyRememberKey),codeA,'the legacy form did not save its login');
  const before=gas.auth.length;
  await open();
  await awaitAuthenticated(page);
  assert.deepEqual(gas.auth.slice(before),[codeA],'the legacy code was not freshly verified by the new form');
  assert.equal(gas.authPackets.at(-1).programId,'OGE_MATH');
  assert.equal(await f(page,'studentName').textContent(),codes.get(codeA).name);
  assert.equal(gas.posts.length,0,'legacy → new autologin caused a journal write');

  await f(page,'changeStudent').click();
  await f(page,'loginForm').waitFor();
  assert.equal(await readRemembered(page),null,'change pupil did not clear the same-site cached credential');
  assert.equal(await readRemembered(page,legacyRememberKey),null,'change pupil left the consumed legacy credential available');
  const afterChange=gas.auth.length;
  await page.reload({waitUntil:'domcontentloaded'});
  await f(page,'loginForm').waitFor();
  assert.equal(await card(page).count(),0,'change pupil left the previous homework visible');
  assert.equal(gas.auth.length,afterChange,'logged out pupil was automatically authenticated');

  await authenticate(page,codeB);
  assert.equal(await readRemembered(page),codeB,'successful manual sign-in was not remembered');
  await page.goto(origin+'/OGA/14/homework.html?form=1',{waitUntil:'domcontentloaded'});
  await awaitAuthenticated(page);
  assert.equal(await f(page,'studentName').textContent(),codes.get(codeB).name);

  gas.mode='auth-offline';
  const offlineLookup=page.waitForRequest(req=>new URL(req.url()).searchParams.get('action')==='validateStudent');
  await open();
  await offlineLookup;
  await page.waitForFunction(()=>document.querySelector('#loginButton')?.disabled===false);
  assert.equal(await card(page).count(),0,'offline auth opened cached homework before verification');
  assert.equal(await readRemembered(page),codeB,'temporary outage erased the credential');
  assert.equal(await f(page,'studentCode').isVisible(),true,'offline auth removed fallback login');
  gas.mode='accept';
  await open();
  await awaitAuthenticated(page);
  assert.equal(await f(page,'studentName').textContent(),codes.get(codeB).name);

  await page.evaluate(([key,code])=>localStorage.setItem(key,code),[legacyRememberKey,teacherCode]);
  await f(page,'changeStudent').click();
  assert.equal(await readRemembered(page),null,'switching did not clear saved OGE login');
  assert.equal(await readRemembered(page,legacyRememberKey),teacherCode,'switching cleared an unrelated legacy credential');
  await authenticate(page,codeB);
  assert.equal(await readRemembered(page,legacyRememberKey),teacherCode,'new OGE login overwrote an unrelated legacy credential');

  await page.evaluate(([key,code])=>localStorage.setItem(key,code),[rememberKey,invalidCode]);
  await open();
  await page.waitForFunction(k=>localStorage.getItem(k)===null,rememberKey);
  assert.equal(await card(page).count(),0,'revoked credential opened homework');
  assert.equal(await readRemembered(page,legacyRememberKey),teacherCode,'a revoked OGE code cleared a separate legacy login');
  const beforeLegacyReject=gas.auth.length;
  await open();
  await page.waitForFunction(()=>document.querySelector('#loginButton')?.disabled===false);
  assert.deepEqual(gas.auth.slice(beforeLegacyReject),[teacherCode],'legacy-only credential was not revalidated');
  assert.equal(await card(page).count(),0,'legacy non-OGE identity opened new homework');
  assert.equal(await readRemembered(page,legacyRememberKey),teacherCode,'legacy identity mismatch erased unrelated credentials');
  assert.equal(await f(page,'studentCode').isVisible(),true,'revoked credential did not return to login');
  await authenticate(page,codeA);
  // A different valid pupil's profile may remain in the legacy forms. Exiting
  // the new form must not silently open that pupil's homework on reload.
  await page.evaluate(([code,id,name])=>{
   localStorage.setItem('egeStudentCode',code);
   localStorage.setItem('egeStudentId',id);
   localStorage.setItem('egeStudentName',name);
  },[codeB,codes.get(codeB).id,codes.get(codeB).name]);
  await f(page,'changeStudent').click();
  assert.equal(await readRemembered(page),null,'exit retained the new OGE sign-in');
  assert.equal(await readRemembered(page,legacyRememberKey),codeB,'exit erased the unrelated legacy sign-in');
  const beforeExitReload=gas.auth.length;
  await page.reload({waitUntil:'domcontentloaded'});
  await f(page,'loginForm').waitFor();
  assert.equal(await card(page).count(),0,'exit was followed by automatic sign-in as a different legacy pupil');
  assert.equal(gas.auth.length,beforeExitReload,'reload attempted a deliberately dismissed legacy profile');

  await page.goto(origin+'/OGA/10/dz.html',{waitUntil:'domcontentloaded'});
  await page.locator('#workScreen.on').waitFor();
  await f(page,'changeStudent').click();
  await f(page,'studentCode').fill(codeA);
  await f(page,'loginButton').click();
  await page.locator('#workScreen.on').waitFor();
  const afterLegacySwitch=gas.auth.length;
  await open();
  await awaitAuthenticated(page);
  assert.deepEqual(gas.auth.slice(afterLegacySwitch),[codeA],'changed legacy pupil did not become eligible again');
  assert.equal(await f(page,'studentName').textContent(),codes.get(codeA).name);
  assert.equal(gas.posts.length,0,'credential restoration caused a journal write');
  await assertNoSensitiveStorage(page);
  assert.deepEqual(errors,[]);
  // Legacy fonts/styles may reference blocked CDNs; unknown GAS calls are not allowed.
  assert.deepEqual(gas.unexpected.filter(line=>!line.startsWith('Off-origin ')),[]);
  console.log('PASS OGE homework remembered login · legacy → new, new → new, logout, offline recovery, revoked code, explicit exit guard');
 }finally{await context.close();}
}
let browser;
try{
 browser=await chromium.launch(launch);
 const fixture=await newFixture(browser,{width:980,height:720});
 try{await checkLinks(fixture.page);assert.deepEqual(fixture.errors,[]);assert.deepEqual(fixture.gas.unexpected,[]);}
 finally{await fixture.context.close();}
 const fails=[];
 try{await thematicHomework(browser);}
 catch(error){fails.push(['thematic homework',error]);}
 try{await checkRememberedLogin(browser);}
 catch(error){fails.push(['remembered login',error]);}
 for(const n of exams){
  try{await browserNumber(browser,n);}
  catch(error){fails.push([n,error]);}
 }
 for(const [n,line] of reports)console.log('PASS OGE homework №'+n+' · '+line);
 for(const [n,error] of fails)console.error('FAIL OGE homework №'+n+': '+error.message);
 assert.equal(fails.length,0,'browser homework acceptance failures are listed above');
}finally{
 await browser?.close();
 await new Promise(ok=>server.close(ok));
}
