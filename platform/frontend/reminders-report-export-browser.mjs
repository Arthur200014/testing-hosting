import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {makeIntegrationFixture,teacherRows,dimensions,teacherPassword} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
import {buildTeacherReport} from '../teacher-report.mjs';

// Real manifest-pinned canonical teacher cabinet. Synthetic local HTTP
// journal proves navigation, persisted visible acknowledgements and exports;
// .NET separately covers actual source/clock/tenant/finance authorization.
// No email, pupil contact, actual tuition or production grades/files.
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(), date='2026-12-24T00:00:00Z', lessonAt='2026-12-23T09:00:00Z',assigned='2026-12-23T10:00:00Z',due='2026-12-24T10:00:00Z';
const uid=n=>String(n).padStart(8,'0')+'-0000-4000-8000-'+String(n).padStart(12,'0');
const hash=x=>createHash('sha256').update(x).digest('hex');
const clone=x=>structuredClone(x);
const northToken='Bearer synthetic-qa-north',southToken='Bearer synthetic-qa-south',pupilToken='Bearer synthetic-qa-pupil';
const member=dimensions.memberId,otherMember=uid(23),reminders='teacher/reminders',profile='teacher/profile/settings',exportPath=id=>'teacher/students/'+id+'/report-export';
const pathOf=url=>url.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
const dueTime=(minutes)=>new Date(Date.now()+minutes*60000).toISOString();
const name='QA Первое занятие',staleTitle='QA Устаревшее занятие',invoiceTitle='QA Просроченный счёт';
const lesson=(i,title,source=uid(13100+i),scheduledAt=dueTime(i+2))=>({id:hash('north:lesson:'+source+':'+scheduledAt),kind:'lesson',sourceId:source,title,scheduledAt,dueOn:null,readAt:null,classKind:'individual',classId:dimensions.classId});
let rows=Array.from({length:21},(_,i)=>lesson(i,i===0?name:i===1?staleTitle:'QA Занятие '+(i+1),i===0?teacherRows.north.lessonId:uid(13100+i)));
rows.push({id:hash('north:invoice'),kind:'overdue_invoice',sourceId:uid(13200),title:invoiceTitle,scheduledAt:null,dueOn:'2026-12-22',readAt:null,classKind:null,classId:null});
const flags={north:{lessonReminders:false,overdueInvoiceReminders:false},south:{lessonReminders:false,overdueInvoiceReminders:true}};
const receipts=new Map(),reads=[],writes=[],bad=[],errors=[];let browser,staleId,failReminders=false,holdReminder=false,enteredReminder=false,releaseReminder,exportMode='valid',holdExport=false,enteredExport=false,releaseExport;
function pageOf(side,offset){
 const active=side==='north'?rows.filter(r=>r.kind==='lesson'?flags.north.lessonReminders:flags.north.overdueInvoiceReminders):[];
 return {items:active.slice(offset,offset+20).map(r=>({...r,readAt:receipts.get(r.id)??null})),nextOffset:active.length>offset+20?offset+20:null,...flags[side],financeAvailable:side==='north'};
}
const workbook={asOf:date,restricted:false,students:[{membershipId:member,studentName:'=HYPERLINK("https://example.invalid";"QA")',programName:'QA программа'}],
 lessons:[{id:uid(13300),lessonAt,participants:[{membershipId:member,durationMinutes:60,taskNumbers:null,topicComment:'Синтетическая тема',attendanceStatus:'Present'}]}],
 assignments:[],nativeAssignments:[
 {id:uid(13301),membershipId:member,title:'  +2+3',assignedAt:assigned,deadlineAt:due,submittedAt:date,scorePercent:0,teacherFeedback:'Содержит "кавычки"; строку\nи перенос',gradedAt:date},
 {id:uid(13302),membershipId:member,title:'@SUM(1;2)',assignedAt:assigned,deadlineAt:due,submittedAt:date,scorePercent:100,teacherFeedback:null,gradedAt:date},
 {id:uid(13303),membershipId:member,title:'QA Без балла',assignedAt:assigned,deadlineAt:due,submittedAt:date,scorePercent:null,teacherFeedback:null,gradedAt:null}
 ],tests:[],liveTests:[
 {testId:'test-best',membershipId:member,completedAt:date,topic:'QA Числа',taskNumber:1,percent:20},
 {testId:'test-best',membershipId:member,completedAt:date,topic:'QA Числа',taskNumber:1,percent:80}
 ],mocks:[]};
