import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,teacherRows} from './react-integration-fixture.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),errors=[],verified=[];
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--disable-dev-shm-usage']});
const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce'});
await ctx.addCookies([{name:'qa_teacher',value:'north',url:fixture.origin,httpOnly:true}]);
await ctx.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort('blockedbyclient'));
const page=await ctx.newPage();page.setDefaultTimeout(7500);page.on('pageerror',err=>errors.push(err.message));
const shell=page.locator('[data-tas-react-shell][data-cabinet-role=teacher]');
const btn=(root,name)=>root.getByRole('button',{name,exact:typeof name==='string'});
const heading=(name,root=page)=>root.getByRole('heading',{name,exact:true});
const dialog=(name)=>page.getByRole('dialog',{name,exact:true});
async function open(id,ready){
 const nav=page.locator('[data-cabinet-nav="'+id+'"]');
 if(!await nav.isVisible())await btn(page,'Открыть меню').click();
 await nav.click();
 await page.locator('[data-cabinet-route="'+id+'"]').waitFor();await heading(ready).first().waitFor();
}
async function fit(label,modal=undefined){
 assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),label+' overflows viewport');
 if(modal){
  const box=await modal.boundingBox(),vw=page.viewportSize();
  assert.ok(box&&box.x>=0&&box.y>=0&&box.x+box.width<=vw.width+1&&box.y+box.height<=vw.height+1,label+' dialog exceeds viewport');
  assert.ok(await modal.evaluate(el=>el.scrollWidth<=el.clientWidth+1),label+' dialog horizontally overflows');
 }
}
async function closeEscape(modal){await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});}
try {
 await page.goto(fixture.url+'teacher.html');
 const retry=btn(page,'Повторить');await shell.or(retry).first().waitFor();if(await retry.isVisible())await retry.click();await shell.waitFor();
 const before=fixture.requests.filter(r=>r.path.startsWith('teacher/')&&r.method!=='GET').length;
 for(const width of [1440,768,390,320]){
  await page.setViewportSize({width,height:900});
  await open('overview','Мои классы');await fit('Classes@'+width);
  const cta=btn(page,'+ Создать класс');await cta.click();const choice=dialog('Создать класс');await choice.waitFor();await fit('Class selector@'+width,choice);
  await btn(choice,/^Индивидуальный/).click();const solo=dialog('Создать индивидуальный класс');await solo.waitFor();
  await solo.getByLabel('Название класса',{exact:true}).fill('Синтетическое занятие');await fit('Individual class form@'+width,solo);
  await btn(solo,/К выбору формата/).click();await choice.waitFor();await btn(choice,/^Групповой/).click();
  const group=dialog('Создать групповой класс');await group.waitFor();await fit('Group class form@'+width,group);await closeEscape(group);
  await open('students','Ученики');await fit('Students@'+width);await btn(page,'Открыть карточку').first().click();await heading(teacherRows.north.pupil).waitFor();
  await btn(page,'Редактировать профиль').click();const editor=dialog('Редактирование ученика');await fit('Student edit@'+width,editor);await closeEscape(editor);
  await open('report','Аналитика и финансы');await fit('Analytics@'+width);
  await open('invoices','Счета учеников');
  await btn(page,'Новый счёт').click();const invoice=dialog('Новый счёт');await fit('Invoice@'+width,invoice);await closeEscape(invoice);
  await open('subscriptions','Абонементы');
  await btn(page,'Настроить абонемент').first().click();const subscription=dialog('Настроить абонемент');await fit('Subscription@'+width,subscription);await closeEscape(subscription);
  await open('profile','Профиль');await fit('Profile@'+width);
  const tabs=page.getByRole('navigation',{name:'Разделы профиля',exact:true});
  for(const name of ['Уведомления','Реквизиты','Пароль']){
   await btn(tabs,name).click();await fit('Profile '+name+'@'+width);
   assert.equal(await page.getByRole('navigation',{name:'Связанные разделы',exact:true}).count(),0,'unrelated shortcuts must not clutter settings');
  }
  await open('workspaceAccess','Доступ команды');await btn(page,'Создать приглашение').waitFor();await fit('Team access@'+width);
  await open('home','День учителя');await page.locator('[data-home-action=lesson]').first().click();await page.locator('[data-tas-react-lesson-journal]').waitFor();await fit('Journal@'+width);
  const history=page.locator('details.tas-lj-history');if(await history.count()){assert.equal(await history.evaluate(el=>el.open),false);await history.locator('summary').click();assert.equal(await history.evaluate(el=>el.open),true);}
  verified.push(width);
 }
 assert.equal(fixture.requests.filter(r=>r.path.startsWith('teacher/')&&r.method!=='GET').length,before,'read-only UI sweep never submits');assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);
 console.log('PASS secondary cabinet 4 widths '+verified.join('/')+' px: class format back/cancel, student edit, finance, invoice, subscription, profile settings, team access, journal; no teacher writes.');
}finally{await ctx.close();await browser.close();await fixture.close();}
