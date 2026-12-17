'use strict';
const fs=require('node:fs/promises'), p=require('node:path'), assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process'), {createServer}=require('node:http');
const {chromium}=require('playwright');
const root=p.resolve(process.argv[2]||'.');
const filter=process.argv[3]?'OGA/'+process.argv[3]+'/':'';
const all=execFileSync('git',['-C',root,'ls-files','OGA'],{encoding:'utf8'}).split('\n').filter(x=>/^OGA\/\d+\/[^/]*dz[^/]*\.html$/.test(x)).filter(x=>x.startsWith(filter));
const server=createServer(async(req,res)=>{
 try {
  const relative=decodeURIComponent(new URL(req.url,'http://127.0.0.1').pathname).slice(1);
  if(!['GET','HEAD'].includes(req.method)||!/^(OGA|shared|EGA)\//.test(relative)||relative.split('/').some(v=>v===''||v==='..'||v[0]==='.'))throw Error('refused');
  const ext=p.extname(relative);
  const c={'.html':'text/html;charset=utf-8','.js':'text/javascript;charset=utf-8','.mjs':'text/javascript;charset=utf-8','.css':'text/css;charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg'}[ext];
  if(!c)throw Error('format');
  const data=await fs.readFile(p.join(root,relative));
  res.writeHead(200,{'content-type':c,'cache-control':'no-store'});res.end(req.method==='HEAD'?undefined:data);
 } catch {res.writeHead(404).end();}
});
const answers='.answer-input:visible,.answer:visible';
const start='#startBtn:visible,#startButton:visible';
const submit='#submitBtn:visible,#submitButton:visible';
const login='#loginBtn:visible,#loginButton:visible';
const code='#studentCode:visible';
const score='#resultPercent:visible,#scoreValue:visible';
const syntheticId='SYNTH-LEGACY-OGE-VERIFIED';
const syntheticCode='SYNTH-OGE-73';
const invalidCode='SYNTH-OGE-WRONG';
const student={studentId:syntheticId,id:syntheticId,studentName:'Тестовый профиль',name:'Тестовый профиль',programId:'OGE_MATH'};
function safeName(entry){
 return entry?.code===syntheticCode?'accepted':entry?.code===invalidCode?'rejected':'unexpected';
}
function deadline(ms){return new Promise(r=>setTimeout(r,ms));}
async function run(browser,origin,file,mode){
 const report={file,mode,auth:[],checks:[],posts:[],blocked:[],errors:[]};
 const context=await browser.newContext({viewport:{width:1366,height:900},serviceWorkers:'block'});
 let saved=null;const seenEvents=new Set();
 const wanted=await fs.readFile(p.join(root,file),'utf8').then(s=>s.match(/['"]?assignmentId['"]?\s*:\s*['"](HW-[^'"]+)['"]/)?.[1]);
 await context.route('**/*',async r=>{
  const q=r.request(),url=new URL(q.url()),meth=q.method();
  if(url.origin===origin)return r.continue();
  if((url.hostname==='cdn.jsdelivr.net'||url.hostname==='cdnjs.cloudflare.com')&&/mathjax/i.test(url.pathname)){
   return r.fulfill({status:200,contentType:'text/javascript',body:'window.MathJax=Object.assign(window.MathJax||{}, {typesetPromise:()=>Promise.resolve(),startup:{promise:Promise.resolve()}});'});
  }
  if(url.hostname!=='script.google.com'||!/^\/macros\/s\/[^/]+\/exec\/?$/.test(url.pathname)){report.blocked.push(url.hostname);return r.abort('blockedbyclient');}
  const cors={'access-control-allow-origin':'*'};
  if(meth==='OPTIONS')return r.fulfill({status:204,headers:{...cors,'access-control-allow-headers':'content-type','access-control-allow-methods':'GET,POST,OPTIONS'}});
  let packet;
  try{packet=meth==='POST'?q.postDataJSON():Object.fromEntries(url.searchParams);}catch{report.errors.push('Invalid POST body: '+meth);return r.abort();}
  const action=packet.action;
  let response;
  if(action==='validateStudent'&&meth==='GET'){
   report.auth.push(safeName(packet));
   response=packet.code===syntheticCode?{ok:true,success:true,valid:true,student,studentId:syntheticId,studentName:student.studentName,data:{...student,student},result:{...student,student}}:
    {ok:false,success:false,valid:false,error:'Тестовый код отклонён'};
  } else if(action==='checkHomeworkSubmission'&&(meth==='GET'||meth==='POST')){
   report.checks.push({method:meth,program:packet.programId??null,student:packet.studentId===syntheticId,homework:packet.assignmentId===wanted});
   response={ok:true,success:true,submitted:!!saved,hasSubmitted:!!saved,canSubmit:!saved,exists:!!saved,status:saved?'submitted':'pending',...saved};
  } else if(action==='submitHomework'&&meth==='POST'){
   const seen=seenEvents.has(packet.eventId);seenEvents.add(packet.eventId);
   report.posts.push({program:packet.programId??null,verified:packet.studentId===syntheticId,assignment:packet.assignmentId===wanted,event:typeof packet.eventId==='string'&&packet.eventId.length>0,repeat:seen,score:packet.scorePercent,duration:Number(packet.durationSeconds),number:packet.taskNumber});
   const valid=packet.studentId===syntheticId&&packet.assignmentId===wanted&&packet.programId==='OGE_MATH'&&typeof packet.eventId==='string';
   if(mode==='reject-save'||!valid){response={ok:false,success:false,error:'Синтетический сервер отклонил запись'};}
   else if(mode==='ambiguous-save'){response={ok:true,success:true};}
   else if(mode==='html-save'){return r.fulfill({status:200,contentType:'text/html',headers:cors,body:'<html>Войдите</html>'});}
   else if(mode==='misbound-save'){response={ok:true,saved:true,assignmentId:'SYNTH-OTHER',eventId:'SYNTH-OTHER'};}
   else {
    saved={studentId:syntheticId,assignmentId:wanted,eventId:packet.eventId,scorePercent:packet.scorePercent,durationSeconds:packet.durationSeconds,
     submittedAt:new Date().toISOString()};
    response={ok:true,success:true,saved:true,alreadySubmitted:false,...saved};
   }
  } else {
   report.errors.push('Unexpected GAS action: '+meth+' '+String(action));
   response={ok:false,success:false,error:'Неизвестный метод'};
  }
  const callback=url.searchParams.get('callback');
  if(callback){
   assert.match(callback,/^[\w$]+$/);
   await r.fulfill({status:200,contentType:'text/javascript;charset=utf-8',headers:cors,body:callback+'('+JSON.stringify(response)+');'});
  }else await r.fulfill({status:200,contentType:'application/json;charset=utf-8',headers:cors,body:JSON.stringify(response)});
 });
 const page=await context.newPage();page.setDefaultTimeout(4000);
 page.on('pageerror',e=>report.errors.push(e.stack?.split('\n').slice(0,3).join(' | ')||e.message));
 page.on('dialog',d=>d.accept());
 try{
  const http=await page.goto(origin+'/'+file,{waitUntil:'domcontentloaded'});
  assert.equal(http.status(),200);
  assert.ok(wanted,'source assignment ID');
  await page.locator(code).fill(mode==='reject-auth'?invalidCode:syntheticCode);
  await page.locator(login).click();
  await page.waitForFunction(()=>typeof state==='object');
  if(mode==='reject-auth'){
   for(let i=0;i<20&&report.auth.length===0;i++)await deadline(25);
   await deadline(200);
   report.invalidOpened=(await page.locator(start).count())>0&&await page.locator(start).isEnabled();
   if(!report.invalidOpened)assert.equal(report.posts.length,0);
   else{
    await page.locator(start).click();await page.locator(answers).first().waitFor();
    await page.locator(answers).first().fill('1');await page.locator(submit).click();
    await deadline(350);
    assert.ok(report.posts.every(r=>!r.verified),'invalid code used verified student id');
   }
   report.validatedRequests=report.auth.includes('rejected');
  }else{
   await page.waitForFunction(id=>typeof state==='object'&&(state.student?.id===id||state.verifiedStudentId===id),syntheticId,{timeout:3500});
   await page.locator(start).click();
   await page.locator(answers).first().waitFor();
   const values=await page.evaluate(()=>[...(state.tasks||state.questions||[])].map(x=>String(x.answer)));
   const widgets=page.locator(answers);
   assert.equal(await widgets.count(),values.length,'mismatch of answers and visible fields');
   for(let i=0;i<values.length;i++)await widgets.nth(i).fill(values[i]);
   await page.locator(submit).click();
   for(let i=0;i<55&&report.posts.length===0;i++)await deadline(50);
   assert.ok(report.posts.length,'no POST to synthetic GAS');
   if(mode==='ok'){
    await page.waitForFunction(()=>['resultPercent','scoreValue'].some(id=>{const el=document.getElementById(id);return el?.getClientRects().length&&/100/.test(el.textContent);}),null,{timeout:4500});
    assert.ok(saved,'synthetic journal contains the POST record');
    assert.equal(report.posts[0].score,100);
    assert.equal(report.posts[0].number,Number(file.split('/')[1]));
    assert.ok(report.posts[0].duration>=0);
   }else await deadline(mode==='ambiguous-save'||mode==='misbound-save'||mode==='html-save'?7200:4000);
   report.taskCount=values.length;
  }
 }catch(e){report.failure=e.message.split('\n')[0];}
 report.confirmed=Boolean(saved);
 report.visibleStatus=await page.evaluate(()=>{
  return [...document.querySelectorAll('#loginStatus,#loginError,#submitStatus,#submissionStatus,#checkNote,#serverMessage,#resultNote,#repeatWarning,#homework-gas-save-status,#resultTitle, #resultScreen h2')].filter(el=>el.getClientRects().length)
  .map(el=>[el.id||el.tagName,el.textContent.replace(/\s+/g,' ').slice(0,320)]).filter(x=>x[1]);
 }).catch(()=>[]);
 report.visibleResult=await page.locator(score).allTextContents().catch(()=>[]);
 report.browserStorage=await page.evaluate(()=>{
  let pending=0;let marker=false;
  for(let i=0;i<localStorage.length;i++){
   const k=localStorage.key(i);
   if(/^homeworkSubmitted(?:Marker)?:/i.test(k)&&localStorage.getItem(k))marker=true;
   if(/pending.*homework|homework.*pending/i.test(k)){try{pending+=Object.keys(JSON.parse(localStorage.getItem(k))||{}).length;}catch{}}
  }
  return {pending,marker};
 }).catch(()=>null);
 await context.close();
 return report;
}
(async()=>{
 await new Promise((ok,fail)=>{server.once('error',fail);server.listen(0,'127.0.0.1',ok)});
 const origin='http://127.0.0.1:'+server.address().port;
 const br=await chromium.launch();
 const requested=process.env.MODES?.split(',')||['ok','reject-auth','ambiguous-save','reject-save'];
 const concurrency=Math.min(4,Number(process.env.JOBS)||2);
 let errs=0;
 try{
  for(const mode of requested){
   const files=process.env.ALL_MODES==='1'||mode==='ok'||mode==='reject-auth'?all:all.filter((x,i,a)=>a.findIndex(y=>y.split('/')[1]===x.split('/')[1])===i);
   for(let i=0;i<files.length;i+=concurrency){
    const rows=await Promise.all(files.slice(i,i+concurrency).map(x=>run(br,origin,x,mode)));
    for(const row of rows){
 if(process.env.ASSERT_STRICT==='1'&&!row.failure){
  if(row.errors.length)row.failure='Browser exception';
  if(mode==='ok'&&(!row.confirmed||row.posts.length!==1||!row.checks.length||row.checks.some(c=>c.program!=='OGE_MATH'||!c.homework||!c.student)))row.failure='Expected one confirmed verified submission and correct status check';
  if(mode==='reject-auth'&&(row.invalidOpened!==false||row.posts.length||row.confirmed||!row.validatedRequests))row.failure='Invalid code opened homework, attempted a save or was never validated';
  if(mode!=='ok'&&mode!=='reject-auth'&&(row.confirmed||row.browserStorage?.marker||row.visibleStatus.some(([,v])=>/результат (сохран[её]н|записан|отправлен и подтверждён)|работа уже .*отправлена|успешно отправлен/i.test(v))))row.failure='No stored row, but UI or marker says it exists';
 }
 console.log(JSON.stringify(row));if(row.failure)errs++;
}
   }
  }
 }finally{await br.close();server.close();}
 if(errs)process.exitCode=1;
})().catch(err=>{console.error(err);server.close();process.exitCode=1;});
