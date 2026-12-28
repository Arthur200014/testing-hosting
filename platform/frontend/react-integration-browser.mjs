import {scheduleDateValue} from './schedule-field-browser-helpers.mjs';
import {chooseSelect,selectValue} from "./select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {pathToFileURL} from 'node:url';
import {makeIntegrationFixture,clickCabinetNav,teacherRows,invite,pupilPassword,teacherPassword,pupilAssignmentId,reviewTitle,refreshedTitle}
 from './react-integration-fixture.mjs';
import { checkClassCatalog } from './src/cabinet/teacher/classes/class-statistics-browser.mjs';

const require=createRequire(import.meta.url);
const {chromium}=require(process.env.TAS_PLAYWRIGHT||'playwright');
const desktop={width:1440,height:900};
const launch=process.env.TAS_CHROMIUM||undefined;
const report=[];
const fixture=await makeIntegrationFixture();
const browser=await chromium.launch({executablePath:launch,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[],unexpected=[],blockedFonts=[],dialogs=[];
function n(match){return fixture.requests.filter(match).length;}
function posts(path){return n(r=>r.path===path&&r.method==='POST');}
async function tab(app=fixture){
 const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:desktop,reducedMotion:'reduce',serviceWorkers:'block'});
 await context.route('**/*',route=>{
  const u=new URL(route.request().url());
  if(u.origin===app.origin)return route.continue();
  if(['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))blockedFonts.push(u.hostname);
  else unexpected.push(u.hostname);
  return route.abort('blockedbyclient');
 });
 const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',e=>errors.push(e.message));page.on('dialog',d=>{dialogs.push(d.type());void d.dismiss();});
 return {context,page};
}
const shell=(page,role)=>page.locator('[data-tas-react-shell][data-cabinet-role="'+role+'"]');
const home=page=>page.locator('[data-tas-react-teacher-home]');
const opened=page=>page.locator('dialog[open]');
async function goto(page,route){
 await clickCabinetNav(page,route);
 await page.locator('[data-tas-react-shell][data-cabinet-route="'+route+'"]').waitFor();
}
async function noOverflow(page,width){
 await page.setViewportSize({width,height:900});
 const fits=await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1);
 assert.ok(fits,'document horizontally overflows viewport '+width);
}
async function assertShellGeometry(page,role) {
 try{
  for(const width of [1440,2047]){
   await page.setViewportSize({width,height:900});
   const geometry=await shell(page,role).evaluate(el=>{
    const sidebar=el.querySelector('.tas-cab-sidebar'),main=el.querySelector('.tas-cab-main'),
      icon=el.querySelector('.tas-cab-nav .tas-cab-icon'),skip=el.querySelector('.tas-cab-skip');
    return {display:getComputedStyle(el).display,sidebar:sidebar.getBoundingClientRect().toJSON(),
      main:main.getBoundingClientRect().toJSON(),icon:icon.getBoundingClientRect().toJSON(),
      skip:skip.getBoundingClientRect().toJSON(),menu:getComputedStyle(el.querySelector('.tas-cab-menu')).display};
   });
   assert.equal(geometry.display,'grid',role+' desktop shell grid at '+width);
   assert.ok(geometry.sidebar.width>=220&&geometry.sidebar.width<=228&&geometry.main.left>geometry.sidebar.right&&
     Math.abs(geometry.main.top-geometry.sidebar.top)<2,role+' desktop sidebar and main must be side-by-side at '+width);
   assert.ok(Math.abs(geometry.icon.width-18)<1&&Math.abs(geometry.icon.height-18)<1,role+' desktop icon must be 18x18');
   assert.ok(geometry.skip.bottom<=0,role+' skip link must stay hidden until focused');
   assert.equal(geometry.menu,'none',role+' desktop menu toggle hidden');
  }
  await page.setViewportSize({width:390,height:900});
  const mobile=shell(page,role);
  assert.equal(await mobile.evaluate(el=>getComputedStyle(el).display),'grid',role+' mobile shell layout');
  await page.setViewportSize({width:320,height:480});
  const pane=mobile.locator('[data-tas-cabinet-scroll]');
  const documentScroll=()=>page.evaluate(()=>({top:window.scrollY,height:document.documentElement.scrollHeight,viewport:innerHeight}));
  const sidebarTop=await mobile.locator('.tas-cab-sidebar').evaluate(node=>node.getBoundingClientRect().top);
  const clipped=await pane.boundingBox();
  assert.ok(clipped&&clipped.height>160,role+' short mobile viewport still shows a usable work area');
  await page.mouse.move(clipped.x+clipped.width/2,clipped.y+clipped.height/2);
  await page.mouse.wheel(0,220);
  await page.waitForFunction(()=>document.querySelector('[data-tas-cabinet-scroll]').scrollTop>0);
  const doc=await documentScroll();
  assert.ok(doc.top===0&&doc.height<=doc.viewport+1,role+' scrolling stays inside the work area');
  assert.equal(await mobile.locator('.tas-cab-sidebar').evaluate(node=>node.getBoundingClientRect().top),sidebarTop,role+' mobile header remains stable');
  await pane.evaluate(el=>{el.scrollTop=0;});
  await page.setViewportSize({width:390,height:900});
  await mobile.locator('.tas-cab-sidebar-body').waitFor({state:'hidden'});
  assert.equal(await mobile.locator('.tas-cab-sidebar-body').isVisible(),false,role+' mobile navigation starts collapsed');
  const menu=mobile.getByRole('button',{name:'Открыть меню',exact:true});await menu.click();
  await page.locator('[data-tas-react-shell][data-menu-open=true]').waitFor();
  await mobile.locator('.tas-cab-nav').waitFor();
  assert.ok(await mobile.locator('.tas-cab-nav').isVisible(),role+' menu opens on mobile');
  const icon=await mobile.locator('.tas-cab-nav .tas-cab-icon').first().boundingBox();
  assert.ok(icon&&Math.abs(icon.width-18)<1&&Math.abs(icon.height-18)<1,role+' mobile icon must be 18x18');
  await mobile.getByRole('button',{name:'Свернуть меню',exact:true}).click();
  await page.locator('[data-tas-react-shell][data-menu-open=false]').waitFor();
  await mobile.locator('.tas-cab-sidebar-body').waitFor({state:'hidden'});
 }finally{await page.setViewportSize(desktop);}
}
async function sensitive(page){
 assert.ok(await page.evaluate(()=>[...Object.values(localStorage),...Object.values(sessionStorage)].every(v=>
   !v.includes('synthetic-qa-')&&!v.includes('synthetic-teacher-pass')&&!v.includes('synthetic-pupil-pass')&&!v.includes('acf124e9acf124e9'))));
}
async function signTeacher(page,side,{wrong=false}={}){
 await page.getByLabel('Почта преподавателя',{exact:true}).fill(side+'@example.invalid');
 await page.getByLabel('Пароль',{exact:true}).fill(wrong?'incorrect-synthetic':teacherPassword);
 await page.getByRole('button',{name:'Войти',exact:true}).click();
}
async function appearanceOf(page,{theme='copper',pair='tall',finish='marble'}={}){
 await page.getByRole('button',{name:'Оформление',exact:true}).click();
 const pane=page.getByRole('dialog',{name:'Оформление'});
 await chooseSelect(pane.getByRole('combobox',{name:'Цветовая тема'}), theme);
 await chooseSelect(pane.getByRole('combobox',{name:'Шрифты'}), pair);
 await chooseSelect(pane.getByRole('combobox',{name:'Отделка'}), finish);
 await pane.getByRole('button',{name:'Готово'}).click();
 const frame=page.locator('[data-tas-appearance]');
 assert.equal(await frame.getAttribute('data-theme-id'),theme);
 assert.equal(await frame.getAttribute('data-font-pair-id'),pair);
 assert.equal(await frame.getAttribute('data-finish'),finish);
 return tokens(frame);
}
async function tokens(locator){
 return locator.evaluate(el=>{
  const style=getComputedStyle(el);
  return Object.fromEntries(['--tas-ink','--tas-dialog','--tas-font','--tas-font-heading'].map(key=>[key,style.getPropertyValue(key).trim()]));
 });
}
async function assertTheme(locator,expected){
 const observed=await tokens(locator);
 assert.ok(Object.values(observed).every(Boolean),'real component has missing theme variables');
 assert.deepEqual(observed,expected);
}
async function teacherPass(page){
 await page.goto(fixture.url+'teacher.html');
 await page.getByRole('heading',{name:'Не удалось восстановить вход'}).waitFor();
 await page.getByRole('button',{name:'Повторить',exact:true}).click();
 await page.getByLabel('Почта преподавателя',{exact:true}).waitFor();
 assert.equal(n(r=>r.path.startsWith('teacher/')),0,'protected reads before authentication');
 assert.equal(await page.locator('#app,#loginForm').count(),0,'legacy teacher owner survived React admission');
 await signTeacher(page,'north',{wrong:true});await page.getByRole('alert').waitFor();
 assert.equal(await page.getByLabel('Пароль',{exact:true}).inputValue(),'');
 await signTeacher(page,'north');
 const select=page.getByRole('combobox',{name:'Выберите кабинет'});
 await select.waitFor();await chooseSelect(select, 'north');
 assert.equal(await select.getAttribute('role'),'combobox');
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 await shell(page,'teacher').waitFor();await home(page).waitFor();
 assert.equal(await shell(page,'teacher').count(),1);
 await assertShellGeometry(page,'teacher');
 assert.ok(await page.context().cookies().then(rows=>rows.some(c=>c.name==='qa_teacher'&&c.httpOnly)));
 await sensitive(page);report.push('Teacher: canonical preflight → restore retry → rejected login → real workspace picker → single ready root');
 const teacherTheme=await appearanceOf(page);
 await home(page).getByRole('heading',{name:new RegExp(teacherRows.north.teacher)}).waitFor();
 assert.ok(await home(page).locator('.th-hero-mark svg').evaluate(e=>e.getBoundingClientRect().width>=80),'large Home brand mark must not inherit sidebar glyph size');
 const subscriptions=home(page).getByRole('region',{name:'Кто должен оплатить'});
 await subscriptions.getByText('Абонемент исчерпан',{exact:true}).waitFor();
 await subscriptions.getByRole('button',{name:'Открыть класс',exact:true}).click();
 await page.getByRole('heading',{name:teacherRows.north.className,exact:true}).waitFor();
 await goto(page,'home');
 await home(page).getByRole('button',{name:'Создать класс',exact:true}).click();
 const createClass=opened(page);await createClass.getByRole('heading',{name:'Создать класс',exact:true}).waitFor();
 await createClass.getByRole('button',{name:'Индивидуальный',exact:true}).waitFor();
 await page.keyboard.press('Escape');await createClass.waitFor({state:'hidden'});
 await goto(page,'home');
 report.push('Home: authenticated teacher name, actual due-package class and real class creation dialog (no write)');

 await goto(page,'homework');
 await page.getByRole('tab',{name:'Наборы',exact:true}).click();
 await goto(page,'home');
 const line=home(page).getByRole('region',{name:'Работы на проверку'}).getByRole('listitem').filter({hasText:reviewTitle});
 await line.getByRole('button',{name:'Проверить',exact:true}).click();
 await opened(page).getByText(reviewTitle,{exact:true}).first().waitFor();
 await opened(page).getByText('Точный ответ участника на проверку',{exact:true}).waitFor();
 assert.equal(await opened(page).getByText('Другой участник группы',{exact:true}).count(),0,'review opened the wrong member in the same assignment batch');
 assert.equal(posts('teacher/homework/native/grades'),0);
 await assertTheme(opened(page),teacherTheme);
 report.push('Teacher Home: grouped review opens the exact member, off the current catalog tab, with current theme');
 await opened(page).getByRole('button',{name:'Закрыть',exact:true}).click();
 await goto(page,'home');
 await home(page).getByRole('button',{name:'Следующий день',exact:true}).click();
 const focus=home(page).getByRole('region',{name:'Расписание'}).locator('[data-home-select="'+teacherRows.north.nextLessonId+'"]');
 await focus.waitFor();await page.waitForFunction(id=>{const e=document.querySelector('[data-home-select="'+id+'"]');return /12:00[\s–-]*13:00/.test(e?.innerText??'');},teacherRows.north.nextLessonId);
 fixture.installNextData();
 const from=fixture.requests.length;
 const update=page.getByRole('button',{name:'Обновить данные',exact:true});
 await update.click();
 await page.waitForFunction(id=>{const e=document.querySelector('[data-home-select="'+id+'"]');return /14:30[\s–-]*15:30/.test(e?.innerText??'');},teacherRows.north.nextLessonId);
 await home(page).getByRole('region',{name:'Работы на проверку'}).getByText(refreshedTitle,{exact:true}).waitFor();
 await update.waitFor();
 const reads=fixture.requests.slice(from).filter(r=>r.method==='GET');
 assert.equal(reads.filter(r=>r.path==='teacher/homework/native/assignments').length,1);
 const selectedReads=reads.filter(r=>r.path==='teacher/lessons');
 assert.equal(selectedReads.length,2,'today homework roster and viewed day read exactly once');
 const windows=selectedReads.map(read=>new URLSearchParams(read.query));
 assert.deepEqual(windows.map(window=>Date.parse(window.get('from'))).sort((a,b)=>a-b),[fixture.today,fixture.tomorrow].map(day=>Date.parse(day+'T00:00:00+03:00')),'wrong Moscow days after explicit refresh');
 for(const window of windows)assert.equal(Date.parse(window.get('to'))-Date.parse(window.get('from')),86400000,'wrong Moscow day window');
 report.push('Home regressions: exact off-page review opens after Templates; refresh reads today roster and active Moscow day and assignments once');

 await home(page).getByRole('button',{name:'Запланировать урок'}).click();
 const planner=opened(page);
 await planner.getByRole('heading',{name:'Добавить занятие'}).waitFor();
 await assertTheme(planner,teacherTheme);
 await planner.getByRole('button',{name:'Разовое занятие',exact:true}).click();
 await planner.getByLabel('Название',{exact:true}).fill('Синтетический несохранённый урок');
 assert.equal(await scheduleDateValue(planner,'Дата'),fixture.tomorrow);
 const beforeCancel=posts('teacher/lessons');await page.keyboard.press('Escape');
 await planner.waitFor({state:'hidden'});
 assert.equal(posts('teacher/lessons'),beforeCancel);
 await goto(page,'home');
 const saved=home(page).getByRole('region',{name:'Расписание'}).locator('[data-home-action=class][data-home-class="'+teacherRows.north.classId+'"]');
 await saved.waitFor();assert.equal(await saved.getAttribute('data-home-class-kind'),'individual');
 await saved.click();
 await page.getByRole('heading',{name:teacherRows.north.className,exact:true}).waitFor();
 await goto(page,'home');
 await home(page).getByRole('region',{name:'Расписание'}).locator('[data-home-select="'+teacherRows.north.nextLessonId+'"]').click();
 await home(page).locator('[data-home-action=mark-lesson]').click();
 await page.locator('[data-tas-react-lesson-journal]').getByRole('heading',{name:teacherRows.north.className,exact:true}).waitFor();
 const beforeEdit=n(r=>r.path.startsWith('teacher/lessons')&&r.method!=='GET');
 await page.locator('[data-lj-correct]').click();
 const savedEditor=page.getByRole('dialog',{name:'Занятие + ДЗ'});
 await savedEditor.waitFor();await assertTheme(savedEditor,teacherTheme);
 assert.ok((await savedEditor.getByLabel('Дата и время',{exact:true}).inputValue()).startsWith(fixture.tomorrow+'T14:30'),'journal must edit the selected saved lesson');
 await chooseSelect(savedEditor.getByRole('combobox',{name:'Посещаемость',exact:true}), 'Absent');
 await savedEditor.getByRole('button',{name:'Отмена',exact:true}).click();
 await savedEditor.waitFor({state:'hidden'});
 assert.equal(n(r=>r.path.startsWith('teacher/lessons')&&r.method!=='GET'),beforeEdit);
 const correctionPath='teacher/lessons/'+teacherRows.north.nextLessonId+'/correct';
 await page.locator('[data-lj-correct]').click();
 await chooseSelect(savedEditor.getByRole('combobox',{name:'Посещаемость',exact:true}), 'Present');
 await savedEditor.getByText('Индивидуальные параметры',{exact:true}).click();
 const duration=savedEditor.getByRole('spinbutton',{name:'Продолжительность, мин',exact:true});
 await duration.fill('0');
 assert.equal(await duration.evaluate(el=>el.validity.rangeUnderflow),true);
 await savedEditor.getByRole('button',{name:'Сохранить исправления',exact:true}).click();
 assert.equal(posts(correctionPath),0);
 await duration.fill('60');
 await savedEditor.getByRole('button',{name:'Сохранить исправления',exact:true}).click();
 await page.getByText('Исправления сохранены.',{exact:true}).waitFor();
 assert.equal(posts(correctionPath),1);
 const people=page.getByRole('region',{name:'Участники',exact:true});
 assert.equal(await people.getByText('Присутствовали 1 из 1',{exact:true}).count(),0,'single participant status must not be duplicated');
 await people.getByRole('listitem').filter({hasText:teacherRows.north.pupil}).getByText('Присутствовал',{exact:true}).waitFor();
 await page.locator('.tas-lj-header').getByText(/· 60 мин$/).waitFor();
 report.push('Teacher: real saved lesson, theme/cancel/validation, exact Moscow-time attendance correction persists with one write');
 await goto(page,'profile');
 const nameField=page.getByRole('textbox',{name:'Имя в кабинете'});
 await nameField.fill('Синтетический черновик');
 const node=await nameField.elementHandle();
 const profileTheme=await appearanceOf(page,{theme:'jade',pair:'tall',finish:'glass'});
 assert.notEqual(profileTheme['--tas-ink'],teacherTheme['--tas-ink']);
 await assertTheme(page.getByRole('region',{name:'Профиль преподавателя'}),profileTheme);
 assert.ok(await node.evaluate(el=>el.isConnected&&el.value==='Синтетический черновик'));
 assert.equal(await page.locator('[data-tas-topography]').count(),1);
 assert.equal(await page.locator('[data-tas-topography]').getAttribute('data-running'),'false');
 assert.equal(await page.locator('canvas[data-tas-liquid]').count(),0);
 await page.getByRole('button',{name:'Отменить',exact:true}).click();
 assert.equal(await nameField.inputValue(),teacherRows.north.teacher);
 const beforeName=n(r=>r.method==='PATCH'&&r.path==='teacher/profile');
 await nameField.fill('Fixture Renamed Teacher');await page.getByRole('button',{name:'Сохранить',exact:true}).click();
 await page.getByText('Имя сохранено.',{exact:true}).waitFor();
 assert.equal(n(r=>r.method==='PATCH'&&r.path==='teacher/profile'),beforeName+1);
 await page.getByRole('button',{name:'Уведомления',exact:true}).click();
 await page.getByRole('checkbox',{name:'Занятие начнётся в ближайшие 30 минут'}).check();
 await page.getByRole('button',{name:'Сохранить напоминания'}).click();
 await page.getByText('Напоминания сохранены.',{exact:true}).waitFor();
 assert.equal(n(r=>r.method==='PATCH'&&r.path==='teacher/profile/settings/reminders'),1);
 await page.getByRole('button',{name:'Реквизиты',exact:true}).click();
 const pay=page.getByRole('region',{name:'Реквизиты для оплаты',exact:true});
 await pay.getByLabel('Получатель',{exact:true}).fill('Fixture Recipient');
 await pay.getByLabel('Банк получателя',{exact:true}).fill('Fixture Bank');
 const payUrl=pay.getByLabel('Ссылка на оплату',{exact:true});
 await payUrl.fill('http://bank.example.invalid/pay');
 await pay.getByRole('button',{name:'Сохранить реквизиты',exact:true}).click();
 await page.getByRole('alert').filter({hasText:/HTTPS-ссылку/}).waitFor();
 assert.equal(n(r=>r.method==='PATCH'&&r.path==='teacher/profile/settings/payment-details'),0);
 await payUrl.fill('https://bank.example.invalid/pay');
 await pay.getByRole('button',{name:'Сохранить реквизиты',exact:true}).click();
 await page.getByText('Реквизиты сохранены.',{exact:true}).waitFor();
 await pay.getByRole('button',{name:'Очистить реквизиты',exact:true}).click();
 await page.getByRole('dialog',{name:'Очистить сохранённые реквизиты?'}).getByRole('button',{name:'Отменить',exact:true}).click();
 assert.equal(posts('teacher/profile/settings/payment-details/clear'),0);
 await pay.getByRole('button',{name:'Очистить реквизиты',exact:true}).click();
 await page.getByRole('dialog',{name:'Очистить сохранённые реквизиты?'}).getByRole('button',{name:'Очистить',exact:true}).click();
 await page.getByText('Реквизиты очищены.',{exact:true}).waitFor();
 assert.equal(posts('teacher/profile/settings/payment-details/clear'),1);
 assert.equal(n(r=>r.method==='PATCH'&&r.path==='teacher/profile/settings/payment-details'),1);
 for(const width of [320,390,1440])await noOverflow(page,width);
 report.push('Teacher nested: planner draft/cancel w/o write; appearance keeps profile input; profile + reminders persist once at 320/390/1440');

 if(process.env.TAS_DIMENSION_CASES==='1')await dimensionCases(page);
 await teacherRoleBoundary(page);
}
async function dimensionCases(page){
 const {checkDimension}=await import('./src/cabinet/teacher/integration-dimension-browser.mjs');
 await goto(page,'home');
 await checkDimension(page,{dimensions:fixture.dimensions,requests:fixture.requests,go:route=>goto(page,route)});
 report.push('Teacher nested classes/results: Dimension scenario completed');
}
async function teacherRemaining(page){
 await page.goto(fixture.url+'teacher.html');
 await page.getByRole('heading',{name:'Не удалось восстановить вход'}).waitFor();
 await page.getByRole('button',{name:'Повторить',exact:true}).click();
 await signTeacher(page,'north');
 const select=page.getByRole('combobox',{name:'Выберите кабинет'});
 await select.waitFor();await chooseSelect(select, 'north');
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 await shell(page,'teacher').waitFor();
 try{await dimensionCases(page);}
 catch(error){
  // Keep the remaining session-boundary case independent of class/editor failure.
  await page.reload();await shell(page,'teacher').waitFor();
  await teacherRoleBoundary(page);
  throw error;
 }
 await teacherRoleBoundary(page);
}
async function teacherRoleBoundary(page){
 await goto(page,'home');
 await page.reload();await shell(page,'teacher').waitFor();
 assert.equal(await page.getByLabel('Почта преподавателя',{exact:true}).isVisible(),false);
 await page.getByRole('button',{name:'Выйти',exact:true}).click();
 await page.getByLabel('Почта преподавателя',{exact:true}).waitFor();await signTeacher(page,'south');
 await shell(page,'teacher').waitFor();await home(page).getByText(teacherRows.south.pupil,{exact:true}).first().waitFor();
 assert.equal(await home(page).getByText(teacherRows.north.pupil,{exact:true}).count(),0);
 assert.equal(await page.locator('[data-cabinet-nav=workspaceAccess]').count(),0);
 assert.equal(await page.locator('[data-tas-appearance]').getAttribute('data-theme-id'),'mirror','workspace prefs cross account');
 await sensitive(page);report.push('Teacher cookie reload/logout and isolated second workspace, owner-only team access');
}
async function enterOwner(page,app){
 await page.goto(app.url+'teacher.html');
 await page.getByRole('button',{name:'Повторить',exact:true}).click();
 await signTeacher(page,'north');
 const pick=page.getByRole('combobox',{name:'Выберите кабинет'});await chooseSelect(pick, 'north');
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 await shell(page,'teacher').waitFor();
}
async function libraryAssignPass(page){
 await enterOwner(page,fixture);
 const writes=()=>fixture.requests.filter(r=>r.path==='teacher/homework/native/context-assignments'&&r.method==='POST');
 const lessonId=teacherRows.north.lessonId,classId=teacherRows.north.classId,taskId='00000999-0000-4000-8000-000000000999';
 const targets=()=>page.getByRole('dialog',{name:'Назначить шаблон',exact:true});
 const openTarget=async key=>{
  await goto(page,'library');
  await page.getByRole('button',{name:'Шаблоны ДЗ',exact:true}).click();
  await page.getByRole('button',{name:/Fixture Library Template/}).click();
  await page.getByRole('button',{name:'Перейти к назначению',exact:true}).click();
  const chooser=targets();
  const destination=chooser.locator('.tas-select').filter({has:page.locator('option[value=""]')}).getByRole('combobox');
  await chooseSelect(destination, key);
  assert.equal(await selectValue(destination),key);
  await chooser.getByRole('button',{name:'Перейти к назначению',exact:true}).click();
  const compose=page.getByRole('dialog',{name:'Назначить ДЗ',exact:true});
  await compose.getByRole('heading',{name:'3. Срок и проверка',exact:true}).waitFor();
  assert.equal(await compose.locator('[aria-label="Задание"]').getByText('Fixture Library Template',{exact:true}).count(),1);
  assert.equal(await compose.locator('[aria-label="Получатели"]').getByText(teacherRows.north.pupil,{exact:true}).count(),1);
  return compose;
 };
 const classKey='class:individual:'+classId, lessonKey='lesson:'+lessonId;
 let compose=await openTarget(classKey);
 await compose.getByRole('button',{name:'Назад',exact:true}).click();assert.equal(await selectValue(compose.getByLabel('Шаблон',{exact:true})),taskId);
 await compose.getByRole('button',{name:'Назад',exact:true}).click();assert.equal(await selectValue(compose.getByLabel('Получатель',{exact:true})),classId);
 await compose.getByRole('button',{name:'Закрыть',exact:true}).click();
 await compose.waitFor({state:'hidden'});assert.equal(writes().length,0);
 compose=await openTarget(classKey);
 await compose.getByRole('button',{name:'Назначить ДЗ',exact:true}).click();await compose.waitFor({state:'hidden'});
 assert.equal(writes().length,1);assert.equal(writes()[0].body.lessonId,undefined);
 compose=await openTarget(lessonKey);
 await compose.getByRole('button',{name:'Назад',exact:true}).click();assert.equal(await selectValue(compose.getByLabel('Шаблон',{exact:true})),taskId);
 await compose.getByRole('button',{name:'Назад',exact:true}).click();assert.ok(await compose.getByRole('checkbox',{name:teacherRows.north.pupil,exact:true}).isChecked());
 assert.equal(await compose.getByLabel('Получатель',{exact:true}).count(),0,'saved lesson must not expand to whole class');
 const lesson=page.locator('[data-tas-react-lesson-journal]');
 assert.ok(await lesson.getByRole('heading',{name:teacherRows.north.className,exact:true}).isVisible());
 await compose.getByRole('button',{name:'Закрыть',exact:true}).click();
 await compose.waitFor({state:'hidden'});assert.equal(writes().length,1);await lesson.waitFor();
 compose=await openTarget(lessonKey);
 await compose.getByRole('button',{name:'Назначить ДЗ',exact:true}).click();await compose.waitFor({state:'hidden'});await lesson.waitFor();
 assert.equal(writes().length,2);assert.equal(writes()[1].body.lessonId,lessonId);
 assert.ok(writes().every(x=>x.body.taskId===taskId&&x.body.individualClassId===classId&&x.body.membershipIds.length===1&&x.body.membershipIds[0]===teacherRows.north.memberId));
 assert.equal(fixture.requests.filter(r=>r.method==='POST'&&r.path==='teacher/homework/native/tasks').length,0,'regional template must not be recreated');
 // Direct class action, without preselected task: starts on task step, not recipient.
 await goto(page,'overview');await page.getByRole('button',{name:'Открыть: '+teacherRows.north.className,exact:true}).click();
 await page.getByRole('navigation',{name:'Разделы класса',exact:true}).getByRole('button',{name:'Задания',exact:true}).click();
 await page.getByRole('button',{name:'Назначить ДЗ ↗',exact:true}).click();
 await page.getByRole('tab',{name:'Наборы',exact:true}).waitFor();await page.locator('.tse-context-banner').getByText(teacherRows.north.className,{exact:true}).waitFor();
 await page.locator('.tse-catalog-history:is(details)>summary').click();await page.locator('.tse-catalog-history').getByRole('button',{name:'Назначить',exact:true}).click();
 compose=page.getByRole('dialog',{name:'Назначить ДЗ',exact:true});await compose.getByRole('heading',{name:'3. Срок и проверка',exact:true}).waitFor();
 await compose.getByRole('button',{name:'Назад',exact:true}).click();await compose.getByRole('button',{name:'Назад',exact:true}).click();assert.equal(await selectValue(compose.getByLabel('Получатель',{exact:true})),classId);
 await compose.getByRole('button',{name:'Закрыть',exact:true}).click();await compose.waitFor({state:'hidden'});assert.equal(writes().length,2);
 report.push('Library: template review starts with exact class/lesson recipient, one scoped POST each, cancels zero; class-only intent opens ready sets and preserves exact recipient when issuing a template.');
}
async function classCatalogPass(){
 const isolated=await makeIntegrationFixture({classStatistics:true,legacyPupil:true});let context;
 try{
  const t=await tab(isolated);context=t.context;await enterOwner(t.page,isolated);
  await checkClassCatalog(t.page,{...isolated,go:route=>goto(t.page,route)});
  assert.deepEqual(isolated.failures,[]);
  report.push('Class Catalog: two filters, only class count, no legacy learners/stats/tabs, mobile widths, exact detail, no writes');
 }finally{await context?.close();await isolated.close();}
}
async function homeLegacyPass(){
 const isolated=await makeIntegrationFixture({homeLegacy:true});let context;
 try{
  const t=await tab(isolated);context=t.context;const page=t.page;await enterOwner(page,isolated);
  const agenda=home(page).getByRole('region',{name:'Расписание',exact:true});
  const cta=i=>agenda.locator('.tas-home-lesson-row').nth(i).getByRole('button',{name:'К классу',exact:true});
  const detail=page.locator('.tas-class-detail');
  const signature=async(title)=>{
   await detail.getByRole('heading',{name:title,exact:true}).waitFor();
   const address=new URL(page.url()).searchParams;
   return {id:address.get('tas-class'),kind:address.get('tas-kind'),tab:address.get('tas-class-tab'),
    tabs:await detail.getByRole('navigation',{name:'Разделы класса',exact:true}).innerText(),
    headings:await detail.getByRole('heading').allTextContents()};
  };
  const sameDestination=async(i,title)=>{
   await goto(page,'overview');await page.getByRole('button',{name:'Открыть: '+title,exact:true}).click();
   const expected=await signature(title);
   await goto(page,'home');await cta(i).click();
   assert.deepEqual(await signature(title),expected,'Home and catalog open identical saved class '+title);
   assert.equal(await page.locator('[data-tas-legacy-pupil]').count(),0);
   await page.getByRole('button',{name:'Назад на главную',exact:true}).click();await cta(i).waitFor();
  };
  await goto(page,'home');await cta(4).waitFor();
  assert.equal(await agenda.locator('.tas-home-lesson-row').count(),5);
  assert.doesNotMatch(await agenda.innerText(),/Ученики: 1/);
  await sameDestination(0,'Fixture Group');
  // The pupil also belongs to a group, but the historical single-pupil lesson opens their individual class.
  await sameDestination(1,teacherRows.north.className);
  await sameDestination(4,teacherRows.north.className);
  // No stored class: the same catalogue, not a legacy page or a student card.
  await cta(2).click();await page.getByText('Занятие не связано с сохранённым классом. Выберите класс из списка.',{exact:true}).waitFor();
  assert.equal(await page.locator('[data-tas-legacy-pupil]').count(),0);
  await page.getByRole('button',{name:'Открыть: Fixture Group',exact:true}).click();await signature('Fixture Group');
  // Several individual classes: offer only the actual matching catalogue cards.
  await goto(page,'home');await cta(3).click();await page.getByText('У занятия несколько возможных классов. Выберите нужный.',{exact:false}).waitFor();
  assert.equal(await page.locator('.tas-class-card').count(),2);
  await page.getByRole('button',{name:'Открыть: Fixture Multiple B',exact:true}).click();await signature('Fixture Multiple B');
  assert.equal(isolated.requests.filter(r=>r.path==='teacher/classes'&&r.method==='POST').length,0);
  assert.deepEqual(isolated.failures,[]);
  report.push('Home and My Classes: identical exact class URL, summary, title and tabs for explicit individual, historical individual and group; ambiguous/no-class uses real catalog, no writes');
 }catch(error){console.error('Home legacy fixture diagnostics:',isolated.failures,isolated.requests.slice(-8).map(x=>[x.method,x.path]));throw error;}finally{await context?.close();await isolated.close();}
}
async function legacyPupilPass(){
 const isolated=await makeIntegrationFixture({legacyPupil:true});let context;
 try{
  const t=await tab(isolated);context=t.context;const page=t.page;
  await page.goto(isolated.url+'teacher.html');
  await page.getByRole('heading',{name:'Не удалось восстановить вход'}).waitFor();
  await page.getByRole('button',{name:'Повторить',exact:true}).click();
  await signTeacher(page,'north');const picker=page.getByRole('combobox',{name:'Выберите кабинет'});await picker.waitFor();await chooseSelect(picker, 'north');await page.getByRole('button',{name:'Войти',exact:true}).click();
  await shell(page,'teacher').waitFor();
  const legacy=page.locator('[data-tas-legacy-pupil]');
  const openLegacy=async()=>{
   await goto(page,'students');
   await page.getByRole('searchbox',{name:'Поиск учеников и групп'}).fill('Fixture Group Pupil');
   await page.locator('[data-tas-react-students] article').filter({hasText:'Fixture Group Pupil'}).getByRole('button',{name:'Открыть карточку',exact:true}).click();
   await page.locator('[data-tas-react-students]').getByRole('button',{name:'Классы',exact:true}).click();
   await page.getByRole('button',{name:'Обучение без класса',exact:true}).click();await legacy.waitFor();
   assert.equal(await legacy.getAttribute('data-tas-legacy-pupil'),'00000023-0000-4000-8000-000000000023');
  };
  await openLegacy();
  {
   await legacy.getByRole('button',{name:'Запланировать',exact:true}).click();
   const plan=page.getByRole('dialog');await plan.getByRole('checkbox',{name:/Fixture Group Pupil/}).waitFor();
   assert.ok(await plan.getByRole('checkbox',{name:/Fixture Group Pupil/}).isChecked());assert.equal(await plan.locator('input[type=checkbox]:checked').count(),1);
   assert.equal(await plan.getByRole('group',{name:'Формат занятия'}).getByRole('button',{name:'Разовое занятие',exact:true}).getAttribute('aria-pressed'),'true');
   assert.equal(await scheduleDateValue(plan,'Дата'),isolated.today);
   await plan.getByRole('button',{name:'Отменить',exact:true}).click();await openLegacy();
  }
  await legacy.getByRole('button',{name:'Открыть занятие',exact:true}).click();await page.locator('[data-tas-react-lesson-journal]').waitFor();
  await page.getByText('Fixture Group Pupil',{exact:true}).last().waitFor();
  await page.locator('[data-tas-react-lesson-journal]').getByRole('button',{name:/Назад|К классу|К списку/}).first().click();await legacy.waitFor();
  await legacy.getByRole('button',{name:'Домашние задания',exact:true}).click();
  const templates=legacy.locator('.tas-select').filter({has:page.locator('option[value=""]')}).getByRole('combobox'), target='00000999-0000-4000-8000-000000000999';await templates.waitFor();await chooseSelect(templates, target);
  const count=()=>isolated.requests.filter(r=>r.path==='teacher/homework/native/assignments'&&r.method==='POST').length;
  assert.equal(count(),0);await legacy.getByRole('button',{name:'Отмена',exact:true}).click();assert.equal(count(),0);
  await chooseSelect(templates, target);await chooseSelect(legacy.locator('.tas-select').filter({has:page.locator('option[value="48"]')}).getByRole('combobox'), '48');
  await legacy.getByRole('button',{name:'Назначить ДЗ',exact:true}).click();await legacy.getByText('Домашнее задание назначено.',{exact:true}).waitFor();assert.equal(count(),1);
  assert.equal(isolated.requests.filter(r=>r.path==='teacher/classes'&&r.method==='POST').length,0);
  assert.equal(isolated.requests.filter(r=>r.path==='teacher/lessons'&&r.method==='POST').length,0,'planner Cancel must never save');
  assert.deepEqual(isolated.failures,[]);
  await legacy.getByRole('button',{name:'Вся история работ и проверка',exact:true}).click();await page.locator('[data-tas-react-students]').getByRole('heading',{name:'Fixture Group Pupil',exact:true}).waitFor();
  report.push('Legacy learner: reachable exact membership, one-time planner preselection + cancel, historical lesson return, template cancel no write, one synthetic native assignment to learner only, no class creation');
 }catch(error){console.error('Legacy learner fixture diagnostics:',isolated.failures,isolated.requests.slice(-8).map(x=>[x.method,x.path]));throw error;}finally{await context?.close();await isolated.close();}
}
async function pupilPass(page){
 await page.goto(fixture.url+'student.html#invite='+invite);
 await page.getByRole('heading',{name:'Fixture Student Invite'}).waitFor();
 assert.equal(posts('student-invitations/register'),0);
 assert.equal(await page.locator('#dashboard,#invitePreview,#representativeForm').count(),0,'legacy student owner survived React admission');
 await page.getByRole('button',{name:'Принять приглашение',exact:true}).click();
 await page.getByLabel('Логин',{exact:true}).fill('synthetic.student');
 await page.getByLabel('Пароль',{exact:true}).fill(pupilPassword);
 await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
 await shell(page,'student').waitFor();
 assert.equal(await shell(page,'student').count(),1);
 await assertShellGeometry(page,'student');
 assert.equal(posts('student-invitations/register'),1);
 assert.equal(new URL(page.url()).hash,'');
 await page.getByRole('heading',{name:'Fixture Student Invite',exact:true}).waitFor(); // authenticated class banner without board feature
 const card=page.locator('[data-work-card="'+pupilAssignmentId+'"]');
 const response=card.getByRole('textbox',{name:'Ваш ответ'});
 const submit=card.getByRole('button',{name:'Отправить ответ'});
 await response.waitFor();assert.equal(await submit.isDisabled(),true);
 await response.fill('Синтетический ответ');const node=await response.elementHandle();
 const learnerTheme=await appearanceOf(page,{theme:'jade',pair:'tall',finish:'marble'});
 await assertTheme(card,learnerTheme);
 assert.ok(await node.evaluate(el=>el.isConnected&&el.value==='Синтетический ответ'));
 await goto(page,'files');await goto(page,'works');
 assert.ok(await node.evaluate(el=>el.isConnected&&el.value==='Синтетический ответ'),'unsent draft lost between routes');
 let releaseSubmit,entered;const pending=new Promise(resolve=>{entered=resolve;});const hold=new Promise(resolve=>{releaseSubmit=resolve;});
 const submitUrl=fixture.origin+'/api/v1/homework/native/submissions';
 await page.route(submitUrl,async route=>{entered();await hold;await route.continue();});
 try{await submit.click();await Promise.race([pending,new Promise((_,reject)=>setTimeout(()=>reject(Error('Fixture POST did not start')),5000))]);await goto(page,'files');await goto(page,'works');await card.getByRole('button',{name:'Отправляем ответ…'}).waitFor();assert.ok(await node.evaluate(el=>el.isConnected&&el.readOnly));await goto(page,'files');}finally{releaseSubmit();}
 await goto(page,'works');await page.unroute(submitUrl);
 await card.getByRole('button',{name:'Обновить результат'}).waitFor();
 assert.equal(await card.getByText('Ответ отправлен',{exact:true}).count(),1);
 assert.equal(await card.getByText('Ожидает сдачи',{exact:true}).count(),0);
 assert.equal(await card.locator('form').count(),0);
 assert.equal(await page.locator('.tas-student-metrics dd').first().innerText(),'0');
 assert.equal(posts('homework/native/submissions'),1);
 await card.getByRole('button',{name:'Обновить результат'}).click();
 assert.equal(posts('homework/native/submissions'),1);
 const history=page.locator('details.tas-student-history');
 if(!await history.evaluate(el=>el.open))await history.locator('summary').click();
 await page.getByText('Синтетический ответ',{exact:true}).waitFor();
 await goto(page,'files');
 const files=page.getByRole('region',{name:'Файлы от преподавателя',exact:true});
 await files.waitFor();
 await assertTheme(files,learnerTheme);
 assert.ok(n(r=>r.path==='files'&&r.method==='GET')>0,'student protected files not read');
 assert.equal(n(r=>r.path==='teacher/profile/appearance'&&r.side===undefined),0,'student must not contact teacher settings');
 for(const width of [320,390,1440])await noOverflow(page,width);
 await sensitive(page);report.push('Student canonical invitation title without boards → one register; theme and tab keep draft node; held POST across tabs, one submit and GET-only recovery when refresh fails');
}
async function inviteFirstPupilPass(){
 for(const react of [true,false]){
  const app=await makeIntegrationFixture({react,unclaimedIndividual:true});const {context,page}=await tab(app);
  try{
   await page.goto(app.url+'student.html#invite='+invite);
   await page.getByRole('heading',{name:'Fixture Student Invite',exact:true}).waitFor();
   await page.getByRole('button',{name:'Принять приглашение',exact:true}).click();
   await page.getByLabel(react?'Имя ученика':'Имя и фамилия',{exact:true}).fill('Самостоятельная регистрация');
   await page.getByLabel('Логин',{exact:true}).fill('synthetic.student');
   await page.getByLabel('Пароль',{exact:true}).fill(pupilPassword);
   await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
   if(react)await shell(page,'student').waitFor();else await page.locator('#dashboard').waitFor();
   const posts=app.requests.filter(r=>r.path==='student-invitations/register'&&r.method==='POST');
   assert.equal(posts.length,1);
   assert.equal(posts[0].body.displayName,'Самостоятельная регистрация');
   assert.deepEqual(app.failures,[]);
  }finally{await context.close();await app.close();}
 }
 report.push('Unclaimed individual invitation: new pupil supplies their own name and registers once in both cabinet entry points');
}
async function fallback(){
 const app=await makeIntegrationFixture({react:false});
 const {context,page}=await tab(app);
 try{
  const assets=[];page.on('request',r=>assets.push(new URL(r.url()).pathname));
  await page.goto(app.url+'teacher.html?tas-react=1#formula17-no-op');
  await page.getByLabel('Почта преподавателя',{exact:true}).waitFor();
  assert.equal(await page.locator('#tas-react-cabinet-root').count(),0);
  assert.ok(!assets.some(a=>a.includes('/react/')));
  report.push('Canonical marker absent: native unchanged even with query/hash');
 }finally{await context.close();await app.close();}
 const {context:failContext,page:fail}=await tab();
 try{
  await fail.route('**/react/teacher-react.css',route=>route.fulfill({status:404,body:''}));
  await fail.goto(fixture.url+'teacher.html');
  await fail.getByLabel('Почта преподавателя',{exact:true}).waitFor();
  assert.equal(await fail.locator('#tas-react-cabinet-root').count(),0);
  assert.ok(await fail.locator('#loginForm').isVisible());
  report.push('Canonical package CSS missing: pre-auth native fallback with no duplicate owner');
 }finally{await failContext.close();}
}
try{
 const scenarioFailures=[];
 const run=async(name,scenario)=>{try{await scenario();}catch(error){scenarioFailures.push(new Error(name+': '+String(error?.message||error)));}};
 const cases=new Set((process.env.TAS_QA_CASES||'teacher,student,invite-first,fallback,home-legacy').split(','));
 assert.ok(cases.size&&[...cases].every(k=>['teacher','teacher-remaining','student','fallback','legacy-pupil','library-assign','class-statistics','invite-first','home-legacy'].includes(k)));
 if(cases.has('library-assign'))await run('Library native assignment targets',async()=>{const t=await tab();try{await libraryAssignPass(t.page);}finally{await t.context.close();}});
 if(cases.has('class-statistics'))await run('Class Catalog',classCatalogPass);
 if(cases.has('teacher'))await run('Teacher canonical',async()=>{const teacher=await tab();try{await teacherPass(teacher.page);}finally{await teacher.context.close();}});
 if(cases.has('teacher-remaining'))await run('Teacher classes/results and role boundary',async()=>{const teacher=await tab();try{await teacherRemaining(teacher.page);}finally{await teacher.context.close();}});
 if(cases.has('home-legacy'))await run('Home class navigation for unlinked lessons',homeLegacyPass);
 if(cases.has('legacy-pupil'))await run('Legacy learner native actions',legacyPupilPass);
 if(cases.has('student'))await run('Student canonical',async()=>{const pupil=await tab();try{await pupilPass(pupil.page);}finally{await pupil.context.close();}});
 if(cases.has('invite-first'))await run('Unclaimed individual invitation',inviteFirstPupilPass);
 if(cases.has('fallback'))await run('Canonical native fallback',fallback);
 for(const row of report)console.log('PASS '+row);
 if(scenarioFailures.length)throw new AggregateError(scenarioFailures,'Candidate scenarios failed');
 assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);
 assert.deepEqual(unexpected,[]);
 assert.deepEqual(fixture.failures,[]);
}catch(error){
 console.error('Completed before failure:',report);
 console.error('Last fixture names:',fixture.requests.slice(-12).map(r=>[r.method,r.path,r.query]));
 console.error('Fixture failures:',fixture.failures);
 console.error('Browser errors:',errors);
 throw error;
}finally{await browser.close();await fixture.close();}
