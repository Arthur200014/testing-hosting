const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const base='EGA/config/probnic-assets/v1/active/';
const local='http://127.0.0.1:8765/';
const date='2026-12-12';
const read=(type,suffix='')=>JSON.parse(fs.readFileSync(base+type+'-'+date+suffix+'.json','utf8'));
async function routeContext(context,type,active,posts,mode='active'){
 const student={studentId:'DEC12-LOCAL-'+type,studentName:'Synthetic test',code:'DEC12TEST',programId:active.programId};
 await context.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(req.url().startsWith(local))return route.continue();
  if(url.hostname==='cdn.jsdelivr.net')return route.fulfill({contentType:'application/javascript',body:'globalThis.MathJax={typesetPromise:()=>Promise.resolve(),typeset:()=>{}};'});
  if(url.hostname==='docs.google.com'&&url.pathname.includes('/gviz/tq')){
   const cb=url.searchParams.get('tqx')?.split('responseHandler:')[1];const d={status:'ok',table:{cols:[],rows:[]}};
   return route.fulfill({contentType:'application/javascript',body:cb?cb+'('+JSON.stringify(d)+');':JSON.stringify(d)});
  }
  if(url.hostname==='script.google.com'){
   let p=Object.fromEntries(url.searchParams);
   if(req.method()==='POST')try{p=JSON.parse(req.postData()||'{}')}catch{}
   if(p.action==='getActiveMockVariantV2'&&mode==='offline')return route.abort();
   let data={ok:true};
   if(p.action==='getActiveMockVariantV2')data={ok:true,activeId:active.id,variant:active,programId:active.programId};
   if(p.action==='validateStudent')data={ok:true,valid:true,student,result:{student},data:{student}};
   if(req.method()==='POST'&&p.action==='submitAssignedMock'){posts.push(p);data={ok:true,saved:true,eventId:p.eventId}}
   const cb=url.searchParams.get('callback');
   return route.fulfill({contentType:cb?'application/javascript':'application/json',body:cb?cb+'('+JSON.stringify(data)+');':JSON.stringify(data)});
  }
  return route.abort();
 });
}
async function launchAttempt(browser,type,active,mode){
 const context=await browser.newContext(),posts=[],errors=[],reviewRequests=[];
 await routeContext(context,type,active,posts,mode);
 const page=await context.newPage();page.on('pageerror',e=>errors.push(String(e)));page.on('request',r=>{if(r.url().includes('-solutions.json'))reviewRequests.push(r.url())});
 await page.goto(local+'EGA/config/probnic.html?program='+type);
 await page.waitForFunction(t=>{const w=document.querySelector('#frame')?.contentWindow;return Boolean(w?.[t==='ege'?'__EGE_MOCK_PERSISTENCE__':'__OGE_MOCK_PERSISTENCE__']?.ready)},type,{timeout:60000});
 const frame=await page.locator('#frame').elementHandle().then(h=>h.contentFrame());
 const snapshot=await frame.evaluate(()=>window.__PROBNIC_ACTIVE__);assert.deepEqual(snapshot,active);
 await frame.locator('#studentCode').fill('DEC12TEST');await frame.locator('#loginBtn').click();
 await frame.locator(type==='ege'?'#exam:not(.hidden)':'#examMain:not(.hidden)').waitFor({timeout:30000});
 const state=()=>frame.evaluate(t=>{const d=window[t==='ege'?'__EGE2027_MOCK_DIAGNOSTICS__':'__OGE2027_MOCK_DIAGNOSTICS__'].getState();return t==='ege'?{id:d.variantId,duration:d.durationSeconds,ids:d.questions.map(q=>q.prototypeId),second:d.secondPart.map(q=>q.task),finished:d.finished}:{id:d.app.variantId,duration:d.app.durationSeconds,ids:d.variant.questions.map(q=>q.prototypeId),second:d.variant.secondPart.map(q=>q.task),finished:d.app.finished}},type);
 const a=await state();assert.equal(a.id,active.id);assert.equal(a.duration,7200);assert.deepEqual(a.ids,active.questions.map(q=>q.prototypeId));assert.deepEqual(a.second,active.secondPart.map(q=>q.task));assert.equal(a.finished,false);assert.equal(reviewRequests.length,0);
 return{context,page,frame,state,posts,errors,reviewRequests};
}
(async()=>{
 const browser=await chromium.launch({args:['--no-sandbox']});
 try{
  for(const type of ['ege','oge']){
   const active=read(type),pack=read(type,'-solutions'),tasks=active.questions;
   assert.equal(pack.variantId,active.id);assert.equal(pack.programId,active.programId);assert.equal(pack.entries.length,tasks.length);
   for(const [i,q] of tasks.entries()){const e=pack.entries[i];assert.equal(q.task,i+1);assert.equal(e.task,q.task);assert.equal(e.key,q.prototypeId||(type==='ege'?String(q.task):q.source.replace(/^oge-bank:/,'')));assert.ok(e.steps.length>=3&&e.steps.every(x=>typeof x==='string'&&x.trim()))}
   const x=await launchAttempt(browser,type,active,'active'),{frame}=x;
   if(type==='ege'){
    await frame.locator('#answer-1').fill(active.questions[0].answerBlank);
    await frame.locator('#submitBtn').click();await frame.locator('#confirmSubmit').click();
   }else{
    await frame.locator('#ans-1').fill('2413');await frame.locator('#ans-3').fill('1247.4');
    const correct=await frame.evaluate(()=>{const d=window.__OGE2027_MOCK_DIAGNOSTICS__;return d.correct(d.getState().variant.questions[2],'1247.4')});assert.equal(correct,true);
    await frame.locator('#finishBtn').click();await frame.locator('#confirmFinish').click();
   }
   await frame.locator('#resultOverlay:not(.hidden)').waitFor({timeout:30000});
   assert.equal((await x.state()).finished,true);
   await frame.locator(type==='ege'?'#resultReviewBtn':'#reviewOpen').click();
   const card=type==='ege'?'#solutionReviewList .solution-exam-card':'#reviewList .review-card';
   await frame.locator(card).nth(tasks.length-1).waitFor({timeout:30000});
   assert.equal(await frame.locator(card).count(),tasks.length);
   const report=await frame.evaluate(t=>{
    const e=t==='ege',root=document.querySelector(e?'#solutionReviewList':'#reviewList');
    const panels=[...root.querySelectorAll(e?'.review-solution-panel':'.solution-box')];
    return {count:panels.length,all:panels.every(p=>!p.textContent.includes('изменилось после подготовки')&&!p.textContent.includes('пока не добавлено')&&p.textContent.trim().length>80),tables:root.querySelectorAll('table').length,figures:root.querySelectorAll('svg').length,manual:[...root.querySelectorAll(e?'.solution-exam-card':'.review-card')].filter(c=>c.textContent.includes('Проверяет учитель')).length,hidden:panels.every(p=>e?p.classList.contains('hidden'):!p.classList.contains('open'))};
   },type);
   assert.equal(report.count,tasks.length);assert.equal(report.all,true);assert.ok(report.tables>=1);assert.ok(report.figures>=1);assert.equal(report.manual,0);assert.equal(report.hidden,true);
   await frame.locator(type==='ege'?'[data-v15-solution="0"]':'[data-sol="1"]').click();
   await frame.locator(type==='ege'?'#reviewSolutionV15-0':'#solution-1').waitFor({state:'visible'});
   await frame.locator(type==='ege'?'[data-v15-solution="0"]':'[data-sol="1"]').click();
   assert.equal(await frame.locator(type==='ege'?'[data-v15-solution="12"]':'[data-sol="20"]').count(),0);
   assert.equal(await frame.locator(type==='ege'?'#reviewSolutionV15-12':'#solution-20').count(),0);
   await frame.locator(type==='ege'?'[data-v15-solution="11"]':'[data-sol="19"]').click();
   await frame.locator(type==='ege'?'#reviewSolutionV15-11':'#solution-19').waitFor({state:'visible'});
   assert.equal(x.reviewRequests.length,1);assert.deepEqual(x.errors,[]);
   console.log(type,JSON.stringify(report),'post count',x.posts.length);
   await x.context.close();
   const off=await launchAttempt(browser,type,active,'offline');assert.equal(off.posts.length,0);assert.deepEqual(off.errors,[]);await off.context.close();
   console.log(type,'offline bundled fallback PASS');
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exit(1)});
