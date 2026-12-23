import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,teacherPassword,pupilPassword,invite,pupilAssignmentId} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(), browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--disable-dev-shm-usage']});
const errors=[];const posts=path=>fixture.requests.filter(r=>r.path===path&&r.method==='POST').length;
async function tab(){const ctx=await browser.newContext({viewport:{width:1440,height:900},reducedMotion:'reduce'});await ctx.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort('blockedbyclient'));const page=await ctx.newPage();page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(7500);return {ctx,page};}
async function teacher(page){await page.goto(fixture.url+'teacher.html');const email=page.getByLabel('Почта преподавателя',{exact:true});await Promise.race([email.waitFor(),page.getByRole('button',{name:'Повторить',exact:true}).waitFor()]);if(!await email.isVisible())await page.getByRole('button',{name:'Повторить',exact:true}).click();await email.fill('north@example.invalid');await page.getByLabel('Пароль',{exact:true}).fill(teacherPassword);await page.getByRole('button',{name:'Войти',exact:true}).click();await chooseSelect(page.getByRole('combobox',{name:'Выберите кабинет'}),'north');await page.getByRole('button',{name:'Войти',exact:true}).click();await page.locator('[data-cabinet-role=teacher]').waitFor();}
const dialogAnswer=(page,expected,accept)=>{return new Promise(resolve=>page.once('dialog',async d=>{assert.match(d.message(),expected);await (accept?d.accept():d.dismiss());resolve();}));};
async function nav(page,id){await page.locator('[data-cabinet-nav="'+id+'"]').click();await page.locator('[data-cabinet-route="'+id+'"]').waitFor();}
async function student(page){await page.goto(fixture.url+'student.html#invite='+invite);await page.getByRole('button',{name:'Принять приглашение',exact:true}).click();await page.getByLabel('Логин',{exact:true}).fill('synthetic.student');await page.getByLabel('Пароль',{exact:true}).fill(pupilPassword);await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();await page.locator('[data-cabinet-role=student]').waitFor();}
const signOut=page=>page.locator('.tas-cab-profile').getByRole('button',{name:'Выйти',exact:true});
try {
 const t=await tab();await teacher(t.page);await nav(t.page,'profile');
 const name=t.page.getByRole('textbox',{name:'Имя в кабинете'});await name.fill('Несохранённое имя');
 let answer=dialogAnswer(t.page,/несохранённый ввод/i,false);await signOut(t.page).click();await answer;
 assert.equal(posts('teacher-sessions/logout'),0);assert.equal(await name.inputValue(),'Несохранённое имя');assert.equal(await t.page.locator('[data-cabinet-route=profile]').count(),1);
 answer=dialogAnswer(t.page,/несохранённый ввод/i,true);await signOut(t.page).click();await answer;
 await t.page.getByLabel('Почта преподавателя',{exact:true}).waitFor();assert.equal(posts('teacher-sessions/logout'),1);await t.ctx.close();
 const expired=await tab();await teacher(expired.page);await nav(expired.page,'profile');await expired.page.getByRole('textbox',{name:'Имя в кабинете'}).fill('Не сохранять при 401');
 let nativePrompts=0;expired.page.on('dialog',d=>{nativePrompts++;void d.dismiss();});
 await expired.page.route('**/api/v1/teacher/profile',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
 await expired.page.getByRole('button',{name:'Обновить данные',exact:true}).click();await expired.page.getByLabel('Почта преподавателя',{exact:true}).waitFor();assert.equal(nativePrompts,0);assert.equal(posts('teacher-sessions/logout'),1);await expired.ctx.close();
 const s=await tab();await student(s.page);const card=s.page.locator('[data-work-card="'+pupilAssignmentId+'"]'),input=card.getByRole('textbox',{name:'Ваш ответ'});await input.fill('Синтетический ответ');
 answer=dialogAnswer(s.page,/очистить несохранённый/i,false);await card.getByRole('button',{name:'Очистить черновик'}).click();await answer;assert.equal(await input.inputValue(),'Синтетический ответ');
 answer=dialogAnswer(s.page,/очистить несохранённый/i,true);await card.getByRole('button',{name:'Очистить черновик'}).click();await answer;assert.equal(await input.inputValue(),'');
 await input.fill('Синтетический ответ');await nav(s.page,'files');answer=dialogAnswer(s.page,/несохранённые ответы/i,false);await signOut(s.page).click();await answer;
 assert.equal(posts('student-sessions/logout'),0);await nav(s.page,'works');assert.equal(await input.inputValue(),'Синтетический ответ');
 let start,release;const entered=new Promise(r=>start=r),hold=new Promise(r=>release=r);
 const url=fixture.origin+'/api/v1/homework/native/submissions';await s.page.route(url,async r=>{start();await hold;await r.abort('failed');});
 await card.getByRole('button',{name:'Отправить ответ'}).click();await entered;
 answer=dialogAnswer(s.page,/ещё отправляется/i,true);await signOut(s.page).click();await answer;assert.equal(posts('student-sessions/logout'),0);release();
 await card.getByRole('alert').waitFor();assert.equal(await input.inputValue(),'Синтетический ответ');assert(await input.evaluate(el=>el.readOnly));
 answer=dialogAnswer(s.page,/отправка ответа не подтверждена/i,false);await signOut(s.page).click();await answer;assert.equal(posts('student-sessions/logout'),0);
 answer=dialogAnswer(s.page,/отправка ответа не подтверждена/i,true);await signOut(s.page).click();await answer;
 await s.page.getByRole('button',{name:'Войти',exact:true}).waitFor();assert.equal(posts('student-sessions/logout'),1);assert.equal(posts('homework/native/submissions'),0);await s.ctx.close();
 const unsent=await tab();await student(unsent.page);await unsent.page.locator('[data-work-card="'+pupilAssignmentId+'"]').getByRole('textbox',{name:'Ваш ответ'}).fill('Локальный черновик');
 answer=dialogAnswer(unsent.page,/несохранённые ответы/i,true);await signOut(unsent.page).click();await answer;
 await unsent.page.getByRole('button',{name:'Войти',exact:true}).waitFor();assert.equal(posts('student-sessions/logout'),2);await unsent.ctx.close();
 const studentExpired=await tab();await student(studentExpired.page);await studentExpired.page.locator('[data-work-card="'+pupilAssignmentId+'"]').getByRole('textbox',{name:'Ваш ответ'}).fill('Истёкшая сессия');
 let studentPrompts=0;studentExpired.page.on('dialog',d=>{studentPrompts++;void d.dismiss();});
 await studentExpired.page.route('**/student-sessions/current',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
 await studentExpired.page.route('**/api/v1/homework/native/assignments',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
 await studentExpired.page.getByRole('button',{name:'Обновить',exact:true}).click();
 await studentExpired.page.getByRole('button',{name:'Войти',exact:true}).waitFor();assert.equal(studentPrompts,0);assert.equal(posts('student-sessions/logout'),2);await studentExpired.ctx.close();
  assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);console.log('PASS canonical teacher dirty logout cancel/confirm and forced 401 no guard; student clear cancel/confirm, unsent preserved across routes, sending blocked, uncertain exit cancel/confirm, explicit unsent logout, forced student 401, no real writes');
}finally{await browser.close();await fixture.close();}
