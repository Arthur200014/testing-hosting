// Existing synthetic canonical cabinet + its existing exact loopback board admission.
// This tests discovery/authorization only: no editor, production origin, or real board writes.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {makeIntegrationFixture,invite,pupilPassword} from './react-integration-fixture.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TAS_PLAYWRIGHT||'playwright');
const app=await makeIntegrationFixture();const host='http://127.0.0.1:18081';
const cabinet='/board-pilot/cabinet/student.html',boardPath='/board-pilot/api/v1/student/board-prototype/boards';
const ids=['cccccccc-1111-4111-8111-111111111111','dddddddd-1111-4111-8111-111111111111'];
const errors=[];const counts=[0,0];let caseIndex=0,unexpected=0,browser;
try{
 browser=await chromium.launch({executablePath:process.env.TAS_CHROMIUM||undefined,headless:true,args:['--use-angle=swiftshader','--enable-unsafe-swiftshader']});
 const context=await browser.newContext({reducedMotion:'reduce',serviceWorkers:'block'});
 await context.route('**/*',async route=>{const u=new URL(route.request().url());if(u.origin!==host){if(!['fonts.googleapis.com','fonts.gstatic.com'].includes(u.hostname))unexpected++;return route.abort('blockedbyclient');}
  if(u.pathname===boardPath){assert.equal(route.request().method(),'GET');assert.equal(route.request().headers().authorization,'Bearer synthetic-qa-pupil');const n=++counts[caseIndex];return route.fulfill({status:caseIndex===1?403:n===1?503:200,contentType:'application/json',body:caseIndex===0&&n>1?'[]':'{}'});}
  if(u.pathname==='/board-pilot/board/'){unexpected++;return route.abort('blockedbyclient');}
  const response=await route.fetch({url:app.origin+u.pathname+u.search,maxRedirects:0});
  if(u.pathname===cabinet){const headers=response.headers();return route.fulfill({response,headers,body:(await response.text()).replaceAll(app.origin,host).replace('name="tas-board-transport" content="signalr"','name="tas-board-transport" content="signalr-test"')});}
  return route.fulfill({response});
 });
 const page=await context.newPage();page.setDefaultTimeout(10000);page.on('pageerror',error=>errors.push(error.message));
 await page.goto(host+cabinet+'#invite='+invite);await page.getByRole('button',{name:'Принять приглашение',exact:true}).click();await page.getByLabel('Логин',{exact:true}).fill('synthetic.student');await page.getByLabel('Пароль',{exact:true}).fill(pupilPassword);await page.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();await page.locator('[data-tas-react-shell][data-cabinet-role=student]').waitFor();
 const hash=()=>page.evaluate(id=>{location.hash='#board='+id;},ids[caseIndex]);
 const retry=()=>page.getByRole('region',{name:'Доски классов'}).getByRole('button',{name:'Обновить',exact:true}).click();
 await hash();await page.getByRole('status').getByText('Не удалось открыть доску по ссылке. Обновите данные.',{exact:true}).waitFor();assert.equal(counts[0],1);
 await retry();await page.getByRole('status').getByText('По этой ссылке доска недоступна для вашего аккаунта.',{exact:true}).waitFor();assert.equal(counts[0],2);await retry();assert.equal(counts[0],2);
 caseIndex=1;await Promise.all([page.waitForResponse(r=>r.url()===host+boardPath&&r.status()===403),hash()]);await page.getByRole('status').getByText('По этой ссылке доска недоступна для вашего аккаунта.',{exact:true}).waitFor();assert.equal(counts[1],1);await retry();assert.equal(counts[1],1);
 assert.equal(await page.locator('iframe').count(),0);assert.equal(app.requests.filter(r=>r.path==='student-invitations/register'&&r.method==='POST').length,1);assert.deepEqual(errors,[]);assert.deepEqual(app.failures,[]);assert.equal(unexpected,0);
 console.log('PASS student shared-board link retry: canonical auth and real UI 503→repeat GET→no entitlement, 403 terminal, no editor/POST duplication');
}finally{await browser?.close();await app.close();}
