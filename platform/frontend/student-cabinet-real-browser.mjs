import {registerPupil,loginPupil} from '../test-fixtures/student-password.mjs';
import assert from 'node:assert/strict';
import {randomUUID,randomBytes} from 'node:crypto';
import {readFile} from 'node:fs/promises';
export async function verifyStudentCabinets({context,accounts,call,api,output,errors}){
 const north=accounts.north,south=accounts.south,member=north.students[0],url=api+'/board-pilot/cabinet/student.html';
 const task=await call('teacher/homework/native/tasks',north.token,{requestId:randomUUID(),programId:member.programId,title:'SA06 cabinet work',prompt:'Вычислите 2 + 3. <не HTML> https://example.invalid/task'},201);
 const group=(await call('teacher/groups',north.token)).find(g=>g.title==='Тестовая пара');assert.ok(group);
 await call('teacher/homework/native/group-assignments',north.token,{requestId:randomUUID(),taskId:task.id,membershipIds:[member.membershipId],deadlineHours:48,groupClassId:group.id},201);
 const row=(await call('teacher/homework/native/assignments',north.token)).find(x=>x.taskId===task.id);assert.ok(row);
 const material=(await call('teacher/materials',north.token)).find(x=>x.title==='SA06 переименованный файл');assert.ok(material?.fileId);
 await call('teacher/class-materials',north.token,{requestId:randomUUID(),classId:north.item.id,classKind:'individual',materialId:material.id},201);
 const record=(await call('teacher/recordings',north.token)).find(x=>x.title==='SA06 обновлённая запись');assert.ok(record);
 const announcement={requestId:randomUUID(),title:'SA06 cabinet announcement',body:'Текст <script>не HTML</script>'};
 await call('teacher/class-announcements/individual/'+north.item.id,north.token,announcement,201);
 const student=await context.newPage();student.on('pageerror',e=>errors.push(e.message));
 try{
  await student.goto(url);
  const {credentials}=await registerPupil(call,north.token,north.item.id);
  const session=await loginPupil(student,credentials,{api,retryRateLimit:true});
  const files=student.locator('#studentFiles[data-sa06-student-assets="files"]');await files.locator('[data-file-download="'+material.fileId+'"]').waitFor();const [download]=await Promise.all([student.waitForEvent('download'),files.locator('[data-file-download="'+material.fileId+'"]').click()]);await download.saveAs(output+'/sa06-student-file.txt');assert.equal((await readFile(output+'/sa06-student-file.txt')).toString(),'Синтетический файл SA06');
  const recordings=student.locator('#studentRecordings[data-sa06-student-assets="recordings"]'),recordRow=recordings.locator('[data-recording-row="'+record.id+'"]');await recordRow.waitFor();assert.equal(await recordRow.locator('a').count(),0);await recordRow.locator('[data-recording-open]').click();await recordRow.locator('[data-recording-source-link]').waitFor();assert.equal(await recordRow.locator('[data-recording-source-link]').getAttribute('href'),'https://example.org/sa06-recording');
  await student.locator('#studentAnnouncements summary').click();const announcements=student.locator('#studentAnnouncementRows[data-sa06-student-assets="announcements"]');await announcements.getByText(announcement.body,{exact:true}).waitFor();assert.equal(await announcements.locator('script').count(),0);
  const boards=student.locator('#studentBoardList[data-sa06-student-assets="boards"]');await boards.locator('[data-open-class-board="individual/'+north.item.id+'"]').waitFor();assert.equal(await boards.locator('[data-open-class-board="individual/'+south.item.id+'"]').count(),0);
  assert.equal((await call('files',session.accessToken)).some(x=>x.fileId===material.fileId),true);assert.equal((await call('recordings',session.accessToken)).some(x=>x.id===record.id&&Object.hasOwn(x,'sourceUrl')),false);
  const root=student.locator('#assignments[data-sa06-student-works]');await root.waitFor();
  const form=root.locator('[data-assignment="'+row.id+'"]');await form.waitFor({state:'attached'});for(let i=0;!(await form.isVisible())&&i<20;i++)await root.locator('[data-tas-pager="student-pending"] [data-direction="1"]:not(:disabled)').click();
  await form.locator('[name=answer]').fill('5 < 6');await student.locator('#refreshStudent').click();await student.locator('#refreshStudent:not(:disabled)').waitFor();assert.equal(await form.locator('[name=answer]').inputValue(),'5 < 6');
  await form.locator('button[type=submit]').click();await root.locator('[data-work-card="'+row.id+'"]').getByText('5 < 6',{exact:true}).waitFor();assert.equal((await call('teacher/homework/native/assignments',north.token)).find(x=>x.id===row.id).answer,'5 < 6');
  await student.reload();await root.waitFor();await root.locator('[data-work-card="'+row.id+'"]').waitFor({state:'attached'});
  await student.setViewportSize({width:390,height:844});assert.equal(await student.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await student.screenshot({path:output+'/sa06-student-cabinet.png'});
  const worksUrl=api+'/api/v1/homework/native/assignments';
  const denied=route=>route.fulfill({status:401,contentType:'application/json',body:'{}'});
  await student.route(worksUrl,denied);
  try{
   await student.locator('#refreshStudent').click();
   await student.locator('#notice').filter({hasText:'Войдите заново.'}).waitFor();
   const area=student.locator('#assignments');
   assert.equal(await area.getAttribute('aria-busy'),'false');
   assert.equal(await area.getAttribute('data-tas-busy'),null);
   assert.equal(await area.locator('[data-work-card]').count(),0);
  }finally{await student.unroute(worksUrl,denied);}
  await student.locator('#logout').click();await student.locator('#login:not([hidden])').waitFor();assert.equal(await root.count(),0);assert.equal(await student.locator('[data-sa06-student-assets]').count(),0);
 }finally{await student.close();}
 const code=randomBytes(32).toString('hex'),path='teacher/class-representatives/individual/'+north.item.id;
 const invite=await call(path,north.token,{requestId:randomUUID(),membershipId:member.membershipId,name:'SA06 representative',code},201);await call(path,south.token,undefined,404);
 const rep=await context.newPage();rep.on('pageerror',e=>errors.push(e.message));
 try{
  await rep.goto(url+'#representative='+code);await rep.getByRole('button',{name:'Открыть доступ'}).click();const lessons=rep.locator('#representativeLessons[data-sa06-representative-lessons]');await lessons.waitFor();assert.equal(await rep.locator('#dashboard').isVisible(),false);assert.equal(new URL(rep.url()).hash,'');await rep.reload();await lessons.waitFor();
  assert.equal(await rep.locator('#representativePupil').textContent(),member.studentName);await rep.setViewportSize({width:390,height:844});assert.equal(await rep.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await rep.screenshot({path:output+'/sa06-representative-cabinet.png'});
  await call(path+'/'+invite.id+'/revoke',north.token,{},204);await rep.locator('#refreshRepresentative').click();await rep.getByText('Доступ закрыт или срок истёк.',{exact:true}).waitFor();assert.equal(await lessons.count(),0);assert.equal(await rep.locator('#representativeCabinet').isVisible(),false);
 }finally{await rep.close();}
 console.log('PASS SA06 real student draft/submit/reload/logout and representative accept/reload/revoke/mobile scope');
}
