import {makeIntegrationFixture} from './react-integration-fixture.mjs';import assert from 'node:assert/strict';import {createRequire} from 'node:module';import {build} from 'esbuild';import {mkdtemp} from 'node:fs/promises';import {tmpdir} from 'node:os';import {join} from 'node:path';
const {outputFiles}=await build({entryPoints:['src/cabinet/student/learning-model.ts'],format:'esm',bundle:true,write:false});const {isStudentProgressPath,progressPath}=await import('data:text/javascript;base64,'+Buffer.from(outputFiles[0].text).toString('base64'));const shots=await mkdtemp(join(tmpdir(),'tas-learning-'));
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');const f=await makeIntegrationFixture();const browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const errors=[];const outside=[];const report=[];
async function tab(width){const ctx=await browser.newContext({locale:'ru-RU',timezoneId:'America/Los_Angeles',viewport:{width,height:width<800?844:900},reducedMotion:'reduce',serviceWorkers:'block'});await ctx.route('**/*',r=>{if(new URL(r.request().url()).origin===f.origin)return r.continue();outside.push(r.request().url());return r.abort()});await ctx.addCookies([{name:'qa_student',value:'1',url:f.origin,httpOnly:true}]);const p=await ctx.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(7500);await p.goto(f.url+'student.html');await p.locator('[data-cabinet-role="student"]').waitFor();return {ctx,p}}
const fits=async(p)=>assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
const scope=(p,name)=>p.getByRole('region',{name,exact:true});
async function screenshot(p,name){await p.screenshot({path:join(shots,name+'.png')});}
try{
for(const width of [320,390,1440]){const {ctx,p}=await tab(width);try{
 const lesson=scope(p,'Ближайшее запланированное занятие'),progress=scope(p,'Мой прогресс');await lesson.getByText('Fixture Own Class',{exact:true}).waitFor();assert.match(await lesson.innerText(),/12:00–13:00/);assert.match(await lesson.innerText(),/МСК/);assert.equal(await lesson.getByRole('button').count(),0);
 await progress.getByText('Тесты на платформе',{exact:true}).waitFor();
 const tests=progress.locator('details').filter({hasText:'Тесты на платформе'});await tests.getByText('Fixture Own Test Zero',{exact:false}).waitFor();assert.match(await tests.innerText(),/0%/);assert.equal(await tests.locator('polyline').count(),1);assert.equal(await tests.locator('circle').count(),2);
 const history=progress.locator('details').filter({hasText:'Тесты из истории'});await history.locator('summary').click();assert.match(await history.innerText(),/Без оценки/);assert.equal(await history.locator('circle').count(),0);
 const mocks=progress.locator('details').filter({hasText:'Результаты пробников'});await mocks.locator('summary').click();assert.equal(await mocks.locator('circle').count(),2);assert.equal(await mocks.locator('polyline').count(),0);assert.match(await mocks.innerText(),/вне графика: 1/);assert.match(await mocks.innerText(),/16 \/ 32 первичных/);assert.match(await mocks.innerText(),/50 вторичных/);assert.match(await mocks.innerText(),/0 \/ 32 первичных/);
 const sessions=progress.locator('details').filter({hasText:'Отправленные пробники'});await sessions.locator('summary').click();assert.match(await sessions.innerText(),/Без оценки/);
 const tasks=progress.locator('details').filter({hasText:'Задания пробников'});await tasks.locator('summary').click();assert.match(await tasks.innerText(),/0 \/ 3 б./);assert.match(await tasks.innerText(),/Нет ответа/);
 // 30 and 180 are exact student-side reads, not teacher or another member.
 for(const days of [30,180,90]){await progress.getByRole('button',{name:days+' дн.',exact:true}).click();await progress.getByText('Тесты на платформе',{exact:true}).waitFor();assert.equal(await progress.getByRole('button',{name:days+' дн.',exact:true}).getAttribute('aria-pressed'),'true');}
 await progress.scrollIntoViewIfNeeded();await fits(p);await screenshot(p,'progress-'+width);await lesson.scrollIntoViewIfNeeded();await screenshot(p,'today-'+width);report.push({width,pass:true});
}finally{await ctx.close()}}
const {ctx,p}=await tab(1440);try{const lesson=scope(p,'Ближайшее запланированное занятие'),progress=scope(p,'Мой прогресс');await lesson.getByText('Fixture Own Class',{exact:true}).waitFor();await progress.getByText('Тесты на платформе',{exact:true}).waitFor();
f.setStudentLearning('error');await p.getByRole('button',{name:'Обновить',exact:true}).click();await lesson.getByText('Расписание сейчас недоступно.').waitFor();await progress.getByText('Не удалось загрузить результаты.').waitFor();assert.equal(await p.getByText('Fixture Own Class',{exact:true}).count(),0);assert.equal(await p.getByText('Fixture Own Test Zero',{exact:false}).count(),0);await screenshot(p,'learning-error');
f.setStudentLearning('empty');await lesson.getByRole('button',{name:'Повторить'}).click();await progress.getByRole('button',{name:'Повторить'}).click();await lesson.getByText(/Нет запланированных занятий/).waitFor();await progress.getByText('Тесты на платформе',{exact:true}).waitFor();await progress.locator('details').first().locator('summary').click();await progress.getByText('Нет записей за этот период.').first().waitFor();await screenshot(p,'learning-empty');
f.setStudentLearning('ready');await p.getByRole('button',{name:'Обновить',exact:true}).click();await lesson.getByText('Fixture Own Class',{exact:true}).waitFor();
 // Independent stale response: switching period mid-flight must not render old interval.
 const hold={release:null};const barrier=new Promise(r=>hold.release=r);let entered=false;const progressRoute='**/api/v1/student/progress?*';await p.route(progressRoute,async r=>{const u=new URL(r.request().url());if(u.searchParams.get('from')===progressPath(30).split('from=')[1].split('&')[0]){entered=true;await barrier;try{await r.continue()}catch{};}else await r.continue();});
 await progress.getByRole('button',{name:'30 дн.'}).click();await p.waitForFunction(()=>document.querySelector('[aria-label="Мой прогресс"]')?.innerText.includes('Загружаем результаты'));for(let i=0;i<30&&!entered;i++)await p.waitForTimeout(20);assert.ok(entered);await progress.getByRole('button',{name:'180 дн.'}).click();await progress.getByText('Тесты на платформе',{exact:true}).waitFor();hold.release();await p.waitForTimeout(100);assert.equal(await progress.getByRole('button',{name:'180 дн.'}).getAttribute('aria-pressed'),'true');await p.unroute(progressRoute);
 // Session expiry while a result request is outstanding destroys the view and aborts its read.
 let releaseOld,oldEntered=false;const oldBarrier=new Promise(r=>releaseOld=r);
 await p.route(progressRoute,async r=>{oldEntered=true;await oldBarrier;try{await r.continue()}catch{}});
 await progress.getByRole('button',{name:'30 дн.'}).click();
 for(let i=0;i<30&&!oldEntered;i++)await p.waitForTimeout(20);assert.ok(oldEntered);
 await ctx.clearCookies({name:'qa_student'});await p.route('**/api/v1/homework/native/assignments',r=>r.fulfill({status:401,contentType:'application/json',body:'{}'}));
 await p.getByRole('button',{name:'Обновить',exact:true}).click();
 await p.getByRole('heading',{name:'Вход ученика'}).waitFor();releaseOld();await p.waitForTimeout(100);
 assert.equal(await p.getByText('Fixture Own Class',{exact:true}).count(),0);
 assert.equal(await p.getByText('Fixture Own Test Zero',{exact:false}).count(),0);
 assert.equal(await progress.count(),0);
 report.push({error:true,empty:true,rapidPeriod:true,sessionExpiry:true});
}finally{await ctx.close()}
assert.ok(isStudentProgressPath(progressPath(180)));for(const bad of ['teacher/students','student/progress','student/progress?from=2026-01-01&to=2026-12-01','student/progress?from=2026-12-01&to=2026-12-02&membershipId=other','student/progress?to=2026-12-02&from=2026-12-01','student/progress?from=2026-02-31&to=2026-03-03'])assert.equal(isStudentProgressPath(bad),false,bad);
const scoped=f.requests.filter(r=>['student/progress','student/lessons'].includes(r.path));assert.ok(scoped.length);assert.ok(scoped.every(r=>r.method==='GET'&&r.side==='student'&&(r.path==='student/lessons'?!r.query:isStudentProgressPath(r.path+r.query))));assert.equal(f.requests.filter(r=>r.path.startsWith('teacher/')).length,0);assert.equal(f.requests.filter(r=>r.method==='POST').length,0);assert.deepEqual(errors,[]);assert.deepEqual(f.failures,[]);console.log('PASS',report,'scoped reads',scoped.length,'external blocked',outside.length);
}finally{await browser.close();await f.close()}
