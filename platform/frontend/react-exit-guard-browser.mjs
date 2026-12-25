import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,teacherPassword,pupilPassword,invite,pupilAssignmentId,teacherRows} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture();
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
const errors=[],nativeDialogs=[];
const posts=path=>fixture.requests.filter(r=>r.path===path&&r.method==='POST').length;
const mutations=()=>fixture.requests.filter(r=>!['GET','HEAD'].includes(r.method)&&!r.path.includes('-sessions')).length;
const assertNoPrompts=()=>assert.deepEqual(nativeDialogs,[],'no application alert, confirm, prompt or unload prompt');
async function tab(width=1440){
 const ctx=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce',serviceWorkers:'block'});
 await ctx.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort('blockedbyclient'));
 const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{nativeDialogs.push({type:d.type(),message:d.message()});void d.accept();});
 page.setDefaultTimeout(7500);return {ctx,page};
}
async function teacher(page){
 await page.goto(fixture.url+'teacher.html');
 const email=page.getByLabel('Почта преподавателя',{exact:true}),retry=page.getByRole('button',{name:'Повторить',exact:true});
 await email.or(retry).first().waitFor();if(!await email.isVisible())await retry.click();
 await email.fill('north@example.invalid');await page.getByLabel('Пароль',{exact:true}).fill(teacherPassword);
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 await chooseSelect(page.getByRole('combobox',{name:'Выберите кабинет'}),'north');
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 await page.locator('[data-cabinet-role=teacher]').waitFor();
}
async function nav(page,id){
 const button=page.locator('[data-cabinet-nav="'+id+'"]');
 if(!await button.isVisible())await page.getByRole('button',{name:'Открыть меню',exact:true}).click();
 await button.click();await page.locator('[data-cabinet-route="'+id+'"]').waitFor();
}
async function student(page){
 await page.goto(fixture.url+'student.html#invite='+invite);
 await page.getByRole('button',{name:'Принять приглашение',exact:true}).click();
 await page.getByLabel('Логин',{exact:true}).fill('synthetic.student');await page.getByLabel('Пароль',{exact:true}).fill(pupilPassword);
 await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
 await page.locator('[data-cabinet-role=student]').waitFor();
}
const signOut=page=>page.locator('.tas-cab-profile').getByRole('button',{name:'Выйти',exact:true});
const cardFor=page=>page.locator('[data-work-card="'+pupilAssignmentId+'"]');
const plannerFor=page=>page.getByRole('dialog',{name:'Добавить занятие',exact:true});
const plannerTrigger=page=>page.getByRole('button',{name:'Добавить занятие',exact:true});
const textField=dialog=>dialog.getByLabel('Название',{exact:true});
async function openPlanner(page){
 const trigger=plannerTrigger(page);await trigger.click();
 const planner=plannerFor(page);await planner.waitFor();
 await textField(planner).waitFor();return planner;
}
async function calendarDiscards(page,width){
 await nav(page,'lessons');await page.getByRole('button',{name:'Месяц',exact:true}).click();
 assert.equal(await page.getByRole('button',{name:'Месяц',exact:true}).getAttribute('aria-pressed'),'true');
 const before=mutations();
 for(const action of ['Закрыть','Отменить','Escape']){
  const planner=await openPlanner(page);
  assert.notEqual(await textField(planner).inputValue(),'Черновик '+width);
  await textField(planner).fill('Черновик '+width);
  if(action==='Закрыть'){
   const rect=await planner.boundingBox();assert.ok(rect&&rect.x>=0&&rect.y>=0&&rect.x+rect.width<=width+1,'planner fits the accessible viewport');
   // A stray click outside is not a request to discard; no system popup either.
   if(rect.y>2){await page.mouse.click(width/2,1);assert.equal(await textField(planner).inputValue(),'Черновик '+width);}
  }
  if(action==='Escape')await page.keyboard.press('Escape');
  else await planner.getByRole('button',{name:action,exact:true}).click();
  await planner.waitFor({state:'hidden'});assertNoPrompts();
  await page.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Добавить занятие');
  assert.equal(mutations(),before,'closing a draft must not submit or mutate');
 }
}
async function calendarInFlight(page){
 const planner=await openPlanner(page);
 await planner.getByRole('button',{name:'Занятие класса',exact:true}).click();
 await chooseSelect(planner.getByRole('combobox',{name:'Класс',exact:true}),'individual:'+teacherRows.north.classId);
 await textField(planner).fill('Сохранение в процессе');
 let entered,release;const started=new Promise(resolve=>entered=resolve),hold=new Promise(resolve=>release=resolve);
 const url=fixture.origin+'/api/v1/teacher/lessons';let attempts=0;
 const handle=async r=>{if(r.request().method()!=='POST')return r.continue();attempts++;entered();await hold;return r.fulfill({status:422,contentType:'application/json',body:JSON.stringify({title:'Invalid'})});};
 await page.route(url,handle);
 try{
  const before=mutations();await planner.getByRole('button',{name:'Запланировать',exact:true}).click();
  await Promise.race([started,planner.getByRole('alert').waitFor().then(()=>{throw Error('Valid synthetic planner form did not submit');})]);
  assert.equal(await planner.getByRole('button',{name:'Закрыть',exact:true}).isDisabled(),true);
  assert.equal(await planner.getByRole('button',{name:'Отменить',exact:true}).isDisabled(),true);
  await page.keyboard.press('Escape');assert.equal(await textField(planner).inputValue(),'Сохранение в процессе');
  assert.equal(attempts,1);assert.equal(mutations(),before);assertNoPrompts();
  release();await planner.getByRole('alert').waitFor();
  await planner.getByRole('button',{name:'Отменить',exact:true}).click();await planner.waitFor({state:'hidden'});
  assert.equal(attempts,1);assert.equal(mutations(),before);assertNoPrompts();
 }finally{release();await page.unroute(url,handle);}
}
try {
 const t=await tab();await teacher(t.page);
 await calendarDiscards(t.page,1440);await calendarInFlight(t.page);
 await t.page.setViewportSize({width:390,height:900});await calendarDiscards(t.page,390);
 await t.page.setViewportSize({width:1440,height:900});
 const before=mutations();await nav(t.page,'home');await t.page.getByRole('button',{name:'Создать класс',exact:true}).click();
 const classForm=t.page.getByRole('dialog',{name:'Создать класс',exact:true});await classForm.waitFor();
 await classForm.getByRole('textbox',{name:'Название класса',exact:true}).fill('Несохранённый класс');
 await t.page.keyboard.press('Escape');await classForm.waitFor({state:'hidden'});assertNoPrompts();assert.equal(mutations(),before);
 await nav(t.page,'library');const lib=t.page.locator('[data-tas-react-library]');
 await lib.getByRole('button',{name:'Шаблоны ДЗ',exact:true}).click();
 await lib.getByRole('searchbox',{name:'Поиск',exact:true}).fill('Fixture');
 await lib.getByRole('button',{name:'Создать шаблон',exact:true}).click();
 const template=t.page.getByRole('dialog',{name:'Создать шаблон',exact:true});await template.waitFor();
 await template.getByLabel('Название',{exact:true}).fill('Несохранённый шаблон');
 await template.getByRole('button',{name:'Закрыть',exact:true}).click();await template.waitFor({state:'hidden'});
 assert.equal(await lib.getByRole('searchbox',{name:'Поиск',exact:true}).inputValue(),'Fixture');assert.equal(mutations(),before);assertNoPrompts();
 await nav(t.page,'profile');
 const name=t.page.getByRole('textbox',{name:'Имя в кабинете'});await name.fill('Несохранённое имя');
 await nav(t.page,'home');await nav(t.page,'profile');assert.notEqual(await name.inputValue(),'Несохранённое имя');
 await name.fill('Несохранённое перед выходом');await signOut(t.page).click();
 await t.page.getByLabel('Почта преподавателя',{exact:true}).waitFor();assert.equal(posts('teacher-sessions/logout'),1);
 assert.equal(mutations(),before);assertNoPrompts();await t.ctx.close();

 const expired=await tab();await teacher(expired.page);await nav(expired.page,'profile');
 await expired.page.getByRole('textbox',{name:'Имя в кабинете'}).fill('Не сохранять при 401');
 await expired.page.route('**/api/v1/teacher/profile',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
 await expired.page.getByRole('button',{name:'Обновить данные',exact:true}).click();
 await expired.page.getByLabel('Почта преподавателя',{exact:true}).waitFor();assert.equal(posts('teacher-sessions/logout'),1);assertNoPrompts();await expired.ctx.close();

 const s=await tab();await student(s.page);
 const card=cardFor(s.page),input=card.getByRole('textbox',{name:'Ваш ответ'});
 await input.fill('Синтетический ответ');await card.getByRole('button',{name:'Очистить черновик'}).click();
 assert.equal(await input.inputValue(),'');assertNoPrompts();
 await card.getByRole('button',{name:'Восстановить ответ',exact:true}).click();assert.equal(await input.inputValue(),'Синтетический ответ');await nav(s.page,'files');await nav(s.page,'works');assert.equal(await input.inputValue(),'Синтетический ответ');
 let start,release;const entered=new Promise(r=>start=r),hold=new Promise(r=>release=r);
 const url=fixture.origin+'/api/v1/homework/native/submissions';let submissions=0;
 await s.page.route(url,async r=>{submissions++;start();await hold;await r.abort('failed');});
 try{
  await card.getByRole('button',{name:'Отправить ответ'}).click();await entered;
  await signOut(s.page).click();assert.equal(posts('student-sessions/logout'),0);
  await s.page.getByRole('status').filter({hasText:'Дождитесь окончания отправки ответа или вложения'}).waitFor();
  assert.equal(await input.inputValue(),'Синтетический ответ');assert.equal(await input.evaluate(el=>el.readOnly),true);
  assertNoPrompts();release();
  await card.getByRole('alert').waitFor();assert.equal(await input.inputValue(),'Синтетический ответ');assert(await input.evaluate(el=>el.readOnly));
  assert.equal(submissions,1);assert.equal(posts('homework/native/submissions'),0);assertNoPrompts();
  await signOut(s.page).click();await s.page.getByRole('button',{name:'Войти',exact:true}).waitFor();
  assert.equal(posts('student-sessions/logout'),1);assert.equal(submissions,1);assertNoPrompts();
 }finally{release();}
 await s.ctx.close();

 const unsent=await tab();await student(unsent.page);
 await cardFor(unsent.page).getByRole('textbox',{name:'Ваш ответ'}).fill('Локальный черновик');
 await signOut(unsent.page).click();await unsent.page.getByRole('button',{name:'Войти',exact:true}).waitFor();
 assert.equal(posts('student-sessions/logout'),2);assertNoPrompts();await unsent.ctx.close();

 const studentExpired=await tab();await student(studentExpired.page);
 await cardFor(studentExpired.page).getByRole('textbox',{name:'Ваш ответ'}).fill('Истёкшая сессия');
 await studentExpired.page.route('**/student-sessions/current',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
 await studentExpired.page.route('**/api/v1/homework/native/assignments',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
 await studentExpired.page.getByRole('button',{name:'Обновить',exact:true}).click();
 await studentExpired.page.getByRole('button',{name:'Войти',exact:true}).waitFor();assert.equal(posts('student-sessions/logout'),2);
 await studentExpired.ctx.close();
 assertNoPrompts();assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);
 console.log('PASS browser-confirm-free calendar cancellation on desktop/mobile, mounted save guard, teacher class/library/profile, student clear/route/busy/logout, forced 401 and zero fixture mutations on discard');
}finally{await browser.close();await fixture.close();}
