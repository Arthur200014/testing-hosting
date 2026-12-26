import {chooseSelect,selectValue,selectOptions} from "../../../select-browser-helpers.mjs";
import assert from 'node:assert/strict';

// Called by the single canonical teacher-cabinet Chromium suite. This module
// does not start a server, open a browser, choose a login, or access real TAS.
const guid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const btn=(page,name)=>page.getByRole('button',{name,exact:true});
const openClass=(page,title)=>btn(page,'Открыть: '+title).click();
const dialog=page=>page.getByRole('dialog',{exact:true});
const classPage=page=>page.locator('section.tas-class-detail');
const listBack=page=>btn(classPage(page),'К списку классов').click();
const apiRows=(env,path,method='POST',start=0)=>env.requests.slice(start).filter(r=>r.path===path&&r.method===method);
async function waitGone(locator){await locator.waitFor({state:'hidden'});}
async function go(page,id){await page.locator('[data-cabinet-nav="'+id+'"]').click();}
const options={timeout:7500};

export async function checkDimension(page,env){
 const fixture=env.dimensions;
 assert(fixture&&Array.isArray(env.requests),'dimension fixture contract');
 const {className,pupilName,classId,memberId}=fixture;
 assert(guid.test(classId)&&guid.test(memberId));
 await go(page,'overview');
 await page.getByRole('heading',{name:'Мои классы',exact:true}).waitFor(options);
 const search=page.getByRole('searchbox',{name:'Поиск',exact:true});
 await search.fill(className.slice(0,7));
 await btn(page,'Открыть: '+className).waitFor(options);

 const background=page.locator('[data-tas-liquid]'), appearance=page.locator('[data-tas-appearance]');
 assert.equal(await background.count(),1);
 await search.evaluate(el=>{window.__tasDimensionEdges={draft:el,canvas:document.querySelector('[data-tas-liquid]')};});
 await btn(page,'Оформление').click();
 const look=page.getByRole('dialog',{name:'Оформление',exact:true});
 const themes=look.getByRole('combobox',{name:'Цветовая тема'}),font=look.getByRole('combobox',{name:'Шрифты'});
 assert.equal((await selectOptions(themes)).length,12);
 assert.equal((await selectOptions(font)).length,13);
 for(const id of ['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite']){
  await chooseSelect(themes, id);
  assert.equal(await appearance.getAttribute('data-theme-id'),id);
 }
 await chooseSelect(themes, 'pearl');
 await chooseSelect(font, 'fine');
 assert.equal(await appearance.getAttribute('data-type-heading'),'cormorant');
 assert.equal(await appearance.getAttribute('data-type-body'),'plex');
 const loaded=await page.evaluate(async()=>{
  const result=await document.fonts.load('700 18px '+JSON.stringify('TAS Cormorant Garamond'),'Результаты');
  return result.length===1&&result[0].status==='loaded';
 });
 assert(loaded,'self-hosted Cyrillic font must resolve, not a local fallback');
 await chooseSelect(look.getByRole('combobox',{name:'Отделка',exact:true}), 'marble');
 assert.equal(await appearance.getAttribute('data-finish'),'marble');
 await chooseSelect(look.getByRole('combobox',{name:'Фон',exact:true}), 'paused');
 await page.waitForSelector('[data-tas-liquid][data-running="false"]');
 await btn(look,'Готово').click();
 assert.equal(await search.inputValue(),className.slice(0,7));
 assert.equal(await search.evaluate(el=>window.__tasDimensionEdges.draft===el&&window.__tasDimensionEdges.canvas===document.querySelector('[data-tas-liquid]')),true);
 await page.emulateMedia({reducedMotion:'reduce'});
 await btn(page,'Оформление').click();
 await chooseSelect(look.getByRole('combobox',{name:'Фон',exact:true}), 'on');
 await page.waitForSelector('[data-tas-appearance][data-motion-effective="off"]');
 assert.equal(await background.getAttribute('data-running'),'false');
 await btn(look,'Готово').click();
 await page.emulateMedia({reducedMotion:'no-preference'});

 // Legitimate class controller events, not direct fixture calls.
 await search.fill('');
 await openClass(page,className);
 await classPage(page).getByRole('heading',{name:className,exact:true}).waitFor(options);
 assert.equal(await dialog(page).count(),0,'class opens as a page rather than a dialog');
 const sections=page.getByRole('navigation',{name:'Разделы класса',exact:true});
 await sections.waitFor(options);
 assert.deepEqual(await sections.getByRole('button').allTextContents(),['Обзор','Материалы','Программа','Задания','Оплата']);
 assert.equal(await btn(sections,'Обзор').getAttribute('aria-current'),'page');
 const overview=classPage(page).getByRole('region',{name:'Обзор класса',exact:true});
 await overview.getByRole('heading',{name:'Регулярное расписание',exact:true}).waitFor(options);
 await overview.getByText('Нет регулярных слотов',{exact:true}).waitFor(options);
 await overview.getByRole('region',{name:'Ученик',exact:true}).getByRole('button',{name:pupilName+' ↗',exact:true}).waitFor(options);
 const lessons=overview.getByRole('region',{name:'Занятия класса',exact:true});
 await lessons.getByRole('heading',{name:'Ближайшее занятие',exact:true}).waitFor(options);
 await lessons.getByText('Fixture Next Lesson',{exact:true}).waitFor(options);
 assert.equal(await lessons.getByText('Fixture Next Lesson',{exact:true}).count(),1,'next lesson is not duplicated');
 const history=lessons.locator('details').filter({hasText:'История занятий'});
 // The fixture uses today's noon for its other incomplete lesson. It moves to
 // history after that instant, so this assertion is valid before and after noon.
 if(await history.count()){
  const summary=history.locator('summary');assert.equal(await history.getAttribute('open'),null);
  assert.equal(await lessons.getByText('Fixture Earlier Lesson',{exact:true}).count(),0,'past incomplete lesson hidden by default');
  await summary.focus();await page.keyboard.press('Enter');
  const unfinished=history.getByRole('button',{name:'Без отметки завершения (1)',exact:true});
  await unfinished.waitFor(options);assert.equal(await unfinished.getAttribute('aria-pressed'),'true');
  await history.getByText('Fixture Earlier Lesson',{exact:true}).waitFor(options);
  const completed=history.getByRole('button',{name:'Завершённые (0)',exact:true});
  await completed.click();assert.equal(await completed.getAttribute('aria-pressed'),'true');
  await history.getByText('Завершённых занятий нет.',{exact:true}).waitFor(options);
  await summary.click();await history.getByText('Завершённых занятий нет.',{exact:true}).waitFor({state:'detached'});
 }else await lessons.getByText('Fixture Earlier Lesson',{exact:true}).waitFor(options);
 await btn(sections,'Материалы').click();
 await page.getByRole('heading',{name:'Материалы класса',exact:true}).waitFor(options);
 await btn(sections,'Программа').click();
 await page.getByRole('heading',{name:'Программа класса',exact:true}).waitFor(options);
 await btn(sections,'Задания').click();
 await page.getByRole('heading',{name:'Домашние задания класса',exact:true}).waitFor(options);
 await btn(sections,'Оплата').click();
 await page.getByRole('heading',{name:'Оплата',exact:true}).waitFor(options);
 await btn(sections,'Обзор').click();
 await classPage(page).getByRole('region',{name:'Обзор класса',exact:true}).getByText('Индивидуальный класс',{exact:true}).waitFor(options);
 assert.equal(await background.count(),1);
 assert.equal(await background.evaluate(el=>el===window.__tasDimensionEdges.canvas),true);
 await listBack(page);
 await btn(page,'+ Создать класс').waitFor(options);

 const before=env.requests.length,createdTitle=fixture.retryClassTitle??'Fixture Created via React';
 await btn(page,'+ Создать класс').click();
 await btn(dialog(page),'Создать класс').click();
 assert.equal(apiRows(env,'teacher/classes','POST',before).length,0);
 await dialog(page).getByRole('textbox',{name:'Название класса',exact:true}).fill('Отменённый черновик');
 await btn(dialog(page),'Отмена').click();
 assert.equal(apiRows(env,'teacher/classes','POST',before).length,0);
 await btn(page,'+ Создать класс').click();
 await dialog(page).getByRole('textbox',{name:'Название класса',exact:true}).fill(createdTitle);
 const classForm=dialog(page);
 assert.equal(await classForm.getByText('Лаванда',{exact:true}).count(),0);
 assert.equal(await classForm.getByLabel('Валюта',{exact:true}).count(),0);
 assert.equal(await classForm.getByRole('textbox',{name:'Имя ученика',exact:true}).count(),0);
 assert.equal(await btn(classForm,'Индивидуальный').getAttribute('aria-pressed'),'true');
 await btn(classForm,'Групповой').click();
 await classForm.getByRole('spinbutton',{name:'Количество мест'}).waitFor(options);
 assert.equal(await classForm.getByRole('textbox',{name:'Название класса',exact:true}).inputValue(),createdTitle);
 await btn(classForm,'60 мин').click();
 await classForm.getByRole('spinbutton',{name:'Сумма',exact:true}).fill('1200.50');
 await btn(classForm,'За месяц').click();
 await btn(classForm,'Индивидуальный').click();
 assert.equal(await btn(classForm,'За месяц').getAttribute('aria-pressed'),'true');
 await btn(dialog(page),'Создать класс').click();
 if(fixture.retryClassTitle){
  await dialog(page).getByRole('alert').waitFor(options);
  await btn(dialog(page),'Создать класс').click();
 }
 await btn(page,'Открыть: '+createdTitle).waitFor(options);
 const requests=apiRows(env,'teacher/classes','POST',before);
 assert.equal(requests.length,fixture.retryClassTitle?2:1);
 assert(requests.every(x=>!Object.hasOwn(x.body,'studentMembershipId')&&guid.test(x.body?.requestId??'')&&x.body.durationMinutes===60&&x.body.priceAmount===1200.50&&x.body.priceCurrency==='RUB'&&x.body.priceBasis==='month'));
 assert.equal(apiRows(env,'teacher/students','POST',before).length,0);
 if(fixture.retryClassTitle)assert.equal(requests[0].body.requestId,requests[1].body.requestId);
 assert.equal(await btn(page,'Открыть: '+createdTitle).count(),1);

 // Use a single test invitation in the synthetic owner's existing class;
 // just opening the dialog and copying the local fragment sends nothing.
 await openClass(page,className);
 await btn(classPage(page),'Пригласить ученика').click();
 await dialog(page).getByRole('heading',{name:'Приглашение в класс',exact:true}).waitFor(options);
 const invitePath='teacher/classes/'+classId+'/invitation';
 assert.equal(apiRows(env,invitePath,'POST',before).length,0);
 await btn(dialog(page),'Создать ссылку').click();
 const invite=dialog(page).getByRole('textbox',{name:'Ссылка для ученика',exact:true});
 await invite.waitFor(options);
 assert.match(await invite.inputValue(),/\/student\.html#invite=[a-f0-9]{64}$/i);
 assert.equal(apiRows(env,invitePath,'POST',before).length,1);
 assert.equal(apiRows(env,invitePath,'POST',before)[0].body.quickLink,true);
 assert(Number.isInteger(apiRows(env,invitePath,'POST',before)[0].body.expectedRevision));
 await btn(dialog(page),'Отозвать ссылку').click();
 await btn(dialog(page),'Подтвердить отзыв').click();
 await dialog(page).getByText('Ссылка отозвана.',{exact:true}).waitFor(options);
 await page.keyboard.press('Escape');
 await waitGone(dialog(page));
 await classPage(page).getByRole('heading',{name:className,exact:true}).waitFor(options);
 await listBack(page);

 await openClass(page,createdTitle);
 await classPage(page).getByText('Ученик появится после регистрации по ссылке.',{exact:true}).waitFor(options);
 await btn(classPage(page),'Пригласить ученика').click();
 await dialog(page).getByRole('combobox',{name:'Программа',exact:true}).waitFor(options);
 await btn(dialog(page),'Создать ссылку').click();
 await dialog(page).getByRole('textbox',{name:'Ссылка для ученика',exact:true}).waitFor(options);
 const pendingLink=env.requests.slice(before).find(r=>r.path!==invitePath&&/teacher\/classes\/[^/]+\/invitation$/.test(r.path)&&r.method==='POST');
 assert.equal(pendingLink?.body.programId,fixture.programId);
 await page.keyboard.press('Escape');
 await waitGone(dialog(page));
 await classPage(page).getByRole('heading',{name:createdTitle,exact:true}).waitFor(options);
 await classPage(page).getByText('Действия с классом',{exact:true}).click();
 await btn(classPage(page),'В архив').click();
 await btn(dialog(page),'В архив').click();
 await page.getByText('Класс перемещён в архив.',{exact:true}).waitFor(options);
 await listBack(page);
 await search.waitFor(options);
 assert.equal(await btn(page,'Архив').count(),0);
 assert.equal(await btn(page,'Открыть: '+createdTitle).count(),0);
 await search.fill(createdTitle);
 await openClass(page,createdTitle);
 await classPage(page).getByRole('heading',{name:createdTitle,exact:true}).waitFor(options);
 assert.equal(await btn(classPage(page),'Пригласить ученика').count(),0);
 await classPage(page).getByText('Действия с классом',{exact:true}).click();
 await btn(classPage(page),'Восстановить').click();
 await btn(dialog(page),'Восстановить').click();
 await page.getByText('Класс восстановлен.',{exact:true}).waitFor(options);
 await listBack(page);
 await search.waitFor(options);
 assert.equal(await btn(page,'Активные').count(),0);
 await search.fill('');
 await btn(page,'Открыть: '+createdTitle).waitFor(options);
 const archive=env.requests.slice(before).find(r=>r.method==='POST'&&/teacher\/classes\/[^/]+\/archive$/.test(r.path));
 assert.ok(archive&&Number.isInteger(archive.body.expectedRevision));
 const restorePath=archive.path.replace(/archive$/,'restore');
 const restore=apiRows(env,restorePath,'POST',before);
 assert.equal(restore.length,1);
 assert.equal(restore[0].body.expectedRevision,archive.body.expectedRevision+1);

 await go(page,'results');
 const results=page.getByRole('region',{name:'Результаты',exact:true});
 await results.getByRole('heading',{name:'Результаты',exact:true}).waitFor(options);
 await chooseSelect(results.getByRole('combobox',{name:'Ученик',exact:true}), memberId);
 await results.getByRole('tab',{name:'Тесты',exact:true}).click();
 await results.getByRole('heading',{name:'Динамика тестов',exact:true}).waitFor(options);
 await results.getByRole('tab',{name:'По номерам',exact:true}).click();
 const zero=results.getByRole('button',{name:/Задание №1,.*0%/});
 await zero.waitFor(options);
 await results.getByRole('tab',{name:'Прогресс',exact:true}).click();
 await results.getByRole('button',{name:'Fixture Mock ↗',exact:true}).click();
 const report=page.getByRole('dialog',{name:'Fixture Mock',exact:true});
 await report.waitFor(options);
 assert.equal(apiRows(env,'teacher/students/'+memberId+'/history','GET',before).filter(r=>String(r.query).includes('mockTasks')).length,0);
 await btn(report,'Показать задания пробника').click();
 await report.getByText(/Fixture Geometry/).waitFor(options);
 await report.getByText(/Без ответа/).waitFor(options);
 assert.equal(await report.getByText('0 / 3 б.',{exact:true}).count(),1);
 await page.keyboard.press('Escape');
 await waitGone(report);
 for(const width of [320,390,1440]){
  await page.setViewportSize({width,height:900});
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'overflow '+width);
 }
 assert.equal(await background.count(),1);
 assert.equal(await background.evaluate(el=>el===window.__tasDimensionEdges.canvas),true);
 assert.equal(apiRows(env,invitePath,'POST',before).length,1);
 return {themes:12,font:'TAS Cormorant Garamond',classes:'create/archive/restore/invite',results:'scoped mock tasks and zero',widths:[320,390,1440]};
}

export async function checkDimensionRestricted(page,env){
 const {className,pupilName}=env.dimensions;
 await go(page,'overview');
 await page.getByRole('heading',{name:'Мои классы',exact:true}).waitFor(options);
 assert.equal(await btn(page,'+ Создать класс').count(),0);
 await openClass(page,className);
 await classPage(page).getByRole('heading',{name:className,exact:true}).waitFor(options);
 for(const name of ['Пригласить ученика','Редактировать','В архив','Восстановить'])assert.equal(await btn(classPage(page),name).count(),0);
 assert.equal(await classPage(page).getByText('Действия с классом',{exact:true}).count(),0);
 await listBack(page);
 const start=env.requests.length;
 await go(page,'results');
 await page.getByRole('heading',{name:'Результаты',exact:true}).waitFor(options);
 await page.getByText(pupilName,{exact:true}).waitFor(options);
 assert.equal(await page.getByRole('heading',{name:'История результатов',exact:true}).count(),0);
 assert.equal(env.requests.slice(start).some(r=>/teacher\/(tests|mocks|interactive-lessons\/practice-results)/.test(r.path)),false);
 return {restricted:'assigned roster only, no global result reads, no class mutations'};
}
