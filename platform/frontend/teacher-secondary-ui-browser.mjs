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
  const lanes=page.locator('.tcl-lanes>.tas-classes-lane');
  await lanes.first().waitFor();assert.deepEqual(await lanes.evaluateAll(rows=>rows.map(r=>r.dataset.classFormat)),['individual','pair']);
  const boxes=await lanes.evaluateAll(rows=>rows.map(r=>{const box=r.getBoundingClientRect();return {x:box.x,y:box.y}}));
  if(width===1440){assert.ok(boxes[0].x<boxes[1].x);assert.ok(Math.abs(boxes[0].y-boxes[1].y)<2);}
  else if(width<=768){assert.ok(boxes.every(box=>Math.abs(box.x-boxes[0].x)<2));assert.ok(boxes[0].y<boxes[1].y);}
  const classCard=page.locator('.tas-class-card').filter({has:btn(page,'Открыть: '+teacherRows.north.className)});assert.equal(await classCard.count(),1);
  const cardBox=await classCard.boundingBox();assert.ok(cardBox&&cardBox.height>=165,'approved C3-B card height');
  assert.equal(await classCard.getByRole('button').count(),1,'one actionable Open per card');
  await btn(classCard,'Открыть: '+teacherRows.north.className).click();const classDetail=page.locator('section.tas-class-detail');
  await heading(teacherRows.north.className,classDetail).waitFor();await fit('Class detail@'+width);
  assert.equal(await dialog(teacherRows.north.className).count(),0,'class is a page, not a dialog');
  assert.ok(await classDetail.evaluate(el=>el.clientWidth>=el.parentElement.clientWidth-48&&el.scrollWidth<=el.clientWidth+1),'page occupies the cabinet content width');
  await btn(classDetail,'К списку классов').click();await heading('Мои классы').waitFor();
  const cta=btn(page,'+ Создать класс');await cta.click();const form=dialog('Создать класс');await form.waitFor();await fit('Class form@'+width,form);
  assert.ok(await form.locator('.tas-form-heading svg').evaluate(svg=>svg.getBoundingClientRect().width>=22));
  await form.getByLabel('Название класса',{exact:true}).fill('Синтетическое занятие');
  await btn(form,'60 мин').click();await btn(form,'За месяц').click();
  await btn(form,'Групповой').click();await form.getByLabel('Количество мест',{exact:true}).waitFor();
  assert.equal(await form.getByLabel('Название класса',{exact:true}).inputValue(),'Синтетическое занятие');
  assert.equal(await btn(form,'60 мин').getAttribute('aria-pressed'),'true');
  assert.equal(await btn(form,'За месяц').getAttribute('aria-pressed'),'true');
  await fit('Group class form@'+width,form);await closeEscape(form);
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
  }
  await open('workspaceAccess','Доступ команды');await btn(page,'Создать приглашение').waitFor();await fit('Team access@'+width);
  await open('home',/^(?:Доброе утро|Добрый день|Добрый вечер|Доброй ночи)/);await page.locator('[data-home-action=mark-lesson]').first().click();await page.locator('[data-tas-react-lesson-journal]').waitFor();await fit('Journal@'+width);
  await page.getByRole('heading',{name:'История занятия',exact:true}).waitFor();
  verified.push(width);
 }
 assert.equal(fixture.requests.filter(r=>r.path.startsWith('teacher/')&&r.method!=='GET').length,before,'read-only UI sweep never submits');assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);
 console.log('PASS secondary cabinet 4 widths '+verified.join('/')+' px: unified class format/price/cancel, student edit, finance, invoice, subscription, profile settings, team access, journal; no teacher writes.');
}finally{await ctx.close();await browser.close();await fixture.close();}
