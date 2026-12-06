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
  await page.locator('[data-back-classes]').waitFor();await page.locator('[data-back-classes]').click();await open.waitFor();
  assert.equal(await open.evaluate(e=>document.activeElement===e),true);
  await page.locator('#classSearch').fill('');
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
  const button=page.locator('.calendar-day [data-edit-lesson="'+lessons.north.lessonId+'"]');await button.waitFor();
  assert.equal(await grid.count(),0);
  await button.click();const form=page.locator('#lessonCorrectionForm');await form.waitFor();
  await form.locator('[name="durationMinutes"]').fill('90');
  const saved=page.waitForResponse(r=>r.url().endsWith('/correct')&&r.request().method()==='POST');await form.locator('button[type="submit"]').click();assert.equal((await saved).status(),200);
  assert.equal((await call('teacher/lessons',accounts.north.token)).find(x=>x.id===lessons.north.lessonId).participants[0].durationMinutes,90);
  assert.equal((await call('teacher/lessons',accounts.south.token)).find(x=>x.id===lessons.south.lessonId).participants[0].durationMinutes,60);
 }
 async function verifySouth(){await classes('south');await month('south');console.log('PASS SA06 class cards and month real hosted search/navigation/focus/mobile/correction/tenant isolation');}
 async function verifyLogout(){assert.equal(await grid.count(),0);assert.equal(await cards.count(),0);}
 return {verifyNorth,verifySouth,verifyLogout};
}
