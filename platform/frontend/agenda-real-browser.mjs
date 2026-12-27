import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright';
import {calendarDay,localSlotInstant} from '../teacher-calendar.mjs';

// Real isolated API and hosted cabinet, not a mock and never a public host.
export async function runAgendaReal({api,accounts,call,password,output}){
  assert.equal(api,'http://127.0.0.1:18081');
  assert.equal(process.env.TAS_SA06_REAL_ONLY,'1');
  assert.equal(process.env.TAS_SIGNALR_HOSTED_TEST_ONLY,'1');
  assert.equal(process.env.POSTGRES_DB,'platform_tests');
  assert.match(process.env.TAS_REAL_COMPOSE_PROJECT,/^tas-calendar-browser-[a-zA-Z0-9-]+$/);
  const title={north:'SA06 North agenda',south:'SA06 South agenda'};
  const today=calendarDay(new Date(),'America/Los_Angeles');
  const lessonAt=new Date(localSlotInstant(today,720,'America/Los_Angeles')).toISOString();
  const lessons={};
  for(const [side,a] of Object.entries(accounts)){
    lessons[side]=await call('teacher/lessons',a.token,{requestId:randomUUID(),title:title[side],lessonAt,individualClassId:a.item.id,participants:[{membershipId:a.students[0].membershipId,durationMinutes:60,attendanceStatus:'Unknown'}]},201);
  }
  // Reuse the two already-required browser logins across both feature slices.
  // Never weaken or bypass the actual authentication rate limit.
  const preparePupils=process.env.TAS_SA06_PUPILS==='1'?(await import('./pupil-real-browser.mjs')).preparePupilReal:null;
  const pupilChecks=preparePupils?await preparePupils({api,accounts,call,output}):null;
  const prepareResults=process.env.TAS_SA06_RESULTS==='1'?(await import('./results-real-browser.mjs')).prepareResults:null;
  const resultsChecks=prepareResults?await prepareResults({accounts,call,output}):null;
  const prepareFinance=process.env.TAS_SA06_FINANCE==='1'?(await import('./finance-real-browser.mjs')).prepareFinance:null;
  const financeChecks=prepareFinance?await prepareFinance({accounts,call,output,today}):null;
  const browser=await chromium.launch({headless:true});
  try {
    const context=await browser.newContext({viewport:{width:1348,height:926},locale:'ru-RU',timezoneId:'America/Los_Angeles'});
    await context.route('**/*',route=>new URL(route.request().url()).origin===api?route.continue():route.abort());
    const page=await context.newPage(),errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    const pupils=pupilChecks?.(page),results=resultsChecks?.(page),finance=financeChecks?.(page);
    const account=process.env.TAS_SA06_ACCOUNT==='1'?(await import('./account-real-browser.mjs')).accountChecks({page,accounts,call,output}):null;
    const sections=process.env.TAS_SA06_CALENDAR_CLASSES==='1'?(await import('./calendar-classes-real-browser.mjs')).sectionChecks({page,accounts,call,output,today,lessons}):null;
    const bundleUrl=api+'/board-pilot/cabinet/sa06-agenda-bundle.mjs';
    const asset=await context.request.get(bundleUrl);
    assert.equal(asset.status(),200,'Hosted asset must pass the existing strict filename whitelist');
    assert.match(asset.headers()['content-type'],/javascript/);
    const agenda=page.locator('[data-sa06-agenda="1"]');
    const url=api+'/board-pilot/cabinet/teacher.html';
    async function login(side){
      const a=accounts[side];
      await page.goto(url);
      await page.locator('#loginForm [name="email"]').fill(a.email);
      await page.locator('#loginForm [name="password"]').fill(password);
      const submit=async()=>{
        const pending=page.waitForResponse(r=>r.url()===api+'/api/v1/teacher-sessions'&&r.request().method()==='POST');
        await page.locator('#loginForm button[type="submit"]').click();return pending;
      };
      let response=await submit();
      assert.equal(response.status(),200,'Teacher session login must succeed without rate limiting');
      if((await response.json()).workspaces){await page.locator('#workspaceChoice select').selectOption(a.workspace);response=await submit();}
      assert.equal(response.status(),200);
      await page.locator('#app:not([hidden])').waitFor();
    }
    async function check(side,duration='13:00'){
      await agenda.getByRole('button',{name:'Открыть занятие: '+title[side]}).waitFor();
      assert.equal(await agenda.getByRole('button',{name:'Открыть занятие: '+title[side==='north'?'south':'north']}).count(),0);
      assert.match(await agenda.innerText(),new RegExp('12:00–'+duration));
    }
    const homework=process.env.TAS_SA06_HOMEWORK==='1'?(await import('./homework-real-browser.mjs')).homeworkChecks({page,accounts,call,output}):null;
    const library=process.env.TAS_SA06_LIBRARY==='1'?(await import('./library-real-browser.mjs')).libraryChecks({page,api,accounts,call,output}):null;
    await login('north');
    try { await check('north'); } catch(error) {
      console.log('SA06 initial state',JSON.stringify({agendaCount:await agenda.count(),legacyCount:await page.locator('.home-agenda-column').count(),errors}));
      await page.screenshot({path:output+'/sa06-initial-failed.png'});
      throw error;
    }
    const restore=page.waitForResponse(r=>r.url()===api+'/api/v1/teacher-sessions/current'&&r.request().method()==='GET');
    await page.reload();await check('north');
    assert.equal((await restore).status(),200);
    await agenda.getByRole('button',{name:'Открыть занятие: '+title.north}).focus();
    await page.keyboard.press('Enter');
    const form=page.locator('#lessonCorrectionForm');
    await form.waitFor();
    await form.locator('[name="durationMinutes"]').fill('75');
    const saved=page.waitForResponse(r=>r.url().endsWith('/correct')&&r.request().method()==='POST');
    await form.locator('button[type="submit"]').click();
    assert.equal((await saved).status(),200);
    await page.locator('#teacherNav [data-view="home"]').click();
    await check('north','13:15');
    await page.reload();await check('north','13:15');
    // The creation receipt is TeacherLessonWriteResponse.lessonId; list rows have id.
    assert.match(lessons.north.lessonId,/^[0-9a-f-]{36}$/i);
    const persisted=(await call('teacher/lessons',accounts.north.token)).find(x=>x.id===lessons.north.lessonId);
    assert.ok(persisted,'The same created lesson must survive correction and reload');
    assert.equal(persisted.participants[0].durationMinutes,75);
    const other=await call('teacher/lessons',accounts.south.token);
    assert.equal(other.some(x=>x.id===lessons.north.lessonId),false);
    assert.equal(other.find(x=>x.id===lessons.south.lessonId)?.participants[0].durationMinutes,60);
    await page.setViewportSize({width:390,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    await agenda.screenshot({path:output+'/sa06-agenda-mobile.png'});
    await page.setViewportSize({width:1348,height:926});
    if(pupils)await pupils.verifyNorth();
    if(sections)await sections.verifyNorth();
    if(homework)await homework.verifyNorth();
    if(library)await library.verifyNorth();
    if(results)await results.verifyNorth();
    if(finance)await finance.verifyNorth();
    if(account)await account.verifyNorth();
    if(process.env.TAS_SA06_STUDENT_CABINET==='1')await (await import('./student-cabinet-real-browser.mjs')).verifyStudentCabinets({context,accounts,call,api,output,errors});
    await page.locator('#logout').click();
    await page.locator('#loginScreen:not([hidden])').waitFor();
    assert.equal(await agenda.count(),0);
    if(pupils)await pupils.verifyLogout();
    if(sections)await sections.verifyLogout();
    if(homework)await homework.verifyLogout();
    if(library)await library.verifyLogout();
    if(results)await results.verifyLogout();
    if(finance)await finance.verifyLogout();
    if(account)await account.verifyLogout();
    await page.reload();await page.locator('#loginScreen:not([hidden])').waitFor();
    await login('south');await check('south');
    if(pupils)await pupils.verifySouth();
    if(sections)await sections.verifySouth();
    if(homework)await homework.verifySouth();
    if(library)await library.verifySouth();
    if(results)await results.verifySouth();
    if(finance)await finance.verifySouth();
    if(account)await account.verifySouth();
    assert.deepEqual(errors,[]);
    console.log('PASS SA06 real hosted agenda, session restore, keyboard navigation, persisted correction, mobile, logout and tenant switch');
  } finally {await browser.close();}
}
