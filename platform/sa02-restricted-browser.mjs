import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';
const api=process.env.TAS_REAL_API, site=process.env.TAS_REAL_SITE;
const password=process.env.TAS_REAL_TEST_PASSWORD;
for(const address of [api,site]){
  const url=new URL(address);
  assert.equal(url.protocol,'http:');assert.equal(url.hostname,'127.0.0.1');
}
assert.ok(password?.length>=16);
const output=process.env.TAS_SCREENSHOT_DIR||'test-results/sa02-restricted';
await mkdir(output,{recursive:true});
const workspace='tas-calendar-north', ownerEmail='calendar-north@example.invalid', teacherEmail='calendar-south@example.invalid';
async function call(path,token,body,expected=200,method=body?'POST':'GET'){
  const res=await fetch(api+'/api/v1/'+path,{method,headers:{...(token?{Authorization:'Bearer '+token}:{}),...(body?{'Content-Type':'application/json'}:{})},body:body?JSON.stringify(body):undefined});
  assert.equal(res.status,expected,method+' '+path+' status');
  const raw=await res.text();return raw?JSON.parse(raw):null;
}
const owner=await call('teacher-sessions',null,{workspace,email:ownerEmail,password});
const teacher=await call('teacher-sessions',null,{workspace,email:teacherEmail,password});
const identity=await call('teacher/me',teacher.accessToken);
assert.equal(identity.workspaceId,process.env.TAS_RESTRICTED_WORKSPACE_ID);
assert.equal(identity.workspaceRole,'teacher');
assert.equal(identity.restrictedPilot,true);
assert.equal(identity.financeRead,false);
assert.equal(teacher.restrictedPilot,true);
const [program]=await call('teacher/programs',owner.accessToken);
const classes=[];
for(const title of ['SA02 Assigned class','SA02 Private class']){
  const pupil=await call('teacher/students',owner.accessToken,{requestId:randomUUID(),programId:program.id,studentName:title+' pupil'},201);
  classes.push(await call('teacher/classes',owner.accessToken,{requestId:randomUUID(),studentMembershipId:pupil.membershipId,title},201));
}
const [assigned,hidden]=classes;
assert.deepEqual(await call('teacher/classes',teacher.accessToken),[]);
await call('teacher/finance/class-prices',teacher.accessToken,undefined,403);
console.log('PASS: restricted mode active, no class or finance grant');
const browser=await chromium.launch({headless:true});
try{
  const context=await browser.newContext({viewport:{width:1440,height:900},locale:'ru-RU'});
  // Only the isolated real API is reachable; never fall back to Timeweb.
  await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    return url.origin===api||url.origin===site?route.continue():route.abort('blockedbyclient');
  });
  const page=await context.newPage();
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(site+'/platform/teacher.html');
  await page.locator('#loginForm [name="email"]').fill(teacherEmail);
  await page.locator('#loginForm [name="password"]').fill(password);
  const submit=async()=>{
    const result=page.waitForResponse(r=>r.url()===api+'/api/v1/teacher-sessions'&&r.request().method()==='POST');
    await page.locator('#loginForm button[type="submit"]').click();return result;
  };
  let response=await submit();
  if((await response.json()).workspaces){
    await page.locator('#workspaceChoice select').selectOption(workspace);
    response=await submit();
  }
  assert.equal(response.status(),200);
  try { await page.locator('#app:not([hidden])').waitFor(); } catch(error) {
    await page.screenshot({path:output+'/00-login-failed.png'});
    console.log('Login error:',await page.locator('#loginError').textContent());
    throw error;
  }
  await page.locator('#content .reference-home').waitFor();
  assert.equal(await page.locator('.home-finance,.home-debts').count(),0,'No misleading finance summary without permission');
  assert.equal(await page.locator('.nav [data-view="invoices"]').isVisible(),false);
  console.log('PASS: restricted home boots without finance grants');
  await page.locator('.nav [data-view="overview"]').click();
  await page.locator('#refresh:not([disabled])').waitFor();
  assert.equal(await page.getByText('SA02 Assigned class',{exact:true}).count(),0);
  assert.equal(await page.getByText('SA02 Private class',{exact:true}).count(),0);
  await page.screenshot({path:output+'/01-no-grant.png'});
  console.log('PASS: browser login and empty class list without grants');
  const grant=randomUUID();
  await call('teacher/workspace-access/class-assignments',owner.accessToken,{requestId:grant,teacherMembershipId:identity.membershipId,classKind:'individual',classId:assigned.id},201);
  await page.locator('#refresh').click();
  await page.getByText('SA02 Assigned class',{exact:true}).first().waitFor();
  assert.equal(await page.getByText('SA02 Private class',{exact:true}).count(),0);
  await page.screenshot({path:output+'/02-assigned.png'});
  console.log('PASS: assigned class displayed; private class absent');
  assert.equal(await page.locator('[data-open-learning]').count(),0);
  await page.locator('.nav [data-view="homework"]').click();
  await page.locator('[data-hw-add]').waitFor();
  await page.locator('[data-hw-add]').click();
  await page.locator('[data-hw-kind="individual"]').waitFor();
  assert.equal(await page.locator('[data-hw-kind="student"]').count(),0);
  assert.equal(await page.locator('[data-hw-recipient]').count(),1);
  await page.locator('[data-hw-recipient="'+assigned.id+'"]').click();
  await page.locator('#hwComposeForm').waitFor();
  assert.equal(await page.locator('[data-hw-mode="catalog"]').count(),0);
  await page.locator('[data-hw-field="title"]').fill('SA02 browser native task');
  await page.locator('[data-hw-prompt="0"]').fill('Solve x + 1 = 2');
  const sent=page.waitForResponse(r=>r.url()===api+'/api/v1/teacher/homework/native/context-assignments'&&r.request().method()==='POST');
  await page.locator('#hwComposeForm button[type=submit]').click();
  assert.equal((await sent).status(),201);
  await page.locator('#hwDrawer').waitFor({state:'detached'});
  await page.getByText('SA02 browser native task',{exact:true}).first().waitFor();
  const nativeRows=await call('teacher/homework/native/assignments',teacher.accessToken);
  assert.equal(nativeRows.length,1);
  assert.equal(nativeRows[0].individualClassId,assigned.id);
  const taskId=nativeRows[0].taskId;
  await page.screenshot({path:output+'/04-assigned-homework.png'});
  console.log('PASS: homework drawer creates native task and assigns exact individual class');
  await page.locator('.nav [data-view="lessons"]').click();
  await page.locator('[data-calendar-new]').click();
  assert.equal(await page.locator('[data-calendar-plan-kind="one-time"]').count(),0);
  assert.equal(await page.locator('#calendarPlanClass option').count(),2);
  await page.locator('#calendarPlanClass').selectOption('individual:'+assigned.id);
  await page.locator('#lessonPlannerForm [name="title"]').fill('SA02 browser lesson with homework');
  await page.locator('#lessonPlannerForm [name="nativeTaskId"]').selectOption(taskId);
  await page.locator('#lessonPlannerForm [name="deadlineHours"]').selectOption('48');
  const combined=page.waitForResponse(r=>r.url()===api+'/api/v1/teacher/lessons-with-homework'&&r.request().method()==='POST');
  await page.locator('#lessonPlannerForm button[type="submit"]').click();
  const saved=await combined;
  assert.equal(saved.status(),201);
  const receipt=await saved.json();
  assert.equal(receipt.nativeAssignmentIds.length,1);
  await page.locator('#calendarLessonDialog').waitFor({state:'detached'});
  const lessonRows=await call('teacher/lessons',teacher.accessToken);
  assert.equal(lessonRows.length,1);
  assert.equal(lessonRows[0].individualClassId,assigned.id);
  const afterTasks=await call('teacher/homework/native/assignments',teacher.accessToken);
  assert.equal(afterTasks.length,2);
  assert.equal(afterTasks.find(x=>x.id===receipt.nativeAssignmentIds[0]).lessonId,receipt.lesson.lessonId);
  await page.screenshot({path:output+'/05-combined-lesson.png'});
  console.log('PASS: calendar saves exact class lesson and homework atomically through browser');
  await page.locator('.nav [data-view="overview"]').click();
  await page.getByText('SA02 Assigned class',{exact:true}).first().waitFor();
  const read=randomUUID();
  await call('teacher/workspace-access/finance-grants',owner.accessToken,{requestId:read,teacherMembershipId:identity.membershipId,permission:'finance.read'},201);
  await call('teacher/finance/class-prices',teacher.accessToken);
  await call('teacher/finance/class-prices/individual/'+assigned.id,teacher.accessToken,{expectedRevision:1,priceAmount:1200,priceCurrency:'RUB',priceBasis:'lesson'},403,'PATCH');
  const write=randomUUID();
  await call('teacher/workspace-access/finance-grants',owner.accessToken,{requestId:write,teacherMembershipId:identity.membershipId,permission:'finance.write'},201);
  await call('teacher/finance/class-prices/individual/'+assigned.id,teacher.accessToken,{expectedRevision:1,priceAmount:1200,priceCurrency:'RUB',priceBasis:'lesson'},200,'PATCH');
  await call('teacher/workspace-access/finance-grants/'+write+'/revoke',owner.accessToken,{},204);
  await call('teacher/finance/class-prices/individual/'+assigned.id,teacher.accessToken,{expectedRevision:2,priceAmount:1500,priceCurrency:'RUB',priceBasis:'lesson'},403,'PATCH');
  console.log('PASS: real API finance read/write/revoke (not UI acceptance)');
  await call('teacher/workspace-access/class-assignments/'+grant+'/revoke',owner.accessToken,{},204);
  const revokedRows=page.waitForResponse(r=>r.url()===api+'/api/v1/teacher/classes'&&r.request().method()==='GET');
  await page.locator('#refresh').click();
  assert.deepEqual(await (await revokedRows).json(),[]);
  await page.locator('#refresh:not([disabled])').waitFor();
  await page.getByText('SA02 Assigned class',{exact:true}).waitFor({state:'detached'});
  await page.screenshot({path:output+'/03-revoked.png'});
  assert.deepEqual(errors,[]);
  console.log('PASS: open browser class list refresh after revoke');
}finally{await browser.close();}
