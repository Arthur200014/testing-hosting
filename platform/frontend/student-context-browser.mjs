// Real browser against the disposable cabinet fixture, never a production workspace.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdir,mkdtemp} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {makeIntegrationFixture} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),screens=process.env.TAS_SCREENSHOT_DIR||await mkdtemp(join(tmpdir(),'tas-student-context-'));
await mkdir(screens,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const id=n=>`10000000-0000-4000-8000-${String(n).padStart(12,'0')}`;
const tomorrow=new Date(Date.now()+86400000).toISOString(),yesterday=new Date(Date.now()-86400000).toISOString();
const base='homework/native/assignments';
for(const width of [1440,390]){
 const ctx=await browser.newContext({locale:'ru-RU',viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 const errors=[];const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(7500);
 const assignment=id(1),checked=id(2);let starts=0,draftSaves=0,version=0,startedAt=null;const drafts={};
 const items=Array.from({length:3},(_,i)=>({itemId:id(100+i),taskId:id(200+i),revision:1,number:6+i,topic:'Тестовая математика',statement:[{type:'text',text:`Вычислите ${i+1}+${i+1}`}],answerKind:'exact',maxPoints:1}));
 const work=(aid)=>({id:aid,title:aid===assignment?'Контекстная работа':'Проверенная работа',deadlineAt:tomorrow,scorePercent:aid===checked?0:null,policy:{timerMinutes:15,allowLate:false,allowResubmission:false,reveal:'afterSubmission'},attempt:{id:id(aid===assignment?3:4),version,startedAt:aid===checked?yesterday:startedAt,submittedAt:aid===checked?yesterday:null,expiresAt:aid===checked?yesterday:startedAt?new Date(Date.parse(startedAt)+15*60000).toISOString():null},items:items.map(x=>({...x,draft:drafts[x.itemId]??null,...(aid===checked?{result:{correct:false,points:0,maxPoints:1}}:{})})),completedCount:Object.values(drafts).filter(x=>x.answer).length,totalCount:3});
 const json=(r,body,status=200)=>r.fulfill({status,contentType:'application/json',body:JSON.stringify(body)});
 await ctx.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==fixture.origin)return r.abort();
  const path=u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
  if(path===base)return json(r,[{id:assignment,title:'Контекстная работа',structured:true,assignedAt:yesterday,deadlineAt:tomorrow},{id:checked,title:'Проверенная работа',structured:true,assignedAt:yesterday,deadlineAt:tomorrow,submittedAt:yesterday,gradedAt:yesterday,scorePercent:0}]);
  if(path===`${base}/${assignment}/work`||path===`${base}/${checked}/work`)return json(r,work(path.split('/')[3]));
  if(path.endsWith('/attachments')&&path.startsWith(base+'/'))return json(r,{assignmentId:path.split('/')[3],submissionId:null,available:false,maxBytes:5242880,attachment:null});
  if(path===`${base}/${assignment}/start`){assert.equal(r.request().method(),'POST');starts++;startedAt=new Date().toISOString();version++;return json(r,{},201);}
  if(path===`${base}/${assignment}/draft`){assert.equal(r.request().method(),'PUT');const b=r.request().postDataJSON();assert.equal(b.version,version);drafts[b.itemId]={answer:b.answer};draftSaves++;return json(r,{version:++version});}
  return r.continue();
 });
 await ctx.addCookies([{name:'qa_student',value:'1',url:fixture.origin,httpOnly:true}]);
 const ensureFits=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
 try{
  await page.goto(fixture.url+'student.html');await page.locator('[data-cabinet-role="student"]').waitFor();
  const priority=page.locator('.tas-student-priority');await priority.getByText('Контекстная работа').waitFor();await ensureFits();await page.screenshot({path:join(screens,`student-today-${width}.png`)});
  await priority.click();const player=page.getByTestId('native-homework-workspace');await player.getByRole('heading',{name:'Контекстная работа'}).waitFor();
  await player.getByRole('button',{name:'Начать работу',exact:true}).waitFor();assert.equal(starts,0,'priority shortcut must not start a timed attempt');assert.equal(await player.getByTestId('native-homework-answer').count(),0);
  await page.screenshot({path:join(screens,`student-timed-confirm-${width}.png`)});await player.getByRole('button',{name:'Начать работу',exact:true}).click();
  const answer=player.getByTestId('native-homework-answer');await answer.waitFor();assert.equal(starts,1);await answer.fill('2');
  await player.getByTestId('native-homework-next').click();await player.getByRole('heading',{name:/Задание 2 из 3/}).waitFor();assert.equal(draftSaves,1);
  await player.getByTestId('native-homework-next').click();await player.getByRole('heading',{name:/Задание 3 из 3/}).waitFor();await page.getByRole('button',{name:'‹ К заданиям',exact:true}).click();
  await priority.click();await player.getByRole('heading',{name:/Задание 3 из 3/}).waitFor();assert.equal(starts,1,'return retains exact item without starting timer again');
  await page.screenshot({path:join(screens,`student-resume-${width}.png`)});await page.reload();await priority.waitFor();await priority.click();
  await player.getByRole('heading',{name:/Задание 2 из 3/}).waitFor();assert.equal(starts,1,'refresh resumes first unanswered, not fresh attempt');
  await player.getByRole('navigation',{name:'Задания'}).locator('[data-item-id="'+items[0].itemId+'"]').click();assert.equal(await answer.inputValue(),'2');
  await page.getByRole('button',{name:'‹ К заданиям',exact:true}).click();await page.getByRole('button',{name:'Открыть проверенную работу',exact:true}).click();
  await player.getByTestId('native-homework-result').getByText(/0%/).waitFor();assert.equal(starts,1);await ensureFits();assert.deepEqual(errors,[]);
  console.log('PASS student context',width,{starts,draftSaves,zeroResult:true,resume:true});
 }finally{await ctx.close();}
}
await browser.close();await fixture.close();console.log('Screenshots',screens);
