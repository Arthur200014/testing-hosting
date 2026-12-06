import assert from 'node:assert/strict';
export function sectionChecks({page,accounts,call,output,today,lessons}){
 const grid=page.locator('[data-sa06-month="1"]'),cards=page.locator('[data-sa06-classes="1"]');
 async function classes(side){
  await page.locator('#teacherNav [data-view="overview"]').click();
  const id=accounts[side].item.id;
  await cards.locator('[data-open-class="'+id+'"]').waitFor();
  assert.equal(await cards.locator('[data-open-class="'+accounts[side==='north'?'south':'north'].item.id+'"]').count(),0);
 }
 async function month(side){
  await page.locator('#teacherNav [data-view="lessons"]').click();
  await page.locator('[data-calendar-mode="month"]').click();
  await page.locator('[data-calendar-today]').click();
  const cell=grid.locator('[data-calendar-month-day="'+today+'"]');
  const event=cell.locator('.calendar-month-event').filter({hasText:side==='north'?'SA06 North agenda':'SA06 South agenda'});
  await event.waitFor();
  assert.equal(await grid.locator('td').count(),42);
  assert.equal(await grid.getByText(side==='north'?'SA06 South agenda':'SA06 North agenda',{exact:false}).count(),0);
  return {cell,event};
 }
 async function verifyNorth(){
  await classes('north');
  await page.locator('#classSearch').fill('Тестовый класс north');
  assert.equal(await cards.locator('.work-class-card').count(),1);
  const open=cards.locator('[data-open-class="'+accounts.north.item.id+'"]');
  await open.focus();await page.keyboard.press('Enter');
  await page.locator('[data-back-classes]').waitFor();
  const tabs=page.locator('[data-sa06-detail-tabs="1"]'),nearest=page.locator('[data-sa06-nearest="1"]');
  await nearest.waitFor();assert.equal(await tabs.locator('button').count(),7);
  const schedule=tabs.locator('[data-class-detail-tab="schedule"]');
  await schedule.press('Enter');await page.locator('.class-rule-section').waitFor();
  assert.equal(await schedule.getAttribute('aria-current'),'page');assert.equal(await schedule.evaluate(e=>document.activeElement===e),true);
  assert.equal(await nearest.count(),0);
  const restoreClass=page.waitForResponse(r=>r.url().endsWith('/api/v1/teacher-sessions/current')&&r.request().method()==='GET');
  await page.reload();assert.equal((await restoreClass).status(),200);await tabs.locator('[data-class-detail-tab="schedule"].active').waitFor();
  await tabs.locator('[data-class-detail-tab="summary"]').click();await nearest.waitFor();
  await page.locator('[data-back-classes]').click();await open.waitFor();
  assert.equal(await open.evaluate(e=>document.activeElement===e),true);
  await page.locator('#classSearch').fill('');
  const groups=await call('teacher/groups',accounts.north.token),group=groups.find(g=>g.title==='Тестовая пара');assert.ok(group);
  const groupButton=cards.locator('[data-open-class="'+group.id+'"]');await groupButton.click();
  const roster=page.locator('[data-sa06-group-roster="1"]');
  await roster.waitFor();assert.equal(await roster.locator('.group-roster-member').count(),2);
  assert.equal(await roster.locator('[data-open-student="'+accounts.south.students[0].membershipId+'"]').count(),0);
  await tabs.locator('[data-class-detail-tab="information"]').click();await roster.waitFor();
  await roster.locator('[data-edit-group="'+group.id+'"]').click();
  const edit=page.locator('#groupEditForm');await edit.waitFor();assert.equal(await roster.count(),0);
  await edit.locator('[name="description"]').fill('SA06 class detail persisted');
  let writes=0;page.on('request',req=>{if(req.method()==='PATCH'&&req.url().endsWith('/groups/'+group.id))writes++;});
  const patched=page.waitForResponse(r=>r.url().endsWith('/groups/'+group.id)&&r.request().method()==='PATCH');
  await edit.locator('button[type="submit"]').click();assert.equal((await patched).status(),200);
  await roster.waitFor();await page.locator('[data-class-description]').getByText('SA06 class detail persisted',{exact:true}).waitFor();assert.equal(writes,1);
  const committed=(await call('teacher/groups',accounts.north.token)).find(g=>g.id===group.id);
  assert.equal(committed.description,'SA06 class detail persisted');assert.deepEqual(committed.members,group.members);
  const reloadGroup=page.waitForResponse(r=>r.url().endsWith('/api/v1/teacher-sessions/current')&&r.request().method()==='GET');
  await page.reload();assert.equal((await reloadGroup).status(),200);await roster.waitFor();await page.locator('[data-class-description]').getByText('SA06 class detail persisted',{exact:true}).waitFor();
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await roster.screenshot({path:output+'/sa06-class-group-roster.png'});
  await page.setViewportSize({width:1348,height:926});
  await roster.locator('[data-open-student="'+accounts.north.students[0].membershipId+'"]').click();await page.locator('[data-student-card]').waitFor();assert.equal(await roster.count(),0);
  await page.locator('[data-student-card-return]').click();await roster.waitFor();
  await page.locator('[data-back-classes]').click();await cards.waitFor();
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await cards.screenshot({path:output+'/sa06-class-cards.png'});
  await page.setViewportSize({width:1348,height:926});
  let {cell,event}=await month('north');
  await cell.locator('[data-calendar-select-day]').press('Enter');
  await cell.locator('[aria-pressed="true"]').waitFor();
  const restore=page.waitForResponse(r=>r.url().endsWith('/api/v1/teacher-sessions/current')&&r.request().method()==='GET');await page.reload();assert.equal((await restore).status(),200);
  ({cell,event}=await month('north'));
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await grid.screenshot({path:output+'/sa06-calendar-month.png'});
  await page.setViewportSize({width:1348,height:926});
  await event.click();
  const day=page.locator('[data-sa06-day="1"]'),week=page.locator('[data-sa06-week="1"]');
  const button=day.locator('[data-edit-lesson="'+lessons.north.lessonId+'"]');await button.waitFor();
  assert.equal(await grid.count(),0);
  const all=day.locator('[data-calendar-all-hours]');if(await all.getAttribute('aria-pressed')==='false')await all.click();
  assert.equal(await day.locator('.calendar-hour').count(),24);
  assert.equal(await day.locator('[data-calendar-slot]').count(),48);
  await page.locator('[data-calendar-mode="week"]').click();
  const weekly=week.locator('[data-edit-lesson="'+lessons.north.lessonId+'"]');await weekly.waitFor();
  assert.equal(await week.locator('[data-calendar-cell]').count(),168);
  assert.equal(await week.locator('[data-calendar-slot]').count(),336);
  assert.equal(await week.locator('[data-calendar-now="1"]').count(),1);
  assert.equal(await week.locator('[data-edit-lesson="'+lessons.south.lessonId+'"]').count(),0);
  const slot=week.locator('[data-calendar-slot="'+today+'"][data-slot-minute="540"]');
  const before=await call('teacher/lessons',accounts.north.token);
  await slot.press('Enter');await page.locator('#calendarLessonDialog').waitFor();
  assert.equal(await week.count(),0,'dialog background uses legacy grid');
  await page.locator('#calendarLessonDialog [data-cancel-lesson-plan]').first().click();await slot.waitFor();
  assert.equal(await slot.evaluate(e=>document.activeElement===e),true);
  assert.deepEqual(await call('teacher/lessons',accounts.north.token),before);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await week.screenshot({path:output+'/sa06-calendar-week.png'});
  await page.setViewportSize({width:1348,height:926});
  await week.locator('.calendar-week-day[data-calendar-open-day="'+today+'"]').click();await button.waitFor();
  assert.equal(await week.count(),0);
  await button.click();const form=page.locator('#lessonCorrectionForm');await form.waitFor();
  await form.locator('[name="durationMinutes"]').fill('90');
  const saved=page.waitForResponse(r=>r.url().endsWith('/correct')&&r.request().method()==='POST');await form.locator('button[type="submit"]').click();assert.equal((await saved).status(),200);
  assert.equal((await call('teacher/lessons',accounts.north.token)).find(x=>x.id===lessons.north.lessonId).participants[0].durationMinutes,90);
  assert.equal((await call('teacher/lessons',accounts.south.token)).find(x=>x.id===lessons.south.lessonId).participants[0].durationMinutes,60);
 }
 async function verifySouth(){await classes('south');await month('south');await page.locator('[data-calendar-mode="week"]').click();const week=page.locator('[data-sa06-week="1"]');await week.locator('[data-edit-lesson="'+lessons.south.lessonId+'"]').waitFor();assert.equal(await week.locator('[data-edit-lesson="'+lessons.north.lessonId+'"]').count(),0);console.log('PASS SA06 class detail tabs/group edit/reload and day/week/month hosted navigation/focus/mobile/cancel/correction/tenant isolation');}
 async function verifyLogout(){assert.equal(await grid.count(),0);assert.equal(await cards.count(),0);assert.equal(await page.locator('[data-sa06-day],[data-sa06-week],[data-sa06-detail-tabs],[data-sa06-group-roster],[data-sa06-nearest]').count(),0);}
 return {verifyNorth,verifySouth,verifyLogout};
}
