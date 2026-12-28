import {chooseSelect,selectValue} from "../../../../select-browser-helpers.mjs";
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createRequire} from 'node:module';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {readFile,mkdir,mkdtemp,writeFile,rm} from 'node:fs/promises';
const local=fileURLToPath(new URL('.',import.meta.url));
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright');
const compil=await build({stdin:{contents:`
import {createRoot} from 'react-dom/client';
import {createTeacherHomeworkController} from './homework-data';
import {TeacherHomeworkRoute} from './homework-route';
import {performTeacherMutation} from '../../../../../teacher-mutation.mjs';
const date='2026-12-22T20:45:00Z';
const pupils=[
  {membershipId:'one',studentName:'Анна Семёнова',programId:'ege'},
  {membershipId:'two',studentName:'Пётр Кононов',programId:'ege'},
  {membershipId:'three',studentName:'Мария Громова',programId:'oge'},
];
const pair={id:'g1',title:'Парное занятие · Целые параметры',members:pupils.slice(0,2).map(s=>({membershipId:s.membershipId,isApproved:true}))};
const assignment=(id,title,member,submittedAt,scorePercent,groupClassId=null,assignmentBatchId=null)=>({id,title,membershipId:member,deadlineAt:'2026-12-22T20:40:00Z',submittedAt,scorePercent,groupClassId,assignmentBatchId,prompt:'Постройте график и обоснуйте ответ.',answer:'Мой график.'});
const data={students:pupils,groups:[pair],
  classes:[{id:'one-class',title:'Анна · ЕГЭ',studentMembershipId:'one'}],
  programs:[{id:'ege',displayName:'ЕГЭ'}],
  'homework/native/assignments':[
    assignment('review','Графики параметров','one','2026-12-22T19:00:00Z',null,'g1','batch'),
    assignment('pending','Графики параметров','two',null,null,'g1','batch'),
    assignment('zero','Рациональные дроби','two','2026-12-22T19:50:00Z',0),
  ],
  'homework/native/tasks':[{id:'template',title:'Окружности',prompt:'Постройте окружность.',programId:'ege'}],
  'homework/assignments':[{id:'external',membershipId:'one',name:'Внешнее задание',url:'https://example.invalid/',deadlineAt:'2026-12-23T20:40:00Z',submittedAt:null,scorePercent:null}],
  'homework/submissions':[], 'homework/catalog':[]};
const state={pending:{}};
window.records=[];window.requests=[];window.failAssignment=true;window.failRead=false;
let counter=0;
const controller=createTeacherHomeworkController({scopeId:'t1',restricted:false,now:()=>Date.parse(date),
  request:async(path)=>{
    window.requests.push(path);
    if(window.failRead&&path==='homework/native/assignments')throw Error('offline');
    return structuredClone(data[path]||[]);
  },
  mutate:(kind,path,create)=>performTeacherMutation(state,kind,create,async payload=>{
    window.records.push({path,payload});
    if(path.endsWith('/grades')) {
      const row=data['homework/native/assignments'].find(r=>r.id===payload.assignmentId); row.scorePercent=payload.scorePercent;row.teacherFeedback=payload.feedback;return row;
    }
    if(path.endsWith('/tasks')) {
      if(kind.startsWith('hwAdmin:')) data['homework/native/tasks'].push({...payload,id:'standalone-template'});
      return {id:'created-template'};
    }
    if(path==='homework/catalog') { data[path].push({...payload,id:'catalog-entry',isActive:true});return {id:'catalog-entry'}; }
    if(path==='homework/native/assignments'||path==='homework/assignments')return {};

    if(window.failAssignment){window.failAssignment=false;throw Error('lost response');}
    return {};
  },()=> 'request-'+ ++counter),
});
window.refresh=controller.refresh;
createRoot(document.getElementById('root')).render(<TeacherHomeworkRoute controller={controller}/>);
`,resolveDir:local,loader:'tsx'},bundle:true,jsx:'automatic',write:false,outfile:'fixture.js',format:'iife',platform:'browser',define:{'process.env.NODE_ENV':'"production"'}});
const js=compil.outputFiles.find(x=>x.path.endsWith('.js')).text;
const css=compil.outputFiles.find(x=>x.path.endsWith('.css')).text;
const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH});
const errors=[],dialogs=[];
const offline=await mkdtemp(join(tmpdir(),'tas-dz-offline-'));
try {
  const page=await browser.newPage({viewport:{width:1440,height:900},reducedMotion:'reduce'});
  page.on('pageerror',error=>errors.push(String(error)));page.on('dialog',d=>{dialogs.push(d.type());void d.dismiss();});
  await page.route(/^https?:/,route=>route.abort());
  const file=join(offline,'index.html');
  await writeFile(file,'<!doctype html><html lang="ru" data-tas-appearance data-theme-id="mirror"><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><body style="background:#0d1624;margin:0;padding:16px"><main id="root"></main>');
  await page.goto(pathToFileURL(file).href);
  assert.equal(await page.evaluate(()=>typeof crypto.randomUUID),'function');
  page.setDefaultTimeout(5000);
  if(process.env.TAS_APPEARANCE_CSS)await page.addStyleTag({content:await readFile(process.env.TAS_APPEARANCE_CSS,'utf8')});
  await page.addStyleTag({content:css});
  await page.addScriptTag({content:js});
  await page.getByRole('heading',{name:'Домашние задания',exact:true}).waitFor();
  await page.locator('[data-tas-homework-card]').first().waitFor();
  const stages=page.getByRole('navigation',{name:'Этапы сдачи'});
  const waiting=stages.getByRole('button',{name:/Назначено/}),review=stages.getByRole('button',{name:/Сдано к проверке/}),checked=stages.getByRole('button',{name:/Проверено/});
  assert.equal(await page.locator('[data-tas-homework-card]').count(),1);
  assert.equal(await page.locator('.tas-dz-stage').count(),1);
  assert.equal(await page.locator('.tdz-prompt').getByText('Постройте график и обоснуйте ответ.',{exact:true}).count(),1,'preview uses actual native condition');
  assert.equal(await waiting.getByLabel('Назначений: 1').count(),1);
  assert.equal(await review.getByLabel('Назначений: 1').count(),1);
  assert.equal(await checked.getByLabel('Назначений: 1').count(),1);
  assert.equal(await review.getAttribute('aria-pressed'),'true');
  const classFilter=page.getByRole('combobox',{name:'Класс',exact:true});
  await chooseSelect(classFilter,'group:g1');
  assert.equal(await page.locator('[data-tas-homework-card]').count(),1);
  assert.equal(await checked.getByLabel('Назначений: 0').count(),1,'direct student assignment was not relabelled as a group assignment');
  assert.equal(await waiting.getByLabel('Назначений: 0').count(),1,'external assignment without class metadata excluded from specific class');
  await chooseSelect(classFilter,'');
  assert.equal(await checked.getByLabel('Назначений: 1').count(),1);
  if(process.env.TAS_BROWSER_ARTIFACTS){await mkdir(process.env.TAS_BROWSER_ARTIFACTS,{recursive:true});await page.screenshot({path:process.env.TAS_BROWSER_ARTIFACTS+'/desktop.png'});}
  await page.getByRole('searchbox').fill('дроби');assert.equal(await page.locator('[data-tas-homework-card]').count(),0);
  await page.getByText('Нет заданий по выбранным фильтрам',{exact:true}).waitFor();
  assert.equal(await checked.getByLabel('Назначений: 1').count(),1);
  await checked.focus();await page.keyboard.press('Enter');
  assert.equal(await page.locator('[data-tas-homework-card]').count(),1);
  assert.equal(await page.locator('[data-tas-homework-card]').getByText('0%',{exact:true}).count(),1);
  await page.getByRole('searchbox').clear();
  await page.getByRole('button',{name:'Только просроченные'}).click();assert.equal(await page.locator('[data-tas-homework-card]').count(),1);
  assert.equal(await review.getAttribute('aria-pressed'),'true','mixed review group containing overdue pupil remains discoverable');
  assert.equal(await waiting.getByLabel('Назначений: 0').count(),1);
  await page.getByRole('button',{name:'Только просроченные'}).click();
  const opener=page.getByRole('button',{name:/Графики параметров/});
  await opener.focus();await page.keyboard.press('Enter');
  const dialog=page.getByRole('dialog',{name:'Домашнее задание'});await dialog.waitFor();
  await chooseSelect(dialog.getByLabel('Ученик'), 'pending');
  assert.equal(await dialog.getByLabel('Оценка, %').count(),0);
  await chooseSelect(dialog.getByLabel('Ученик'), 'review');
  await dialog.getByLabel('Оценка, %').fill('0');await dialog.getByLabel('Комментарий').fill('Проверьте график.');
  await dialog.getByRole('button',{name:'Сохранить оценку'}).click();
  await dialog.getByText('Оценка сохранена.',{exact:true}).waitFor();
  assert.equal(await dialog.getByText('0%',{exact:true}).count(),1);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.activeElement?.closest('[data-tas-homework-card]')?.getAttribute('data-tas-homework-card')==='native:g1:batch');
  assert.equal(await waiting.getAttribute('aria-pressed'),'true','graded group moves to waiting due to remaining unsent pupil');
  assert.equal(await review.getByLabel('Назначений: 0').count(),1);
  await page.getByRole('button',{name:'Назначить ДЗ',exact:true}).click();
  const compose=page.getByRole('dialog',{name:'Назначить ДЗ'});
  const nextTask=compose.getByRole('button',{name:'Далее: задание',exact:true}),nextDeadline=compose.getByRole('button',{name:'Далее: срок',exact:true});
  const backStep=compose.getByRole('button',{name:'Назад',exact:true});
  const writesCount=()=>page.evaluate(()=>window.records.length);
  const assertStep=async(step)=>{assert.equal(await compose.locator('[aria-current=step]').textContent().then(x=>x.startsWith(step+'.')),true);assert.equal(await compose.evaluate(el=>el.scrollWidth<=el.clientWidth+1),true);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);};
  await page.setViewportSize({width:320,height:844});await assertStep(1);assert.equal(await nextTask.isDisabled(),true);
  assert.equal(await compose.getByRole('button',{name:'Создать и назначить',exact:true}).count(),0);
  await compose.getByRole('radiogroup',{name:'Тип получателя'}).getByText('Группа',{exact:true}).click();
  assert.equal(await compose.getByRole('radio',{name:'Группа',exact:true}).isChecked(),true);
  await chooseSelect(compose.getByLabel('Получатель',{exact:true}), 'g1');
  await nextTask.click();await assertStep(2);assert.equal(await writesCount(),1);
  await page.setViewportSize({width:390,height:844});
  await compose.getByLabel('Название задания').fill('Тригонометрия');
  await compose.getByLabel('Условие',{exact:true}).fill('Укажите корни.');
  await compose.getByLabel(/Ссылка на материал/).fill('ftp://example.invalid/x');await nextDeadline.click();await compose.getByText('Укажите корректные ссылки HTTP или HTTPS.',{exact:true}).waitFor();await assertStep(2);assert.equal(await writesCount(),1);
  await compose.getByLabel(/Ссылка на материал/).fill('https://example.invalid/x');
  await backStep.click();await assertStep(1);assert.equal(await selectValue(compose.getByLabel('Получатель',{exact:true})),'g1');
  await nextTask.click();assert.equal(await compose.getByLabel('Название задания').inputValue(),'Тригонометрия');assert.equal(await compose.getByLabel('Условие',{exact:true}).inputValue(),'Укажите корни.');await nextDeadline.click();await assertStep(3);
  assert.equal(await compose.locator('[aria-label="Получатели"]').getByText('Участников: 2',{exact:true}).count(),1);
  assert.equal(await compose.locator('[aria-label="Задание"]').getByText('Тригонометрия',{exact:true}).count(),1);
  const deadlineGroup=compose.getByRole('radiogroup',{name:'Срок сдачи'});
  assert.ok((await compose.locator('.tas-form-heading>span').boundingBox()).height>=44);
  assert.ok((await deadlineGroup.getByText('48 часов',{exact:true}).boundingBox()).height>=44);
  assert.equal(await compose.evaluate(el=>el.clientWidth>=el.scrollWidth),true);

  await deadlineGroup.getByRole('radio',{name:'24 часа'}).focus();await page.keyboard.press('ArrowRight');
  assert.equal(await deadlineGroup.getByRole('radio',{name:'48 часов'}).isChecked(),true);
  await backStep.click();await nextDeadline.click();
  assert.equal(await deadlineGroup.getByRole('radio',{name:'48 часов'}).isChecked(),true);
  assert.equal(await writesCount(),1);await page.setViewportSize({width:1440,height:900});await assertStep(3);
  await compose.getByRole('button',{name:'Создать и назначить',exact:true}).click();
  await compose.getByRole('alert').filter({hasText:/Сервер не подтвердил/}).waitFor();
  assert.equal(await backStep.isDisabled(),true);assert.equal(await deadlineGroup.getByRole('radio',{name:'48 часов'}).isDisabled(),true);
  await compose.getByRole('button',{name:'Повторить отправку'}).click();
  await compose.waitFor({state:'hidden'});
  await page.getByRole('status').filter({hasText:'ДЗ назначено.'}).waitFor();
  await page.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Назначить ДЗ');
  const trail=await page.evaluate(()=>window.records);
  assert.deepEqual(trail.map(r=>r.path),['homework/native/grades','homework/native/tasks','homework/native/context-assignments','homework/native/context-assignments']);
  assert.deepEqual(trail[2].payload,trail[3].payload);
  assert.deepEqual(trail[2].payload.membershipIds,['one','two']);
  await page.getByRole('tab',{name:'Шаблоны',exact:true}).click();await page.getByText('Окружности',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Назначить',exact:true}).click();
  await chooseSelect(compose.getByLabel('Получатель',{exact:true}), 'one');await nextTask.click();
  assert.equal(await selectValue(compose.getByLabel('Источник задания')),'template');
  assert.equal(await selectValue(compose.getByLabel('Шаблон',{exact:true})),'template');
  await backStep.click();await chooseSelect(compose.getByLabel('Получатель',{exact:true}), 'three');await nextTask.click();assert.equal(await selectValue(compose.getByLabel('Шаблон',{exact:true})),'');await nextDeadline.click();await assertStep(2);assert.equal(await writesCount(),4);
  await backStep.click();await chooseSelect(compose.getByLabel('Получатель',{exact:true}), 'one');await nextTask.click();assert.equal(await selectValue(compose.getByLabel('Шаблон',{exact:true})),'template');await nextDeadline.click();await assertStep(3);
  await page.keyboard.press('Escape');await compose.waitFor({state:'hidden'});assert.equal(await writesCount(),4);
  await page.evaluate(async()=>{window.failRead=true;await window.refresh();});
  await page.getByRole('alert').filter({hasText:/Не удалось загрузить задания/}).waitFor();
  await page.evaluate(()=>{window.failRead=false;});
  await page.getByRole('button',{name:'Повторить',exact:true}).click();
  await page.getByText('Окружности',{exact:true}).waitFor();
  await page.getByRole('tab',{name:'По этапам',exact:true}).click();
  await page.getByText('Дополнительные действия',{exact:true}).click();
  await page.getByRole('button',{name:'Создать шаблон',exact:true}).click();
  const tmpl=page.getByRole('dialog',{name:'Создать шаблон'});
  await chooseSelect(tmpl.getByLabel('Программа',{exact:true}), 'ege');
  await tmpl.getByLabel('Название',{exact:true}).fill('Прямые и плоскости');
  await tmpl.getByLabel('Условие задания').fill('Докажите утверждение.');
  await tmpl.getByRole('button',{name:'Создать шаблон',exact:true}).click();await tmpl.waitFor({state:'hidden'});
  await page.getByText('Прямые и плоскости',{exact:true}).waitFor();
  await page.getByRole('tab',{name:'Внешний каталог'}).click();
  await page.getByRole('button',{name:'Добавить внешнюю работу'}).click();
  const cat=page.getByRole('dialog',{name:'Добавить внешнюю работу'});
  await chooseSelect(cat.getByLabel('Программа',{exact:true}), 'ege');
  await cat.getByLabel('Номер задания').fill('14');
  await cat.getByLabel('Название',{exact:true}).fill('Внешняя стереометрия');
  await cat.getByLabel(/Ссылка на готовую работу/).fill('https://example.invalid/geometry');
  await cat.getByRole('button',{name:'Добавить в каталог'}).click();await cat.waitFor({state:'hidden'});
  await page.getByText('Внешняя стереометрия',{exact:true}).waitFor();
  await page.getByRole('tab',{name:'По этапам',exact:true}).click();
  const alwaysOpen=page.getByText('Дополнительные действия',{exact:true});
  for(const kind of ['встроенное','внешнее']){
    if(!(await alwaysOpen.evaluate(node=>node.closest('details').open)))await alwaysOpen.click();
    const label='Назначить '+kind+' ДЗ ученикам';
    await page.getByRole('button',{name:label}).click();
    const admin=page.getByRole('dialog',{name:label});
    await chooseSelect(admin.getByLabel('Задание',{exact:true}), kind==='встроенное'?'standalone-template':'catalog-entry');
    assert.equal(await admin.getByRole('checkbox',{name:'Мария Громова'}).count(),0);
    await admin.getByRole('checkbox',{name:'Анна Семёнова'}).check();
    await admin.getByRole('checkbox',{name:'Пётр Кононов'}).check();
    await admin.getByRole('radiogroup',{name:'Срок сдачи'}).getByText('72 часа',{exact:true}).click();
    if(kind==='внешнее'){
      const dateTime=admin.getByRole('group',{name:'Дата назначения (местное время)',exact:true});
      const day=dateTime.getByRole('button',{name:'Дата',exact:true}),current=await day.locator('..').getAttribute('data-date-value');
      const [year,month]=current.split('-').map(Number),delta=(2026-year)*12+12-month;
      await day.click();const picker=admin.getByRole('dialog',{name:'Дата: выбрать дату',exact:true});
      for(let i=0;i<Math.abs(delta);i++)await picker.getByRole('button',{name:delta<0?'Предыдущий месяц':'Следующий месяц',exact:true}).click();
      await picker.locator('[data-schedule-day="2026-12-22"]').click();await dateTime.getByLabel('Время',{exact:true}).fill('1330');
    }
    await admin.getByRole('button',{name:'Назначить выбранным'}).click();
    await admin.waitFor({state:'hidden'});
  }
  const adminWrites=(await page.evaluate(()=>window.records)).slice(4);
  assert.deepEqual(adminWrites.map(x=>x.path),['homework/native/tasks','homework/catalog','homework/native/assignments','homework/assignments']);
  assert.deepEqual(adminWrites[2].payload.membershipIds,['one','two']);
  assert.equal(adminWrites[3].payload.deadlineHours,72);
  assert.equal(adminWrites[3].payload.assignedAt,await page.evaluate(()=>new Date('2026-12-22T13:30').toISOString()));
  // Manual external and template sources use the same final-only workflow, no duplicate template.
  for(const mode of ['template','external']){
    const count=await writesCount();await page.getByRole('button',{name:'Назначить ДЗ',exact:true}).click();
    await chooseSelect(compose.getByLabel('Получатель',{exact:true}),'one');await nextTask.click();
    await chooseSelect(compose.getByLabel('Источник задания'),mode);
    await chooseSelect(compose.getByLabel(mode==='template'?'Шаблон':'Внешняя работа',{exact:true}),mode==='template'?'template':'catalog-entry');
    await nextDeadline.click();await assertStep(3);assert.equal(await writesCount(),count);
    await compose.getByRole('button',{name:'Назначить ДЗ',exact:true}).click();await compose.waitFor({state:'hidden'});
    const record=(await page.evaluate(()=>window.records)).at(-1);assert.equal(await writesCount(),count+1);assert.equal(record.path,mode==='template'?'homework/native/assignments':'homework/assignments');
    assert.deepEqual(record.payload.membershipIds,['one']);assert.equal(record.payload.deadlineHours,24);assert.equal(record.payload[mode==='template'?'taskId':'catalogItemId'],mode==='template'?'template':'catalog-entry');
  }
  // Cancel from step 1 before any form edit is harmless, and opens no new draft/send.
  const beforeCancel=await writesCount();await page.getByRole('button',{name:'Назначить ДЗ',exact:true}).click();await compose.getByRole('button',{name:'Закрыть',exact:true}).click();await compose.waitFor({state:'hidden'});assert.equal(await writesCount(),beforeCancel);

  for(const theme of ['mirror','copper','pearl','jade','rose','lavender','wine','frost','ocean','sage','sand','graphite']){
    await page.evaluate(id=>document.documentElement.dataset.themeId=id,theme);
    assert.equal(await page.locator('.tas-dz-stage-tabs button[aria-pressed=true]').count(),1);
    assert.equal(await page.locator('.tas-dz-stage').count(),1);
  }
  await page.evaluate(()=>document.documentElement.dataset.themeId='mirror');
  for(const width of [1440,768,390,320]) {
    await page.setViewportSize({width,height:844});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`Horizontal layout overflow at ${width}`);
  }
  await page.setViewportSize({width:390,height:844});
  if(process.env.TAS_BROWSER_ARTIFACTS)await page.screenshot({path:process.env.TAS_BROWSER_ARTIFACTS+'/mobile.png'});
  assert.deepEqual(dialogs,[]);assert.deepEqual(errors,[]);
  console.log('PASS: offline Chromium, 1440/768/390/320; filter, scoped modal, 0% grade, idempotent retry, templates, Escape/focus, read recovery; create-only, catalogue and two bulk modes.');
} finally { await browser.close(); await rm(offline,{recursive:true}); }
