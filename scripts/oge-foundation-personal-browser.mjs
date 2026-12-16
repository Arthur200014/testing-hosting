import {strict as assert} from 'node:assert';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createRequire} from 'node:module';
const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const engine=process.env.ENGINE==='webkit'?webkit:chromium;
const dir=resolve(process.env.OGE_FOUNDATION_DIR||'OGA');
const exams=(process.argv.length>2?process.argv.slice(2).map(Number):[1,10,14]);
const browser=await engine.launch();
try{
 for(const n of exams){
  const context=await browser.newContext({viewport:{width:320,height:568}});
  const requests=[],posts=[],unexpected=[],pageErrors=[];
  let response='reject';
  const studentCodes=new Map([['SYN-OGE-ONE','synthetic-1'],['SYN-OGE-TWO','synthetic-2']]);
  await context.route(/^https?:\/\//,async r=>{
   const request=r.request(),url=new URL(request.url());
   // All requests are intercepted. No actual provider can receive either the
   // fabricated learner codes or the result packets from this browser test.
   if(url.hostname!=='script.google.com'){
    unexpected.push(url.hostname);return r.abort();
   }
   if(request.method()==='GET'&&url.searchParams.get('action')==='validateStudent'){
    const cb=url.searchParams.get('callback'),code=url.searchParams.get('code');
    assert.match(cb,/^[A-Za-z0-9_]+$/);
    requests.push(code);
    const id=studentCodes.get(code);
    const result=id?{ok:true,student:{studentId:id,name:'Тестовый профиль'}}:{ok:false,error:'Synthetic code rejected'};
    return r.fulfill({contentType:'text/javascript',body:cb+'('+JSON.stringify(result)+');'});
   }
   if(request.method()!=='POST'){unexpected.push(request.method());return r.abort();}
   const payload=request.postDataJSON();
   posts.push(payload);
   const answer=response==='reject'?{ok:false,error:'Synthetic refusal'}:
     response==='bad-duplicate'?{ok:true,duplicate:true,eventId:'not-the-request'}:
     {ok:true,saved:true,eventId:payload.eventId};
   return r.fulfill({contentType:'application/json',headers:{'Access-Control-Allow-Origin':'*'},body:JSON.stringify(answer)});
  });
  const page=await context.newPage();
  page.setDefaultTimeout(12500);
  page.on('pageerror',error=>pageErrors.push(String(error)));
  const dialog=page.locator('dialog[data-kind="personal-test"]');
  const field=key=>dialog.locator('[data-personal="'+key+'"]');
  const launcher=page.locator('#ogePersonalTest');
  const state=s=>page.locator('dialog[data-kind="personal-test"][open][data-personal-state="'+s+'"]').waitFor();
  const validViewport=el=>{
   const r=el.getBoundingClientRect();
   return r.x>=0&&r.right<=innerWidth+.01&&r.y>=0&&r.bottom<=innerHeight+.01&&r.width>=44&&r.height>=44;
  };
  async function send(code){
   await field('send').click();
   await field('code').fill(code);
   await field('submit').click();
  }
  try{
   await page.goto(pathToFileURL(resolve(dir,String(n),'gaid.html')).href);
   await page.locator('dialog[data-kind=theory][open] [data-theory=skip]').click();
   await launcher.waitFor();
   const bank=await page.locator('#ogeData').evaluate(el=>JSON.parse(el.textContent).tasks);
   assert.ok(await launcher.evaluate(validViewport),'narrow launch out of bounds');
   await page.setViewportSize({width:526,height:320});
   assert.ok(await launcher.evaluate(validViewport),'short landscape launch out of bounds');
   await page.setViewportSize({width:320,height:568});
   await launcher.click();
   await field('start').click();
   const ids=[];
   for(let i=0;i<3;i++){
    await state('question');
    const card=dialog.locator('[data-personal-task-id]');
    const id=await card.getAttribute('data-personal-task-id');
    const task=bank.find(t=>t.id===id);
    assert.ok(task&&!task.ungraded&&!ids.includes(id));
    ids.push(id);
    assert.ok(await field('check').evaluate(validViewport),'check not visible on phone');
    if(n===1){
     assert.ok(task.contextId);
     // Prefer real shared text, vector plans and tables; a source illustration
     // may accompany them. Empty stubs and broken images are not material.
     await page.waitForFunction(()=>{
      const body=document.querySelector('dialog[data-kind="personal-test"][open] [data-personal-task-id] .of-materials');
      if(!body)return false;
      const shown=node=>node.getBoundingClientRect().width>0&&node.getBoundingClientRect().height>0;
      return [...body.querySelectorAll('svg,table,.of-text,p,img')].some(node=>{
       if(!shown(node))return false;
       if(node.tagName==='IMG')return node.complete&&node.naturalWidth>0;
       if(node.localName==='svg')return !!node.querySelector('path,line,rect,polygon,circle,text');
       if(node.localName==='table')return !!node.querySelector('td,th');
       return node.textContent.trim().length>12;
      });
     });
    }
    await field('answer').fill('не число');
    await field('check').click();
    assert.equal(await card.getAttribute('data-personal-task-id'),id);
    assert.match(await field('status').textContent(),/число или дробь/);
    const value=i===1?'9999999':task.answers[0];
    assert.notEqual(i===1&&task.answers.includes(value),true);
    await field('answer').fill(value);
    await field('check').click();
    assert.equal(await field('score').count(),i===2?1:0,'result shown before final step');
    assert.equal(requests.length,0);
    assert.equal(posts.length,0);
   }
   assert.deepEqual(ids.length,3);
   await state('done');
   assert.match(await field('score').textContent(),/2 из 3 \(67%\)/);
   await send('SYN-NOT-A-STUDENT');
   await state('failed');
   assert.equal(posts.length,0);
   await send('SYN-OGE-ONE');
   await state('failed');
   assert.equal(posts.length,1);
   const packet=posts[0],NN=String(n).padStart(2,'0');
   assert.deepEqual(Object.fromEntries(['action','studentId','studentCode','programId','testId','topicId','taskNumber','correctCount','totalCount','scorePercent',
    'correct','total','score','maxScore','percent'].map(key=>[key,packet[key]])),{
     action:'submitTest',studentId:'synthetic-1',studentCode:'SYN-OGE-ONE',programId:'OGE_MATH',
     testId:'OGE-'+NN+'-GUIDE-PRACTICE-01',topicId:'oge-task-'+NN,taskNumber:n,correctCount:2,totalCount:3,scorePercent:67,
     correct:2,total:3,score:2,maxScore:3,percent:67
   });
   assert.match(packet.eventId,/^[0-9a-f-]{36}$/i);
   assert.match(packet.testDate,/^\d{4}-\d{2}-\d{2}$/);
   assert.ok(packet.finishedAt>=packet.startedAt&&packet.durationSeconds>=1);
   assert.equal(await page.evaluate(()=>/SYN-OGE-|synthetic-1/.test(JSON.stringify(localStorage)+JSON.stringify(sessionStorage))),false);
   await page.reload();
   await launcher.click();
   await state('done');
   assert.equal(posts.length,1,'automatic send on page load');
   await send('SYN-OGE-TWO');
   await state('failed');
   assert.match(await field('status').textContent(),/другому ученику/);
   assert.equal(posts.length,1);
   response='bad-duplicate';
   await send('SYN-OGE-ONE');
   await state('failed');
   response='accept';
   await send('SYN-OGE-ONE');
   await state('saved');
   assert.deepEqual(requests,['SYN-NOT-A-STUDENT','SYN-OGE-ONE','SYN-OGE-TWO','SYN-OGE-ONE','SYN-OGE-ONE']);
   assert.deepEqual(posts,[packet,packet,packet]);
   assert.equal(await field('send').count(),0);
   await field('close').click();
   await launcher.click();
   await state('saved');
   assert.equal(posts.length,3);
   assert.deepEqual(unexpected,[]);
   assert.deepEqual(pageErrors,[]);
   console.log(engine.name(),'ОГЭ',n,'3-task result, permission, retry, receipt, no live requests PASS');
  }finally{await context.close();}
 }
}finally{await browser.close();}
