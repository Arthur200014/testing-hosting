import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';

export async function runPupilReal({api,accounts,call,password,output}){
 assert.equal(api,'http://127.0.0.1:18081');
 assert.equal(process.env.POSTGRES_DB,'platform_tests');
 assert.equal(process.env.TAS_SA06_PUPILS,'1');
 assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
 const north=accounts.north,south=accounts.south;
 const id=north.students[0].membershipId,foreign=south.students[0].membershipId;
 const [program]=await call('teacher/programs',north.token);
 for(let i=0;i<6;i++)await call('teacher/students',north.token,{requestId:randomUUID(),programId:program.id,studentName:'SA06 additional '+i},201);
 const foreignBefore=(await call('teacher/students',south.token)).find(x=>x.membershipId===foreign);
 const browser=await chromium.launch();
 try{
  const context=await browser.newContext({viewport:{width:1348,height:926},locale:'ru-RU',timezoneId:'America/Los_Angeles'});
  await context.route('**/*',route=>new URL(route.request().url()).origin===api?route.continue():route.abort());
  const page=await context.newPage(),errors=[];page.on('pageerror',e=>errors.push(e.message));
  const url=api+'/board-pilot/cabinet/teacher.html';
  const roster=page.locator('#studentRows[data-sa06-roster="1"]'),profile=page.locator('[data-sa06-profile="1"]');
  async function login(a){
   await page.goto(url);await page.locator('#loginForm [name="email"]').fill(a.email);await page.locator('#loginForm [name="password"]').fill(password);
   const submit=async()=>{const p=page.waitForResponse(r=>r.url()===api+'/api/v1/teacher-sessions'&&r.request().method()==='POST');await page.locator('#loginForm button[type="submit"]').click();return p;};
   let response=await submit();if((await response.json()).workspaces){await page.locator('#workspaceChoice select').selectOption(a.workspace);response=await submit();}
   assert.equal(response.status(),200);await page.locator('#app:not([hidden])').waitFor();
  }
  async function list(){await page.locator('#teacherNav [data-view="students"]').click();await roster.waitFor();}
  async function open(id,search){
   await page.locator('#studentSearch').fill(search);
   const button=roster.locator('[data-open-student="'+id+'"]');await button.focus();await page.keyboard.press('Enter');
   await page.locator('[data-student-card="'+id+'"]').waitFor();await page.locator('[data-student-card-tab="profile"]').click();await profile.waitFor();
  }
  await login(north);await list();
  assert.equal(await roster.locator('.roster-student').count(),6);
  await roster.locator('[data-direction="1"]').click();assert.equal(await roster.locator('.roster-student').count(),2);
  assert.equal(await page.evaluate(()=>document.activeElement?.dataset.direction),'-1');
  await open(id,'north ученик 1');
  assert.equal(await page.locator('[data-student-card="'+foreign+'"]').count(),0);
  await page.locator('[data-edit-student="'+id+'"]').click();
  const form=page.locator('#studentEditForm');await form.waitFor();await form.locator('[name="notes"]').fill('SA06 verified profile');
  await page.locator('#refresh').click();await page.locator('#notice').waitFor({state:'hidden'});assert.equal(await form.locator('[name="notes"]').inputValue(),'SA06 verified profile');
  let writes=0;page.on('request',req=>{if(req.method()==='POST'&&req.url().endsWith('/students/'+id+'/edit'))writes++;});
  const saved=page.waitForResponse(r=>r.url().endsWith('/students/'+id+'/edit')&&r.request().method()==='POST');
  await form.locator('button[type="submit"]').click();assert.equal((await saved).status(),200);
  await profile.getByText('SA06 verified profile',{exact:true}).waitFor();assert.equal(writes,1);
  await page.setViewportSize({width:390,height:844});assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);await profile.screenshot({path:output+'/sa06-pupil-profile.png'});
  await page.setViewportSize({width:1348,height:926});
  await page.locator('[data-student-card-close]').click();await roster.waitFor();assert.equal(await page.locator('#studentSearch').inputValue(),'north ученик 1');
  const restore=page.waitForResponse(r=>r.url()===api+'/api/v1/teacher-sessions/current'&&r.request().method()==='GET');await page.reload();assert.equal((await restore).status(),200);await list();await open(id,'north ученик 1');
  await profile.getByText('SA06 verified profile',{exact:true}).waitFor();
  assert.equal((await call('teacher/students',north.token)).find(x=>x.membershipId===id).notes,'SA06 verified profile');
  assert.deepEqual((await call('teacher/students',south.token)).find(x=>x.membershipId===foreign),foreignBefore);
  await page.locator('#logout').click();await page.locator('#loginScreen:not([hidden])').waitFor();assert.equal(await profile.count(),0);assert.equal(await roster.count(),0);
  await login(south);await list();assert.equal(await roster.locator('[data-open-student="'+id+'"]').count(),0);await open(foreign,'south ученик 1');assert.equal(await profile.getByText('SA06 verified profile',{exact:true}).count(),0);
  assert.deepEqual(errors,[]);
  console.log('PASS SA06 pupils real hosted paging/focus, draft/commit/reload, one write, mobile and workspace isolation');
 }finally{await browser.close();}
}
