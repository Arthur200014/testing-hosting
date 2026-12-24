import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFile} from 'node:fs/promises';
import {makeIntegrationFixture,dimensions} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0'),
 row={id:uid(810),taskId:uid(811),membershipId:dimensions.memberId,programId:dimensions.programId,title:'Nested sealed PDF',prompt:'Условие',assignedAt:'2026-12-20T08:00:00Z',deadlineAt:'2026-12-25T08:00:00Z',submittedAt:'2026-12-21T08:00:00Z',answer:null,scorePercent:null,teacherFeedback:null,gradedAt:null,individualClassId:dimensions.classId,groupClassId:null,lessonId:null,assignmentBatchId:null,revision:'B'.repeat(64),submissionId:uid(812)};
const content=Buffer.from('%PDF-1.4\n%%EOF\n'),meta={id:uid(813),fileName:'sealed-work.pdf',contentType:'application/pdf',sizeBytes:content.length,sha256:createHash('sha256').update(content).digest('hex'),state:'sealed'},path='teacher/homework/native/assignments/'+row.id+'/attachments';
const metadata={assignmentId:row.id,submissionId:row.submissionId,available:false,maxBytes:5242880,attachment:meta};
const records=[],errors=[],unexpected=[];let browser;
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,args:['--no-sandbox']});
 const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce',serviceWorkers:'block',acceptDownloads:true});
 await ctx.addCookies([{name:'qa_teacher',value:'north',url:f.origin,httpOnly:true}]);
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname.replace(/^(?:\/board-pilot)?\/api\/v1\//,'');
  if(u.origin!==f.origin){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))unexpected.push(u.origin);return r.abort();}
  if(p==='teacher/classes/'+dimensions.classId+'/homework'||p==='teacher/students/'+dimensions.memberId+'/homework'||p===path||p===path+'/'+meta.id+'/content'){
   assert.equal(q.method(),'GET');assert.equal(q.headers().authorization,'Bearer synthetic-qa-north');records.push(p);
   if(p===path)return r.fulfill({json:metadata});
   if(p.endsWith('/content'))return r.fulfill({body:content,headers:{'content-type':meta.contentType,'content-length':String(content.length)}});
   return r.fulfill({json:p.includes('/students/')?{items:[row],total:1,page:0,pageSize:20}:[row]});
  }
  return r.continue();
 });
 const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(10000);
 const button=(scope,name)=>scope.getByRole('button',{name,exact:true});
 await p.goto(f.url+'teacher.html');
 const ready=p.locator('[data-tas-react-shell][data-cabinet-role=teacher]');await ready.or(button(p,'Повторить')).first().waitFor();if(await button(p,'Повторить').isVisible())await button(p,'Повторить').click();await ready.waitFor();
 await p.locator('[data-cabinet-nav=overview]').click();
 await button(p,'Открыть: '+dimensions.className).click();await button(p,'Все разделы класса ↗').click();await button(p.getByRole('navigation',{name:'Разделы класса'}),'Задания').click();
 const classItem=p.locator('li').filter({hasText:row.title});await button(classItem,'Открыть').click();
 const classDrawer=p.getByRole('dialog',{name:row.title});await classDrawer.getByText('Текст ответа не добавлен.',{exact:true}).waitFor();await classDrawer.getByText(meta.fileName,{exact:true}).waitFor();
 async function download(scope){const [d]=await Promise.all([p.waitForEvent('download'),button(scope,'Скачать PDF').click()]);assert.equal(d.suggestedFilename(),meta.fileName);assert.deepEqual(await readFile(await d.path()),content);}
 await download(classDrawer);assert.equal(records.filter(x=>x.endsWith('/content')).length,1);
 await classDrawer.getByRole('button',{name:'Закрыть'}).click();await p.locator('[data-cabinet-nav=students]').click();await button(p,'ДЗ: '+dimensions.pupilName).click();
 const works=p.getByRole('region',{name:'Работы ученика'});await button(works.locator('li').filter({hasText:row.title}),'Открыть').click();
 await works.getByText('Текст ответа не добавлен.',{exact:true}).waitFor();await works.getByText(meta.fileName,{exact:true}).waitFor();await download(works);
 assert.equal(records.filter(x=>x.endsWith('/content')).length,2);assert.equal(records.filter(x=>x===path).length,2);
 assert.equal(await works.getByLabel('Оценка, %',{exact:true}).inputValue(),'');
 assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(f.failures,[]);
 console.log('PASS actual nested class review and student work detail: file-only status, same scoped protected file reader, exact bytes, no score writes.');
}finally{await browser?.close();await f.close();}
