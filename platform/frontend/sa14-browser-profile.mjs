import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import {makeIntegrationFixture,programId} from './react-integration-fixture.mjs';
import {calendarDay,shiftCalendarDay} from '../teacher-calendar.mjs';

// A read-only local canonical browser workload; this does not contact TAS,
// credentials, Timeweb, a database, media provider, or any real student.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),manifestBytes=await readFile(new URL('./react-cabinets-dist/react-cabinets.manifest.json',import.meta.url));
const sha256=createHash('sha256').update(manifestBytes).digest('hex'),today=calendarDay(new Date());
const uid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
const dt=(day,hour=12)=>day+'T'+String(hour).padStart(2,'0')+':00:00+03:00';
const pupils=Array.from({length:80},(_,i)=>({membershipId:uid(1000+i),studentId:uid(2000+i),studentName:'Ученик '+String(i+1).padStart(2,'0'),displayName:'Ученик '+String(i+1).padStart(2,'0'),programId,programName:'Подготовка к экзамену',programCode:'fixture',importExternalId:null,grade:'11',groupId:null,targetScore:'80',targetGrade:null,initialScore:null,initialPrimaryScore:null,initialGrade:null,parentName:null,notes:null,isArchived:false,archivedAt:null}));
const baseClass={description:'',isArchived:false,createdAt:dt(shiftCalendarDay(today,-45)),durationMinutes:60,priceAmount:null,priceCurrency:null,priceBasis:null,allowLessonChat:false,allowPrivateMessages:false,revision:1,coverStyle:'lavender',invitationStatus:null,invitationExpiresAt:null};
const individual=pupils.slice(0,60).map((s,i)=>({...baseClass,id:uid(3000+i),kind:'individual',title:s.studentName,studentMembershipId:s.membershipId,studentName:s.studentName,programId,programName:s.programName,invitationAcceptedAt:null}));
const groups=Array.from({length:5},(_,i)=>({...baseClass,id:uid(4000+i),kind:'group',title:'Группа '+(i+1),capacity:4,autoApproveInvites:false,members:pupils.slice(60+i*4,64+i*4).map(s=>({membershipId:s.membershipId,studentName:s.studentName,programName:s.programName,isApproved:true}))}));
const classOf=i=>i<60?{individualClassId:individual[i].id,groupClassId:null}:{individualClassId:null,groupClassId:groups[Math.floor((i-60)/4)].id};
const participant=(s,completed)=>({membershipId:s.membershipId,studentId:s.studentId,programId,durationMinutes:60,taskNumbers:null,attendanceStatus:completed?'Present':'Unknown',topicComment:'Синтетическое занятие',reaction:null,feedback:null});
const lessons=Array.from({length:90},(_,i)=>{
 const offset=Math.floor(i/10)-4,hour=8+i%10,day=shiftCalendarDay(today,offset),p=i%80,completed=offset<0;
 return {id:uid(5000+i),title:'Занятие '+(i+1),lessonAt:dt(day,hour),revision:'a'.repeat(64),...classOf(p),completedAt:completed?dt(day,hour+1):null,legacyLessonId:null,createdAt:dt(shiftCalendarDay(today,-10)),durationMinutes:60,description:null,participants:(p<60?[pupils[p]]:pupils.slice(60+Math.floor((p-60)/4)*4,64+Math.floor((p-60)/4)*4)).map(s=>participant(s,completed))};
});
const tasks=Array.from({length:30},(_,i)=>({id:uid(7000+i),programId,title:'Тема '+(i+1),prompt:'Решите синтетическое задание и запишите ответ.',createdAt:dt(shiftCalendarDay(today,-30))}));
const homework=Array.from({length:300},(_,i)=>{
 const p=i%80,submitted=i%3!==0,graded=i%3===2,task=tasks[i%tasks.length],assigned=shiftCalendarDay(today,-(2+i%20)),deadline=shiftCalendarDay(assigned,2+i%4);
 return {id:uid(8000+i),taskId:task.id,membershipId:pupils[p].membershipId,programId,title:task.title,prompt:task.prompt,assignedAt:dt(assigned),deadlineAt:dt(deadline),submittedAt:submitted?dt(shiftCalendarDay(assigned,1)):null,answer:submitted?'Синтетический ответ':null,scorePercent:graded?(i%10)*10:null,teacherFeedback:graded?'Проверено':null,gradedAt:graded?dt(shiftCalendarDay(assigned,1),13):null,...classOf(p),lessonId:null,assignmentBatchId:null,revision:'b'.repeat(64),submissionId:submitted?uid(9000+i):null,rubricVersion:null};
});
const studio=Array.from({length:100},(_,i)=>({id:uid(10000+i),title:'Интерактивный урок '+String(i+1).padStart(3,'0'),draftRevision:1,latestVersion:i%2?null:1,updatedAt:dt(shiftCalendarDay(today,-i%20))}));
const reminders=[];
const countByPath=new Map(),servedByPath=new Map(),writes=[],unexpectedOrigins=[],errors=[];
async function dispatch(route){
 const req=route.request(),u=new URL(req.url()),path=u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
 if(u.origin!==fixture.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))unexpectedOrigins.push(u.hostname);return route.abort('blockedbyclient');}
 if(!u.pathname.includes('/api/v1/'))return route.continue();
 if(req.method()!=='GET'){if(!path.includes('sessions'))writes.push(req.method()+' '+path);return route.continue();}
 if(!path.startsWith('teacher/'))return route.continue();
 if(req.headers().authorization!=='Bearer synthetic-qa-north')return route.continue();
 let data;
 switch(path){
  case 'teacher/students':data=u.searchParams.get('summary')==='dashboard'?pupils.map(({membershipId,studentName})=>({membershipId,studentName})):pupils;break;
  case 'teacher/classes':data=individual;break;
  case 'teacher/groups':data=groups;break;
  case 'teacher/lessons':{
   const from=Date.parse(u.searchParams.get('from')||''),to=Date.parse(u.searchParams.get('to')||'');
   data=lessons.filter(lesson=>!Number.isFinite(from)||!Number.isFinite(to)||Date.parse(lesson.lessonAt)>=from&&Date.parse(lesson.lessonAt)<to);break;
  }
  case 'teacher/homework/native/tasks':data=tasks;break;
  case 'teacher/homework/native/assignments':data=homework;break;
  case 'teacher/studio/lessons':data=studio;break;
  case 'teacher/reminders':data={items:reminders,nextOffset:null,lessonReminders:true,overdueInvoiceReminders:true,financeAvailable:true};break;
  case 'teacher/tuition-invoices':if(u.searchParams.get('summary')==='dashboard')data={day:u.searchParams.get('day'),total:5,items:pupils.slice(0,5).map((s,i)=>({membershipId:s.membershipId,name:s.studentName,amount:(i+1)*1000}))};break;
 }
 if(data===undefined)return route.continue();
 const key=path+(u.searchParams.get('summary')==='dashboard'?'?summary=dashboard':'');
 countByPath.set(key,(countByPath.get(key)||0)+1);servedByPath.set(key,(servedByPath.get(key)||0)+Buffer.byteLength(JSON.stringify(data)));
 return route.fulfill({json:data,headers:{'cache-control':'no-store'}});
}
const selectors={home:'[data-tas-react-teacher-home] [data-home-select]',students:'[data-tas-react-students] .tas-stu-person',overview:'.tas-class-card',lessons:'[data-tas-react-calendar-day] [data-calendar-occurrence]',homework:'[data-tas-homework-card]',studio:'[data-tas-studio] [aria-label="Ваши уроки"] li'};
const routes=['students','overview','lessons','homework','studio','home'],widths=[320,390,1280],rounds=8;
const measures=[],cold=[],witnesses=[],overflow=[];
const button=(page,name)=>page.getByRole('button',{name,exact:true});
async function install(page){
 await page.addInitScript(()=>{
  const profile={start:null,route:null,long:[],frames:[],supported:PerformanceObserver.supportedEntryTypes.includes('longtask')};
  if(profile.supported){const observer=new PerformanceObserver(list=>{for(const entry of list.getEntries()){profile.long.push({at:entry.startTime,ms:entry.duration});if(profile.long.length>2000)profile.long.shift();}});observer.observe({type:'longtask',buffered:true});}
  let previous=performance.now();
  function frame(at){profile.frames.push({at,gap:at-previous});previous=at;if(profile.frames.length>2000)profile.frames.shift();requestAnimationFrame(frame);}requestAnimationFrame(frame);
  document.addEventListener('click',event=>{const target=event.target instanceof Element?event.target.closest('[data-cabinet-nav]'):null;if(target){profile.start=performance.now();profile.route=target.getAttribute('data-cabinet-nav');}},true);
  Object.assign(window,{__tasBrowserProfile:profile});
 });
}
async function ready(page,name){
 await page.locator('[data-tas-react-shell][data-cabinet-route="'+name+'"]').waitFor();
 await page.locator(selectors[name]).first().waitFor({state:'attached'});
}
async function measure(page,route,width,round){
 const nav=page.locator('[data-cabinet-nav="'+route+'"]');
 if(width<=900){await page.locator('[data-tas-react-shell][data-menu-open=false]').waitFor();await button(page,'Открыть меню').click();await page.locator('[data-tas-react-shell][data-menu-open=true]').waitFor();}
 await nav.click();await ready(page,route);
 const result=await page.evaluate(async route=>{
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));const profile=window.__tasBrowserProfile,end=performance.now(),start=profile.start;
  if(profile.route!==route||start===null)throw Error('Missing matching navigation event');
  const long=profile.long.filter(x=>x.at>=start&&x.at<end),frames=profile.frames.filter(x=>x.at>=start&&x.at<=end).map(x=>x.gap);
  return {durationMs:end-start,longTaskCount:long.length,maxLongTaskMs:Math.max(0,...long.map(x=>x.ms)),maxFrameGapMs:Math.max(0,...frames),framesAbove50ms:frames.filter(x=>x>50).length,domNodes:document.querySelectorAll('*').length,scrollWidth:document.documentElement.scrollWidth,innerWidth:innerWidth,readyCount:document.querySelectorAll(route==='studio'?'[data-tas-studio] [aria-label="Ваши уроки"] li':route==='home'?'[data-home-select]':route==='students'?'.tas-stu-person':route==='overview'?'.tas-class-card':route==='lessons'?'[data-calendar-occurrence]':'[data-tas-homework-card]').length};
 },route);
 measures.push({width,round,route,...result});
 if(result.scrollWidth>result.innerWidth+1)overflow.push({width,round,route,scrollWidth:result.scrollWidth});
 if(round===0)witnesses.push({width,route,readyCount:result.readyCount,domNodes:result.domNodes});
}
const percentile=(rows,field,p)=>{const a=rows.map(row=>row[field]).sort((a,b)=>a-b);return Math.round(a[Math.min(a.length-1,Math.ceil(a.length*p)-1)]*10)/10;};
function summary(rows){return {n:rows.length,p50Ms:percentile(rows,'durationMs',.5),p95Ms:percentile(rows,'durationMs',.95),p99Ms:percentile(rows,'durationMs',.99),maxMs:percentile(rows,'durationMs',1),longTasks:rows.reduce((n,x)=>n+x.longTaskCount,0),maxLongTaskMs:Math.max(...rows.map(x=>x.maxLongTaskMs)),framesAbove50ms:rows.reduce((n,x)=>n+x.framesAbove50ms,0),maxFrameGapMs:Math.round(Math.max(...rows.map(x=>x.maxFrameGapMs))*10)/10,maxDomNodes:Math.max(...rows.map(x=>x.domNodes))};}
let browser;
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 // Existing fixture intentionally rejects one initial restore. Warm it once,
 // excluded from timing, so the profile measures normal authorized navigation.
 const warm=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1280,height:900},serviceWorkers:'block'});await warm.route('**/*',dispatch);await warm.addCookies([{name:'qa_teacher',value:'north',url:fixture.origin,httpOnly:true}]);
 const warmPage=await warm.newPage();await warmPage.goto(fixture.url+'teacher.html');const shell=warmPage.locator('[data-tas-react-shell][data-cabinet-role=teacher]');await shell.or(button(warmPage,'Повторить')).first().waitFor();if(await button(warmPage,'Повторить').isVisible())await button(warmPage,'Повторить').click();await shell.waitFor();await warm.close();
 for(const width of widths){
  const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width,height:900},reducedMotion:'no-preference',serviceWorkers:'block'});
  await ctx.route('**/*',dispatch);await ctx.addCookies([{name:'qa_teacher',value:'north',url:fixture.origin,httpOnly:true}]);
  const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on('pageerror',error=>errors.push(String(error)));await install(page);
  await page.goto(fixture.url+'teacher.html');await ready(page,'home');
  cold.push({width,homeReadyMs:await page.evaluate(async()=>{await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));return Math.round(performance.now());})});
  for(let round=0;round<rounds;round++)for(const route of routes)await measure(page,route,width,round);
  console.error('Completed viewport',width,measures.length);
  await ctx.close();
 }
 const perRoute=Object.fromEntries(routes.map(route=>[route,summary(measures.filter(x=>x.route===route))]));
 const perViewport=Object.fromEntries(widths.map(width=>[width,summary(measures.filter(x=>x.width===width))]));
 const byViewportRoute=Object.fromEntries(widths.map(width=>[width,Object.fromEntries(routes.map(route=>[route,summary(measures.filter(x=>x.width===width&&x.route===route))]))]));
 const results={manifestSha256:sha256,chromium:browser.version(),machine:{platform:os.platform(),arch:os.arch(),cpuModel:os.cpus()[0]?.model,visibleCpuCount:os.availableParallelism(),memoryBytes:os.totalmem(),loadAverage:os.loadavg(),gpu:'headless Chromium SwiftShader (software GPU), shared runner'},workload:{pupils:pupils.length,individualClasses:individual.length,groupClasses:groups.length,lessons:lessons.length,lessonsPerDay:10,nativeAssignments:homework.length,templates:tasks.length,studioLessons:studio.length,widths,rounds,concurrentBrowsers:1,openPageAtATime:1},cold,perRoute,perViewport,byViewportRoute,witnesses,overflow,network:{overriddenRequests:Object.fromEntries(countByPath),overriddenBytes:Object.fromEntries(servedByPath),fixtureRequests:fixture.requests.length,fixtureFailures:fixture.failures,unexpectedOrigins,writes},errors,measures};
 const target=process.env.SA14_BROWSER_PROFILE_OUT||'/tmp/sa14-browser-profile/results.json';await mkdir(dirname(target),{recursive:true});await writeFile(target,JSON.stringify(results,null,2)+'\n');
 console.log(JSON.stringify({manifestSha256:sha256,machine:results.machine,workload:results.workload,cold,perRoute,perViewport,overflow,errors,fixtureFailures:fixture.failures,writes,unexpectedOrigins},null,2));
 assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);assert.deepEqual(writes,[]);assert.deepEqual(unexpectedOrigins,[]);
 // Report overflow separately: never mask a real layout regression to preserve timing.
 assert.deepEqual(overflow,[]);
}finally{await browser?.close();await fixture.close();}
