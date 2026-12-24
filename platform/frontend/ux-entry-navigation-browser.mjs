import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,teacherRows,teacherPassword} from './react-integration-fixture.mjs';
import {chooseSelect} from './select-browser-helpers.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const fixture=await makeIntegrationFixture(),north=teacherRows.north;
const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const page=await browser.newPage({locale:'ru-RU',timezoneId:'Europe/Moscow',viewport:{width:1440,height:900},reducedMotion:'reduce'});
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.route('**/*',r=>new URL(r.request().url()).origin===fixture.origin?r.continue():r.abort());
const nav=id=>page.locator('[data-cabinet-nav="'+id+'"]');
const journal=page.locator('[data-tas-react-lesson-journal]');
const students=page.locator('[data-tas-react-students]');
const signIn=async(email,password)=>{await page.getByLabel('Почта преподавателя',{exact:true}).fill(email);await page.getByLabel('Пароль',{exact:true}).fill(password);await page.getByRole('button',{name:'Войти',exact:true}).click();};
try{
 await page.goto(fixture.url+'teacher.html');
 await page.getByRole('button',{name:'Повторить',exact:true}).click();
 for(const email of ['north@example.invalid','unregistered@example.invalid']){
  await signIn(email,'bad-password');await page.getByText('Неверная почта или пароль. Проверьте данные и попробуйте снова.',{exact:true}).waitFor();assert.equal(await page.getByLabel('Пароль',{exact:true}).inputValue(),'');
 }
 await signIn('north@example.invalid',teacherPassword);await chooseSelect(page.getByRole('combobox',{name:'Выберите кабинет'}),'north');await page.getByRole('button',{name:'Войти',exact:true}).click();
 await page.locator('[data-tas-react-shell][data-cabinet-route="home"]').waitFor();
 await page.getByRole('region',{name:'Расписание'}).locator('[data-home-select="'+north.lessonId+'"]').click();await page.locator('[data-home-action=mark-lesson]').click();
 await journal.waitFor();await nav('overview').click();await page.getByRole('heading',{name:'Мои классы',exact:true}).waitFor();assert.equal(await journal.count(),0);
 await nav('students').click();await students.getByRole('button',{name:'Открыть карточку',exact:true}).first().click();await students.getByRole('heading',{name:north.pupil,exact:true}).waitFor();
 // The only extra fixture response is the exact read for this synthetic learner's editable feedback.
 const lesson={id:north.lessonId,lessonAt:fixture.today+'T12:00:00+03:00',participants:[{membershipId:north.memberId,attendanceStatus:'Present',durationMinutes:60}]};
 const feedback={current:{membershipId:north.memberId,studentName:north.pupil,programName:'Fixture Program',generatedAt:new Date().toISOString(),data:{lessons:[lesson],nativeAssignments:[],assignments:[],tests:[],liveTests:[],mocks:[]}},draft:null};
 await page.route(fixture.origin+'/api/v1/teacher/students/'+north.memberId+'/feedback',r=>r.fulfill({json:feedback}));
 await students.getByRole('button',{name:'Обратная связь',exact:true}).click();await students.getByRole('button',{name:'Сформировать обратную связь'}).click();await students.getByLabel('Текст отчёта').fill('Синтетический несохранённый черновик');
 page.once('dialog',d=>d.dismiss());await nav('students').click();assert.equal(await students.getByLabel('Текст отчёта').inputValue(),'Синтетический несохранённый черновик');
 page.once('dialog',d=>d.accept());await nav('students').click();await students.getByRole('heading',{name:'Ученики',exact:true}).waitFor();assert.equal(await students.getByLabel('Текст отчёта').count(),0);
 await students.getByRole('button',{name:'Открыть карточку',exact:true}).first().click();await students.getByRole('heading',{name:north.pupil,exact:true}).waitFor();
 await page.setViewportSize({width:390,height:844});await page.getByRole('button',{name:'Открыть меню',exact:true}).click();await nav('students').click();await students.getByRole('heading',{name:'Ученики',exact:true}).waitFor();
 await page.setViewportSize({width:1440,height:900});await nav('students').click();assert.equal(await students.getByRole('heading',{name:'Ученики',exact:true}).count(),1);
 // Force the already-authenticated raw access request to fail; not a login attempt.
 await page.route(fixture.origin+'/api/v1/teacher/profile',r=>r.fulfill({status:401,body:''}));
 await nav('profile').click();await page.getByRole('button',{name:'Обновить данные',exact:true}).click().catch(()=>{});
 await page.getByText('Сессия завершилась. Войдите ещё раз.',{exact:true}).waitFor();
 assert.deepEqual(errors,[]);assert.deepEqual(fixture.failures,[]);
 assert.equal(fixture.requests.filter(r=>r.path.startsWith('teacher/')&&r.method!=='GET').length,0);
 console.log('PASS: identical bad/unknown credential message; valid workspace login; repeat Classes/Students nav + discard/reject feedback draft and mobile; authenticated 401 uses distinct expired-session notice.');
}finally{await browser.close();await fixture.close();}
