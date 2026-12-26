import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,invite,pupilPassword,teacherRows,pupilAssignmentId} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const f=await makeIntegrationFixture(),b=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[];const desktop={width:1440,height:900};
const btn=(page,name)=>page.getByRole('button',{name,exact:true});
async function tab(){const c=await b.newContext({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:desktop,reducedMotion:'reduce',serviceWorkers:'block'});await c.route('**/*',r=>new URL(r.request().url()).origin===f.origin?r.continue():r.abort());const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(7500);return {p,c};}
async function go(p,id){let link=p.locator('[data-cabinet-nav="'+id+'"]');if(!await link.isVisible())await btn(p,'Открыть меню').click();await link.click();}
try{
 const {p,c}=await tab();await p.goto(f.url+'student.html#invite='+invite);
 await p.getByRole('heading',{name:'Fixture Student Invite'}).waitFor();
 await btn(p,'Принять приглашение').click();await p.getByLabel('Логин',{exact:true}).fill('synthetic.student');await p.getByLabel('Пароль',{exact:true}).fill(pupilPassword);
 await btn(p,'Зарегистрироваться').click();
 await p.getByRole('heading',{name:'Сегодня',exact:true}).waitFor();await p.getByText('Следующее задание',{exact:true}).waitFor();
 assert.equal(await p.locator('.tas-student-today .tas-student-eyebrow').count(),0,'no duplicate role eyebrow on Today');
 assert.equal(await p.getByRole('heading',{name:'Мои задания',exact:true}).count(),0,'no duplicate tasks heading');
 assert.equal(await btn(p,'Обновить').evaluate(e=>e.classList.contains('tas-action-icon')&&e.querySelector('svg')!==null),true,'compact named refresh');

 const banner=p.getByText('Приглашение принято. Вы в классе!',{exact:true});assert.equal(await banner.isVisible(),true);
 const resources=p.getByRole('region',{name:'Учебные ресурсы',exact:true});
 await btn(resources,'Материалы').click();await p.getByRole('region',{name:'Файлы от преподавателя',exact:true}).waitFor();assert.equal(await banner.isVisible(),false);
 await go(p,'works');await p.getByRole('heading',{name:'Сегодня',exact:true}).waitFor();
 assert.equal(await banner.isVisible(),true);
 // Exercise real production rendering with bounded fixture-owned data and
 // synthetic read responses. Never send these synthetic variants to production.
 const path=f.origin+'/api/v1/homework/native/assignments';let mode='graded';
 const gradedId='00000000-0000-4000-8000-000000000650';
 // The injected checked assignment also has an exact synthetic attachment read.
 await p.route(path+'/'+gradedId+'/attachments',route=>{assert.equal(route.request().method(),'GET');return route.fulfill({json:{assignmentId:gradedId,submissionId:gradedId,available:false,maxBytes:5242880,attachment:null}});});
 await p.route(path,async route=>{assert.equal(route.request().method(),'GET');if(mode==='error')return route.fulfill({status:503,json:{title:'Fixture read failure'}});if(mode==='empty')return route.fulfill({json:[]});const response=await route.fetch();const body=await response.json();return route.fulfill({response,json:[...body,{id:gradedId,title:'Fixture Checked Zero',prompt:'Проверенное условие',deadlineAt:new Date(Date.now()+3600000).toISOString(),submittedAt:new Date(Date.now()-10000).toISOString(),gradedAt:new Date().toISOString(),scorePercent:0,answer:'0',teacherFeedback:'Проверь знак функции'}]});});
 await btn(p,'Обновить').click();
 const latest=p.locator('.tas-student-latest');await latest.getByText('Fixture Checked Zero',{exact:true}).waitFor();assert.equal(await latest.getByText('0%',{exact:true}).count(),1);await latest.getByText('Проверь знак функции',{exact:true}).waitFor();
 await btn(latest,'Открыть проверенную работу').click();await p.waitForFunction(id=>document.activeElement?.id==='student-work-'+id,gradedId);
 for(const width of [320,390,1440]){await p.setViewportSize({width,height:900});assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);}
 mode='error';await btn(p,'Обновить').click();await p.getByRole('alert').waitFor();await p.getByText('Показаны ранее загруженные данные.',{exact:false}).waitFor();assert.equal(await latest.getByText('0%',{exact:true}).count(),1);
 mode='empty';await btn(p,'Повторить').click();await latest.getByText('В загруженных заданиях пока нет проверенных работ.',{exact:true}).waitFor();await p.getByText('Нет заданий к сдаче.',{exact:true}).waitFor();assert.equal(await p.locator('[data-live-lesson-join]').count(),0);
 assert.equal(f.requests.filter(r=>r.path.startsWith('teacher/')).length,0);
 assert.equal(f.requests.filter(r=>r.path==='homework/native/submissions'&&r.method==='POST').length,0);
 await c.close();
 console.log('PASS student Today: invitation/home only, real task, exact resource route, 0% and feedback, work focus, stale error and empty states, no fake live/date, no teacher reads or work writes, 320/390/1440');
 const t=await tab();await t.c.addCookies([{name:'qa_teacher',value:'north',url:f.origin}]);await t.p.goto(f.url+'teacher.html');
 await btn(t.p,'Повторить').click();await t.p.locator('[data-cabinet-nav=overview]').waitFor();await go(t.p,'overview');await btn(t.p,'Открыть: '+teacherRows.north.className).click();
 const name=teacherRows.north.pupil;
 const pupilMenu=t.p.locator('summary[aria-label='+JSON.stringify('Действия ученика: '+name)+']');
 await pupilMenu.click();
 await btn(t.p,'Результаты ученика: '+name).click();await t.p.getByRole('heading',{name,exact:true}).waitFor();await t.p.getByRole('region',{name:'Работы ученика'}).waitFor();await btn(t.p,'К исходному классу').click();
 await t.p.getByRole('heading',{name:teacherRows.north.className,exact:true}).waitFor();
 assert.equal(await t.p.getByRole('navigation',{name:'Разделы класса'}).getByRole('button',{name:'Обзор',exact:true}).getAttribute('aria-current'),'page');
 await pupilMenu.click();await btn(t.p,'ДЗ ученика: '+name).click();await t.p.getByRole('region',{name:'Работы ученика'}).waitFor();await btn(t.p,'К исходному классу').click();
 await btn(t.p,'Профиль ученика: '+name).click();
 await t.p.getByRole('heading',{name:'Профиль · Fixture Program',exact:true}).waitFor();
 const profile=new URL(t.p.url()).searchParams;assert.equal(profile.get('tas-member'),teacherRows.north.memberId);assert.equal(profile.get('tas-student-tab'),'profile');assert.equal(profile.get('tas-class'),teacherRows.north.classId);
 await btn(t.p,'К исходному классу').click();await t.p.getByRole('heading',{name:teacherRows.north.className,exact:true}).waitFor();
 await go(t.p,'home');
 const homeClass=t.p.locator('.tas-home-lesson-row [data-home-action=class][data-home-class="'+teacherRows.north.classId+'"]').first();
 await homeClass.click();const detail=t.p.locator('section.tas-class-detail');
 await detail.getByRole('heading',{name:teacherRows.north.className,exact:true,level:1}).waitFor();
 await detail.getByRole('heading',{name:'Расписание',exact:true}).waitFor();
 await btn(detail.getByRole('navigation',{name:'Разделы класса',exact:true}),'Материалы').click();
 await detail.getByRole('heading',{name:'Материалы класса',exact:true}).waitFor();
 await btn(detail,'Назад на главную').click();await homeClass.waitFor();
 assert.equal(new URL(t.p.url()).searchParams.get('tas-view'),'home');
 await t.p.locator('[data-home-action=mark-lesson]').click();await t.p.locator('[data-tas-react-lesson-journal]').waitFor();await btn(t.p,'Результаты ученика: '+name).click();await t.p.getByRole('region',{name:'Работы ученика'}).waitFor();await btn(t.p,'К исходному занятию').click();await t.p.locator('[data-tas-react-lesson-journal]').waitFor();
 assert.equal(f.requests.filter(r=>r.method==='POST'&&r.path.startsWith('teacher/')).length,0);
 assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);await t.c.close();
 console.log('PASS teacher class→specific pupil tasks/results→same class summary; journal→same pupil results→same journal; no writes');
}finally{await b.close();await f.close();}
