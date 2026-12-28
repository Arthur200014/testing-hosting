import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {makeIntegrationFixture,teacherRows,teacherPassword,programId} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';

const fixture=await makeIntegrationFixture(),north=teacherRows.north;
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true});
const context=await browser.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1280,height:720},serviceWorkers:'block'});
const page=await context.newPage(), requests=[];
const taskId='00000999-0000-4000-8000-000000000999';
try{
 await context.route('**/*',async r=>{
  const u=new URL(r.request().url());if(u.origin!==fixture.origin)return r.abort();
  if(u.pathname.endsWith('/teacher/homework/native/tasks')&&r.request().method()==='GET')return r.fulfill({json:[{id:taskId,programId,title:'Fixture saved set',prompt:'Fixture exact content',createdAt:'2026-12-10',structured:true,isCurrent:true}]});
  if(u.pathname.endsWith('/teacher/homework/native/context-assignments')&&r.request().method()==='POST'){
   requests.push(r.request().postDataJSON());
   return requests.length===1?r.fulfill({status:503,json:{message:'Temporary error'}}):r.fulfill({status:201,json:{items:[]}});
  }
  return r.continue();
 });
 await page.goto(fixture.url+'teacher.html');
 await page.getByRole('button',{name:'Повторить',exact:true}).click();
 await page.getByLabel('Почта преподавателя',{exact:true}).fill('north@example.test');
 await page.getByLabel('Пароль',{exact:true}).fill(teacherPassword);
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 await chooseSelect(page.getByRole('combobox',{name:'Выберите кабинет'}),'north');
 await page.getByRole('button',{name:'Войти',exact:true}).click();
 const home=page.locator('[data-tas-react-teacher-home]');
 await home.getByRole('button',{name:'Следующий день',exact:true}).click();
 await home.locator('[data-home-select="'+north.nextLessonId+'"]').click();
 await home.locator('[data-home-action=mark-lesson]').click();
 await page.locator('[data-lj-correct]').click();
 const dialog=page.getByRole('dialog',{name:'Занятие + ДЗ'});
 await dialog.getByRole('button',{name:'Все присутствовали'}).click();
 const duration=dialog.getByRole('spinbutton',{name:'Продолжительность, мин',exact:true});
 await dialog.getByText('Индивидуальные параметры',{exact:true}).click();
 await duration.fill('60');
 await dialog.getByLabel('Выдать',{exact:true}).check();
 await chooseSelect(dialog.getByRole('combobox',{name:'Готовый набор'}),taskId);
 const primary=dialog.getByRole('button',{name:'Сохранить занятие и выдать ДЗ',exact:true});
 for(const viewport of [{width:1280,height:720},{width:390,height:844}]){
  await page.setViewportSize(viewport);
  const box=await primary.boundingBox(); assert.ok(box&&box.x>=0&&box.y>=0&&box.x+box.width<=viewport.width+1&&box.y+box.height<=viewport.height+1,'primary visible at '+viewport.width);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'page must not overflow');
 }
 await primary.click();
 await dialog.getByText(/Занятие уже сохранено/).waitFor();
 const correctionPath='teacher/lessons/'+north.nextLessonId+'/correct';
 const corrections=()=>fixture.requests.filter(r=>r.path===correctionPath&&r.method==='POST').length;
 assert.equal(corrections(),1);
 await dialog.getByRole('button',{name:'Повторить только выдачу ДЗ'}).click();
 await page.getByText('Занятие сохранено. Домашнее задание выдано.').waitFor();
 assert.equal(corrections(),1);
 assert.equal(requests.length,2);
 assert.deepEqual(requests[0],requests[1]);
 assert.equal(requests[0].lessonId,north.nextLessonId);
 assert.equal(requests[0].individualClassId,north.classId);
 assert.deepEqual(requests[0].membershipIds,[north.memberId]);
 console.log('PASS exact staged lesson/assignment, failed assignment retry only, same payload; primary visible desktop/mobile');
}finally{await browser.close();await fixture.close();}
