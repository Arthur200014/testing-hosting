import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export function homeworkChecks({page,accounts,call,output}){
 const queue=page.locator('[data-sa06-homework-queue="1"]'),templates=page.locator('[data-sa06-homework-templates="1"]'),drawer=page.locator('#hwDrawer');
 const tab=id=>page.locator('.homework-tabs [data-homework-panel="'+id+'"]');
 const title='SA06 домашнее задание';
 async function verifyNorth(){
  await page.locator('#teacherNav [data-view="homework"]').click();await queue.waitFor();
  const member=accounts.north.students[0],add=page.locator('[data-hw-add]');
  await add.press('Enter');await drawer.waitFor();assert.equal(await queue.count(),0);
  await page.locator('[data-hw-recipient="'+member.membershipId+'"]').click();
  await page.locator('[data-hw-field="title"]').fill(title);
  await page.locator('[data-hw-prompt="0"]').fill('Решите 2 + 2');
  await page.locator('[data-hw-link="0:0"]').fill('https://example.org/sa06-homework');
  const sent=page.waitForResponse(r=>r.url().endsWith('/homework/native/assignments')&&r.request().method()==='POST');
  await page.locator('#hwComposeForm button[type="submit"]').click();assert.ok((await sent).ok());
  await drawer.waitFor({state:'detached'});
  const northRows=await call('teacher/homework/native/assignments',accounts.north.token);
  const own=northRows.filter(x=>x.title===title);assert.equal(own.length,1);const assignment=own[0];
  const card=queue.locator('[data-hw-card="native:'+assignment.id+'"]');await card.waitFor();
  assert.equal(assignment.membershipId,member.membershipId);
  assert.equal((await call('teacher/homework/native/tasks',accounts.north.token)).filter(t=>t.title===title).length,1);
  await tab('catalog').click();await templates.waitFor();
  const task=(await call('teacher/homework/native/tasks',accounts.north.token)).find(t=>t.title===title);
  const template=templates.locator('[data-hw-use-template="'+task.id+'"]');await template.press('Enter');await drawer.waitFor();
  assert.equal(await templates.count(),0);
  await page.keyboard.press('Escape');await drawer.waitFor({state:'detached'});await template.waitFor();
  assert.equal(await template.evaluate(e=>document.activeElement===e),true);
  const learner=await call('student-sessions',null,{workspace:accounts.north.workspace,code:member.inviteCode});
  await call('homework/native/submissions',learner.accessToken,{submissionId:randomUUID(),assignmentId:assignment.id,answer:'4'},201);
  await tab('queue').click();await page.locator('#refresh').click();await queue.locator('[data-hw-status="done"] [data-hw-card="native:'+assignment.id+'"]').waitFor();
  await card.locator('[data-hw-open]').last().press('Enter');await drawer.getByText('4',{exact:true}).waitFor();
  await drawer.locator('[name="scorePercent"]').fill('85');await drawer.locator('[name="feedback"]').fill('SA06 проверено');
  const grade=page.waitForResponse(r=>r.url().endsWith('/homework/native/grades')&&r.request().method()==='POST');
  await drawer.locator('[data-native-grade] button[type="submit"]').click();assert.ok((await grade).ok());await drawer.getByText('85%',{exact:true}).waitFor();
  await page.keyboard.press('Escape');await drawer.waitFor({state:'detached'});
  await tab('checked').click();await queue.locator('[data-hw-status="graded"] [data-hw-card="native:'+assignment.id+'"]').waitFor();
  const actual=(await call('teacher/homework/native/assignments',accounts.north.token)).find(x=>x.id===assignment.id);assert.equal(actual.scorePercent,85);assert.equal(actual.teacherFeedback,'SA06 проверено');
  await page.reload();await queue.waitFor();await tab('checked').click();await card.waitFor();
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await queue.screenshot({path:output+'/sa06-homework-checked.png'});
  await page.setViewportSize({width:1348,height:926});
  assert.equal((await call('teacher/homework/native/assignments',accounts.south.token)).some(x=>x.id===assignment.id),false);
 }
 async function verifyLogout(){assert.equal(await queue.count(),0);assert.equal(await templates.count(),0);}
 async function verifySouth(){await page.locator('#teacherNav [data-view="homework"]').click();await queue.waitFor();assert.equal(await queue.getByText(title,{exact:true}).count(),0);await tab('checked').click();assert.equal(await queue.getByText(title,{exact:true}).count(),0);await tab('catalog').click();await templates.waitFor();assert.equal(await templates.getByText(title,{exact:true}).count(),0);console.log('PASS SA06 homework real hosted assign, student submission, grade, template cancel/focus, reload, mobile and tenant isolation');}
 return {verifyNorth,verifySouth,verifyLogout};
}