const freshReport=()=>buildTeacherReport(workbook,member,new Date(workbook.asOf));
const noBusinessWrites=()=>assert.ok(writes.every(w=>w.path===profile+'/reminders'||w.path.startsWith(reminders+'/')));
async function dispatch(route){
 const q=route.request(),u=new URL(q.url()),path=pathOf(u),method=q.method();
 if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))bad.push('Unexpected request origin '+u.hostname);return route.abort('blockedbyclient');}
 if(path!==reminders&&!path.startsWith(reminders+'/')&&path!==profile&&path!==profile+'/reminders'&&!/^teacher\/students\/[^/]+\/report-export$/.test(path))return route.continue();
 const auth=q.headers().authorization,side=auth===northToken?'north':auth===southToken?'south':auth===pupilToken?'pupil':'other';
 const isTeacher=side==='north'||side==='south';
 const out=(status,json)=>route.fulfill({status,...(json===undefined?{body:''}:{json}),headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}});
 try{
  if(method==='GET')reads.push({path,side,query:u.search});
  if(!isTeacher)return out(403,{code:'forbidden'});
  if(path===profile&&method==='GET')return out(200,{...flags[side],paymentRecipient:null,paymentBank:null,paymentUrl:null});
  if(path===profile+'/reminders'&&method==='PATCH'){
   assert.equal(side,'north');const body=q.postDataJSON();assert.deepEqual(Object.keys(body).sort(),['lessonReminders','overdueInvoiceReminders']);assert.equal(typeof body.lessonReminders,'boolean');assert.equal(typeof body.overdueInvoiceReminders,'boolean');
   flags[side]=clone(body);writes.push({path,method,body});return out(204);
  }
  if(path===reminders&&method==='GET'){
   assert.deepEqual([...u.searchParams.keys()],['offset']);const offset=Number(u.searchParams.get('offset'));assert.ok([0,20].includes(offset));
   if(side==='north'&&failReminders){failReminders=false;return out(503,{code:'unavailable'});}
   if(side==='north'&&holdReminder){holdReminder=false;const old=pageOf(side,offset);await new Promise(resolve=>{releaseReminder=resolve;enteredReminder=true;});try{return await out(200,old);}catch(e){if(/aborted|cancelled|closed|already handled|interception/i.test(String(e)))return;throw e;}}
   return out(200,pageOf(side,offset));
  }
  if(path.startsWith(reminders+'/')&&method==='PUT'){
   assert.equal(side,'north');const match=/^teacher\/reminders\/([a-f0-9]{64})\/read$/.exec(path);assert.ok(match);const id=match[1],row=rows.find(r=>r.id===id);assert.ok(row);
   const body=q.postDataJSON();assert.deepEqual(body,{kind:row.kind,sourceId:row.sourceId});writes.push({path,method,body});
   if(id===staleId){rows=rows.filter(r=>r.id!==id);return out(404,{code:'not_found'});}
   if(!receipts.has(id))receipts.set(id,date);return out(204);
  }
  if(/^teacher\/students\/[^/]+\/report-export$/.test(path)&&method==='GET'){
   assert.equal(u.search,'');const id=path.split('/')[2];assert.ok(id===member||id===otherMember);assert.equal(side,'north');
   if(exportMode==='denied')return out(404,{code:'not_found'});
   if(exportMode==='oversize')return out(413,{code:'report_export_too_large'});
   if(exportMode==='wrong_scope')return out(200,{...clone(workbook),students:[{...workbook.students[0],membershipId:otherMember}]});
   assert.equal(id,member,'export must use current selected pupil');
   if(holdExport){holdExport=false;await new Promise(resolve=>{releaseExport=resolve;enteredExport=true;});try{return await out(200,clone(workbook));}catch(e){if(/aborted|cancelled|closed|already handled|interception/i.test(String(e)))return;throw e;}}
   return out(200,clone(workbook));
  }
  assert.fail('Unexpected reminder/export operation '+method+' '+path);
 }catch(e){bad.push(String(e));return out(500,{code:'fixture_contract_error'});}
}
const button=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'}),panel=p=>p.getByRole('region',{name:'Напоминания',exact:true});
const rowFor=(scope,title)=>scope.getByRole('listitem').filter({hasText:title});
const mark=(scope,title)=>button(scope,'Прочитано: '+title);
const markWrites=()=>writes.filter(w=>w.path.startsWith(reminders+'/'));
const exportReads=()=>reads.filter(r=>r.path.endsWith('/report-export'));
async function context(teacher=true,viewport={width:1440,height:900}){const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport,reducedMotion:'reduce',serviceWorkers:'block',acceptDownloads:true});await ctx.route('**/*',dispatch);await ctx.addCookies([{name:teacher?'qa_teacher':'qa_student',value:teacher?'north':'1',url:f.origin,httpOnly:true}]);return ctx;}
async function cabinet(ctx,kind='teacher'){const p=await ctx.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));if(kind==='teacher')await p.clock.install({time:new Date()});await p.goto(f.url+kind+'.html');const ready=p.locator('[data-tas-react-shell][data-cabinet-role="'+kind+'"]'),retry=button(p,'Повторить');await ready.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await ready.waitFor();return p;}
async function openInbox(p){
 await p.locator('[data-cabinet-nav=profile]').click();
 await p.getByRole('region',{name:'Профиль преподавателя'}).waitFor();
 assert.equal(await panel(p).count(),0,'other profile tabs must not host the inbox');
 await button(p,'Уведомления').click();
 await panel(p).waitFor();
}
async function homeWithoutInbox(p,side){
 const before=reads.filter(r=>r.path===reminders&&r.side===side).length;
 await p.locator('[data-cabinet-nav=home]').click();
 await p.locator('[data-cabinet-route=home] .tas-home-route').waitFor();
 assert.equal(await panel(p).count(),0,'inbox must exist only in profile notifications');
 await p.clock.fastForward(61_000);
 assert.equal(reads.filter(r=>r.path===reminders&&r.side===side).length,before,'Home must not poll profile reminders');
}
async function waitFor(fn,label){for(let i=0;i<100;i++){if(await fn())return;await new Promise(r=>setTimeout(r,100));}assert.fail(label);}
async function response(p,method,path,act){const [r]=await Promise.all([p.waitForResponse(r=>r.request().method()===method&&pathOf(new URL(r.url()))===path),act()]);return r;}
function parseCsv(bytes){
 assert.deepEqual([...bytes.slice(0,3)],[239,187,191],'UTF-8 BOM');
 const s=bytes.toString('utf8').slice(1);const output=[];let row=[],cell='',quoted=false;
 for(let i=0;i<s.length;i++){const ch=s[i];if(quoted){if(ch==='"'&&s[i+1]==='"'){cell+='"';i++;}else if(ch==='"')quoted=false;else cell+=ch;}else if(ch==='"')quoted=true;else if(ch===';'){row.push(cell);cell='';}else if(ch==='\r'&&s[i+1]==='\n'){row.push(cell);output.push(row);row=[];cell='';i++;}else assert.fail('Unquoted unexpected CSV text '+ch);}
 assert.equal(quoted,false);assert.deepEqual(row,[]);assert.equal(cell,'');assert.ok(output.every(r=>r.length===6));return output;
}
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const ctx=await context(),p=await cabinet(ctx);let inbox=panel(p);
 await p.locator('[data-cabinet-route=home] .tas-home-route').waitFor();
 assert.equal(await inbox.count(),0);assert.equal(reads.filter(r=>r.path===reminders).length,0);
 // Inbox and scoped existing settings writer now share the profile notifications tab.
 await openInbox(p);await inbox.getByText('Напоминания выключены. Их можно включить ниже.',{exact:true}).waitFor();
 assert.equal(await inbox.getByRole('button',{name:'Обновить',exact:true}).count(),0);assert.equal(markWrites().length,0);
 await p.getByRole('checkbox',{name:'Занятие начнётся в ближайшие 30 минут'}).check();await p.getByRole('checkbox',{name:'Есть просроченные счета'}).check();
 const saved=await response(p,'PATCH',profile+'/reminders',()=>button(p,'Сохранить напоминания').click());assert.equal(saved.status(),204);await p.getByText('Напоминания сохранены.',{exact:true}).waitFor();
 await inbox.getByText(name,{exact:true}).waitFor();assert.equal(await inbox.getByRole('listitem').count(),3);assert.equal(markWrites().length,0);assert.equal(await inbox.getByText('Новых на этой странице: 20',{exact:true}).count(),1);
 for(const width of [390,320]){await p.setViewportSize({width,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'notifications fit '+width);assert.equal(await inbox.getByRole('listitem').count(),3);}
 await p.setViewportSize({width:1440,height:900});
 await homeWithoutInbox(p,'north');await openInbox(p);await inbox.getByText(name,{exact:true}).waitFor();
 // One in-app acknowledgement, confirmed via fresh server GET. Refresh or
 // periodic polling must not send a second mutation or lose the receipt.
 const beforeId=rows[0].id;const ack=await response(p,'PUT',reminders+'/'+rows[0].id+'/read',()=>mark(inbox,name).click());assert.equal(ack.status(),204);
 await rowFor(inbox,name).getByText(/Прочитано/).waitFor();assert.equal(await mark(inbox,name).count(),0);assert.equal(receipts.get(beforeId),date);assert.equal(markWrites().length,1);
 let n=reads.filter(r=>r.path===reminders).length;await button(inbox,'Обновить').click();await waitFor(()=>reads.filter(r=>r.path===reminders).length>n,'explicit refresh did not read');
 await rowFor(inbox,name).getByText(/Прочитано/).waitFor();await waitFor(()=>button(inbox,'Обновить').isEnabled(),'explicit refresh did not settle');
 assert.equal(await p.evaluate(()=>document.visibilityState),'visible');n=reads.filter(r=>r.path===reminders).length;
 // A force refresh updates the minute throttle but not the interval phase. The
 // next fixed tick may be too early, so two ticks are sufficient for the first
 // eligible poll. Advance the actual browser clock, never invoke a private
 // loader or another explicit refresh to manufacture the periodic read.
 await p.clock.fastForward(61_000);if(reads.filter(r=>r.path===reminders).length===n)await p.clock.fastForward(61_000);
 await waitFor(()=>reads.filter(r=>r.path===reminders).length>n,'visible minute refresh did not read');assert.equal(markWrites().length,1);
 // Server has removed the second occurrence just before marking. No receipt
 // can be fabricated for an expired/rescheduled/unauthorized notification.
 staleId=rows[1].id;const stale=await response(p,'PUT',reminders+'/'+staleId+'/read',()=>mark(inbox,staleTitle).click());assert.equal(stale.status(),404);
 await inbox.getByText('Напоминание больше не актуально.',{exact:true}).waitFor();await inbox.getByText(staleTitle,{exact:true}).waitFor({state:'detached'});assert.equal(receipts.has(staleId),false);
 // Same lesson source new scheduled instant receives its own occurrence ID.
 rows[0]=lesson(0,name,teacherRows.north.lessonId,dueTime(9));assert.notEqual(rows[0].id,beforeId);await button(inbox,'Обновить').click();await mark(inbox,name).waitFor();assert.equal(receipts.get(beforeId),date);assert.equal(receipts.has(rows[0].id),false);
 // Pagination and direct typed source actions; no hidden grade/payment write.
 await button(inbox,'Все напоминания (20)').click();assert.equal(await inbox.getByRole('listitem').count(),20);await button(inbox,'Следующие').click();await inbox.getByText(invoiceTitle,{exact:true}).waitFor();assert.equal(await inbox.getByRole('listitem').count(),1);
 await button(inbox,'К оплатам').click();await p.locator('[data-tas-react-finance]').getByRole('heading',{name:'Счета учеников',exact:true}).waitFor();
 await openInbox(p);await inbox.getByText(name,{exact:true}).waitFor();await button(rowFor(inbox,name),'К занятию').click();await p.locator('[data-tas-react-lesson-journal]').getByRole('heading',{name:teacherRows.north.className,exact:true}).waitFor();
 noBusinessWrites();
 // Outage drops obsolete rows rather than displaying a fake current list.
 await openInbox(p);await inbox.getByText(name,{exact:true}).waitFor();failReminders=true;await button(inbox,'Обновить').click();await inbox.getByRole('alert').filter({hasText:'Не удалось загрузить напоминания.'}).waitFor();assert.equal(await inbox.getByText(name,{exact:true}).count(),0);await button(inbox,'Повторить').click();await inbox.getByText(name,{exact:true}).waitFor();
 // Actual canonical report route: no export snapshot before explicit click.
 await p.locator('[data-cabinet-nav=report]').click();await button(p,'Отчёт ученика').click();const report=p.locator('[data-tas-react-report]');await report.getByRole('heading',{name:'Отчёт ученика',exact:true}).waitFor();const csv=button(report,'Скачать CSV');assert.equal(await csv.count(),0,'global report must not guess a recipient');assert.equal(exportReads().length,0);
 await chooseSelect(report.getByRole('combobox',{name:'Ученик',exact:true}),member);await csv.waitFor();
 const [download]=await Promise.all([p.waitForEvent('download'),csv.click()]);assert.equal(download.suggestedFilename(),'tas-report-2026-12-24.csv');assert.equal(await download.failure(),null);
 const csvRows=parseCsv(await readFile(await download.path()));assert.deepEqual(csvRows[0],['Раздел','Название','Сведения','Результат','Статус','Комментарий']);
 assert.equal(exportReads().length,1);assert.equal(exportReads()[0].path,exportPath(member));
 const expected=freshReport();assert.equal(expected.homeworkAveragePercent,50);assert.equal(expected.testAveragePercent,80);assert.equal(expected.progressPercent,56);
 const metric=csvRows.find(r=>r[1]==='Итог 80% ДЗ / 20% тесты');assert.equal(metric[3],'56%');
 assert.ok(csvRows.some(r=>r[1]==="'"+workbook.students[0].studentName),'formula-like student name escaped as inert text');
 const zero=csvRows.find(r=>r[1]==="'  +2+3"),full=csvRows.find(r=>r[1]==="'@SUM(1;2)"),missing=csvRows.find(r=>r[1]==='QA Без балла');
 assert.equal(zero[3],'0%');assert.equal(full[3],'100%');assert.equal(missing[3],'');assert.match(missing[4],/без балла/);assert.match(zero[5],/Содержит "кавычки"; строку\nи перенос/);
 // A fresh denied/malformed/oversize response must not download anything or
 // expose another pupil. Status-specific error is visible.
 let downloads=0;p.on('download',()=>downloads++);
 exportMode='denied';await csv.click();await report.getByRole('alert').getByText('Отчёт больше недоступен.',{exact:true}).waitFor();assert.equal(downloads,0);
 exportMode='oversize';await csv.click();await report.getByRole('alert').getByText('Отчёт слишком большой для выгрузки.',{exact:true}).waitFor();assert.equal(downloads,0);
 exportMode='wrong_scope';await csv.click();await report.getByRole('alert').getByText('Не удалось выгрузить отчёт. Повторите попытку.',{exact:true}).waitFor();assert.equal(downloads,0);
 // Hold the authorized snapshot past selected-pupil change. Aborted old
 // read cannot generate a file for the new selection.
 exportMode='valid';holdExport=true;await csv.click();await waitFor(()=>enteredExport,'export request not held');
 try{await button(report,'Изменить ученика').click();await chooseSelect(report.getByRole('combobox',{name:'Ученик',exact:true}),otherMember);await report.getByRole('heading',{name:'Fixture Group Pupil',exact:true}).waitFor();}finally{releaseExport?.();}
 await p.waitForTimeout(100);assert.equal(downloads,0);assert.equal(exportReads().length,5);assert.ok(exportReads().every(r=>r.path===exportPath(member)));
 for(const width of [390,320]){await p.setViewportSize({width,height:844});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);}
 // A late reminder list from prior workspace cannot leak into another
 // teacher cabinet. Finance-disabled new scope sees no invoice rows.
 await p.setViewportSize({width:1440,height:900});await openInbox(p);await inbox.getByText(name,{exact:true}).waitFor();holdReminder=true;await button(inbox,'Обновить').click();await waitFor(()=>enteredReminder,'reminder request not held');
 try{await button(p,'Выйти').click();await p.getByLabel('Почта преподавателя',{exact:true}).fill('south@example.invalid');await p.getByLabel('Пароль',{exact:true}).fill(teacherPassword);await button(p,'Войти').click();await p.locator('[data-tas-react-shell][data-cabinet-role=teacher]').waitFor();await homeWithoutInbox(p,'south');await openInbox(p);await panel(p).getByText('Сейчас нет актуальных напоминаний.',{exact:true}).waitFor();}finally{releaseReminder?.();}
 await panel(p).getByText(/доступны только с правом просмотра финансов/).waitFor();assert.equal(await panel(p).getByText(name,{exact:true}).count(),0);assert.equal(await panel(p).getByText(invoiceTitle,{exact:true}).count(),0);
 const pupilCtx=await context(false),s=await cabinet(pupilCtx,'student');assert.equal(await s.locator('[data-tas-reminders]').count(),0);assert.equal(await button(s,'Скачать CSV').count(),0);assert(!reads.some(r=>r.side==='pupil'));
 assert.equal(writes.filter(w=>w.path===profile+'/reminders').length,1);assert.equal(markWrites().length,2);assert.equal(receipts.size,1);noBusinessWrites();
 assert.deepEqual(f.requests.filter(r=>!['GET','HEAD'].includes(r.method)&&!r.path.includes('sessions')),[],'no legacy/gradebook/finance/email writes');
 assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS SA13 canonical reminders/export: profile-only inbox, Home has no reminder requests, explicit settings, one read receipt, stale occurrence and reschedule, pagination, scoped navigation, refresh/poll, outage, fresh CSV 80/20/zero/missing/inert formulas, denied/invalid/oversize/aborted export, mobile, workspace and pupil boundary. Synthetic HTTP journal.');
}finally{releaseExport?.();releaseReminder?.();await browser?.close();await f.close();}
